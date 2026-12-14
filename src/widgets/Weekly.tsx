// Widget Planner semanal: 7 colunas (segunda a domingo) com eventos, tarefas planejadas e prazos.
// Mesmos dados do calendário: mover aqui muda lá e vice-versa.
import { eventOnDay, isRecurring } from "../lib/events";
import "./planner.css";
import { Fragment, memo, useMemo, useState } from "react";
import { addDays, addWeeks } from "date-fns";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { beginEventReorder, beginTaskDrag, useTaskDrag } from "../canvas/dnd";
import { fmt, parseDay, toDay, useToday, weekStart } from "../lib/dates";
import { Check, ChevronLeft, ChevronRight, Clock, Lightbulb, Plus, Repeat, Target, X } from "lucide-react";
import { BudgetFooter } from "./WeeklyBudget";
import { useShallow } from "zustand/react/shallow";
import { focusElement } from "../canvas/ops";
import { patchItem } from "./WeekGoals";
import { taskColor } from "./TaskCardView";
import type { ElementProps } from "../canvas/ElementView";
import type { CalEvent, ElementOf, GoalItem, Task } from "../types";

// regra de ocorrência (com repetição) fica em lib/events.ts
export { eventOnDay };

type DayItem = { key: string; ev?: CalEvent; task?: Task; o: number };
/** meta (widget "Metas da semana" do mesmo quadro) com dia marcado */
type DayGoal = { elId: string; item: GoalItem };
const NO_GOALS: DayGoal[] = [];
const stopKeys = (e: React.KeyboardEvent) => e.stopPropagation();

/** Nota/ideia do dia: clique edita, arrastar muda posição ou dia, ✓ risca, × apaga. */
function NoteItem({ ev, day, dragging }: { ev: CalEvent; day: string; dragging: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const save = () => {
    const t = (draft ?? "").trim();
    if (t && t !== ev.title) useData.getState().upsertEvent({ ...ev, title: t });
    setDraft(null);
  };
  if (draft !== null)
    return (
      <textarea
        className="np-wk-note-edit"
        autoFocus
        rows={2}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={save}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          stopKeys(e);
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            save();
          } else if (e.key === "Escape") setDraft(null);
        }}
      />
    );
  return (
    <div
      data-plan-key={"e:" + ev.id}
      className={`np-wk-note${ev.done ? " is-done" : ""}${dragging ? " is-dragging" : ""}`}
      title="Nota · clique para editar, arraste para mudar de lugar ou de dia"
      onPointerDown={(e) => beginEventReorder(e, ev.id, day, ev.title, () => setDraft(ev.title), true)}
    >
      <button
        className="np-wk-check"
        title={ev.done ? "Desmarcar" : "Riscar"}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => useData.getState().upsertEvent({ ...ev, done: !ev.done })}
      >
        {ev.done && <Check size={12} />}
      </button>
      <Lightbulb size={13} className="np-wk-note-icon" />
      <span className="np-wk-note-text">{ev.title}</span>
      <button className="np-wk-remove" title="Apagar nota" onPointerDown={(e) => e.stopPropagation()} onClick={() => useData.getState().deleteEvent(ev.id)}>
        <X size={16} />
      </button>
    </div>
  );
}

function NewNote({ day, onDone }: { day: string; onDone: () => void }) {
  const [text, setText] = useState("");
  const save = () => {
    const t = text.trim();
    if (t) useData.getState().upsertEvent({ title: t, date: day, allDay: true, note: true, plannerOrder: 1e6 });
    onDone();
  };
  return (
    <textarea
      className="np-wk-note-edit"
      autoFocus
      rows={2}
      placeholder="Ideia ou anotação (ex.: fazer receita X)"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        stopKeys(e);
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          save();
        } else if (e.key === "Escape") onDone();
      }}
    />
  );
}

function DayColumn({ day, tasks, deadlines, events, goals, isToday }: { day: string; tasks: Task[]; deadlines: Task[]; events: CalEvent[]; goals: DayGoal[]; isToday: boolean }) {
  const over = useTaskDrag((s) => s.drag?.over === `day:${day}`);
  // posição de soltura no dia: chave do item seguinte, "" = no fim
  const dropBefore = useTaskDrag((s) => (s.drag?.over === `day:${day}` ? s.drag.before : undefined));
  const line = <div className="np-wk-drop-line" />;
  const [addingNote, setAddingNote] = useState(false);
  const tags = useData((s) => s.tags);
  const todayStr = useToday();
  // eventos e tarefas numa lista só; sem posição definida, eventos ficam no topo e tarefas no fim
  const items = useMemo<DayItem[]>(() => {
    const list: DayItem[] = [
      ...events.map((ev, i) => ({ key: "e:" + ev.id, ev, o: ev.plannerOrder ?? (ev.note ? 1e6 : -1e9) + i })),
      ...tasks.map((t, i) => ({ key: "t:" + t.id, task: t, o: t.plannerOrder ?? 1e9 + i })),
    ];
    return list.sort((a, b) => a.o - b.o);
  }, [events, tasks]);
  // só a coluna que tem o item arrastado redesenha ao começar/terminar o arrasto (antes, todas: arrasto travado no celular)
  const dragging = useTaskDrag((s) => {
    const k = s.drag ? (s.drag.eventId ? "e:" + s.drag.eventId : "t:" + s.drag.taskId) : null;
    return k && items.some((it) => it.key === k) ? k : null;
  });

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
        {goals.map(({ elId, item }) => (
          <div
            key={"goal" + item.id}
            className={`np-wk-goal is-${item.section}${item.done ? " is-done" : ""}`}
            title="Meta da semana · clique para ir até a lista"
            onClick={() => focusElement(elId)}
          >
            <button
              className="np-wk-check"
              title={item.done ? "Desmarcar" : "Feito"}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                patchItem(elId, item.id, { done: !item.done });
              }}
            >
              {item.done && <Check size={12} />}
            </button>
            <Target size={13} />
            <span>{item.text || "Meta"}</span>
          </div>
        ))}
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
            {it.ev?.note ? <NoteItem ev={it.ev} day={day} dragging={dragging === it.key} /> : it.ev ? renderEvent(it.ev) : renderTask(it.task!)}
          </Fragment>
        ))}
        {dropBefore === "" && line}
        {addingNote && <NewNote day={day} onDone={() => setAddingNote(false)} />}
        <div className="np-wk-adds">
          <button className="np-wk-add" title="Nova tarefa neste dia" onClick={() => useUi.getState().newTask({ status: "hoje", plannedDay: day })}>
            <Plus size={14} /> Tarefa
          </button>
          <button className="np-wk-add" title="Nova nota/ideia neste dia (não vira tarefa)" onClick={() => setAddingNote(true)}>
            <Lightbulb size={14} /> Nota
          </button>
        </div>
      </div>
    </div>
  );
}

export const Weekly = memo(function Weekly({ el }: ElementProps<ElementOf<"weekly">>) {
  const offset = el.data.weekOffset ?? 0;
  const allTasks = useData((s) => s.tasks);
  const allEvents = useData((s) => s.events);
  const todayStr = useToday();
  const start = useMemo(() => addWeeks(weekStart(parseDay(todayStr)), offset), [offset, todayStr]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => toDay(addDays(start, i))), [start]);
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

  // metas com dia das listas "Metas da semana" deste quadro, na semana mostrada.
  // useShallow: a lista filtrada só muda quando um desses widgets muda (sem ele, cada leitura seria um array novo → loop)
  const goalEls = useBoard(useShallow((s) => Object.values(s.elements).filter((e): e is ElementOf<"weekGoals"> => e.type === "weekGoals")));
  const goalsByDay = useMemo(() => {
    const m: Record<string, DayGoal[]> = {};
    for (const g of goalEls) {
      if (g.data.weekStart !== days[0]) continue;
      for (const item of g.data.items) if (item.day != null && days[item.day]) (m[days[item.day]] ??= []).push({ elId: g.id, item });
    }
    return m;
  }, [goalEls, days]);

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
          <DayColumn key={d} day={d} tasks={planned[d] ?? []} deadlines={deadlines[d] ?? []} events={eventsByDay[d] ?? []} goals={goalsByDay[d] ?? NO_GOALS} isToday={d === todayStr} />
        ))}
      </div>
      <BudgetFooter el={el} days={days} todayStr={todayStr} />
    </div>
  );
});
