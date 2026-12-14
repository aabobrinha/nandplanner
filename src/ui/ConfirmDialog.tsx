import { useEffect } from "react";
import { create } from "zustand";
import { CircleHelp, Trash2 } from "lucide-react";
import "./ConfirmDialog.css";

type Ask = { title: string; detail?: string; ok: string; danger: boolean; resolve: (yes: boolean) => void };
const useAsk = create<{ ask: Ask | null }>(() => ({ ask: null }));

const answer = (yes: boolean) => {
  const a = useAsk.getState().ask;
  useAsk.setState({ ask: null });
  a?.resolve(yes);
};

/** Pede confirmação no visual do app (no lugar do window.confirm do Windows). */
export function confirmDialog(title: string, detail?: string, ok = "Excluir", danger = true): Promise<boolean> {
  answer(false); // só um diálogo por vez
  return new Promise((resolve) => useAsk.setState({ ask: { title, detail, ok, danger, resolve } }));
}

export function cancelConfirmation() {
  if (!useAsk.getState().ask) return false;
  answer(false);
  return true;
}

export function ConfirmDialog() {
  const ask = useAsk((s) => s.ask);
  useEffect(() => {
    if (!ask) return;
    // captura: nenhum atalho do canvas/painéis recebe teclas enquanto o diálogo está aberto
    const key = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      if (e.key === "Escape" || e.key === "Enter") {
        e.preventDefault();
        answer(e.key === "Enter");
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [ask]);
  if (!ask) return null;
  return (
    <div className="np-confirm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && answer(false)}>
      <div className={"np-confirm" + (ask.danger ? " is-danger" : "")} role="alertdialog" aria-modal="true" aria-labelledby="np-confirm-title">
        <div className="np-confirm-icon">
          {ask.danger ? <Trash2 size={20} /> : <CircleHelp size={20} />}
        </div>
        <div className="np-confirm-text">
          <h2 id="np-confirm-title">{ask.title}</h2>
          {ask.detail && <p>{ask.detail}</p>}
        </div>
        <div className="np-confirm-actions">
          <button className="np-btn" onClick={() => answer(false)}>
            Cancelar
          </button>
          <button className="np-btn primary np-confirm-ok" autoFocus onClick={() => answer(true)}>
            {ask.ok}
          </button>
        </div>
      </div>
    </div>
  );
}
