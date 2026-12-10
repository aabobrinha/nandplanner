import { useTaskDrag } from "../canvas/dnd";
import { useData } from "../store/data";
import { TaskCardView } from "../widgets/TaskCardView";

/** Cartão que segue o ponteiro enquanto uma tarefa é arrastada. */
export function DragGhost() {
  const drag = useTaskDrag((s) => s.drag);
  const task = useData((s) => (drag ? s.tasks[drag.taskId] : undefined));
  if (drag?.eventId)
    return (
      <div className="np-drag-ghost" style={{ left: drag.x - drag.offsetX, top: drag.y - drag.offsetY, width: drag.w }}>
        <div className="np-wk-event">
          <span className="np-wk-event-title">{drag.label}</span>
        </div>
      </div>
    );
  if (!drag || !task) return null;
  return (
    <div className="np-drag-ghost" style={{ left: drag.x - drag.offsetX, top: drag.y - drag.offsetY, width: drag.w }}>
      <TaskCardView task={task} size="sm" />
    </div>
  );
}

export function Toast() {
  return null;
}
