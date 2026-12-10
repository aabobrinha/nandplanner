// Visual de uma tarefa (usado no kanban, no cartão do canvas e no planner).
import { memo, useRef } from "react";
import { useShrinkToFit } from "../lib/fitText";
import { useData } from "../store/data";
import { daysUntil, shortDue, useToday, weekDueLabel } from "../lib/dates";
import { Task } from "../types";
import { Bell, Check, Clock, NotebookText } from "lucide-react";
import { fitFontSize } from "../lib/fitText";

export function taskColor(task: Task): string {
  const tags = useData.getState().tags;
  for (const id of task.tagIds) if (tags[id]) return tags[id].color;
  return "#eef0ec";
}

export function DueChip({ task }: { task: Task }) {
  useToday(); // "hoje/amanhã/atrasada" muda quando vira o dia
  if (!task.due) return null;
  const d = daysUntil(task.due);
  const cls = task.status === "feito" ? "" : d < 0 ? " is-overdue" : d === 0 ? " is-today" : d <= 2 ? " is-soon" : "";
  const label = task.dueKind === "week" ? weekDueLabel(task.due) : d === 0 ? "hoje" : d === 1 ? "amanhã" : shortDue(task.due, task.dueTime);
  return (
    <span className={"np-due" + cls}>
      <Clock size={10} strokeWidth={2.5} style={{ verticalAlign: "-1px", marginRight: 3 }} />
      {label}
    </span>
  );
}

export const TaskCardView = memo(function TaskCardView({ task, size = "md", variant = "default" }: { task: Task; size?: "sm" | "md" | "lg"; variant?: "default" | "sticky" }) {
  const tags = useData((s) => s.tags);
  const hasReminder = useData((s) => Object.values(s.reminders).some((r) => r.enabled && r.target.kind === "task" && r.target.id === task.id));
  const color = task.tagIds.map((id) => tags[id]?.color).find(Boolean) ?? "#eef0ec";
  const ref = useRef<HTMLDivElement>(null);
  useShrinkToFit(ref, [task.title, task.tagIds.join(), task.due, hasReminder, !!task.notes, size]);
  if (variant === "sticky") {
    const title = task.title || "Sem título";
    const fs = fitFontSize(title, 104, 88, { min: 9, max: 30, lineHeight: 1.18 });
    const done = task.status === "feito";
    return (
      <div className={`np-sticky-task${done ? " is-done" : ""}`} style={{ background: color }}>
        <div className="np-sticky-task-title" style={{ fontSize: fs }}>
          {title}
        </div>
        {task.due && (
          <div className="np-sticky-task-due">
            <DueChip task={task} />
          </div>
        )}
        {hasReminder && <Bell className="np-sticky-task-bell" size={12} strokeWidth={2.2} />}
        {done && (
          <span className="np-sticky-task-check">
            <Check size={13} strokeWidth={3.5} />
          </span>
        )}
      </div>
    );
  }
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
        {hasReminder && <Bell size={12} aria-label="Tem lembrete" />}
        {task.notes && <NotebookText size={12} aria-label="Tem anotações" />}
      </div>
    </div>
  );
});
