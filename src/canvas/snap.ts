// Guias inteligentes (encaixe em bordas, centros e espaçamentos iguais).
import { CanvasElement, ID } from "../types";
import { Rect } from "./geometry";

export interface Guide {
  /** linha vertical (x fixo) ou horizontal (y fixo), em coordenadas do mundo */
  axis: "x" | "y";
  pos: number;
  from: number;
  to: number;
  /** marca de espaçamento igual (desenha os "gaps") */
  gap?: boolean;
}

export interface SnapResult {
  dx: number; // correção a somar ao deslocamento
  dy: number;
  guides: Guide[];
}

const EPS = 0.5;

interface Axis {
  /** posição inicial, tamanho, início/fim na outra direção */
  p: (r: Rect) => number;
  s: (r: Rect) => number;
  q: (r: Rect) => number;
  t: (r: Rect) => number;
}
const AX: Axis = { p: (r) => r.x, s: (r) => r.w, q: (r) => r.y, t: (r) => r.h };
const AY: Axis = { p: (r) => r.y, s: (r) => r.h, q: (r) => r.x, t: (r) => r.w };

interface AxisSnap {
  delta: number;
  gap: { a: Rect; b: Rect } | null; // vizinhos do espaçamento igual
}

function snapAxis(m: Rect, others: Rect[], ax: Axis, thr: number): AxisSnap | null {
  const mp = ax.p(m);
  const ms = ax.s(m);
  const mLines = [mp, mp + ms / 2, mp + ms];
  let best: number | null = null;
  for (const o of others) {
    const op = ax.p(o);
    const os = ax.s(o);
    const oLines = [op, op + os / 2, op + os];
    for (const ml of mLines) {
      for (const ol of oLines) {
        const d = ol - ml;
        if (Math.abs(d) <= thr && (best === null || Math.abs(d) < Math.abs(best))) best = d;
      }
    }
  }

  // espaçamento igual: vizinho antes e depois, sobrepostos na outra direção
  let before: Rect | null = null;
  let after: Rect | null = null;
  const mq = ax.q(m);
  const mt = ax.t(m);
  for (const o of others) {
    const oq = ax.q(o);
    if (oq >= mq + mt || oq + ax.t(o) <= mq) continue; // sem sobreposição na outra direção
    const op = ax.p(o);
    const os = ax.s(o);
    if (op + os <= mp + EPS) {
      if (!before || op + os > ax.p(before) + ax.s(before)) before = o;
    } else if (op >= mp + ms - EPS) {
      if (!after || op < ax.p(after)) after = o;
    }
  }
  let spacing: AxisSnap | null = null;
  if (before && after) {
    const free = ax.p(after) - (ax.p(before) + ax.s(before)) - ms;
    if (free >= 0) {
      const target = ax.p(before) + ax.s(before) + free / 2;
      const d = target - mp;
      if (Math.abs(d) <= thr) spacing = { delta: d, gap: { a: before, b: after } };
    }
  }

  if (spacing && (best === null || Math.abs(spacing.delta) <= Math.abs(best) + 0.001)) return spacing;
  return best === null ? null : { delta: best, gap: null };
}

/** Guias de alinhamento (bordas/centros coincidentes) para o eixo, após a correção. */
function alignGuides(m: Rect, others: Rect[], ax: Axis, axis: "x" | "y"): Guide[] {
  const mp = ax.p(m);
  const ms = ax.s(m);
  const mLines = [mp, mp + ms / 2, mp + ms];
  const map = new Map<number, Guide>();
  for (const o of others) {
    const op = ax.p(o);
    const os = ax.s(o);
    for (const ol of [op, op + os / 2, op + os]) {
      if (!mLines.some((ml) => Math.abs(ml - ol) < EPS)) continue;
      const from = Math.min(ax.q(m), ax.q(o));
      const to = Math.max(ax.q(m) + ax.t(m), ax.q(o) + ax.t(o));
      const key = Math.round(ol * 2);
      const g = map.get(key);
      if (g) {
        g.from = Math.min(g.from, from);
        g.to = Math.max(g.to, to);
      } else map.set(key, { axis, pos: ol, from, to });
    }
  }
  return [...map.values()];
}

function gapGuides(m: Rect, a: Rect, b: Rect, ax: Axis, axis: "x" | "y"): Guide[] {
  // marcadores ao longo do eixo `ax`, posicionados no meio da sobreposição na outra direção
  const lo = Math.max(ax.q(m), ax.q(a), ax.q(b));
  const hi = Math.min(ax.q(m) + ax.t(m), ax.q(a) + ax.t(a), ax.q(b) + ax.t(b));
  const mid = lo < hi ? (lo + hi) / 2 : ax.q(m) + ax.t(m) / 2;
  const perp = axis === "x" ? "y" : "x";
  return [
    { axis: perp, pos: mid, from: ax.p(a) + ax.s(a), to: ax.p(m), gap: true },
    { axis: perp, pos: mid, from: ax.p(m) + ax.s(m), to: ax.p(b), gap: true },
  ];
}

/**
 * Dado o retângulo em movimento (já deslocado), devolve a correção para encaixar.
 * `threshold` em pixels de tela; converta com `zoom`.
 */
export function snapMove(
  moving: Rect,
  exclude: Set<ID>,
  els: Record<ID, CanvasElement>,
  view: Rect,
  zoom: number,
  threshold = 6,
): SnapResult {
  const thr = threshold / Math.max(zoom, 0.001);
  const mx = view.w * 0.25;
  const my = view.h * 0.25;
  const vx1 = view.x - mx;
  const vy1 = view.y - my;
  const vx2 = view.x + view.w + mx;
  const vy2 = view.y + view.h + my;

  const others: Rect[] = [];
  for (const id in els) {
    const el = els[id];
    if (el.type === "arrow" || exclude.has(id)) continue;
    if (el.x > vx2 || el.x + el.w < vx1 || el.y > vy2 || el.y + el.h < vy1) continue;
    others.push(el);
  }
  if (others.length === 0) return { dx: 0, dy: 0, guides: [] };

  const sx = snapAxis(moving, others, AX, thr);
  const sy = snapAxis(moving, others, AY, thr);
  const dx = sx?.delta ?? 0;
  const dy = sy?.delta ?? 0;
  const m: Rect = { x: moving.x + dx, y: moving.y + dy, w: moving.w, h: moving.h };

  const guides: Guide[] = [];
  if (sx) {
    guides.push(...alignGuides(m, others, AX, "x"));
    if (sx.gap) guides.push(...gapGuides(m, sx.gap.a, sx.gap.b, AX, "x"));
  }
  if (sy) {
    guides.push(...alignGuides(m, others, AY, "y"));
    if (sy.gap) guides.push(...gapGuides(m, sy.gap.a, sy.gap.b, AY, "y"));
  }
  return { dx, dy, guides };
}
