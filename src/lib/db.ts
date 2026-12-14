// Acesso ao backend (Rust). Todas as coleções são JSON; ver src-tauri/src/db.rs.
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { queueCloudWrite } from "../store/cloud";

export type Table = "boards" | "elements" | "tasks" | "tags" | "events" | "reminders" | "sounds" | "settings";

export const db = {
  list<T>(table: Table, parent?: string): Promise<T[]> {
    return invoke<T[]>("db_list", { table, parent: parent ?? null });
  },
  put<T extends { id: string }>(table: Table, rows: T[]): Promise<void> {
    if (rows.length === 0) return Promise.resolve();
    const snapshot = structuredClone(rows);
    return queueCloudWrite(() => invoke("db_put", { table, rows: snapshot }));
  },
  delete(table: Table, ids: string[]): Promise<void> {
    if (ids.length === 0) return Promise.resolve();
    return queueCloudWrite(() => invoke("db_delete", { table, ids: [...ids] }));
  },
  deleteByParent(table: Table, parent: string): Promise<void> {
    return queueCloudWrite(() => invoke("db_delete_by_parent", { table, parent }));
  },
};

// ---------------- arquivos ----------------

let assetsDirCache: string | null = null;

/** Quantas vezes cada arquivo chegou do download em segundo plano (muda a URL para a imagem recarregar). */
const useAssetVersions = create<Record<string, number>>(() => ({}));
let assetListen: Promise<unknown> | null = null;

export async function initAssets() {
  assetsDirCache = await invoke<string>("assets_dir");
  assetListen ??= listen<string>("asset-ready", (e) => useAssetVersions.setState((s) => ({ [e.payload]: (s[e.payload] ?? 0) + 1 }))).catch(() => null);
}

/** Igual a assetUrl, mas atualiza quando o arquivo termina de baixar (quadro abre antes das imagens chegarem). */
export function useAssetUrl(file: string | undefined | null): string {
  const v = useAssetVersions((s) => (file ? s[file] : undefined));
  if (!file) return "";
  const url = assetUrl(file);
  return v && url ? `${url}?v=${v}` : url;
}

/** Bytes de um arquivo salvo em assets. */
export async function readAsset(file: string): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>("asset_read", { name: file });
}

/** URL para exibir um arquivo salvo em assets (imagens, sons). */
export function assetUrl(file: string): string {
  if (!assetsDirCache) return "";
  const sep = assetsDirCache.includes("\\") ? "\\" : "/";
  return convertFileSrc(`${assetsDirCache}${sep}${file}`);
}

export const ALLOWED_IMAGE = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"];
export const ALLOWED_SOUND = ["mp3", "wav", "ogg", "flac"];
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

export function extOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name);
  return m ? m[1].toLowerCase() : "";
}

/** Salva um Blob/File em assets e devolve o nome do arquivo. */
export async function saveAsset(blob: Blob, ext: string): Promise<string> {
  if (blob.size > MAX_FILE_BYTES) throw new Error("Arquivo maior que 50 MB");
  const buf = new Uint8Array(await blob.arrayBuffer());
  return invoke<string>("asset_save", buf, { headers: { "x-ext": ext } });
}

/** Copia um arquivo do disco (caminho absoluto) para assets. */
export function importAsset(path: string): Promise<string> {
  return invoke<string>("asset_import", { path });
}

export function deleteAsset(name: string): Promise<void> {
  return invoke("asset_delete", { name });
}
