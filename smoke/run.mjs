// Executa o smoke do app em um perfil isolado. Não usa o navegador pessoal.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { resolve, join, dirname, basename } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const candidates = [
  process.env.SMOKE_BROWSER,
  join(process.env.ProgramFiles ?? "C:/Program Files", "BraveSoftware/Brave-Browser/Application/brave.exe"),
  join(process.env["ProgramFiles(x86)"] ?? "C:/Program Files (x86)", "Microsoft/Edge/Application/msedge.exe"),
].filter(Boolean);
try {
  const page = await fetch("http://localhost:1420/smoke/index.html");
  if (!page.ok) throw new Error(String(page.status));
} catch { throw new Error("Inicie npm run dev na porta 1420 antes de executar o smoke."); }
const executable = candidates.find(existsSync);
if (!executable) throw new Error("Defina SMOKE_BROWSER com o caminho do Edge/Chromium.");
const profileRoot = resolve("smoke/local-data");
const profile = resolve(profileRoot, `profile-${randomUUID()}`);
mkdirSync(profile, { recursive: true });
const browser = spawn(executable, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "--window-size=1600,1000", "about:blank"], { stdio: "ignore", windowsHide: true });
let socket;
let nextId = 0;
const waiting = new Map();
function send(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error(`Timeout: ${method}`)); }, 15_000);
    waiting.set(id, { resolve: (result) => { clearTimeout(timer); resolve(result); }, reject: (error) => { clearTimeout(timer); reject(error); } });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
try {
  const marker = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 100 && !existsSync(marker); i++) await delay(100);
  if (!existsSync(marker)) throw new Error("O navegador não iniciou o modo headless.");
  const port = readFileSync(marker, "utf8").split("\n")[0];
  const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
  socket = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    const pending = waiting.get(message.id);
    if (pending) { waiting.delete(message.id); message.error ? pending.reject(message.error) : pending.resolve(message.result); }
  };
  await send("Page.enable");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Network.enable");
  await send("Network.setBlockedURLs", { urls: ["*youtube.com*", "*youtube-nocookie.com*"] });
  await send("Page.navigate", { url: "http://localhost:1420/smoke/index.html" });
  let result = "";
  for (let i = 0; i < 360; i++) {
    await delay(250);
    const response = await send("Runtime.evaluate", { expression: 'document.getElementById("smoke-out")?.textContent ?? ""', returnByValue: true });
    result = response.result?.value ?? "";
    if (/^SMOKE-(DONE|CRASH)/.test(result)) break;
  }
  writeFileSync("smoke/local-data/latest-smoke.txt", result);
  if (!result.startsWith("SMOKE-DONE")) throw new Error(`Smoke não terminou: ${result}`);
  console.log(result);
  if (/^(FAIL|ERR |SMOKE-CRASH)/m.test(result)) process.exitCode = 1;
} finally {
  if (socket?.readyState === WebSocket.OPEN) { await send("Browser.close").catch(() => {}); socket.close(); }
  if (browser.exitCode === null) {
    await Promise.race([new Promise((done) => browser.once("exit", done)), delay(3000)]);
    if (browser.exitCode === null) browser.kill();
  }
  // Apaga exclusivamente o perfil temporário criado por esta execução.
  if (dirname(profile) !== profileRoot || !basename(profile).startsWith("profile-")) throw new Error("Perfil fora da pasta de testes.");
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  catch { console.warn("O navegador manteve arquivos temporários bloqueados em smoke/local-data."); }
}
