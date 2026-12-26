// Pasta sincronizada de um quadro: mantém uma cópia legível por IA (BOARD.md, TASKS.md, board.json,
// map.png, assets/) sempre atualizada. Configuração por quadro em localStorage (é deste computador).
import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { db } from "../lib/db";
import { buildBoardExport } from "../lib/boardExport";
import { renderBoardMap } from "./boardMap";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import type { CanvasElement, ID } from "../types";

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
  useBoard.subscribe((s, prev) => {
    if (s.elements !== prev.elements && s.boardId && s.boardId === prev.boardId) schedule(s.boardId);
  });
  useData.subscribe((s, prev) => {
    if (s.tasks !== prev.tasks || s.tags !== prev.tags || s.boards !== prev.boards || s.settings.imageTags !== prev.settings.imageTags) scheduleAll();
  });
}
