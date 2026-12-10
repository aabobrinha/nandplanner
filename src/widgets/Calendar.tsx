// Widget Calendário mensal: eventos, tarefas planejadas (planner) e prazos, e painel do dia.
// Mesmos dados do planner semanal: arrastar aqui muda lá e vice-versa.
import "./planner.css";
import { memo, useMemo, useState } from "react";
import { addDays, addMonths, startOfMonth, isSameMonth } from "date-fns";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { beginTaskDrag, DayField, useTaskDrag } from "../canvas/dnd";
import { fmt, parseDay, today, toDay, useToday, weekStart } from "../lib/dates";
import { eventOnDay, isRecurring } from "../lib/events";
import { Check, ChevronLeft, ChevronRight, Clock, Lightbulb, Plus, Repeat, X } from "lucide-react";
import { taskColor } from "./TaskCardView";
import type { ElementProps } from "../canvas/ElementView";
import type { CalEvent, ElementOf, Task } from "../types";

const WEEKDAYS = ["SEG", "TER", "QUA", "QUI", "SEX", "SÁB", "DOM"];
const MAX_ITEMS = 3;

type Entry = { ev: CalEvent } | { task: Task; field: DayField };

function Item({ entry, day }: { entry: Entry; day: string }) {
  const tags = useData((s) => s.tags);
  if ("ev" in entry) {
    const ev = entry.ev;
    const tagId = ev.tagIds?.[0] ?? ev.tagId;
  const color = ev.color ?? (tagId ? tags[tagId]?.color : undefined);
    return (
      <button
        className={`np-cal-ev${ev.note ? " is-note" : color ? "" : " is-auto"}${ev.note && ev.done ? " is-done" : ""}`}
        style={color && !ev.note ? { background: color } : undefined}
        title={ev.title}
        onClick={(e) => {
          e.stopPropagation();
          useUi.getState().openEvent({ id: ev.id, date: day });
        }}
      >
        {isRecurring(ev) && <Repeat size={11} />}
        {ev.note && <Lightbulb size={11} />}
        <span>
          {!ev.allDay && ev.start ? `${ev.start} ` : ""}
          {ev.title}
        </span>
      </button>
    );
  }
  const { task, field } = entry;
  const done = task.status === "feito";
  const overdue = field === "due" && !done && !!task.due && task.due < today();
  const planned = field === "plannedDay";
  return (
    <div
      className={`np-cal-task${planned ? " is-planned" : ""}${done ? " is-done" : ""}${overdue ? " is-overdue" : ""}`}
      style={planned ? { background: taskColor(task), borderColor: taskColor(task) } : undefined}
      title={planned ? `Planejada: ${task.title}` : `Prazo: ${task.title}`}
      data-task-id={task.id}
      onPointerDown={(e) => beginTaskDrag(e, task.id, { field, onClick: () => useUi.getState().openTask(task.id) })}
    >
      {planned ? done && <Check size={11} /> : <Clock size={11} />}
      <span>{task.title || "Sem título"}</span>
    </div>
  );
}

function DayCell({ day, inMonth, isToday, entries, onOpenDay }: { day: string; inMonth: boolean; isToday: boolean; entries: Entry[]; onOpenDay: (day: string) => void }) {
  const over = useTaskDrag((s) => s.drag?.over === `due:${day}`);
  const shown = entries.slice(0, MAX_ITEMS);
  const more = entries.length - shown.length;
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
        <button className="np-cal-plus" onClick={() => useUi.getState().openEvent({ date: day })} title="Novo evento neste dia">
          <Plus size={16} />
        </button>
      </div>
      <div className="np-cal-items">
        {shown.map((it) => (
          <Item key={"ev" in it ? it.ev.id : it.field + it.task.id} entry={it} day={day} />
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

function DayPanel({ day, entries, onClose }: { day: string; entries: Entry[]; onClose: () => void }) {
  const events = entries.filter((e) => "ev" in e);
  const due = entries.filter((e) => "task" in e && e.field === "due");
  const planned = entries.filter((e) => "task" in e && e.field === "plannedDay");
  const section = (label: string, list: Entry[], empty: string) => (
    <>
      <div className="np-cal-panel-sec">{label}</div>
      {list.length === 0 && <div className="np-cal-empty">{empty}</div>}
      {list.map((it) => (
        <Item key={"ev" in it ? it.ev.id : it.field + it.task.id} entry={it} day={day} />
      ))}
    </>
  );
  return (
    <div className="np-cal-panel" data-interactive onPointerDown={(e) => e.stopPropagation()}>
      <div className="np-cal-panel-head">
        <strong>{fmt(parseDay(day), "EEEE, d 'de' MMMM")}</strong>
        <button className="np-pl-btn" onClick={onClose} title="Fechar">
          <X size={16} />
        </button>
      </div>
      <div className="np-cal-panel-body" data-scroll>
        {section("Eventos", events, "Nenhum evento")}
        {section("Planejadas no dia", planned, "Nada planejado")}
        {section("Prazos", due, "Nenhum prazo")}
      </div>
      <div className="np-cal-panel-actions">
        <button className="np-pl-btn" onClick={() => useUi.getState().newTask({ status: "hoje", plannedDay: day })}>
          <Plus size={14} /> Tarefa
        </button>
        <button className="np-pl-btn is-primary" onClick={() => useUi.getState().openEvent({ date: day })}>
          <Plus size={14} /> Evento
        </button>
      </div>
    </div>
  );
}

export const Calendar = memo(function Calendar({ el }: ElementProps<ElementOf<"calendar">>) {
  const offset = el.data.monthOffset ?? 0;
  const allTasks = useData((s) => s.tasks);
  const allEvents = useData((s) => s.events);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const todayStr = useToday();
  const month = useMemo(() => addMonths(startOfMonth(parseDay(todayStr)), offset), [offset, todayStr]);
  const days = useMemo(() => {
    const s = weekStart(month);
    return Array.from({ length: 42 }, (_, i) => toDay(addDays(s, i)));
  }, [month]);
  const setOffset = (n: number) => useBoard.getState().updateData(el.id, { monthOffset: n } as never);

  // eventos, depois tarefas planejadas, depois prazos (prazo no mesmo dia em que está planejada não repete)
  const byDay = useMemo(() => {
    const evs = Object.values(allEvents);
    const tasks = Object.values(allTasks).sort((a, b) => a.order - b.order);
    const m: Record<string, Entry[]> = {};
    for (const d of days) {
      m[d] = [
        ...evs.filter((e) => eventOnDay(e, d)).sort((a, b) => (a.start ?? "").localeCompare(b.start ?? "")).map((ev) => ({ ev })),
        ...tasks.filter((t) => t.plannedDay === d).map((task) => ({ task, field: "plannedDay" as const })),
        ...tasks.filter((t) => t.due === d && t.plannedDay !== d).map((task) => ({ task, field: "due" as const })),
      ];
    }
    return m;
  }, [allEvents, allTasks, days]);

  const title = fmt(month, "MMMM yyyy");
  return (
    <div className="np-calendar">
      <div className="np-widget-header np-cal-header">
        <span className="np-cal-title">{title.charAt(0).toUpperCase() + title.slice(1)}</span>
        <div className="np-pl-nav" data-interactive>
          <button className="np-pl-btn" onClick={() => useUi.getState().openEvent({ date: offset === 0 ? todayStr : days[7] })} title="Novo evento">
            + Novo evento
          </button>
          <button className="np-pl-btn" onClick={() => setOffset(offset - 1)} title="Mês anterior">
            <ChevronLeft size={16} />
          </button>
          <button className="np-pl-btn" onClick={() => setOffset(offset + 1)} title="Próximo mês">
            <ChevronRight size={16} />
          </button>
          <button className="np-pl-btn is-primary" onClick={() => setOffset(0)}>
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
          <DayCell key={d} day={d} inMonth={isSameMonth(parseDay(d), month)} isToday={d === todayStr} entries={byDay[d]} onOpenDay={setOpenDay} />
        ))}
      </div>
      {openDay && <DayPanel day={openDay} entries={byDay[openDay] ?? []} onClose={() => setOpenDay(null)} />}
    </div>
  );
});
