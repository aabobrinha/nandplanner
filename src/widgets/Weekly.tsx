// Widget Planner semanal: 7 colunas (segunda a domingo) com tarefas planejadas e eventos do calendário.
import { eventOnDay, isRecurring } from "../lib/events";
import "./planner.css";
import { memo, useMemo, useState } from "react";
import { addDays, addWeeks } from "date-fns";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { beginTaskDrag, useTaskDrag } from "../canvas/dnd";
import { fmt, parseDay, today, toDay, weekStart } from "../lib/dates";
import type { ElementProps } from "../canvas/ElementView";
import type { CalEvent, ElementOf, Task } from "../types";

// regra de ocorrência (com repetição) fica em lib/events.ts
export { eventOnDay };

function DayColumn({ day, tasks, events, isToday }: { day: string; tasks: Task[]; events: CalEvent[]; isToday: boolean }) {
  const over = useTaskDrag((s) => s.drag?.over === `day:${day}`);
  const tags = useData((s) => s.tags);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const add = () => {
    const t = title.trim();
    if (t) useData.getState().createTask({ title: t, status: "hoje", plannedDay: day });
    setTitle("");
    setAdding(false);
  };
  return (
    <div className={`np-wk-day${isToday ? " is-today" : ""}${over ? " is-over" : ""}`} data-drop-day={day} data-interactive>
      <div className="np-wk-list" data-scroll>
        {events.map((ev) => {
          const color = ev.color ?? (ev.tagId ? tags[ev.tagId]?.color : undefined) ?? "var(--accent)";
          return (
            <button key={ev.id} className="np-wk-event" style={{ borderLeftColor: color }} onClick={() => useUi.getState().openEvent({ id: ev.id, date: day })}>
              <span className="np-wk-event-time">{ev.allDay || !ev.start ? "Dia todo" : ev.start}</span>
              <span className="np-wk-event-title">{isRecurring(ev) && "🔁 "}{ev.title}</span>
            </button>
          );
        })}
        {tasks.map((t) => {
          const done = t.status === "feito";
          const color = t.tagIds.map((id) => tags[id]?.color).find(Boolean) ?? "#eef0f3";
          return (
            <div
              key={t.id}
              data-task-id={t.id}
              className={`np-wk-task${done ? " is-done" : ""}`}
              style={{ background: color }}
              onPointerDown={(e) => beginTaskDrag(e, t.id, { onClick: () => useUi.getState().openTask(t.id) })}
            >
              <button
                className="np-wk-check"
                title={done ? "Reabrir" : "Concluir"}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => useData.getState().moveTask(t.id, done ? "hoje" : "feito")}
              >
                {done ? "✓" : ""}
              </button>
              <span className="np-wk-task-title">{t.title || "Sem título"}</span>
              <button
                className="np-wk-remove"
                title="Tirar do planner"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => useData.getState().updateTask(t.id, { plannedDay: null })}
              >
                ×
              </button>
              {done && <span className="np-wk-badge">✓</span>}
            </div>
          );
        })}
        {adding ? (
          <input
            className="np-wk-input"
            autoFocus
            value={title}
            placeholder="Nova tarefa"
            onChange={(e) => setTitle(e.target.value)}
            onBlur={add}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") add();
              if (e.key === "Escape") {
                setTitle("");
                setAdding(false);
              }
            }}
          />
        ) : (
          <button className="np-wk-add" title="Adicionar tarefa neste dia" onClick={() => setAdding(true)}>
            +
          </button>
        )}
      </div>
    </div>
  );
}

export const Weekly = memo(function Weekly({ el }: ElementProps<ElementOf<"weekly">>) {
  const offset = el.data.weekOffset ?? 0;
  const allTasks = useData((s) => s.tasks);
  const allEvents = useData((s) => s.events);
  const start = useMemo(() => addWeeks(weekStart(new Date()), offset), [offset]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => toDay(addDays(start, i))), [start]);
  const todayStr = today();
  const setOffset = (n: number) => useBoard.getState().updateData(el.id, { weekOffset: n } as never);

  const byDay = useMemo(() => {
    const m: Record<string, Task[]> = {};
    for (const t of Object.values(allTasks)) if (t.plannedDay && days.includes(t.plannedDay)) (m[t.plannedDay] ??= []).push(t);
    for (const k in m) m[k].sort((a, b) => a.order - b.order);
    return m;
  }, [allTasks, days]);
  const eventsByDay = useMemo(() => {
    const evs = Object.values(allEvents);
    const m: Record<string, CalEvent[]> = {};
    for (const d of days)
      m[d] = evs.filter((e) => eventOnDay(e, d)).sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
    return m;
  }, [allEvents, days]);

  const first = parseDay(days[0]);
  const last = parseDay(days[6]);
  const range = `${fmt(first, "d MMM")} – ${fmt(last, "d MMM yyyy")}`;

  return (
    <div className="np-weekly">
      <div className="np-widget-header np-wk-header">
        <span className="np-wk-title">{(el.data.title || "Planner semanal").toUpperCase()}</span>
        <div className="np-pl-nav" data-interactive>
          <button className="np-pl-btn" onClick={() => setOffset(offset - 1)} title="Semana anterior">
            ◀
          </button>
          <span className="np-pl-range">{range}</span>
          <button className="np-pl-btn" onClick={() => setOffset(offset + 1)} title="Próxima semana">
            ▶
          </button>
          <button className="np-pl-btn np-pl-today" onClick={() => setOffset(0)}>
            Hoje
          </button>
        </div>
      </div>
      <div className="np-wk-grid">
        {days.map((d) => (
          <div key={d} className={`np-wk-head${d === todayStr ? " is-today" : ""}`}>
            {fmt(parseDay(d), "EEEE").replace("-feira", "").toUpperCase()}
            <span className="np-wk-num">{fmt(parseDay(d), "d/MM")}</span>
          </div>
        ))}
        {days.map((d) => (
          <DayColumn key={d} day={d} tasks={byDay[d] ?? []} events={eventsByDay[d] ?? []} isToday={d === todayStr} />
        ))}
      </div>
    </div>
  );
});
