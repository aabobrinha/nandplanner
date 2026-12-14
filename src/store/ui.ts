// Estado da interface: quadro aberto, navegação e painéis/diálogos.
import { create } from "zustand";
import { ID, ReminderTarget, Task } from "../types";
import { useBoard } from "./board";
import { useData } from "./data";
import { isAndroid } from "../lib/platform";

export type Panel = null | "boards" | "sounds" | "settings" | "help" | "reminders";
export type MobilePage = "home" | "today" | "board" | { widgetId: ID };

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
  mobilePage: MobilePage;
  mobileBoardOrigin: { page: Exclude<MobilePage, "board">; boardId: ID | null } | null;

  openBoard(id: ID, opts?: { replace?: boolean; focusElementId?: ID; keepMobilePage?: boolean }): Promise<void>;
  setMobilePage(page: MobilePage): void;
  goBackMobile(): boolean;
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
  mobilePage: "home",
  mobileBoardOrigin: null,

  async openBoard(id, opts) {
    if (!useData.getState().boards[id]) return;
    const { mobilePage, trail: currentTrail } = get();
    const origin = isAndroid && !opts?.keepMobilePage && mobilePage !== "board"
      ? { page: mobilePage, boardId: useBoard.getState().boardId }
      : null;
    const trail = origin ? [] : currentTrail;
    let next: ID[];
    const existing = trail.indexOf(id);
    if (existing >= 0) next = trail.slice(0, existing + 1);
    else if (opts?.replace) next = [...trail.slice(0, -1), id];
    else next = [...trail, id];
    set(opts?.keepMobilePage ? { trail: next } : {
      trail: next,
      mobilePage: "board",
      mobileBoardOrigin: origin ?? get().mobileBoardOrigin,
    });
    if (useBoard.getState().boardId !== id) await useBoard.getState().load(id);
    const { ensureContentVisible, focusElement } = await import("../canvas/ops");
    // espera o canvas medir o viewport
    if (opts?.focusElementId) requestAnimationFrame(() => focusElement(opts.focusElementId!));
    else window.setTimeout(ensureContentVisible, 60);
  },
  setMobilePage(mobilePage) {
    set({ mobilePage, mobileBoardOrigin: null, panel: null, taskPanelId: null });
  },
  goBackMobile() {
    const { mobilePage, mobileBoardOrigin, trail, goBack, setMobilePage } = get();
    if (mobilePage === "home") return false;
    if (mobilePage === "board" && trail.length > 1) {
      goBack();
    } else if (mobilePage === "board" && mobileBoardOrigin) {
      const { page, boardId } = mobileBoardOrigin;
      if (boardId && boardId !== useBoard.getState().boardId && useData.getState().boards[boardId]) {
        void get().openBoard(boardId, { keepMobilePage: true, replace: true })
          .then(() => setMobilePage(page))
          .catch(() => get().showToast("Não foi possível abrir o quadro anterior."));
      } else setMobilePage(page);
    } else setMobilePage("home");
    return true;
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
