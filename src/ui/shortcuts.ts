// Atalhos de teclado globais do canvas.
import { useEffect } from "react";
import { Tool, useBoard } from "../store/board";
import { useUi } from "../store/ui";
import {
  bringToFront,
  convertStickiesToTasks,
  copySelection,
  deleteSelection,
  duplicateSelection,
  fitAll,
  group,
  pasteFromClipboard,
  selectAll,
  sendToBack,
  toggleLock,
  ungroup,
  zoomBy,
  zoomAt,
  viewport,
} from "../canvas/ops";

export const SHORTCUTS: { keys: string; label: string }[] = [
  { keys: "V", label: "Selecionar" },
  { keys: "H / Espaço+arrastar", label: "Mover a tela" },
  { keys: "N", label: "Post-it" },
  { keys: "T", label: "Texto" },
  { keys: "S", label: "Forma" },
  { keys: "P", label: "Caneta" },
  { keys: "E", label: "Borracha" },
  { keys: "L", label: "Seta" },
  { keys: "F", label: "Frame" },
  { keys: "I", label: "Imagem" },
  { keys: "Ctrl+Z / Ctrl+Y", label: "Desfazer / refazer" },
  { keys: "Ctrl+C / Ctrl+X / Ctrl+V", label: "Copiar / recortar / colar" },
  { keys: "Ctrl+D ou Alt+arrastar", label: "Duplicar" },
  { keys: "Ctrl+A", label: "Selecionar tudo" },
  { keys: "Delete", label: "Excluir" },
  { keys: "Ctrl+G / Ctrl+Shift+G", label: "Agrupar / desagrupar" },
  { keys: "Ctrl+L", label: "Bloquear / desbloquear" },
  { keys: "Ctrl+] / Ctrl+[", label: "Trazer pra frente / mandar pra trás" },
  { keys: "Ctrl+Enter", label: "Converter post-it em tarefa" },
  { keys: "Shift+1", label: "Enquadrar tudo" },
  { keys: "Ctrl+0", label: "Zoom 100%" },
  { keys: "Ctrl+= / Ctrl+-", label: "Mais / menos zoom" },
  { keys: "Setas", label: "Mover seleção (Shift = 10px)" },
  { keys: "Ctrl (arrastando)", label: "Ignorar guias de encaixe" },
  { keys: "Alt (arrastando seta)", label: "Não prender a seta" },
  { keys: "Enter", label: "Editar texto do item selecionado" },
  { keys: "Esc", label: "Cancelar / limpar seleção" },
  { keys: "?", label: "Esta ajuda" },
];

const TOOL_KEYS: Record<string, Tool> = {
  v: "select",
  h: "hand",
  n: "sticky",
  t: "text",
  s: "shape",
  p: "pen",
  e: "eraser",
  l: "arrow",
  f: "frame",
  i: "image",
};

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  return t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName);
}

export function useShortcuts() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      const st = useBoard.getState();
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();

      if (e.code === "Space" && !e.repeat) {
        useBoard.setState({ spaceDown: true });
        e.preventDefault();
        return;
      }
      if (ctrl) {
        if (k === "z" && !e.shiftKey) st.undo();
        else if (k === "y" || (k === "z" && e.shiftKey)) st.redo();
        else if (k === "c") copySelection();
        else if (k === "x") copySelection(true);
        else if (k === "d") duplicateSelection();
        else if (k === "a") selectAll();
        else if (k === "g" && e.shiftKey) ungroup();
        else if (k === "g") group();
        else if (k === "l") toggleLock();
        else if (k === "]") bringToFront();
        else if (k === "[") sendToBack();
        else if (k === "0") zoomAt(1, viewport.w / 2, viewport.h / 2);
        else if (k === "=" || k === "+") zoomBy(1.2);
        else if (k === "-") zoomBy(1 / 1.2);
        else if (k === "enter") convertStickiesToTasks();
        else if (k === "v") return; // tratado no evento paste
        else return;
        e.preventDefault();
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        deleteSelection();
        e.preventDefault();
        return;
      }
      if (e.key === "Escape") {
        if (useUi.getState().panel) useUi.getState().setPanel(null);
        else if (st.tool !== "select") st.setTool("select");
        else st.select([]);
        return;
      }
      if (e.key === "Enter" && st.selection.length === 1) {
        const el = st.elements[st.selection[0]];
        if (el && ["sticky", "text", "shape", "frame", "arrow"].includes(el.type) && !el.locked) {
          st.setEditing(el.id);
          e.preventDefault();
        } else if (el?.type === "taskCard") useUi.getState().openTask(el.data.taskId);
        return;
      }
      if (e.key === "!" || (e.shiftKey && e.code === "Digit1")) {
        fitAll();
        return;
      }
      if (e.key === "?") {
        useUi.getState().setPanel("help");
        return;
      }
      if (e.key.startsWith("Arrow") && st.selection.length) {
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        st.mutate((d) => {
          for (const id of st.selection) {
            const el = d[id];
            if (el && !el.locked && el.type !== "arrow") d[id] = { ...el, x: el.x + dx, y: el.y + dy };
          }
        });
        e.preventDefault();
        return;
      }
      if (!e.altKey && !e.shiftKey && TOOL_KEYS[k]) {
        st.setTool(TOOL_KEYS[k]);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") useBoard.setState({ spaceDown: false });
    };
    const blur = () => useBoard.setState({ spaceDown: false });
    const paste = (e: ClipboardEvent) => {
      if (isTyping(e as unknown as KeyboardEvent)) return;
      e.preventDefault();
      pasteFromClipboard(e);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      window.removeEventListener("paste", paste);
    };
  }, []);
}
