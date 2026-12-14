import { create } from "zustand";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { flushBoardForExit } from "./board";
import { waitForCloudWrites } from "./cloud";

type Phase = "idle" | "checking" | "current" | "unpublished" | "available" | "downloading" | "ready" | "installing" | "error";
interface UpdateState {
  phase: Phase;
  version: string;
  notes: string;
  downloaded: number;
  total: number | null;
  error: string | null;
  dismissed: boolean;
}
export const useUpdates = create<UpdateState>(() => ({ phase: "idle", version: "", notes: "", downloaded: 0, total: null, error: null, dismissed: false }));
let update: Update | null = null;

export async function checkForUpdates() {
  if (["checking", "downloading", "installing", "ready"].includes(useUpdates.getState().phase)) return;
  useUpdates.setState({ phase: "checking", error: null, dismissed: false });
  try {
    await update?.close();
    update = await check({ timeout: 15_000 });
    useUpdates.setState(update
      ? { phase: "available", version: update.version, notes: update.body ?? "", downloaded: 0, total: null }
      : { phase: "current", version: "", notes: "" });
  } catch (e) {
    update = null;
    const message = String(e);
    useUpdates.setState(/404|Could not fetch a valid release JSON/.test(message)
      ? { phase: "unpublished", error: null }
      : { phase: "error", error: "Não foi possível verificar atualizações. Confira a conexão e tente novamente." });
  }
}

export async function downloadUpdate() {
  if (!update || !["available", "error"].includes(useUpdates.getState().phase)) return;
  useUpdates.setState({ phase: "downloading", downloaded: 0, total: null, error: null, dismissed: false });
  try {
    await update.download((event) => {
      if (event.event === "Started") useUpdates.setState({ total: event.data.contentLength ?? null });
      if (event.event === "Progress") useUpdates.setState((s) => ({ downloaded: s.downloaded + event.data.chunkLength }));
    }, { timeout: 120_000 });
    useUpdates.setState({ phase: "ready" });
  } catch {
    useUpdates.setState({ phase: "available", error: "O download ou a validação da assinatura falhou. Tente baixar novamente." });
  }
}

export async function installUpdate() {
  if (!update || useUpdates.getState().phase !== "ready") return;
  useUpdates.setState({ phase: "installing", error: null, dismissed: false });
  try {
    // A camada de bloqueio precisa estar montada antes de salvar os rascunhos.
    await new Promise<void>((done) => requestAnimationFrame(() => done()));
    const flushing = flushBoardForExit();
    await waitForCloudWrites();
    await flushing;
    await waitForCloudWrites();
  } catch (e) {
    useUpdates.setState({ phase: "ready", error: `Não foi possível instalar com segurança: ${String(e)}` });
    return;
  }
  try {
    await update.install({ restartAfterInstall: true });
    // Windows encerra o processo ao iniciar o instalador; outras plataformas reiniciam aqui.
    await relaunch();
  } catch (e) {
    // O backend pode consumir os recursos antes de uma falha de instalação.
    // Consulte e baixe novamente em vez de reutilizar um handle inválido.
    await update?.close().catch(() => {});
    update = null;
    useUpdates.setState({ phase: "error", error: `A instalação não foi concluída. Verifique atualizações e baixe novamente. ${String(e)}` });
  }
}
