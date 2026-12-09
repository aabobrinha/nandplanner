import { taskRectWorld } from "./taskRects";
import { Camera, CanvasElement, Endpoint, ID } from "../types";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Pt {
  x: number;
  y: number;
}

export const screenToWorld = (cam: Camera, sx: number, sy: number): Pt => ({
  x: (sx - cam.x) / cam.zoom,
  y: (sy - cam.y) / cam.zoom,
});

export const worldToScreen = (cam: Camera, wx: number, wy: number): Pt => ({
  x: wx * cam.zoom + cam.x,
  y: wy * cam.zoom + cam.y,
});

export const intersects = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

export const contains = (outer: Rect, inner: Rect) =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;

export const pointInRect = (p: Pt, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

export function normRect(a: Pt, b: Pt): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

export function unionRects(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const r of rects) {
    x1 = Math.min(x1, r.x);
    y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.w);
    y2 = Math.max(y2, r.y + r.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export const center = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** Retângulo visível do mundo, dado o tamanho do viewport em pixels. */
export function viewportWorld(cam: Camera, vw: number, vh: number): Rect {
  const a = screenToWorld(cam, 0, 0);
  return { x: a.x, y: a.y, w: vw / cam.zoom, h: vh / cam.zoom };
}

// ---------------- setas ----------------

/** Ponto na borda de `r` na direção de `toward` (a partir do centro). */
export function borderPoint(r: Rect, toward: Pt, ellipse = false, gap = 0): Pt {
  const c = center(r);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (dx === 0 && dy === 0) return c;
  const hw = r.w / 2 + gap;
  const hh = r.h / 2 + gap;
  let t: number;
  if (ellipse) {
    t = 1 / Math.sqrt((dx * dx) / (hw * hw) + (dy * dy) / (hh * hh));
  } else {
    const tx = dx !== 0 ? hw / Math.abs(dx) : Infinity;
    const ty = dy !== 0 ? hh / Math.abs(dy) : Infinity;
    t = Math.min(tx, ty);
  }
  return { x: c.x + dx * t, y: c.y + dy * t };
}

/** Lado da borda (para curvas e cotovelos sairem perpendiculares). */
export function sideOf(r: Rect, p: Pt): "left" | "right" | "top" | "bottom" {
  const c = center(r);
  const dx = (p.x - c.x) / (r.w || 1);
  const dy = (p.y - c.y) / (r.h || 1);
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "right" : "left";
  return dy > 0 ? "bottom" : "top";
}

export interface ResolvedEnd {
  p: Pt;
  side: "left" | "right" | "top" | "bottom" | null;
}

const sideVec = (s: ResolvedEnd["side"]): Pt =>
  s === "left" ? { x: -1, y: 0 } : s === "right" ? { x: 1, y: 0 } : s === "top" ? { x: 0, y: -1 } : s === "bottom" ? { x: 0, y: 1 } : { x: 0, y: 0 };

/** Caixa onde a ponta presa se apoia: o elemento ou, se tiver taskId, o cartão dentro dele. */
export function endpointBox(ep: Endpoint, els: Record<ID, CanvasElement>): Rect | null {
  if (ep.kind === "free") return null;
  const el = els[ep.elementId];
  if (!el) return null;
  if (ep.taskId) return taskRectWorld(el, ep.taskId) ?? el;
  return el;
}

function endpointRough(ep: Endpoint, els: Record<ID, CanvasElement>): Pt {
  if (ep.kind === "free") return { x: ep.x, y: ep.y };
  const el = endpointBox(ep, els);
  if (!el) return { x: 0, y: 0 };
  if (ep.ax !== undefined && ep.ay !== undefined) return { x: el.x + ep.ax * el.w, y: el.y + ep.ay * el.h };
  return center(el);
}

export function resolveEndpoint(ep: Endpoint, other: Endpoint, els: Record<ID, CanvasElement>, via?: Pt): ResolvedEnd {
  if (ep.kind === "free") return { p: { x: ep.x, y: ep.y }, side: null };
  const real = els[ep.elementId];
  const el = endpointBox(ep, els);
  if (!el || !real) return { p: { x: 0, y: 0 }, side: null };
  if (ep.ax !== undefined && ep.ay !== undefined) {
    const p = { x: el.x + ep.ax * el.w, y: el.y + ep.ay * el.h };
    const side = sideOf(el, p);
    // âncora na borda: afasta 4px para fora (igual às pontas automáticas)
    const onBorder = ep.ax === 0 || ep.ax === 1 || ep.ay === 0 || ep.ay === 1;
    if (onBorder) {
      const v = sideVec(side);
      return { p: { x: p.x + v.x * 4, y: p.y + v.y * 4 }, side };
    }
    return { p, side };
  }
  const toward = via ?? endpointRough(other, els);
  const ellipse = !ep.taskId && real.type === "shape" && real.data.shape === "ellipse";
  const p = borderPoint(el, toward, ellipse, 4);
  return { p, side: sideOf(el, p) };
}


export interface ArrowGeom {
  d: string; // caminho SVG
  points: Pt[]; // pontos principais (para hit-test e bbox)
  start: Pt;
  end: Pt;
  startAngle: number; // direção da ponta (radianos), apontando para fora da linha
  endAngle: number;
  mid: Pt; // posição do texto
}

export function arrowGeometry(el: Extract<CanvasElement, { type: "arrow" }>, els: Record<ID, CanvasElement>): ArrowGeom {
  const { data } = el;
  const bends = data.bends ?? [];
  const s = resolveEndpoint(data.start, data.end, els, bends[0]);
  const e = resolveEndpoint(data.end, data.start, els, bends[bends.length - 1]);
  const S = s.p;
  const E = e.p;
  let pts: Pt[];
  let d: string;
  let tanS: Pt | null = null;
  let tanE: Pt | null = null;

  if (data.route === "elbow") {
    pts = elbowPoints(S, s.side, E, e.side, bends);
    d = "M " + pts.map((p) => `${p.x} ${p.y}`).join(" L ");
  } else if (data.route === "curve") {
    if (bends.length) {
      pts = [S, ...bends, E];
      d = catmullRom(pts);
    } else {
      const len = Math.max(40, Math.hypot(E.x - S.x, E.y - S.y) * 0.4);
      const v1 = sideVec(s.side);
      const v2 = sideVec(e.side);
      const c1 = s.side ? { x: S.x + v1.x * len, y: S.y + v1.y * len } : lerp(S, E, 0.33);
      const c2 = e.side ? { x: E.x + v2.x * len, y: E.y + v2.y * len } : lerp(S, E, 0.66);
      pts = [S, cubicAt(S, c1, c2, E, 0.25), cubicAt(S, c1, c2, E, 0.5), cubicAt(S, c1, c2, E, 0.75), E];
      d = `M ${S.x} ${S.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${E.x} ${E.y}`;
      if (Math.hypot(c1.x - S.x, c1.y - S.y) > 0.01) tanS = c1;
      if (Math.hypot(c2.x - E.x, c2.y - E.y) > 0.01) tanE = c2;
    }
  } else {
    pts = [S, ...bends, E];
    d = "M " + pts.map((p) => `${p.x} ${p.y}`).join(" L ");
  }

  // direção das pontas = tangente da linha na ponta
  let a = pts[1] ?? E;
  let b = pts[pts.length - 2] ?? S;
  if (tanS) a = tanS;
  if (tanE) b = tanE;
  return {
    d,
    points: pts,
    start: S,
    end: E,
    startAngle: Math.atan2(S.y - a.y, S.x - a.x),
    endAngle: Math.atan2(E.y - b.y, E.x - b.x),
    mid: polylineMid(pts),
  };
}

function elbowPoints(S: Pt, ss: ResolvedEnd["side"], E: Pt, es: ResolvedEnd["side"], bends: Pt[]): Pt[] {
  if (bends.length) {
    // passa pelos pontos de quebra com segmentos ortogonais
    const out: Pt[] = [S];
    let cur = S;
    for (const p of [...bends, E]) {
      out.push({ x: p.x, y: cur.y });
      out.push(p);
      cur = p;
    }
    return dedupe(out);
  }
  const horiz = ss === "left" || ss === "right" || (!ss && Math.abs(E.x - S.x) > Math.abs(E.y - S.y));
  const pad = 24;
  const v1 = sideVec(ss);
  const v2 = sideVec(es);
  const S2 = ss ? { x: S.x + v1.x * pad, y: S.y + v1.y * pad } : S;
  const E2 = es ? { x: E.x + v2.x * pad, y: E.y + v2.y * pad } : E;
  let mids: Pt[];
  if (horiz) {
    const mx = (S2.x + E2.x) / 2;
    mids = [{ x: mx, y: S2.y }, { x: mx, y: E2.y }];
  } else {
    const my = (S2.y + E2.y) / 2;
    mids = [{ x: S2.x, y: my }, { x: E2.x, y: my }];
  }
  return dedupe([S, S2, ...mids, E2, E]);
}

function dedupe(pts: Pt[]): Pt[] {
  return pts.filter((p, i) => i === 0 || Math.abs(p.x - pts[i - 1].x) > 0.01 || Math.abs(p.y - pts[i - 1].y) > 0.01);
}

const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

function cubicAt(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}

function catmullRom(pts: Pt[]): string {
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += ` C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`;
  }
  return d;
}

function polylineMid(pts: Pt[]): Pt {
  let total = 0;
  const lens: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    lens.push(l);
    total += l;
  }
  let half = total / 2;
  for (let i = 0; i < lens.length; i++) {
    if (half <= lens[i]) return lerp(pts[i], pts[i + 1], lens[i] ? half / lens[i] : 0);
    half -= lens[i];
  }
  return pts[0];
}

export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function distToPolyline(p: Pt, pts: Pt[]): number {
  let m = Infinity;
  for (let i = 1; i < pts.length; i++) m = Math.min(m, distToSegment(p, pts[i - 1], pts[i]));
  return m;
}

/** Limites de um elemento (setas calculam a partir das pontas). */
export function elementBounds(el: CanvasElement, els: Record<ID, CanvasElement>): Rect {
  if (el.type === "arrow") {
    const g = arrowGeometry(el, els);
    return unionRects(g.points.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 })))!;
  }
  return { x: el.x, y: el.y, w: el.w, h: el.h };
}
