// Cartão de tarefa solto no canvas (sempre mostra os dados atuais da tarefa).
import { memo } from "react";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { ElementOf, TASK_STATUSES } from "../types";
import { TaskCardView } from "./TaskCardView";
import type { ElementProps } from "../canvas/ElementView";

export const TaskCard = memo(function TaskCard({ el }: ElementProps<ElementOf<"taskCard">>) {
  const task = useData((s) => s.tasks[el.data.taskId]);
  if (!task) return <div className="np-task np-task-missing">Tarefa excluída</div>;
  const done = task.status === "feito";
  return (
    <div className="np-taskcard">
      <TaskCardView task={task} size="lg" />
      <div className="np-taskcard-bar">
        <label className="np-check" data-interactive onPointerDown={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={done}
            onChange={() => useData.getState().moveTask(task.id, done ? "hoje" : "feito")}
          />
          {TASK_STATUSES.find((s) => s.id === task.status)?.label}
        </label>
        <button data-interactive onPointerDown={(e) => e.stopPropagation()} onClick={() => useUi.getState().openTask(task.id)}>
          Abrir
        </button>
      </div>
    </div>
  );
});
