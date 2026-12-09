// Visual de uma tarefa (usado no kanban, no cartão do canvas e no planner).
import { memo, useRef } from "react";
import { useShrinkToFit } from "../lib/fitText";
import { useData } from "../store/data";
import { daysUntil, shortDue } from "../lib/dates";
import { Task } from "../types";
import { Icon } from "../ui/Icon";

export function taskColor(task: Task): string {
  const tags = useData.getState().tags;
  for (const id of task.tagIds) if (tags[id]) return tags[id].color;
  return "#eef0ec";
}

export function DueChip({ task }: { task: Task }) {
  if (!task.due) return null;
  const d = daysUntil(task.due);
  const cls = task.status === "feito" ? "" : d < 0 ? " is-overdue" : d === 0 ? " is-today" : d <= 2 ? " is-soon" : "";
  const label = d === 0 ? "hoje" : d === 1 ? "amanhã" : shortDue(task.due, task.dueTime);
  return (
    <span className={"np-due" + cls}>
      <Icon name="clock" size={11} /> {label}
    </span>
  );
}

export const TaskCardView = memo(function TaskCardView({ task, size = "md" }: { task: Task; size?: "sm" | "md" | "lg" }) {
  const tags = useData((s) => s.tags);
  const hasReminder = useData((s) => Object.values(s.reminders).some((r) => r.enabled && r.target.kind === "task" && r.target.id === task.id));
  const color = task.tagIds.map((id) => tags[id]?.color).find(Boolean) ?? "#eef0ec";
  const ref = useRef<HTMLDivElement>(null);
  useShrinkToFit(ref, [task.title, task.tagIds.join(), task.due, hasReminder, !!task.notes, size]);
  return (
    <div ref={ref} className={`np-task np-task-${size}${task.status === "feito" ? " is-done" : ""}`} style={{ background: color }}>
      <div className="np-task-title">{task.title || "Sem título"}</div>
      <div className="np-task-meta">
        {/* com subtag marcada, a tag-mãe não aparece (a cor do cartão já é dela) */}
        {task.tagIds.filter((id) => !task.tagIds.some((o) => tags[o]?.parentId === id)).map((id) =>
          tags[id] ? (
            <span key={id} className="np-tag-chip">
              {tags[id].name}
            </span>
          ) : null,
        )}
        <DueChip task={task} />
        {hasReminder && <span title="Tem lembrete"><Icon name="bell" size={12} /></span>}
        {task.notes && <span title="Tem anotações"><Icon name="note" size={12} /></span>}
      </div>
    </div>
  );
});
