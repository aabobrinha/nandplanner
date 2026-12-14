import { create } from "zustand";

interface CloudState {
  pending: number;
  error: string | null;
  connected: boolean;
  email: string;
  userId: string | null;
}
export const useCloud = create<CloudState>(() => ({ pending: 0, error: null, connected: navigator.onLine, email: "", userId: null }));

type Write = { run: () => Promise<void>; resolve: () => void };
const writes: Write[] = [];
let draining = false;
let retryTimer: number | undefined;

/** A fila só existe em memória; uma falha nunca é apresentada como gravação concluída. */
export function queueCloudWrite(run: () => Promise<void>): Promise<void> {
  const promise = new Promise<void>((resolve) => writes.push({ run, resolve }));
  useCloud.setState({ pending: writes.length });
  void retryCloudWrites();
  return promise;
}

export async function retryCloudWrites() {
  if (draining) return;
  window.clearTimeout(retryTimer);
  draining = true;
  try {
    while (writes.length) {
      try {
        await writes[0].run();
      } catch (error) {
        useCloud.setState({ error: String(error), connected: navigator.onLine });
        retryTimer = window.setTimeout(() => void retryCloudWrites(), 10_000);
        return;
      }
      writes.shift()!.resolve();
      useCloud.setState({ pending: writes.length, error: null });
    }
  } finally { draining = false; }
}

export async function waitForCloudWrites() {
  void retryCloudWrites();
  while (writes.length) {
    if (useCloud.getState().error) throw new Error("Ainda existem alterações sem salvar. Verifique a conexão e tente novamente.");
    await new Promise((resolve) => window.setTimeout(resolve, 25));
  }
}


window.addEventListener("online", () => { useCloud.setState({ connected: true }); void retryCloudWrites(); });
window.addEventListener("offline", () => useCloud.setState({ connected: false }));
window.addEventListener("beforeunload", (e) => {
  if (writes.length) { e.preventDefault(); e.returnValue = ""; }
});
