// Lista de assets de um projeto (jogo), escrita pelo Claude em `para-o-quadro/assets.json`, na pasta para IA.
// As fotos são caminhos a partir da raiz do projeto (a pasta que contém a pasta para IA) e são lidas do disco:
// se o arquivo muda, a foto muda. Aqui fica só a leitura; prioridades, filtro e tipos trocados pelo usuário ficam no elemento do quadro.
import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { useFolderSync } from "../canvas/folderSync";
import type { ID } from "../types";

export type AssetType = "final" | "authored" | "placeholder";
export type AssetPriority = 1 | 2 | 3;

export const ASSET_TYPES: { id: AssetType; label: string }[] = [
  { id: "final", label: "Final" },
  { id: "authored", label: "Autoral placeholder" },
  { id: "placeholder", label: "Placeholder" },
];
export const ASSET_PRIORITIES: { id: AssetPriority; label: string }[] = [
  { id: 1, label: "Alta" },
  { id: 2, label: "Média" },
  { id: 3, label: "Baixa" },
];

export interface AssetEntry {
  id: string;
  title: string;
  type: AssetType;
  photo: string;
  places: string[];
  file: string;
}
export interface AssetList {
  project: string;
  assets: AssetEntry[];
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Lê o arquivo sem confiar nele: item sem id/título/tipo válido, ou com id repetido, é ignorado. */
export function parseAssetList(content: string): AssetList {
  const raw = JSON.parse(content) as { project?: unknown; assets?: unknown };
  const seen = new Set<string>();
  const assets: AssetEntry[] = [];
  for (const a of Array.isArray(raw?.assets) ? (raw.assets as Record<string, unknown>[]) : []) {
    const id = str(a?.id);
    const title = str(a?.title);
    const type = ASSET_TYPES.find((t) => t.id === a?.type)?.id;
    if (!id || !title || !type || seen.has(id)) continue;
    seen.add(id);
    assets.push({ id, title, type, photo: str(a.photo), file: str(a.file), places: Array.isArray(a.places) ? a.places.map(str).filter(Boolean) : [] });
  }
  return { project: str(raw?.project), assets };
}

/** A lista com os tipos escolhidos pelo usuário no lugar dos do arquivo. */
export function withKinds(assets: AssetEntry[], kinds: Record<string, AssetType>): AssetEntry[] {
  return assets.map((a) => (kinds[a.id] && kinds[a.id] !== a.type ? { ...a, type: kinds[a.id] } : a));
}

/** Do tipo pedido, com as prioridades mais altas primeiro (a ordem do arquivo desempata). */
export function assetsOfType(assets: AssetEntry[], type: AssetType, priorities: Record<string, AssetPriority>): AssetEntry[] {
  return assets.filter((a) => a.type === type).sort((a, b) => (priorities[a.id] ?? 9) - (priorities[b.id] ?? 9));
}

interface AssetState {
  dir: string | null;
  list: AssetList | null;
  /** foto → data do arquivo (ms); ausente = arquivo não encontrado */
  stamps: Record<string, number>;
  error: string | null;
  loaded: boolean;
}
const EMPTY: AssetState = { dir: null, list: null, stamps: {}, error: null, loaded: false };
/** Uma entrada por quadro. */
export const useAssetLists = create<Record<ID, AssetState>>(() => ({}));
export const NO_ASSETS = EMPTY;

const POLL = 4000;
const lastRead = new Map<ID, string>();

/** Pasta do próprio quadro primeiro; sem lista ali, a primeira pasta ligada que tiver uma. */
async function read(boardId: ID) {
  const configs = useFolderSync.getState().configs;
  const dirs = [...new Set([configs[boardId]?.dir, ...Object.values(configs).map((c) => c.dir)].filter((d): d is string => !!d))];
  for (const dir of dirs) {
    const res = await invoke<{ content: string; stamps: Record<string, number> } | null>("asset_list_read", { dir }).catch(() => null);
    if (res) return { dir, ...res };
  }
  return null;
}

async function refresh(boardId: ID) {
  const res = await read(boardId);
  const key = JSON.stringify(res);
  if (lastRead.get(boardId) === key) return;
  let next: AssetState = { ...EMPTY, loaded: true };
  if (res) {
    const prev = useAssetLists.getState()[boardId];
    try {
      next = { dir: res.dir, list: parseAssetList(res.content), stamps: res.stamps, error: null, loaded: true };
    } catch {
      // arquivo pela metade (sendo salvo) ou com erro: mantém a última lista boa
      next = { ...(prev ?? EMPTY), dir: res.dir, error: "O arquivo assets.json está com erro.", loaded: true };
    }
  }
  lastRead.set(boardId, key);
  useAssetLists.setState({ [boardId]: next });
}

const watchers = new Map<ID, { users: number; timer: ReturnType<typeof setInterval> }>();
/** Acompanha a lista enquanto houver um widget dela na tela. Devolve a função que para. */
export function watchAssetList(boardId: ID): () => void {
  const cur = watchers.get(boardId);
  if (cur) cur.users++;
  else {
    void refresh(boardId);
    watchers.set(boardId, { users: 1, timer: setInterval(() => void refresh(boardId), POLL) });
  }
  return () => {
    const w = watchers.get(boardId);
    if (!w || --w.users > 0) return;
    clearInterval(w.timer);
    watchers.delete(boardId);
  };
}

// ---------- fotos ----------

export interface Photo {
  url: string;
  /** arte pequena (pixel art): ampliar sem borrar */
  pixelated: boolean;
}
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml" };
const PIXEL_ART_MAX = 200;
const photos = new Map<string, { stamp: number; photo: Promise<Photo | null> }>();

/** Corta a sobra transparente em volta, para a arte ocupar o quadro da foto. */
async function trimmed(blob: Blob): Promise<Photo> {
  const bmp = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  const { data, width, height } = ctx.getImageData(0, 0, bmp.width, bmp.height);
  bmp.close();
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (data[(y * width + x) * 4 + 3] > 8) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  if (x1 < 0) return { url: canvas.toDataURL(), pixelated: false };
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  out.getContext("2d")!.drawImage(canvas, x0, y0, w, h, 0, 0, w, h);
  return { url: out.toDataURL(), pixelated: Math.max(w, h) <= PIXEL_ART_MAX };
}

async function load(dir: string, path: string): Promise<Photo | null> {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const bytes = await invoke<ArrayBuffer>("asset_list_photo", { dir, path });
  const blob = new Blob([bytes], { type: MIME[ext] ?? "image/png" });
  if (ext === "svg") return { url: URL.createObjectURL(blob), pixelated: false };
  return trimmed(blob);
}

/** Foto de um asset; relida só quando o arquivo muda. */
export function assetPhoto(dir: string, path: string, stamp: number): Promise<Photo | null> {
  const key = `${dir}|${path}`;
  const cur = photos.get(key);
  if (cur?.stamp === stamp) return cur.photo;
  // o arquivo pode estar sendo salvo neste instante: em caso de erro, a próxima leitura tenta de novo
  const photo = load(dir, path).catch(() => {
    photos.delete(key);
    return null;
  });
  photos.set(key, { stamp, photo });
  return photo;
}
