// Descrição da tarefa ao lado do cartão do kanban (ao passar o mouse), só quando a tarefa tem descrição.
import "./TaskNoteHover.css";
import { useEffect } from "react";
import { create } from "zustand";
import { useData } from "../store/data";
import { useBoard } from "../store/board";

type Hover = { taskId: string; rect: { left: number; right: number; top: number; bottom: number } } | null;
export const useTaskHover = create<{ hover: Hover }>(() => ({ hover: null }));

let timer: number | undefined;
/** Props para o cartão: mostra a descrição depois de um instante parado em cima. */
export function taskHoverHandlers(taskId: string) {
  return {
    onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
      if (e.buttons) return;
      const el = e.currentTarget;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!el.isConnected) return;
        const r = el.getBoundingClientRect();
        useTaskHover.setState({ hover: { taskId, rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom } } });
      }, 350);
    },
    onPointerLeave: () => hideTaskHover(),
  };
}
export function hideTaskHover() {
  window.clearTimeout(timer);
  if (useTaskHover.getState().hover) useTaskHover.setState({ hover: null });
}

export function TaskNoteHover() {
  const hover = useTaskHover((s) => s.hover);
  const task = useData((s) => (hover ? s.tasks[hover.taskId] : undefined));
  useEffect(() => {
    // some ao mexer a câmera, clicar ou arrastar
    const unsub = useBoard.subscribe((s, p) => s.camera !== p.camera && hideTaskHover());
    const down = () => hideTaskHover();
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("wheel", down, true);
    return () => {
      unsub();
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("wheel", down, true);
    };
  }, []);
  const notes = task?.notes?.trim();
  if (!hover || !notes) return null;
  const W = 300;
  const r = hover.rect;
  const right = r.right + 10 + W <= window.innerWidth - 8;
  const left = right ? r.right + 10 : Math.max(8, r.left - 10 - W);
  const top = Math.max(8, Math.min(r.top, window.innerHeight - 220));
  return (
    <div className={`np-task-hover${right ? "" : " is-left"}`} style={{ left, top, width: W }} role="tooltip">
      <div className="np-task-hover-title">{task!.title}</div>
      <div className="np-task-hover-notes">{notes}</div>
    </div>
  );
}
