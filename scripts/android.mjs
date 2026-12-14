// Android: `node scripts/android.mjs key` cria a chave de assinatura (uma vez só);
// `node scripts/android.mjs build` gera o APK assinado em D:\nandplanner-build\android.
// SDK/NDK/Gradle ficam no D (pouco espaço no C); ver CONTINUIDADE.md.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import readline from "node:readline";

const root = resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..");
const dir = join(homedir(), ".nandplanner");
const store = join(dir, "android-release.jks");
const props = join(dir, "android-keystore.properties");
const java = process.env.JAVA_HOME || "C:\\Program Files\\Microsoft\\jdk-17.0.19.10-hotspot";
const out = process.env.NP_ANDROID_OUT || "D:\\nandplanner-build\\android";

function hidden(question) {
  return new Promise((done) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => s.startsWith(question) && rl.output.write(question); // não ecoa a senha
    rl.question(question, (answer) => { rl.close(); process.stdout.write("\n"); done(answer); });
  });
}

async function key() {
  if (existsSync(store)) throw new Error(`Já existe ${store}. Trocar a chave impede atualizar o app já instalado; não gere outra.`);
  const password = await hidden("Crie uma senha para a chave do APK (mín. 6 caracteres): ");
  if (password.length < 6) throw new Error("Senha curta demais.");
  if ((await hidden("Repita a senha: ")) !== password) throw new Error("As senhas não conferem.");
  mkdirSync(dir, { recursive: true });
  const r = spawnSync(join(java, "bin", "keytool.exe"), ["-genkeypair", "-keystore", store, "-alias", "nandplanner", "-keyalg", "RSA", "-keysize", "2048", "-validity", "10000",
    "-dname", "CN=nandplanner", "-storepass:env", "NP_PW", "-keypass:env", "NP_PW"], { env: { ...process.env, NP_PW: password }, stdio: "inherit" });
  if (r.status !== 0) throw new Error("keytool falhou.");
  writeFileSync(props, `storeFile=${store.replace(/\\/g, "/")}\nkeyAlias=nandplanner\npassword=${password}\n`);
  console.log(`Chave criada em ${store}.\nFaça backup desse arquivo e da senha: sem eles não dá para publicar atualizações do APK.`);
}

function build() {
  const version = JSON.parse(readFileSync(join(root, "src-tauri", "tauri.conf.json"), "utf8")).version;
  const env = {
    ...process.env,
    JAVA_HOME: java,
    ANDROID_HOME: process.env.ANDROID_HOME || "D:\\Android\\Sdk",
    NDK_HOME: process.env.NDK_HOME || "D:\\Android\\Sdk\\ndk\\30.0.16248370",
    GRADLE_USER_HOME: process.env.GRADLE_USER_HOME || "D:\\Android\\gradle",
    CARGO_TARGET_DIR: process.env.CARGO_TARGET_DIR || "D:\\nandplanner-build",
    NP_ANDROID_BUILD_DIR: process.env.NP_ANDROID_BUILD_DIR || "D:\\nandplanner-build\\android-gradle",
  };
  if (!existsSync(props)) console.warn("Sem chave de assinatura (npm run android:key): o APK sai sem assinatura e não instala.");
  const r = spawnSync(process.execPath, [join(root, "node_modules", "@tauri-apps", "cli", "tauri.js"), "android", "build", "--apk", "--target", "aarch64", "--ci"], { cwd: root, env, stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
  const base = join(env.NP_ANDROID_BUILD_DIR, "app", "outputs", "apk", "universal", "release");
  const apk = ["app-universal-release.apk", "app-universal-release-unsigned.apk"].map((f) => join(base, f)).find(existsSync);
  if (!apk) throw new Error(`APK não encontrado em ${base}`);
  mkdirSync(out, { recursive: true });
  const dest = join(out, apk.includes("unsigned") ? `nandplanner_${version}_unsigned.apk` : `nandplanner_${version}.apk`);
  copyFileSync(apk, dest);
  console.log(`APK pronto: ${dest}`);
}

const cmd = process.argv[2];
if (cmd === "key") await key();
else if (cmd === "build") build();
else console.log("Uso: node scripts/android.mjs key|build");
