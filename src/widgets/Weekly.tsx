// Widget Planner semanal: 7 colunas (segunda a domingo) com eventos, tarefas planejadas e prazos.
// Mesmos dados do calendário: mover aqui muda lá e vice-versa.
import { eventOnDay, isRecurring } from "../lib/events";
import "./planner.css";
import { Fragment, memo, useMemo } from "react";
import { addDays, addWeeks } from "date-fns";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { beginEventReorder, beginTaskDrag, useTaskDrag } from "../canvas/dnd";
import { fmt, parseDay, today, toDay, weekStart } from "../lib/dates";
import { Check, ChevronLeft, ChevronRight, Clock, Plus, Repeat, X } from "lucide-react";
import { taskColor } from "./TaskCardView";
import type { ElementProps } from "../canvas/ElementView";
import type { CalEvent, ElementOf, Task } from "../types";

// regra de ocorrência (com repetição) fica em lib/events.ts
export { eventOnDay };

type DayItem = { key: string; ev?: CalEvent; task?: Task; o: number };

function DayColumn({ day, tasks, deadlines, events, isToday }: { day: string; tasks: Task[]; deadlines: Task[]; events: CalEvent[]; isToday: boolean }) {
  const over = useTaskDrag((s) => s.drag?.over === `day:${day}`);
  // posição de soltura no dia: chave do item seguinte, "" = no fim
  const dropBefore = useTaskDrag((s) => (s.drag?.over === `day:${day}` ? s.drag.before : undefined));
  const dragging = useTaskDrag((s) => (s.drag ? (s.drag.eventId ? "e:" + s.drag.eventId : "t:" + s.drag.taskId) : null));
  const line = <div className="np-wk-drop-line" />;
  const tags = useData((s) => s.tags);
  const todayStr = today();
  // eventos e tarefas numa lista só; sem posição definida, eventos ficam no topo e tarefas no fim
  const items = useMemo<DayItem[]>(() => {
    const list: DayItem[] = [
      ...events.map((ev, i) => ({ key: "e:" + ev.id, ev, o: ev.plannerOrder ?? -1e9 + i })),
      ...tasks.map((t, i) => ({ key: "t:" + t.id, task: t, o: t.plannerOrder ?? 1e9 + i })),
    ];
    return list.sort((a, b) => a.o - b.o);
  }, [events, tasks]);

  const renderEvent = (ev: CalEvent) => {
    const tagId = ev.tagIds?.[0] ?? ev.tagId;
    const color = ev.color ?? (tagId ? tags[tagId]?.color : undefined) ?? "var(--accent)";
    return (
      <div
        data-plan-key={"e:" + ev.id}
        className={`np-wk-event${dragging === "e:" + ev.id ? " is-dragging" : ""}`}
        style={{ borderLeftColor: color }}
        title="Clique para abrir · arraste para mudar a posição"
        onPointerDown={(e) => beginEventReorder(e, ev.id, day, ev.title, () => useUi.getState().openEvent({ id: ev.id, date: day }))}
      >
        <span className="np-wk-event-time">
          {isRecurring(ev) && <Repeat size={11} />}
          {ev.allDay || !ev.start ? "Dia todo" : `${ev.start}${ev.end ? `–${ev.end}` : ""}`}
        </span>
        <span className="np-wk-event-title">{ev.title}</span>
      </div>
    );
  };

  const renderTask = (t: Task) => {
    const done = t.status === "feito";
    return (
      <div
        data-task-id={t.id}
        data-plan-key={"t:" + t.id}
        className={`np-wk-task${done ? " is-done" : ""}${dragging === "t:" + t.id ? " is-dragging" : ""}`}
        style={{ background: taskColor(t) }}
        onPointerDown={(e) => beginTaskDrag(e, t.id, { field: "plannedDay", onClick: () => useUi.getState().openTask(t.id) })}
      >
        <button
          className="np-wk-check"
          title={done ? "Reabrir" : "Concluir"}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => useData.getState().moveTask(t.id, done ? "hoje" : "feito")}
        >
          {done && <Check size={12} />}
        </button>
        <span className="np-wk-task-title">{t.title || "Sem título"}</span>
        {t.due === day && <Clock size={13} />}
        <button
          className="np-wk-remove"
          title="Tirar do planner"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => useData.getState().updateTask(t.id, { plannedDay: null })}
        >
          <X size={16} />
        </button>
      </div>
    );
  };

  return (
    <div className={`np-wk-day${isToday ? " is-today" : ""}${over ? " is-over" : ""}`} data-drop-day={day} data-interactive>
      <div className="np-wk-list" data-scroll>
        {deadlines.map((t) => {
          const done = t.status === "feito";
          return (
            <div
              key={"due" + t.id}
              data-task-id={t.id}
              className={`np-wk-due${done ? " is-done" : !!t.due && t.due < todayStr ? " is-overdue" : ""}`}
              title={`Prazo: ${t.title}`}
              onPointerDown={(e) => beginTaskDrag(e, t.id, { field: "due", onClick: () => useUi.getState().openTask(t.id) })}
            >
              <Clock size={13} />
              <span>{t.title || "Sem título"}</span>
              {t.dueTime && <small>{t.dueTime}</small>}
            </div>
          );
        })}
        {items.map((it) => (
          <Fragment key={it.key}>
            {dropBefore === it.key && dragging !== it.key && line}
            {it.ev ? renderEvent(it.ev) : renderTask(it.task!)}
          </Fragment>
        ))}
        {dropBefore === "" && line}
        <button className="np-wk-add" title="Nova tarefa neste dia" onClick={() => useUi.getState().newTask({ status: "hoje", plannedDay: day })}>
          <Plus size={16} />
        </button>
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

  const { planned, deadlines } = useMemo(() => {
    const planned: Record<string, Task[]> = {};
    const deadlines: Record<string, Task[]> = {};
    for (const t of Object.values(allTasks)) {
      if (t.plannedDay && days.includes(t.plannedDay)) (planned[t.plannedDay] ??= []).push(t);
      // prazo aparece como marcador quando a tarefa não está planejada no mesmo dia
      if (t.due && days.includes(t.due) && t.plannedDay !== t.due) (deadlines[t.due] ??= []).push(t);
    }
    // ordem arrastada no planner; sem ela, vai para o fim na ordem do kanban
    const po = (t: Task) => t.plannerOrder ?? 1e9;
    for (const k in planned) planned[k].sort((a, b) => po(a) - po(b) || a.order - b.order);
    for (const k in deadlines) deadlines[k].sort((a, b) => (a.dueTime ?? "99").localeCompare(b.dueTime ?? "99"));
    return { planned, deadlines };
  }, [allTasks, days]);
  const eventsByDay = useMemo(() => {
    const evs = Object.values(allEvents);
    const m: Record<string, CalEvent[]> = {};
    for (const d of days) m[d] = evs.filter((e) => eventOnDay(e, d)).sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
    return m;
  }, [allEvents, days]);

  const range = `${fmt(parseDay(days[0]), "d MMM")} – ${fmt(parseDay(days[6]), "d MMM yyyy")}`;

  return (
    <div className="np-weekly">
      <div className="np-widget-header np-wk-header">
        <span className="np-wk-title">{el.data.title || "Planner semanal"}</span>
        <div className="np-pl-nav" data-interactive>
          <button className="np-pl-btn" onClick={() => useUi.getState().openEvent({ date: days.includes(todayStr) ? todayStr : days[0] })} title="Novo evento">
            <Plus size={14} /> Evento
          </button>
          <button className="np-pl-btn" onClick={() => setOffset(offset - 1)} title="Semana anterior">
            <ChevronLeft size={16} />
          </button>
          <span className="np-pl-range">{range}</span>
          <button className="np-pl-btn" onClick={() => setOffset(offset + 1)} title="Próxima semana">
            <ChevronRight size={16} />
          </button>
          <button className="np-pl-btn is-primary" onClick={() => setOffset(0)}>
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
          <DayColumn key={d} day={d} tasks={planned[d] ?? []} deadlines={deadlines[d] ?? []} events={eventsByDay[d] ?? []} isToday={d === todayStr} />
        ))}
      </div>
    </div>
  );
});
