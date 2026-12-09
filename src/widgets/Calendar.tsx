// Widget Calendário mensal: eventos, prazos de tarefas e painel do dia.
import "./planner.css";
import { memo, useMemo, useState } from "react";
import { addDays, addMonths, startOfMonth, isSameMonth } from "date-fns";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { useTaskDrag } from "../canvas/dnd";
import { fmt, parseDay, today, toDay, weekStart } from "../lib/dates";
import { eventOnDay, isRecurring } from "../lib/events";
import type { ElementProps } from "../canvas/ElementView";
import type { CalEvent, ElementOf, Task } from "../types";

const WEEKDAYS = ["SEG", "TER", "QUA", "QUI", "SEX", "SÁB", "DOM"];
const MAX_ITEMS = 3;

function useColors() {
  const tags = useData((s) => s.tags);
  return {
    eventColor: (ev: CalEvent) => ev.color ?? (ev.tagId ? tags[ev.tagId]?.color : undefined) ?? "var(--accent)",
    taskColor: (t: Task) => t.tagIds.map((id) => tags[id]?.color).find(Boolean) ?? "var(--text-2)",
  };
}

function Item({ ev, task, todayStr, day }: { ev?: CalEvent; task?: Task; todayStr: string; day?: string }) {
  const c = useColors();
  if (ev)
    return (
      <button
        className="np-cal-ev"
        style={{ background: c.eventColor(ev) }}
        title={ev.title}
        onClick={(e) => {
          e.stopPropagation();
          useUi.getState().openEvent({ id: ev.id, date: day });
        }}
      >
        {isRecurring(ev) ? "🔁 " : ""}
        {!ev.allDay && ev.start ? `${ev.start} ` : ""}
        {ev.title}
      </button>
    );
  if (!task) return null;
  const done = task.status === "feito";
  const overdue = !done && !!task.due && task.due < todayStr;
  return (
    <button
      className={`np-cal-task${done ? " is-done" : ""}${overdue ? " is-overdue" : ""}`}
      style={{ borderColor: overdue ? undefined : c.taskColor(task) }}
      title={task.title}
      onClick={(e) => {
        e.stopPropagation();
        useUi.getState().openTask(task.id);
      }}
    >
      ⏰ {task.title}
    </button>
  );
}

function DayCell({
  day,
  inMonth,
  isToday,
  events,
  tasks,
  onOpenDay,
}: {
  day: string;
  inMonth: boolean;
  isToday: boolean;
  events: CalEvent[];
  tasks: Task[];
  onOpenDay: (day: string) => void;
}) {
  const over = useTaskDrag((s) => s.drag?.over === `due:${day}`);
  const todayStr = today();
  const items: { ev?: CalEvent; task?: Task }[] = [...events.map((ev) => ({ ev })), ...tasks.map((task) => ({ task }))];
  const shown = items.slice(0, MAX_ITEMS);
  const more = items.length - shown.length;
  return (
    <div
      className={`np-cal-cell${inMonth ? "" : " is-out"}${isToday ? " is-today" : ""}${over ? " is-over" : ""}`}
      data-drop-due={day}
      data-interactive
      onDoubleClick={() => useUi.getState().openEvent({ date: day })}
    >
      <div className="np-cal-cell-top">
        <button className="np-cal-num" onClick={() => onOpenDay(day)} title="Ver o dia">
          {Number(day.slice(8))}
        </button>
        <button className="np-cal-plus" onClick={() => useUi.getState().openEvent({ date: day })} title="Novo evento">
          +
        </button>
      </div>
      <div className="np-cal-items">
        {shown.map((it, i) => (
          <Item key={i} ev={it.ev} task={it.task} todayStr={todayStr} day={day} />
        ))}
        {more > 0 && (
          <button className="np-cal-more" onClick={() => onOpenDay(day)}>
            +{more}
          </button>
        )}
      </div>
    </div>
  );
}

function DayPanel({ day, events, tasks, planned, onClose }: { day: string; events: CalEvent[]; tasks: Task[]; planned: Task[]; onClose: () => void }) {
  const todayStr = today();
  return (
    <div className="np-cal-panel" data-interactive onPointerDown={(e) => e.stopPropagation()}>
      <div className="np-cal-panel-head">
        <strong>{fmt(parseDay(day), "EEEE, d 'de' MMMM")}</strong>
        <button className="np-pl-btn" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="np-cal-panel-body" data-scroll>
        <div className="np-cal-panel-sec">Eventos</div>
        {events.length === 0 && <div className="np-cal-empty">Nenhum evento</div>}
        {events.map((ev) => (
          <Item key={ev.id} ev={ev} todayStr={todayStr} day={day} />
        ))}
        <div className="np-cal-panel-sec">Prazos</div>
        {tasks.length === 0 && <div className="np-cal-empty">Nenhum prazo</div>}
        {tasks.map((t) => (
          <Item key={t.id} task={t} todayStr={todayStr} day={day} />
        ))}
        <div className="np-cal-panel-sec">Planejadas no dia</div>
        {planned.length === 0 && <div className="np-cal-empty">Nada planejado</div>}
        {planned.map((t) => (
          <Item key={t.id} task={t} todayStr={todayStr} day={day} />
        ))}
      </div>
      <button className="np-pl-btn np-cal-panel-add" onClick={() => useUi.getState().openEvent({ date: day })}>
        + Novo evento
      </button>
    </div>
  );
}

export const Calendar = memo(function Calendar({ el }: ElementProps<ElementOf<"calendar">>) {
  const offset = el.data.monthOffset ?? 0;
  const allTasks = useData((s) => s.tasks);
  const allEvents = useData((s) => s.events);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const month = useMemo(() => addMonths(startOfMonth(new Date()), offset), [offset]);
  const days = useMemo(() => {
    const s = weekStart(month);
    return Array.from({ length: 42 }, (_, i) => toDay(addDays(s, i)));
  }, [month]);
  const todayStr = today();
  const setOffset = (n: number) => useBoard.getState().updateData(el.id, { monthOffset: n } as never);

  const evsOn = (d: string) =>
    Object.values(allEvents)
      .filter((e) => eventOnDay(e, d))
      .sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
  const dueOn = (d: string) => Object.values(allTasks).filter((t) => t.due === d);
  const plannedOn = (d: string) => Object.values(allTasks).filter((t) => t.plannedDay === d);

  const title = fmt(month, "MMMM yyyy");
  return (
    <div className="np-calendar">
      <div className="np-widget-header np-cal-header">
        <span className="np-cal-title">{title.charAt(0).toUpperCase() + title.slice(1)}</span>
        <div className="np-pl-nav" data-interactive>
          <button className="np-pl-btn" onClick={() => setOffset(offset - 1)} title="Mês anterior">
            ◀
          </button>
          <button className="np-pl-btn" onClick={() => setOffset(offset + 1)} title="Próximo mês">
            ▶
          </button>
          <button className="np-pl-btn np-pl-today" onClick={() => setOffset(0)}>
            Hoje
          </button>
        </div>
      </div>
      <div className="np-cal-weekdays">
        {WEEKDAYS.map((w) => (
          <div key={w}>{w}</div>
        ))}
      </div>
      <div className="np-cal-grid">
        {days.map((d) => (
          <DayCell
            key={d}
            day={d}
            inMonth={isSameMonth(parseDay(d), month)}
            isToday={d === todayStr}
            events={evsOn(d)}
            tasks={dueOn(d)}
            onOpenDay={setOpenDay}
          />
        ))}
      </div>
      {openDay && <DayPanel day={openDay} events={evsOn(openDay)} tasks={dueOn(openDay)} planned={plannedOn(openDay)} onClose={() => setOpenDay(null)} />}
    </div>
  );
});
