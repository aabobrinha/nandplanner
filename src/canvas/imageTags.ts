// Tags de imagem (categorias de projeto/ideia, separadas das tags de tarefa) e "juntar por tag".
import { useData } from "../store/data";
import { makeElement, useBoard } from "../store/board";
import { uid } from "../lib/ids";
import { fitRect } from "./ops";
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

const ROW_H = 260;
const GAP = 24;
const PAD = 48;
const MAX_ROW_W = 1800;

/**
 * Junta as imagens do quadro com a tag numa grade dentro de um frame com o nome da tag.
 * Se o frame já existe, reorganiza dentro dele; senão cria à direita de tudo. Um passo de desfazer.
 */
export function gatherByTag(tagId: ID) {
  const tag = imageTags().find((t) => t.id === tagId);
  const b = useBoard.getState();
  if (!tag || !b.boardId) return;
  const imgs = Object.values(b.elements)
    .filter((e) => e.type === "image" && e.data.tagIds?.includes(tagId))
    .sort((a, b2) => a.y - b2.y || a.x - b2.x);
  if (!imgs.length) return;

  // layout em linhas de altura fixa (mantém a proporção de cada imagem)
  const placed: { id: ID; x: number; y: number; w: number; h: number }[] = [];
  let x = 0;
  let y = 0;
  let rowW = 0;
  for (const e of imgs) {
    const w = Math.max(40, (e.w / Math.max(1, e.h)) * ROW_H);
    if (x > 0 && x + w > MAX_ROW_W) {
      x = 0;
      y += ROW_H + GAP;
    }
    placed.push({ id: e.id, x, y, w, h: ROW_H });
    x += w + GAP;
    rowW = Math.max(rowW, x - GAP);
  }
  const gridW = rowW;
  const gridH = y + ROW_H;

  const frame = Object.values(b.elements).find((e) => e.type === "frame" && e.data.title.trim().toLowerCase() === tag.name.toLowerCase());
  let fx: number;
  let fy: number;
  if (frame) {
    fx = frame.x;
    fy = frame.y;
  } else {
    // à direita de tudo que não são essas imagens
    const others = Object.values(b.elements).filter((e) => !imgs.includes(e));
    fx = others.length ? Math.max(...others.map((e) => e.x + e.w)) + 200 : 0;
    fy = others.length ? Math.min(...others.map((e) => e.y)) : 0;
  }
  const fw = gridW + PAD * 2;
  const fh = gridH + PAD * 2 + 30;

  b.begin();
  let frameId = frame?.id;
  if (frame) b.update(frame.id, { w: Math.max(frame.w, fw), h: Math.max(frame.h, fh) });
  else {
    const f = makeElement("frame", fx, fy, fw, fh, { title: tag.name, color: "rgba(255,255,255,0.6)" });
    b.add([f]);
    frameId = f.id;
  }
  b.mutate((d) => {
    for (const p of placed) {
      const e = d[p.id];
      if (e) d[p.id] = { ...e, x: fx + PAD + p.x, y: fy + PAD + 30 + p.y, w: p.w, h: p.h, groupId: null };
    }
  });
  if (frameId) b.sendToBack([frameId]);
  b.commit();
  b.select(imgs.map((e) => e.id));
  fitRect({ x: fx, y: fy, w: Math.max(fw, frame?.w ?? 0), h: Math.max(fh, frame?.h ?? 0) });
}

/** Tags usadas pelas imagens do quadro aberto (com contagem). */
export function boardImageTagCounts(): { tag: ImageTag; count: number }[] {
  const counts = new Map<ID, number>();
  for (const e of Object.values(useBoard.getState().elements)) if (e.type === "image") for (const t of e.data.tagIds ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
  return imageTags()
    .filter((t) => counts.has(t.id))
    .map((tag) => ({ tag, count: counts.get(tag.id)! }));
}
