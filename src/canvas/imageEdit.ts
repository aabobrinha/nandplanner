// Edição de imagens sem tocar no arquivo: recorte, remoção de fundo branco e borracha
// ficam guardados no elemento e são aplicados na hora de desenhar.
import { create } from "zustand";
import { readAsset, extOf } from "../lib/db";
import { useBoard } from "../store/board";
import { ElementOf, ID } from "../types";
import { Pt } from "./geometry";

type Img = ElementOf<"image">;
const FULL = { x: 0, y: 0, w: 1, h: 1 };

/** Imagem em modo de recorte (as alças do canto cortam em vez de redimensionar). */
export const useImageCrop = create<{ id: ID | null }>(() => ({ id: null }));
export const setCropping = (id: ID | null) => useImageCrop.setState({ id });
// sai do recorte quando a imagem deixa de ser a única selecionada
useBoard.subscribe((s) => {
  const id = useImageCrop.getState().id;
  if (id && !(s.selection.length === 1 && s.selection[0] === id)) setCropping(null);
});

export const isEdited = (el: Img) => !!el.data.crop || el.data.bgCut != null || !!el.data.erase?.length;

/** Retângulo (mundo) da imagem inteira, sem o recorte. */
export function fullRect(el: Img) {
  const c = el.data.crop ?? FULL;
  const w = el.w / c.w;
  const h = el.h / c.h;
  return { x: el.x - c.x * w, y: el.y - c.y * h, w, h };
}

/** Recorta para a caixa x1..x2 × y1..y2 (mundo), limitada à imagem inteira. */
export function cropTo(el: Img, x1: number, y1: number, x2: number, y2: number): Img {
  const f = fullRect(el);
  x1 = Math.max(x1, f.x);
  y1 = Math.max(y1, f.y);
  x2 = Math.min(x2, f.x + f.w);
  y2 = Math.min(y2, f.y + f.h);
  if (x2 - x1 < 8 || y2 - y1 < 8) return el;
  const crop = { x: (x1 - f.x) / f.w, y: (y1 - f.y) / f.h, w: (x2 - x1) / f.w, h: (y2 - y1) / f.h };
  return { ...el, x: x1, y: y1, w: x2 - x1, h: y2 - y1, data: { ...el.data, crop } };
}

/** Volta ao original: tira recorte, remoção de fundo e borracha. */
export function restoreImage(el: Img): Img {
  const f = fullRect(el);
  const { crop: _c, bgCut: _b, erase: _e, ...data } = el.data;
  return { ...el, ...f, data };
}

const r4 = (n: number) => Math.round(n * 10000) / 10000;

/** Borracha: guarda o traço a→b (raio r, mundo) em frações da imagem inteira. */
export function eraseOnImage(el: Img, a: Pt, b: Pt, r: number): Img {
  const f = fullRect(el);
  const seg = [(a.x - f.x) / f.w, (a.y - f.y) / f.h, (b.x - f.x) / f.w, (b.y - f.y) / f.h, r / f.w].map(r4);
  return { ...el, data: { ...el.data, erase: [...(el.data.erase ?? []), seg] } };
}

// ---------------- pixels ----------------

const MAX_SIDE = 2048; // ponytail: teto de resolução do desenho editado; suba se imagens grandes ficarem borradas no zoom
const MIME: Record<string, string> = { svg: "image/svg+xml", jpg: "image/jpeg", jpeg: "image/jpeg" };

const raw = new Map<string, Promise<HTMLCanvasElement | null>>();
function decode(file: string) {
  let p = raw.get(file);
  if (!p) {
    if (raw.size > 20) raw.clear();
    p = (async () => {
      const ext = extOf(file);
      const url = URL.createObjectURL(new Blob([await readAsset(file)], { type: MIME[ext] ?? "image/" + ext }));
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        const w = img.naturalWidth || 400;
        const h = img.naturalHeight || 300;
        const s = Math.min(1, MAX_SIDE / Math.max(w, h));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(w * s));
        c.height = Math.max(1, Math.round(h * s));
        c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
        return c;
      } finally {
        URL.revokeObjectURL(url);
      }
    })().catch((e) => {
      console.error("[imagem] não foi possível ler", file, e);
      raw.delete(file);
      return null;
    });
    raw.set(file, p);
  }
  return p;
}

/**
 * Apaga as partes brancas. força 0 = só o branco puro; cada ponto a mais aceita
 * cores 1,5 tom mais longe do branco. Uma faixa de transição suaviza a borda.
 */
export function removeWhite(px: Uint8ClampedArray, force: number) {
  const tol = force * 1.5;
  const feather = 12;
  for (let i = 0; i < px.length; i += 4) {
    const dist = 255 - Math.min(px[i], px[i + 1], px[i + 2]);
    if (dist <= tol) px[i + 3] = 0;
    else if (dist < tol + feather) px[i + 3] = Math.min(px[i + 3], ((dist - tol) / feather) * 255);
  }
}

// só o último resultado por arquivo (o slider gera um valor novo a cada passo)
const cut = new Map<string, { force: number; p: Promise<HTMLCanvasElement | null> }>();
/** Imagem decodificada, já sem o fundo se `force` vier definido. */
export function imageBase(file: string, force: number | undefined): Promise<HTMLCanvasElement | null> {
  if (force == null) return decode(file);
  const hit = cut.get(file);
  if (hit && hit.force === force) return hit.p;
  const p = decode(file).then((src) => {
    if (!src) return null;
    const c = document.createElement("canvas");
    c.width = src.width;
    c.height = src.height;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(src, 0, 0);
    const data = ctx.getImageData(0, 0, c.width, c.height);
    removeWhite(data.data, force);
    ctx.putImageData(data, 0, 0);
    return c;
  });
  cut.set(file, { force, p });
  return p;
}

/** Desenha a imagem editada (fundo removido + borracha) num canvas visível. */
export function paintImage(c: HTMLCanvasElement, base: HTMLCanvasElement, erase: number[][] | undefined) {
  if (c.width !== base.width) c.width = base.width;
  if (c.height !== base.height) c.height = base.height;
  const ctx = c.getContext("2d")!;
  ctx.globalCompositeOperation = "copy";
  ctx.drawImage(base, 0, 0);
  if (!erase?.length) return;
  ctx.globalCompositeOperation = "destination-out";
  ctx.lineCap = "round";
  for (const [x1, y1, x2, y2, r] of erase) {
    ctx.lineWidth = Math.max(1, 2 * r * c.width);
    ctx.beginPath();
    ctx.moveTo(x1 * c.width, y1 * c.height);
    ctx.lineTo(x2 * c.width + 0.01, y2 * c.height); // +0,01: um clique sem arrastar também marca
    ctx.stroke();
  }
}
