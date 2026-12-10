// Arrastar tarefas entre kanban, planner semanal, calendário e o canvas.
//
// Alvos de soltura são marcados no DOM:
//   data-drop-status="hoje|backlog|fazendo|feito"  → coluna do kanban (cartões com data-task-id)
//   data-drop-day="YYYY-MM-DD"                      → dia do planner (define plannedDay)
//   data-drop-due="YYYY-MM-DD"                      → dia do calendário (define o prazo)
// Arrastando um item que já está num dia (opts.field), o campo dele é que muda:
// prazo arrastado no planner continua prazo; tarefa planejada arrastada no calendário continua planejada.
//   data-canvas                                      → o canvas (cria um cartão de tarefa)
import { create } from "zustand";
import { makeElement, useBoard } from "../store/board";
import { useData } from "../store/data";
import { ID, TaskStatus } from "../types";
import { screenToWorld } from "./geometry";
import { viewport } from "./ops";

interface DragState {
  taskId: ID;
  x: number;
  y: number;
  w: number;
  offsetX: number;
  offsetY: number;
  /** alvo atual (para destacar) */
  over: string | null;
  /** dia do planner: cartão antes do qual vai entrar ("" = no fim) */
  before?: ID;
}

export const useTaskDrag = create<{ drag: DragState | null }>(() => ({ drag: null }));

const DRAG_THRESHOLD = 5;

/** Inicia o arrasto de uma tarefa a partir de um pointerdown (só começa após mover alguns px). */
export type DayField = "due" | "plannedDay";

export function beginTaskDrag(e: React.PointerEvent, taskId: ID, opts: { onClick?: () => void; removeElementId?: ID; field?: DayField } = {}) {
  if (e.button !== 0) return;
  e.stopPropagation();
  const startX = e.clientX;
  const startY = e.clientY;
  const card = (e.currentTarget as HTMLElement).getBoundingClientRect();
  let started = false;

  const move = (ev: PointerEvent) => {
    if (!started && Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return;
    started = true;
    useTaskDrag.setState({
      drag: {
        taskId,
        x: ev.clientX,
        y: ev.clientY,
        w: Math.min(260, card.width),
        offsetX: Math.min(startX - card.left, 240),
        offsetY: Math.min(startY - card.top, 40),
        over: targetKey(ev.clientX, ev.clientY),
        before: plannerBefore(ev.clientX, ev.clientY, opts.field),
      },
    });
  };
  const up = (ev: PointerEvent) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    const drag = useTaskDrag.getState().drag;
    useTaskDrag.setState({ drag: null });
    if (!started) {
      opts.onClick?.();
      return;
    }
    if (drag) dropTask(taskId, ev.clientX, ev.clientY, drag.offsetX, drag.offsetY, opts.removeElementId, opts.field);
  };
  const cancel = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    useTaskDrag.setState({ drag: null });
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
}

function findTarget(x: number, y: number): HTMLElement | null {
  for (const node of document.elementsFromPoint(x, y)) {
    const el = node as HTMLElement;
    if (el.closest?.(".np-drag-ghost")) continue;
    const t = el.closest?.("[data-drop-status],[data-drop-day],[data-drop-due]") as HTMLElement | null;
    if (t) return t;
    if (el.closest?.("[data-canvas]")) return el.closest("[data-canvas]") as HTMLElement;
  }
  return null;
}

function targetKey(x: number, y: number): string | null {
  const t = findTarget(x, y);
  if (!t) return null;
  return t.dataset.dropStatus
    ? "status:" + t.dataset.dropStatus + ":" + (t.closest("[data-el-id]") as HTMLElement | null)?.dataset.elId
    : t.dataset.dropDay
      ? "day:" + t.dataset.dropDay
      : t.dataset.dropDue
        ? "due:" + t.dataset.dropDue
        : "canvas";
}

/** Retorna se o ponto (tela) está sobre uma coluna de kanban e qual. */
export function kanbanColumnAt(x: number, y: number): { status: TaskStatus; beforeId: ID | null } | null {
  const t = findTarget(x, y);
  if (!t?.dataset.dropStatus) return null;
  return { status: t.dataset.dropStatus as TaskStatus, beforeId: beforeIdIn(t, x, y) };
}

const PLANNER_CARD = ".np-wk-task[data-task-id]";

/** Posição de soltura num dia do planner (só tarefas planejadas; prazos não têm ordem). */
function plannerBefore(x: number, y: number, field?: DayField): ID | undefined {
  if (field === "due") return undefined;
  const t = findTarget(x, y);
  if (!t?.dataset.dropDay) return undefined;
  return plannerSlot(t, y).before ?? "";
}

/** Cartões do dia (ordem na tela) e o primeiro cuja metade de cima está abaixo do ponteiro. */
function plannerSlot(col: HTMLElement, y: number): { ids: ID[]; before: ID | null } {
  const cards = Array.from(col.querySelectorAll<HTMLElement>(PLANNER_CARD));
  const hit = cards.find((c) => {
    const r = c.getBoundingClientRect();
    return y < r.top + r.height / 2;
  });
  return { ids: cards.map((c) => c.dataset.taskId!).filter(Boolean), before: hit?.dataset.taskId ?? null };
}

function nextAfter(ids: ID[], id: ID): ID | null {
  const i = ids.indexOf(id);
  return i >= 0 && i + 1 < ids.length ? ids[i + 1] : null;
}

/** Cartão antes do qual inserir (cartões em grade: linha por linha, da esquerda para a direita). */
function beforeIdIn(col: HTMLElement, x: number, y: number): ID | null {
  const cards = Array.from(col.querySelectorAll<HTMLElement>("[data-task-id]"));
  for (const c of cards) {
    const r = c.getBoundingClientRect();
    if (y < r.top) return c.dataset.taskId ?? null;
    if (y <= r.bottom && x < r.left + r.width / 2) return c.dataset.taskId ?? null;
  }
  return null;
}

export function dropTask(taskId: ID, x: number, y: number, offX = 0, offY = 0, removeElementId?: ID, field?: DayField) {
  const t = findTarget(x, y);
  const data = useData.getState();
  if (!t) return;
  if (t.dataset.dropStatus) {
    const before = beforeIdIn(t, x, y);
    data.moveTask(taskId, t.dataset.dropStatus as TaskStatus, before === taskId ? null : before);
    if (removeElementId) useBoard.getState().remove([removeElementId]);
    return;
  }
  const day = t.dataset.dropDay ?? t.dataset.dropDue;
  if (day) {
    const key = field ?? (t.dataset.dropDay ? "plannedDay" : "due");
    if (key === "plannedDay" && t.dataset.dropDay) {
      // planner: entra na posição em que foi solta
      const { ids, before } = plannerSlot(t, y);
      data.planTask(taskId, day, ids, before === taskId ? nextAfter(ids, taskId) : before);
      return;
    }
    // soltar num dia do calendário vira prazo de dia específico
    data.updateTask(taskId, key === "due" ? { due: day, dueKind: null } : { [key]: day });
    return;
  }
  if (t.dataset.canvas !== undefined) {
    const b = useBoard.getState();
    const rect = t.getBoundingClientRect();
    viewport.left = rect.left;
    viewport.top = rect.top;
    const p = screenToWorld(b.camera, x - rect.left, y - rect.top);
    const el = makeElement("taskCard", p.x - offX / b.camera.zoom, p.y - offY / b.camera.zoom, 240, 120, { taskId });
    b.add([el]);
    b.select([el.id]);
  }
}
