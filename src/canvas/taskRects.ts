// Posição dos cartões de tarefa dentro dos widgets (kanban), para setas poderem
// prender num cartão específico. Guardado relativo à origem do widget, em unidades
// do mundo: mover o widget não exige medir de novo; rolar/reordenar sim.
import { create } from "zustand";
import type { ID } from "../types";
import type { Rect } from "./geometry";

interface TaskRects {
  rects: Record<ID, Record<ID, Rect>>; // elementId -> taskId -> retângulo relativo
  version: number;
}

export const useTaskRects = create<TaskRects>(() => ({ rects: {}, version: 0 }));

/** Retângulo do cartão no mundo (ou null se o widget não mediu esse cartão). */
export function taskRectWorld(el: { id: ID; x: number; y: number }, taskId: ID): Rect | null {
  const r = useTaskRects.getState().rects[el.id]?.[taskId];
  return r ? { x: el.x + r.x, y: el.y + r.y, w: r.w, h: r.h } : null;
}

export function taskRectsOf(elId: ID): Record<ID, Rect> | undefined {
  return useTaskRects.getState().rects[elId];
}

/** Mede os cartões ([data-task-id]) dentro de `root`, que tem `elW` de largura no mundo. */
export function measureTaskRects(elId: ID, root: HTMLElement, elW: number) {
  const base = root.getBoundingClientRect();
  if (!base.width) return;
  const scale = base.width / (elW || 1);
  const next: Record<ID, Rect> = {};
  root.querySelectorAll<HTMLElement>("[data-task-id]").forEach((card) => {
    const id = card.dataset.taskId!;
    const r = card.getBoundingClientRect();
    let top = r.top,
      bottom = r.bottom;
    // cartão rolado para fora da lista: a seta fica na borda visível da lista
    const clip = card.closest("[data-scroll]")?.getBoundingClientRect();
    if (clip) {
      top = Math.min(Math.max(top, clip.top), clip.bottom - 2);
      bottom = Math.max(Math.min(bottom, clip.bottom), top + 2);
    }
    const q = (v: number) => Math.round(v * 10) / 10;
    next[id] = { x: q((r.left - base.left) / scale), y: q((top - base.top) / scale), w: q(r.width / scale), h: q((bottom - top) / scale) };
  });
  const st = useTaskRects.getState();
  const prev = st.rects[elId];
  if (prev && sameRects(prev, next)) return;
  useTaskRects.setState({ rects: { ...st.rects, [elId]: next }, version: st.version + 1 });
}

function sameRects(a: Record<ID, Rect>, b: Record<ID, Rect>) {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => {
    const x = a[k],
      y = b[k];
    return y && x.x === y.x && x.y === y.y && x.w === y.w && x.h === y.h;
  });
}
