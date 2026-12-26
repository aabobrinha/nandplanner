// Pasta sincronizada de um quadro: mantém uma cópia legível por IA (BOARD.md, TASKS.md, board.json,
// map.png, assets/) sempre atualizada. Configuração por quadro em localStorage (é deste computador).
import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { db } from "../lib/db";
import { buildBoardExport } from "../lib/boardExport";
import { renderBoardMap } from "./boardMap";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { inboxFileFor, inboxFileName, inboxTemplate, isAiFrame, parseInbox, planEmpty, planInbox, type InboxPlan } from "../lib/aiInbox";
import { uid } from "../lib/ids";
import { textHeight } from "./textBox";
import type { CanvasElement, ElementOf, ID } from "../types";

const KEY = "np-folder-sync";
const DEBOUNCE = 3000;

export interface SyncConfig {
  dir: string;
}
export interface SyncStatus {
  at?: string;
  error?: string;
  busy?: boolean;
}

function load(): Record<ID, SyncConfig> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

export const useFolderSync = create<{ configs: Record<ID, SyncConfig>; status: Record<ID, SyncStatus> }>(() => ({
  configs: load(),
  status: {},
}));

function setStatus(id: ID, patch: SyncStatus) {
  useFolderSync.setState((s) => ({ status: { ...s.status, [id]: { ...s.status[id], ...patch } } }));
}
function saveConfigs(configs: Record<ID, SyncConfig>) {
  localStorage.setItem(KEY, JSON.stringify(configs));
  useFolderSync.setState({ configs });
}

const pad = (n: number) => String(n).padStart(2, "0");
const stamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Impressão digital do que vai para a pasta: sem mudança, nada é regravado. */
const lastKey = new Map<ID, string>();
const running = new Map<ID, Promise<void>>();
const again = new Set<ID>();

async function elementsOf(boardId: ID): Promise<CanvasElement[]> {
  const b = useBoard.getState();
  if (b.boardId === boardId) return Object.values(b.elements);
  return db.list<CanvasElement>("elements", boardId);
}

async function doSync(boardId: ID, force: boolean): Promise<void> {
  const cfg = useFolderSync.getState().configs[boardId];
  const data = useData.getState();
  const board = data.boards[boardId];
  if (!cfg || !board) return;
  setStatus(boardId, { busy: true });
  try {
    const elements = await elementsOf(boardId);
    aiFrames.set(boardId, elements.filter(isAiFrame));
    const imageTags = data.settings.imageTags ?? [];
    const key = JSON.stringify([board.name, elements, data.tasks, data.tags, imageTags, Object.values(data.boards).map((b) => [b.id, b.name])]);
    if (!force && lastKey.get(boardId) === key) return;
    const out = buildBoardExport({ board, elements, tasks: data.tasks, tags: data.tags, boards: data.boards, imageTags, exportedAt: stamp() });
    const files = Object.entries(out.files).map(([name, content]) => ({ name, content }));
    await invoke("folder_sync_write", { dir: cfg.dir, files, assets: out.assets });
    const map = await renderBoardMap(elements, out.refs, data.tasks);
    if (map) await invoke("folder_sync_binary", await map.arrayBuffer(), { headers: { "x-dir": encodeURIComponent(cfg.dir), "x-name": "map.png" } });
    lastKey.set(boardId, key);
    setStatus(boardId, { at: stamp(), error: undefined });
  } catch (e) {
    setStatus(boardId, { error: String(e) });
  } finally {
    setStatus(boardId, { busy: false });
  }
}

/** Atualiza a pasta de um quadro agora (uma execução por vez; pedidos durante a execução repetem no fim). */
export function syncBoardFolder(boardId: ID, force = false): Promise<void> {
  const cur = running.get(boardId);
  if (cur) {
    again.add(boardId);
    return cur;
  }
  const p = doSync(boardId, force).finally(() => {
    running.delete(boardId);
    if (again.delete(boardId)) void syncBoardFolder(boardId);
  });
  running.set(boardId, p);
  return p;
}

/** Liga a pasta escolhida ao quadro e grava tudo. Devolve a pasta final (pode ser uma subpasta). */
export async function linkBoardFolder(boardId: ID, chosen: string): Promise<string> {
  const board = useData.getState().boards[boardId];
  const dir = await invoke<string>("folder_sync_prepare", { dir: chosen, boardName: board?.name ?? "quadro" });
  saveConfigs({ ...useFolderSync.getState().configs, [boardId]: { dir } });
  lastKey.delete(boardId);
  await syncBoardFolder(boardId, true);
  return dir;
}

export function unlinkBoardFolder(boardId: ID) {
  const { [boardId]: _, ...rest } = useFolderSync.getState().configs;
  saveConfigs(rest);
  lastKey.delete(boardId);
  useFolderSync.setState((s) => {
    const { [boardId]: __, ...st } = s.status;
    return { status: st };
  });
}

// ---------- atualização automática ----------

const timers = new Map<ID, ReturnType<typeof setTimeout>>();
function schedule(boardId: ID, delay = DEBOUNCE) {
  if (!useFolderSync.getState().configs[boardId]) return;
  clearTimeout(timers.get(boardId));
  timers.set(
    boardId,
    setTimeout(() => {
      timers.delete(boardId);
      void syncBoardFolder(boardId);
    }, delay),
  );
}
const scheduleAll = (delay?: number) => Object.keys(useFolderSync.getState().configs).forEach((id) => schedule(id, delay));

let started = false;
/** Chamado quando os dados estão prontos: atualiza as pastas configuradas e acompanha as mudanças. */
export function startFolderSync() {
  if (started) return;
  started = true;
  scheduleAll(1500);
  startInboxPolling();
  useBoard.subscribe((s, prev) => {
    if (s.elements !== prev.elements && s.boardId && s.boardId === prev.boardId) schedule(s.boardId);
  });
  useData.subscribe((s, prev) => {
    if (s.tasks !== prev.tasks || s.tags !== prev.tags || s.boards !== prev.boards || s.settings.imageTags !== prev.settings.imageTags) scheduleAll();
  });
}

// ---------- Área do Claude: arquivos para-o-quadro/*.md → cartões no frame ----------

const POLL = 4000;
/** frames marcados por quadro (atualizado a cada exportação e quando o quadro aberto muda) */
const aiFrames = new Map<ID, ElementOf<"frame">[]>();
/** último conteúdo aplicado por frame (arquivo + geometria do frame) */
const applied = new Map<ID, string>();
let polling = false;

async function applyPlan(boardId: ID, plan: InboxPlan) {
  const b = useBoard.getState();
  if (b.boardId === boardId) {
    b.mutate((d) => {
      for (const id of plan.remove) delete d[id];
      for (const e of [...plan.add, ...plan.update]) d[e.id] = e;
      if (plan.frame) d[plan.frame.id] = plan.frame;
    });
    return;
  }
  await db.put("elements", [...plan.add, ...plan.update, ...(plan.frame ? [plan.frame] : [])]);
  await db.delete("elements", plan.remove);
}

async function pollBoard(boardId: ID, dir: string) {
  const board = useData.getState().boards[boardId];
  const open = useBoard.getState().boardId === boardId;
  const frames = open ? Object.values(useBoard.getState().elements).filter(isAiFrame) : (aiFrames.get(boardId) ?? []);
  if (!board || !frames.length) return;
  const files = await invoke<{ name: string; content: string }[]>("folder_inbox_sync", {
    dir,
    templates: frames.map((f) => ({ name: inboxFileName(f), content: inboxTemplate(board.name, f) })),
  });
  const names = files.map((f) => f.name);
  for (const f of frames) {
    const name = inboxFileFor(f, names);
    if (!name) continue;
    const content = files.find((x) => x.name === name)!.content;
    const key = JSON.stringify([content, f.x, f.y, f.w]);
    if (applied.get(f.id) === key) continue;
    const st = useBoard.getState();
    if (open && st.editingId && st.elements[st.editingId]?.type === "text" && (st.elements[st.editingId].data as { aiFrame?: ID }).aiFrame === f.id) continue;
    const elements = open ? Object.values(st.elements) : await db.list<CanvasElement>("elements", boardId);
    const frame = (elements.find((e) => e.id === f.id) as ElementOf<"frame"> | undefined) ?? f;
    const plan = planInbox(frame, parseInbox(content), elements, (d, w) => textHeight(d, w), uid);
    if (!planEmpty(plan)) await applyPlan(boardId, plan);
    applied.set(f.id, JSON.stringify([content, frame.x, frame.y, frame.w]));
  }
}

async function pollAll() {
  if (polling) return;
  polling = true;
  try {
    for (const [boardId, cfg] of Object.entries(useFolderSync.getState().configs)) {
      try {
        await pollBoard(boardId, cfg.dir);
      } catch (e) {
        setStatus(boardId, { error: String(e) });
      }
    }
  } finally {
    polling = false;
  }
}

/** Para testes: aplica um arquivo da Área do Claude como se tivesse chegado da pasta. */
export function applyInboxNow(boardId: ID, frameId: ID, content: string) {
  const els = Object.values(useBoard.getState().elements);
  const frame = els.find((e) => e.id === frameId) as ElementOf<"frame"> | undefined;
  if (!frame) return Promise.resolve();
  const plan = planInbox(frame, parseInbox(content), els, (d, w) => textHeight(d, w), uid);
  return planEmpty(plan) ? Promise.resolve() : applyPlan(boardId, plan);
}

let pollTimer: ReturnType<typeof setInterval> | null = null;
export function startInboxPolling() {
  pollTimer ??= setInterval(() => void pollAll(), POLL);
}
