// Tags de imagem (categorias de projeto/ideia, separadas das tags de tarefa) e "juntar por tag".
import { useData } from "../store/data";
import { create } from "zustand";
import { useBoard } from "../store/board";
import { uid } from "../lib/ids";
import { fitRect } from "./ops";
import { unionRects } from "./geometry";
import type { CanvasElement, ID, ImageTag } from "../types";

const COLORS = ["#ff9f9f", "#ffc078", "#ffe670", "#79e08f", "#8fd3ff", "#c2b5ff", "#f7a8d8", "#9ad7c8"];

export const imageTags = (): ImageTag[] => useData.getState().settings.imageTags ?? [];

export function createImageTag(name: string): ImageTag {
  const list = imageTags();
  const found = list.find((t) => t.name.toLowerCase() === name.trim().toLowerCase());
  if (found) return found;
  const tag = { id: uid(), name: name.trim(), color: COLORS[list.length % COLORS.length] };
  useData.getState().updateSettings({ imageTags: [...list, tag] });
  return tag;
}

export function deleteImageTag(id: ID) {
  useData.getState().updateSettings({ imageTags: imageTags().filter((t) => t.id !== id) });
  // tira das imagens do quadro aberto (nos outros quadros a tag some sozinha da exibição)
  const b = useBoard.getState();
  b.mutate((d) => {
    for (const el of Object.values(d)) if (el.type === "image" && el.data.tagIds?.includes(id)) d[el.id] = { ...el, data: { ...el.data, tagIds: el.data.tagIds.filter((x) => x !== id) } };
  });
}

/** Liga/desliga a tag em todas as imagens `ids` (se todas já têm, tira; senão, põe em todas). */
export function toggleImageTag(ids: ID[], tagId: ID) {
  const b = useBoard.getState();
  const imgs = ids.map((id) => b.elements[id]).filter((e): e is Extract<CanvasElement, { type: "image" }> => e?.type === "image");
  if (!imgs.length) return;
  const all = imgs.every((e) => e.data.tagIds?.includes(tagId));
  b.mutate((d) => {
    for (const e of imgs) {
      const cur = e.data.tagIds ?? [];
      const next = all ? cur.filter((x) => x !== tagId) : cur.includes(tagId) ? cur : [...cur, tagId];
      d[e.id] = { ...e, data: { ...e.data, tagIds: next } };
    }
  });
}

// ---------------- filtro por tag ----------------
// Não move nada: esmaece o resto do quadro e enquadra as imagens da tag. Imagem nova com a tag entra sozinha.

/** tagId: filtro ligado; gather: imagens "aproximadas" (só na tela, o quadro não muda) */
export const useImageFilter = create<{ tagId: ID | null; gather: boolean }>(() => ({ tagId: null, gather: true }));

export interface Placed {
  id: ID;
  x: number;
  y: number;
  w: number;
  h: number;
}

const GAP = 40;
/** margem e cabeçalho (título) do painel de fundo das imagens aproximadas */
export const CLUSTER_PAD = 36;
export const CLUSTER_HEAD = 44;

/**
 * Posições temporárias para ver as imagens da tag juntas, SEM mudar tamanho: linhas (ordem de leitura)
 * centradas no centro das posições originais. Nada é salvo; desligar o filtro mostra tudo onde estava.
 */
export function clusterLayout(imgs: CanvasElement[]): { items: Placed[]; rect: { x: number; y: number; w: number; h: number } } | null {
  if (!imgs.length) return null;
  const area = imgs.reduce((a, e) => a + e.w * e.h, 0);
  const maxW = Math.max(...imgs.map((e) => e.w));
  const rowLimit = Math.max(maxW, Math.sqrt(area) * 1.7);
  const rows: { items: CanvasElement[]; w: number; h: number }[] = [];
  let row: { items: CanvasElement[]; w: number; h: number } = { items: [], w: 0, h: 0 };
  for (const e of imgs) {
    if (row.items.length && row.w + GAP + e.w > rowLimit) {
      rows.push(row);
      row = { items: [], w: 0, h: 0 };
    }
    row.w += (row.items.length ? GAP : 0) + e.w;
    row.h = Math.max(row.h, e.h);
    row.items.push(e);
  }
  rows.push(row);
  const totalW = Math.max(...rows.map((r) => r.w));
  const totalH = rows.reduce((a, r) => a + r.h, 0) + GAP * (rows.length - 1);
  const cx = imgs.reduce((a, e) => a + e.x + e.w / 2, 0) / imgs.length;
  const cy = imgs.reduce((a, e) => a + e.y + e.h / 2, 0) / imgs.length;
  const x0 = cx - totalW / 2;
  let y = cy - totalH / 2;
  const items: Placed[] = [];
  for (const r of rows) {
    let x = x0 + (totalW - r.w) / 2; // linha centralizada
    for (const e of r.items) {
      items.push({ id: e.id, x, y: y + (r.h - e.h) / 2, w: e.w, h: e.h });
      x += e.w + GAP;
    }
    y += r.h + GAP;
  }
  return { items, rect: { x: x0, y: cy - totalH / 2, w: totalW, h: totalH } };
}

/** Imagens do quadro aberto com a tag, em ordem de leitura (linhas de cima para baixo, esquerda → direita). */
export function imagesWithTag(tagId: ID): CanvasElement[] {
  return Object.values(useBoard.getState().elements)
    .filter((e) => e.type === "image" && e.data.tagIds?.includes(tagId))
    .sort((a, b) => Math.round(a.y / 200) - Math.round(b.y / 200) || a.x - b.x);
}

/** Liga o filtro da tag e enquadra as imagens dela. */
export function showTag(tagId: ID, gather = useImageFilter.getState().gather) {
  useImageFilter.setState({ tagId, gather });
  useBoard.getState().select([]);
  const imgs = imagesWithTag(tagId);
  const c = gather ? clusterLayout(imgs)?.rect : null;
  // com "aproximar", enquadra também o painel de fundo e o título dele (ver FilterCluster)
  const r = c ? { x: c.x - CLUSTER_PAD, y: c.y - CLUSTER_PAD - CLUSTER_HEAD, w: c.w + CLUSTER_PAD * 2, h: c.h + CLUSTER_PAD * 2 + CLUSTER_HEAD } : unionRects(imgs.map((e) => ({ x: e.x, y: e.y, w: e.w, h: e.h })));
  if (r) fitRect(r, 90, 1.2);
}

/** Original escondido pelo "aproximar" (a cópia aparece no grupo): não entra em seleção por área nem em Ctrl+A. */
export function hiddenByFilter(el: CanvasElement): boolean {
  const f = useImageFilter.getState();
  return !!f.tagId && f.gather && el.type === "image" && !!el.data.tagIds?.includes(f.tagId);
}

export const clearImageFilter = () => useImageFilter.setState({ tagId: null });

/** Tags usadas pelas imagens do quadro aberto (com contagem). */
export function boardImageTagCounts(): { tag: ImageTag; count: number }[] {
  const counts = new Map<ID, number>();
  for (const e of Object.values(useBoard.getState().elements)) if (e.type === "image") for (const t of e.data.tagIds ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
  return imageTags()
    .filter((t) => counts.has(t.id))
    .map((tag) => ({ tag, count: counts.get(tag.id)! }));
}
