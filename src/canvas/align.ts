// Alinhar e distribuir elementos selecionados.
import { useBoard } from "../store/board";
import { CanvasElement, ID } from "../types";

export type AlignMode = "left" | "center" | "right" | "top" | "middle" | "bottom";

function targets(): CanvasElement[] {
  const st = useBoard.getState();
  return st.selection
    .map((id) => st.elements[id])
    .filter((el): el is CanvasElement => !!el && el.type !== "arrow" && !el.locked);
}

function move(moves: Map<ID, { x?: number; y?: number }>) {
  useBoard.getState().mutate((d) => {
    for (const [id, p] of moves) if (d[id]) d[id] = { ...d[id], ...p } as CanvasElement;
  });
}

export function alignSelection(mode: AlignMode) {
  const els = targets();
  if (els.length < 2) return;
  const x1 = Math.min(...els.map((e) => e.x));
  const x2 = Math.max(...els.map((e) => e.x + e.w));
  const y1 = Math.min(...els.map((e) => e.y));
  const y2 = Math.max(...els.map((e) => e.y + e.h));
  const moves = new Map<ID, { x?: number; y?: number }>();
  for (const e of els) {
    switch (mode) {
      case "left":
        moves.set(e.id, { x: x1 });
        break;
      case "right":
        moves.set(e.id, { x: x2 - e.w });
        break;
      case "center":
        moves.set(e.id, { x: (x1 + x2) / 2 - e.w / 2 });
        break;
      case "top":
        moves.set(e.id, { y: y1 });
        break;
      case "bottom":
        moves.set(e.id, { y: y2 - e.h });
        break;
      case "middle":
        moves.set(e.id, { y: (y1 + y2) / 2 - e.h / 2 });
        break;
    }
  }
  move(moves);
}

export function distributeSelection(dir: "h" | "v") {
  const els = targets();
  if (els.length < 3) return;
  const h = dir === "h";
  const pos = (e: CanvasElement) => (h ? e.x : e.y);
  const size = (e: CanvasElement) => (h ? e.w : e.h);
  const sorted = [...els].sort((a, b) => pos(a) - pos(b));
  const start = pos(sorted[0]);
  const end = Math.max(...sorted.map((e) => pos(e) + size(e)));
  const total = sorted.reduce((s, e) => s + size(e), 0);
  const gap = (end - start - total) / (sorted.length - 1);
  let cur = start;
  const moves = new Map<ID, { x?: number; y?: number }>();
  for (const e of sorted) {
    moves.set(e.id, h ? { x: cur } : { y: cur });
    cur += size(e) + gap;
  }
  move(moves);
}
