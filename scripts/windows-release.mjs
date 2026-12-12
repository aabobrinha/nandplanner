import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { makeManifest } from "./release-manifest.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const configFile = join(root, "src-tauri/tauri.conf.json");
const config = JSON.parse(readFileSync(configFile, "utf8"));
const keyDir = join(homedir(), ".nandplanner");
const keyFile = join(keyDir, "updater.key");
const cli = join(root, "node_modules/@tauri-apps/cli/tauri.js");
const mode = process.argv[2];

if (mode === "setup") {
  if (!existsSync(keyFile)) {
    if (config.plugins?.updater?.pubkey) throw new Error("Já há uma chave pública configurada. Restaure a chave privada original; não gere outra para usuários já instalados.");
    mkdirSync(keyDir, { recursive: true });
    // Nunca imprime o conteúdo da chave privada. --ci usa senha vazia nesta máquina;
    // o arquivo fica no perfil do usuário, fora do Git e do diretório OneDrive do projeto.
    const generated = spawnSync(process.execPath, [cli, "signer", "generate", "--ci", "--write-keys", keyFile], { cwd: root, stdio: "pipe", windowsHide: true });
    if (generated.status !== 0) throw new Error("Não foi possível gerar a chave de atualização.");
  }
  const publicKey = readFileSync(`${keyFile}.pub`, "utf8").trim();
  if (config.plugins?.updater?.pubkey && config.plugins.updater.pubkey !== publicKey) throw new Error("A chave desta máquina não corresponde à chave pública do aplicativo.");
  config.plugins = { ...config.plugins, updater: {
    pubkey: publicKey,
    endpoints: ["https://github.com/aabobrinha/nandplanner/releases/latest/download/latest.json"],
    requireSignedVersion: true,
    windows: { installMode: "passive" },
  } };
  writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);
  console.log(`Assinatura configurada. Faça backup seguro de ${keyFile}. Nunca publique esse arquivo.`);
} else if (mode === "build") {
  if (process.platform !== "win32") throw new Error("Execute este build Windows no Windows.");
  if (!config.plugins?.updater?.pubkey) throw new Error("Configure a assinatura com npm run release:setup.");
  if (!process.env.TAURI_SIGNING_PRIVATE_KEY && !existsSync(keyFile)) throw new Error("Restaure a chave privada original ou defina TAURI_SIGNING_PRIVATE_KEY.");
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const cargo = readFileSync(join(root, "src-tauri/Cargo.toml"), "utf8");
  if (pkg.version !== config.version || !cargo.includes(`version = "${config.version}"`)) throw new Error("Alinhe as versões de package.json, Cargo.toml e tauri.conf.json.");
  const built = spawnSync(process.execPath, [cli, "build", "--bundles", "nsis"], {
    cwd: root, stdio: "inherit", windowsHide: true,
    env: { ...process.env, CARGO_INCREMENTAL: "0", TAURI_SIGNING_PRIVATE_KEY: process.env.TAURI_SIGNING_PRIVATE_KEY || keyFile, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD || "" },
  });
  if (built.status !== 0) process.exit(built.status ?? 1);
  const target = process.env.CARGO_TARGET_DIR ? resolve(process.env.CARGO_TARGET_DIR) : join(root, "src-tauri/target");
  const bundle = join(target, "release/bundle");
  const filename = readdirSync(join(bundle, "nsis")).find((name) => name.includes(`_${config.version}_`) && name.endsWith("-setup.exe"));
  if (!filename) throw new Error("Instalador da versão atual não encontrado.");
  const installer = join(bundle, "nsis", filename);
  const signature = readFileSync(`${installer}.sig`, "utf8").trim();
  const notesFile = join(root, "RELEASE_NOTES.md");
  const manifest = makeManifest({ version: config.version, filename, signature, notes: existsSync(notesFile) ? readFileSync(notesFile, "utf8") : "" });
  writeFileSync(join(bundle, "latest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(join(bundle, "checksums.txt"), `${createHash("sha256").update(readFileSync(installer)).digest("hex")}  ${filename}\n`);
  console.log(`Instalador, assinatura, latest.json e checksums.txt prontos em ${bundle}. Nenhum arquivo foi publicado.`);
} else throw new Error("Use setup ou build.");
