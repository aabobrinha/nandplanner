// Borracha parcial: remove só os pontos do traço tocados pela borracha,
// dividindo o traço em pedaços quando apaga no meio.
import { makeElement } from "../store/board";
import { CanvasElement, ID } from "../types";
import { distToSegment, intersects, Pt } from "./geometry";
import { eraseOnImage } from "./imageEdit";

type Ink = Extract<CanvasElement, { type: "ink" }>;

/** Reconstrói um traço a partir de pontos absolutos (recalcula x/y/w/h). */
export function inkFromAbsolute(base: Ink, abs: number[][], keepId: boolean): Ink {
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const [x, y] of abs) {
    x1 = Math.min(x1, x);
    y1 = Math.min(y1, y);
    x2 = Math.max(x2, x);
    y2 = Math.max(y2, y);
  }
  const pad = base.data.size;
  const ox = x1 - pad;
  const oy = y1 - pad;
  const pts = abs.map(([x, y, p]) => [x - ox, y - oy, p ?? 0.5]);
  const data = { ...base.data, points: pts };
  if (keepId) return { ...base, x: ox, y: oy, w: x2 - x1 + pad * 2, h: y2 - y1 + pad * 2, data };
  const el = makeElement("ink", ox, oy, x2 - x1 + pad * 2, y2 - y1 + pad * 2, data) as Ink;
  return { ...el, z: base.z, groupId: base.groupId ?? null };
}

/**
 * Apaga ao longo do segmento a→b (mundo) com raio r.
 * Retorna as mudanças a aplicar: ids removidos e elementos novos/alterados.
 */
export function eraseSegment(els: Record<ID, CanvasElement>, a: Pt, b: Pt, r: number) {
  const box = { x: Math.min(a.x, b.x) - r, y: Math.min(a.y, b.y) - r, w: Math.abs(a.x - b.x) + 2 * r, h: Math.abs(a.y - b.y) + 2 * r };
  const removed: ID[] = [];
  const upserts: CanvasElement[] = [];
  for (const el of Object.values(els)) {
    if (el.type !== "ink" || el.locked || !intersects(box, el)) continue;
    const abs = el.data.points.map(([x, y, p]) => [x + el.x, y + el.y, p]);
    const rr = r + el.data.size / 2;
    // interpola pontos para segmentos longos não "pularem" a borracha
    const dense: number[][] = [];
    for (let i = 0; i < abs.length; i++) {
      if (i > 0) {
        const [px, py, pp] = abs[i - 1];
        const [cx, cy] = abs[i];
        const d = Math.hypot(cx - px, cy - py);
        const steps = Math.floor(d / Math.max(2, rr / 2));
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          dense.push([px + (cx - px) * t, py + (cy - py) * t, pp]);
        }
      }
      dense.push(abs[i]);
    }
    const pieces: number[][][] = [];
    let cur: number[][] = [];
    let hit = false;
    for (const pt of dense) {
      if (distToSegment({ x: pt[0], y: pt[1] }, a, b) <= rr) {
        hit = true;
        if (cur.length) pieces.push(cur);
        cur = [];
      } else cur.push(pt);
    }
    if (cur.length) pieces.push(cur);
    if (!hit) continue;
    removed.push(el.id);
    const kept = pieces.filter((p) => p.length >= 2);
    kept.forEach((p, i) => upserts.push(inkFromAbsolute(el, p, i === 0)));
    if (kept.length && kept[0]) removed.pop(); // o primeiro pedaço reaproveita o id
  }
  // sem traço de caneta no caminho: apaga a imagem do topo sob o cursor
  // (itens vazados — texto, forma, frame, seta — não protegem a imagem embaixo; post-it, cartão e widget sim)
  if (!removed.length && !upserts.length) {
    const seeThrough = ["frame", "arrow", "ink", "text", "shape"];
    const top = Object.values(els)
      .filter((el) => !seeThrough.includes(el.type) && b.x >= el.x && b.x <= el.x + el.w && b.y >= el.y && b.y <= el.y + el.h)
      .sort((p, q) => q.z - p.z)[0];
    if (top?.type === "image" && !top.locked) upserts.push(eraseOnImage(top, a, b, r));
  }
  return { removed, upserts };
}
