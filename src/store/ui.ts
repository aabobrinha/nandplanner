// Estado da interface: quadro aberto, navegação e painéis/diálogos.
import { create } from "zustand";
import { ID, ReminderTarget, Task } from "../types";
import { useBoard } from "./board";
import { useData } from "./data";

export type Panel = null | "boards" | "sounds" | "settings" | "help" | "reminders";

interface UiState {
  /** pilha de quadros abertos (o último é o atual) — vira o "voltar"/breadcrumb */
  trail: ID[];
  panel: Panel;
  taskPanelId: ID | null;
  /** diálogo de lembrete: criar (com alvo) ou editar (com id) */
  reminderDialog: null | { id?: ID; target?: ReminderTarget; title?: string };
  eventDialog: null | { id?: ID; date?: string };
  /** modal de nova tarefa, com valores iniciais (coluna, dia, tag...) */
  taskDialog: null | { defaults: Partial<Task>; at: number };
  toast: null | { text: string; at: number };

  openBoard(id: ID, opts?: { replace?: boolean; focusElementId?: ID }): Promise<void>;
  goBack(): void;
  goHome(): void;
  setPanel(p: Panel): void;
  openTask(id: ID | null): void;
  openReminder(d: UiState["reminderDialog"]): void;
  openEvent(d: UiState["eventDialog"]): void;
  newTask(defaults?: Partial<Task>): void;
  closeTaskDialog(): void;
  showToast(text: string): void;
}

export const useUi = create<UiState>((set, get) => ({
  trail: [],
  panel: null,
  taskPanelId: null,
  reminderDialog: null,
  eventDialog: null,
  taskDialog: null,
  toast: null,

  async openBoard(id, opts) {
    if (!useData.getState().boards[id]) return;
    const trail = get().trail;
    let next: ID[];
    const existing = trail.indexOf(id);
    if (existing >= 0) next = trail.slice(0, existing + 1);
    else if (opts?.replace) next = [...trail.slice(0, -1), id];
    else next = [...trail, id];
    set({ trail: next });
    if (useBoard.getState().boardId !== id) await useBoard.getState().load(id);
    const { ensureContentVisible, focusElement } = await import("../canvas/ops");
    // espera o canvas medir o viewport
    if (opts?.focusElementId) requestAnimationFrame(() => focusElement(opts.focusElementId!));
    else window.setTimeout(ensureContentVisible, 60);
  },
  goBack() {
    const trail = get().trail;
    if (trail.length < 2) return;
    get().openBoard(trail[trail.length - 2]);
  },
  goHome() {
    const home = useData.getState().settings.homeBoardId;
    if (home) {
      set({ trail: [] });
      get().openBoard(home);
    }
  },
  setPanel(panel) {
    const next = get().panel === panel ? null : panel;
    set(next && next !== "help" ? { panel: next, taskPanelId: null } : { panel: next });
  },
  openTask(id) {
    // painel da tarefa e painéis laterais ocupam o mesmo lado: um de cada vez
    set(id ? { taskPanelId: id, panel: null } : { taskPanelId: null });
  },
  openReminder(d) {
    set({ reminderDialog: d });
  },
  openEvent(d) {
    set({ eventDialog: d });
  },
  newTask(defaults = {}) {
    set({ taskDialog: { defaults, at: Date.now() } });
  },
  closeTaskDialog() {
    set({ taskDialog: null });
  },
  showToast(text) {
    const at = Date.now();
    set({ toast: { text, at } });
    window.setTimeout(() => {
      if (get().toast?.at === at) set({ toast: null });
    }, 2600);
  },
}));
