// Modo "usar apenas localmente": sem conta e sem nuvem; os dados ficam no SQLite deste computador
// (%APPDATA%/com.nandplanner.app/nandplanner.db, o mesmo banco da versão antiga) e os arquivos em assets/.
import { invoke } from "@tauri-apps/api/core";

const KEY = "np-storage-mode";

/** Escolha feita na tela de entrada; vale até o usuário trocar nas configurações. */
export const localMode = (() => {
  try {
    return localStorage.getItem(KEY) === "local";
  } catch {
    return false;
  }
})();

/** Liga o banco local no backend (antes de qualquer leitura de dados). */
export function startLocal(): Promise<void> {
  return invoke("local_session");
}

export function chooseLocal() {
  localStorage.setItem(KEY, "local");
}

/** Volta para a tela de entrada (conta na nuvem). Os dados locais continuam no computador. */
export function leaveLocal() {
  localStorage.removeItem(KEY);
  window.location.reload();
}
