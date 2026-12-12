// Estado do quadro aberto: elementos, câmera, seleção, ferramenta, histórico e autosave.
//
// Toda mutação de elementos passa por `mutate()`. Mutações dentro de uma transação
// (begin()/commit()) viram UM passo de desfazer; fora de uma transação, cada mutate()
// vira um passo próprio. Gestos contínuos (arrastar, redimensionar, desenhar) usam
// begin() no pointerdown e commit() no pointerup.
import { create } from "zustand";
import { db } from "../lib/db";
import { uid } from "../lib/ids";
import { Camera, CanvasElement, ElementType, ID, Task } from "../types";
import { useData } from "./data";

export type Tool =
  | "select"
  | "hand"
  | "sticky"
  | "text"
  | "shape"
  | "pen"
  | "eraser"
  | "arrow"
  | "frame"
  | "image"
  | "table";

export type SaveStatus = "saved" | "pending" | "saving" | "error";

type Snapshot = Map<ID, CanvasElement | null>;

type TaskSnap = Map<ID, Task | null>;

/** Um passo de desfazer: elementos do quadro e/ou tarefas. */
interface HistoryEntry {
  before: Snapshot;
  after: Snapshot;
  tasksBefore?: TaskSnap;
  tasksAfter?: TaskSnap;
  boardId: ID | null;
  at: number;
}

interface BoardState {
  boardId: ID | null;
  elements: Record<ID, CanvasElement>;
  camera: Camera;
  selection: ID[];
  editingId: ID | null;
  tool: Tool;
  /** opções da ferramenta atual (cor do post-it, forma, cor/espessura da caneta...) */
  toolOptions: Record<string, unknown>;
  spaceDown: boolean;
  saveStatus: SaveStatus;
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
  /** id do elemento a destacar (ex.: aberto por link/notificação) */
  flashId: ID | null;

  load(boardId: ID): Promise<void>;
  /** Reconciliação remota sem criar histórico nem reenviar os registros. */
  applyRemote(rows: CanvasElement[]): boolean;
  setCamera(c: Camera): void;
  setTool(t: Tool): void;
  setToolOption(key: string, value: unknown): void;
  select(ids: ID[]): void;
  setEditing(id: ID | null): void;

  /** aplica mudanças nos elementos (null em `next` = excluir) */
  mutate(fn: (draft: Record<ID, CanvasElement>) => void): void;
  add(els: CanvasElement[]): void;
  update(id: ID, patch: Partial<CanvasElement> | ((el: CanvasElement) => Partial<CanvasElement>)): void;
  updateData<T extends ElementType>(id: ID, patch: Partial<Extract<CanvasElement, { type: T }>["data"]>): void;
  remove(ids: ID[]): void;

  begin(): void;
  commit(): void;
  cancel(): void;
  undo(): void;
  redo(): void;

  nextZ(): number;
  bringToFront(ids: ID[]): void;
  sendToBack(ids: ID[]): void;

  flushSave(): Promise<void>;
}

const MAX_HISTORY = 200;

/**
 * Salva o rascunho do texto em edição AGORA (registrado por useEditDraft). Chamado antes de qualquer coisa
 * que encerre a edição: sem isso o rascunho só era salvo depois do próximo render, e um gesto que começou
 * no mesmo clique (redimensionar, mover) guardava a versão antiga do elemento e a gravava por cima do texto.
 */
export const editFlush: { fn: (() => void) | null } = { fn: null };
export async function flushBoardForExit() {
  flushEdit();
  saveCameraNow();
  await useBoard.getState().flushSave();
}
function flushEdit() {
  const f = editFlush.fn;
  editFlush.fn = null;
  f?.();
}

// ---------- autosave ----------
let dirty = new Set<ID>();
let deleted = new Set<ID>();
let saveTimer: number | undefined;
let txBefore: Snapshot | null = null;
let txTasksBefore: TaskSnap | null = null;
let txDepth = 0;

/** Mudanças seguidas nos mesmos itens em menos de MERGE_MS viram um passo só
 *  (arrastar no seletor de cor, digitar no título da tarefa, setas do teclado). */
const MERGE_MS = 900;

const sameKeys = (a: Map<ID, unknown>, b: Map<ID, unknown>) => a.size === b.size && [...a.keys()].every((k) => b.has(k));

function snapTasks(ids: Iterable<ID>): TaskSnap {
  const tasks = useData.getState().tasks;
  const m: TaskSnap = new Map();
  for (const id of ids) m.set(id, tasks[id] ? structuredClone(tasks[id]) : null);
  return m;
}

/**
 * Registra uma mudança em tarefas (chamado pelo store de dados depois de alterar).
 * `before`: estado anterior de cada tarefa alterada (null = não existia).
 */
export function recordTasks(before: TaskSnap) {
  if (txDepth > 0 && txTasksBefore) {
    for (const [id, t] of before) if (!txTasksBefore.has(id)) txTasksBefore.set(id, t);
    return;
  }
  const st = useBoard.getState();
  const after = snapTasks(before.keys());
  const last = st.undoStack[st.undoStack.length - 1];
  const now = Date.now();
  if (last && last.tasksBefore && last.before.size === 0 && now - last.at < MERGE_MS && sameKeys(last.tasksBefore, before)) {
    last.tasksAfter = after;
    last.at = now;
    useBoard.setState({ redoStack: [] });
    return;
  }
  useBoard.setState((s) => ({
    undoStack: [...s.undoStack, { before: new Map(), after: new Map(), tasksBefore: before, tasksAfter: after, boardId: s.boardId, at: now }].slice(-MAX_HISTORY),
    redoStack: [],
  }));
}

function scheduleSave() {
  useBoard.setState({ saveStatus: "pending" });
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => useBoard.getState().flushSave(), 400);
}

let cameraTimer: number | undefined;
/** câmera ainda não gravada: guarda o quadro E a câmera do momento (gravar a câmera "atual" depois de
 *  trocar de quadro levava a câmera de um quadro para o outro → quadro aberto olhando para o vazio) */
let pendingCamera: { boardId: ID; camera: Camera } | null = null;
function saveCameraNow() {
  window.clearTimeout(cameraTimer);
  const p = pendingCamera;
  pendingCamera = null;
  if (p && useData.getState().boards[p.boardId]) useData.getState().updateBoard(p.boardId, { camera: p.camera });
}

const clone = (el: CanvasElement | null | undefined): CanvasElement | null =>
  el ? (structuredClone(el) as CanvasElement) : null;

export const useBoard = create<BoardState>((set, get) => ({
  boardId: null,
  elements: {},
  camera: { x: 0, y: 0, zoom: 1 },
  selection: [],
  editingId: null,
  tool: "select",
  toolOptions: {
    stickyColor: "#ffe670",
    shape: "rect",
    penColor: "#1f1f1f",
    penSize: 4,
    eraserSize: 16,
  },
  spaceDown: false,
  saveStatus: "saved",
  undoStack: [],
  redoStack: [],
  flashId: null,

  applyRemote(rows) {
    if (dirty.size || deleted.size || txBefore || get().editingId || get().saveStatus !== "saved") return false;
    const elements = Object.fromEntries(rows.map((r) => [r.id, r]));
    if (JSON.stringify(elements) !== JSON.stringify(get().elements)) {
      set((s) => ({ elements, selection: s.selection.filter((id) => elements[id]), undoStack: [], redoStack: [] }));
    }
    return true;
  },

  async load(boardId) {
    flushEdit();
    saveCameraNow(); // a câmera pendente é do quadro que está saindo
    await get().flushSave();
    const rows = await db.list<CanvasElement>("elements", boardId);
    // textos antigos com a caixa menor que o texto: cresce para conter (não grava até a próxima mudança)
    const { textBoxSize } = await import("../canvas/textBox");
    for (const r of rows) {
      if (r.type !== "text") continue;
      try {
        const h = textBoxSize(r.data, r.w).h;
        if (h > r.h + 0.5) r.h = h;
      } catch {
        /* medir falhou: mantém */
      }
    }
    const board = useData.getState().boards[boardId];
    set({
      boardId,
      elements: Object.fromEntries(rows.map((r) => [r.id, r])),
      camera: board?.camera ?? { x: 0, y: 0, zoom: 1 },
      selection: [],
      editingId: null,
      saveStatus: "saved",
    });
  },

  setCamera(c) {
    const zoom = Math.min(4, Math.max(0.01, c.zoom));
    const camera = { ...c, zoom };
    if (![camera.x, camera.y, camera.zoom].every(Number.isFinite)) return; // nunca grava câmera quebrada
    set({ camera });
    const id = get().boardId;
    if (!id) return;
    if (pendingCamera && pendingCamera.boardId !== id) saveCameraNow();
    pendingCamera = { boardId: id, camera };
    window.clearTimeout(cameraTimer);
    cameraTimer = window.setTimeout(saveCameraNow, 800);
  },

  setTool(tool) {
    flushEdit();
    set({ tool, editingId: null });
  },
  setToolOption(key, value) {
    set((s) => ({ toolOptions: { ...s.toolOptions, [key]: value } }));
  },
  select(ids) {
    set({ selection: ids });
  },
  setEditing(id) {
    if (id !== get().editingId) flushEdit();
    set({ editingId: id });
  },

  mutate(fn) {
    const prev = get().elements;
    const draft = { ...prev };
    fn(draft);
    const auto = txBefore === null;
    if (auto) txBefore = new Map();
    // registra o estado anterior de cada id alterado
    const ids = new Set([...Object.keys(prev), ...Object.keys(draft)]);
    for (const id of ids) {
      if (prev[id] !== draft[id]) {
        if (!txBefore!.has(id)) txBefore!.set(id, clone(prev[id]));
        if (draft[id]) {
          dirty.add(id);
          deleted.delete(id);
        } else {
          delete draft[id];
          deleted.add(id);
          dirty.delete(id);
        }
      }
    }
    set({ elements: draft });
    if (auto) get().commit();
    scheduleSave();
  },

  add(els) {
    const boardId = get().boardId!;
    get().mutate((d) => {
      for (const el of els) d[el.id] = { ...el, boardId };
    });
  },

  update(id, patch) {
    get().mutate((d) => {
      const el = d[id];
      if (!el) return;
      const p = typeof patch === "function" ? patch(el) : patch;
      d[id] = { ...el, ...p } as CanvasElement;
    });
  },

  updateData(id, patch) {
    get().mutate((d) => {
      const el = d[id];
      if (!el) return;
      d[id] = { ...el, data: { ...el.data, ...patch } } as CanvasElement;
    });
  },

  remove(ids) {
    if (ids.length === 0) return;
    const set_ = new Set(ids);
    get().mutate((d) => {
      for (const id of ids) delete d[id];
      // setas presas a elementos excluídos viram soltas
      for (const el of Object.values(d)) {
        if (el.type !== "arrow") continue;
        const fix = (ep: typeof el.data.start) => {
          if (ep.kind === "attached" && set_.has(ep.elementId)) {
            const src = get().elements[ep.elementId];
            return { kind: "free" as const, x: src ? src.x + src.w / 2 : el.x, y: src ? src.y + src.h / 2 : el.y };
          }
          return ep;
        };
        const s = fix(el.data.start);
        const e = fix(el.data.end);
        if (s !== el.data.start || e !== el.data.end) d[el.id] = { ...el, data: { ...el.data, start: s, end: e } };
      }
    });
    set((s) => ({ selection: s.selection.filter((x) => !set_.has(x)) }));
  },

  begin() {
    txDepth++;
    if (txDepth === 1) {
      txBefore = new Map();
      txTasksBefore = new Map();
    }
  },

  commit() {
    if (txDepth > 0) txDepth--;
    if (txDepth > 0 || !txBefore) return;
    const before = txBefore;
    const tasksBefore = txTasksBefore && txTasksBefore.size ? txTasksBefore : undefined;
    txBefore = null;
    txTasksBefore = null;
    if (before.size === 0 && !tasksBefore) return;
    const els = get().elements;
    const after: Snapshot = new Map();
    let changed = !!tasksBefore;
    for (const [id, b] of before) {
      const a = clone(els[id]);
      after.set(id, a);
      if (JSON.stringify(a) !== JSON.stringify(b)) changed = true;
    }
    if (!changed) return;
    const now = Date.now();
    const last = get().undoStack[get().undoStack.length - 1];
    // edição seguida dos mesmos elementos (sem criar/apagar): junta no passo anterior
    const pureEdit = [...before.values()].every(Boolean) && [...after.values()].every(Boolean);
    if (!tasksBefore && last && !last.tasksBefore && pureEdit && now - last.at < MERGE_MS && last.boardId === get().boardId && sameKeys(last.before, before)) {
      last.after = after;
      last.at = now;
      set({ redoStack: [] });
      return;
    }
    const tasksAfter = tasksBefore ? snapTasks(tasksBefore.keys()) : undefined;
    set((s) => ({
      undoStack: [...s.undoStack, { before, after, tasksBefore, tasksAfter, boardId: s.boardId, at: now }].slice(-MAX_HISTORY),
      redoStack: [],
    }));
  },

  cancel() {
    // desfaz as mudanças da transação aberta sem registrar histórico
    if (!txBefore) return;
    const before = txBefore;
    txBefore = null;
    txTasksBefore = null;
    txDepth = 0;
    applySnapshot(before);
  },

  undo() {
    if (txDepth > 0) return; // gesto em andamento
    const st = get().undoStack;
    const entry = st[st.length - 1];
    if (!entry) return;
    applyEntry(entry, "before");
    set((s) => ({ undoStack: s.undoStack.slice(0, -1), redoStack: [...s.redoStack, entry] }));
  },

  redo() {
    if (txDepth > 0) return;
    const st = get().redoStack;
    const entry = st[st.length - 1];
    if (!entry) return;
    applyEntry(entry, "after");
    set((s) => ({ redoStack: s.redoStack.slice(0, -1), undoStack: [...s.undoStack, entry] }));
  },

  nextZ() {
    let max = 0;
    for (const el of Object.values(get().elements)) if (el.z > max) max = el.z;
    return max + 1;
  },

  bringToFront(ids) {
    let z = get().nextZ();
    const sorted = ids.map((id) => get().elements[id]).filter(Boolean).sort((a, b) => a.z - b.z);
    get().mutate((d) => {
      for (const el of sorted) d[el.id] = { ...d[el.id], z: z++ } as CanvasElement;
    });
  },

  sendToBack(ids) {
    let min = Infinity;
    for (const el of Object.values(get().elements)) if (el.z < min) min = el.z;
    const sorted = ids.map((id) => get().elements[id]).filter(Boolean).sort((a, b) => b.z - a.z);
    let z = (isFinite(min) ? min : 0) - 1;
    get().mutate((d) => {
      for (const el of sorted) d[el.id] = { ...d[el.id], z: z-- } as CanvasElement;
    });
  },

  async flushSave() {
    window.clearTimeout(saveTimer);
    if (dirty.size === 0 && deleted.size === 0) return;
    const els = get().elements;
    const puts = [...dirty].map((id) => els[id]).filter(Boolean);
    const dels = [...deleted];
    dirty = new Set();
    deleted = new Set();
    set({ saveStatus: "saving" });
    try {
      await db.put("elements", puts);
      await db.delete("elements", dels);
      set({ saveStatus: dirty.size || deleted.size ? "pending" : "saved" });
    } catch (e) {
      console.error("[nandplanner] falha ao salvar", e);
      // devolve para a fila e tenta de novo
      puts.forEach((p) => dirty.add(p.id));
      dels.forEach((d) => deleted.add(d));
      set({ saveStatus: "error" });
      window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => get().flushSave(), 3000);
    }
  },
}));

function applyEntry(entry: HistoryEntry, side: "before" | "after") {
  const snap = side === "before" ? entry.before : entry.after;
  // passos de outro quadro: só aplica elementos se o quadro ainda for o mesmo
  if (snap.size && entry.boardId === useBoard.getState().boardId) applySnapshot(snap);
  const tasks = side === "before" ? entry.tasksBefore : entry.tasksAfter;
  if (tasks) useData.getState().applyTaskSnapshot(tasks);
}

function applySnapshot(snap: Snapshot) {
  const els = { ...useBoard.getState().elements };
  for (const [id, el] of snap) {
    if (el) {
      els[id] = clone(el)!;
      dirty.add(id);
      deleted.delete(id);
    } else {
      delete els[id];
      deleted.add(id);
      dirty.delete(id);
    }
  }
  useBoard.setState((s) => ({ elements: els, selection: s.selection.filter((id) => els[id]) }));
  scheduleSave();
}

/** Cria um elemento com valores padrão. */
export function makeElement<T extends ElementType>(
  type: T,
  x: number,
  y: number,
  w: number,
  h: number,
  data: Extract<CanvasElement, { type: T }>["data"],
): CanvasElement {
  const st = useBoard.getState();
  return {
    id: uid(),
    boardId: st.boardId ?? "",
    type,
    x,
    y,
    w,
    h,
    z: st.nextZ(),
    locked: false,
    groupId: null,
    data,
  } as CanvasElement;
}

/** Elementos ordenados por z (de trás para frente). */
export function sortedElements(els: Record<ID, CanvasElement>): CanvasElement[] {
  return Object.values(els).sort((a, b) => a.z - b.z);
}
