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

export const useImageFilter = create<{ tagId: ID | null }>(() => ({ tagId: null }));

/** Imagens do quadro aberto com a tag, em ordem de leitura (linhas de cima para baixo, esquerda → direita). */
export function imagesWithTag(tagId: ID): CanvasElement[] {
  return Object.values(useBoard.getState().elements)
    .filter((e) => e.type === "image" && e.data.tagIds?.includes(tagId))
    .sort((a, b) => Math.round(a.y / 200) - Math.round(b.y / 200) || a.x - b.x);
}

/** Liga o filtro da tag e enquadra as imagens dela. */
export function showTag(tagId: ID) {
  useImageFilter.setState({ tagId });
  const imgs = imagesWithTag(tagId);
  const r = unionRects(imgs.map((e) => ({ x: e.x, y: e.y, w: e.w, h: e.h })));
  if (r) fitRect(r, 100, 1.2);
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
