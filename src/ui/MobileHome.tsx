import { useMemo } from "react";
import { ArrowLeft, CalendarDays, ChevronRight, ClipboardList, FolderKanban, LayoutGrid, Settings, Table } from "lucide-react";
import { ElementView } from "../canvas/ElementView";
import { fmt, parseDay, useToday } from "../lib/dates";
import { eventOnDay } from "../lib/events";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { useUi, type MobilePage } from "../store/ui";
import type { CanvasElement } from "../types";
import { BrandSymbol } from "./BrandSymbol";
import { AndroidNotificationPrompt, AndroidPinButton } from "./AndroidNotifications";
import { WIDGETS } from "./Toolbar";
import "./MobileHome.css";

const widgets = Object.fromEntries([
  ...WIDGETS.map((widget) => [widget.type, widget] as const),
  ["table", { icon: <Table size={18} />, label: "Tabela" }],
  ["portal", { icon: <FolderKanban size={18} />, label: "Portal" }],
  ["taskCard", { icon: <ClipboardList size={18} />, label: "Tarefa" }],
]);
const widgetLabel = (el: CanvasElement) => {
  const { tasks, boards } = useData.getState();
  if (el.type === "portal") return boards[el.data.targetBoardId]?.name || "Portal";
  if (el.type === "taskCard") return tasks[el.data.taskId]?.title || "Tarefa";
  return ("title" in el.data && el.data.title) || widgets[el.type].label;
};

function MyDay() {
  const day = useToday();
  const tasks = useData((s) => s.tasks);
  const events = useData((s) => s.events);
  const todayTasks = Object.values(tasks)
    .filter((task) => task.due === day || task.plannedDay === day)
    .sort((a, b) => Number(a.status === "feito") - Number(b.status === "feito") ||
      (a.due === day ? a.dueTime ?? "" : "").localeCompare(b.due === day ? b.dueTime ?? "" : "") ||
      (a.plannerOrder ?? a.order) - (b.plannerOrder ?? b.order));
  const meetings = Object.values(events)
    .filter((event) => !event.note && eventOnDay(event, day))
    .sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
  const ui = useUi.getState();
  return <>
    <p className="np-mobile-date">{fmt(parseDay(day), "EEEE, d 'de' MMMM")}</p>
    <section className="np-mobile-section">
      <h2>Tarefas</h2>
      {todayTasks.length === 0 && <p>Nenhuma tarefa para hoje.</p>}
      {todayTasks.map((task) => <article key={task.id} className="np-mobile-entry">
        <button className="np-mobile-entry-main" onClick={() => ui.openTask(task.id)}>
          <span className={task.status === "feito" ? "np-mobile-task-done" : undefined}>{task.title || "Sem título"}</span>
          <small>{task.status === "feito" ? "Concluída" : task.due === day ? (task.dueTime ? `Prazo às ${task.dueTime}` : "Prazo hoje") : "Planejada para hoje"}</small>
        </button>
        {task.status !== "feito" && <AndroidPinButton itemKey={`task:${task.id}`} iconOnly />}
      </article>)}
    </section>
    <section className="np-mobile-section">
      <h2>Reuniões e compromissos</h2>
      {meetings.length === 0 && <p>Nenhum compromisso para hoje.</p>}
      {meetings.map((event) => <article key={event.id} className="np-mobile-entry">
        <button className="np-mobile-entry-main" onClick={() => ui.openEvent({ id: event.id, date: day })}>
          <span>{event.title}</span>
          <small>{event.allDay || !event.start ? "Dia inteiro" : [event.start, event.end].filter(Boolean).join(" – ")}</small>
        </button>
        <AndroidPinButton itemKey={`event:${event.id}`} iconOnly />
      </article>)}
    </section>
  </>;
}

export function MobileHome({ page }: { page: Exclude<MobilePage, "board"> }) {
  const elements = useBoard((s) => s.elements);
  const boardId = useBoard((s) => s.boardId);
  const board = useData((s) => boardId ? s.boards[boardId] : undefined);
  // Nomes dos cartões e portais acompanham as alterações nos registros de origem.
  useData((s) => s.tasks);
  useData((s) => s.boards);
  const shortcuts = useMemo(() => Object.values(elements)
    .filter((el) => widgets[el.type])
    .sort((a, b) => a.y - b.y || a.x - b.x), [elements]);
  const widget = typeof page === "object" ? elements[page.widgetId] : undefined;
  const ui = useUi.getState();
  const label = page === "home" ? "nandplanner" : page === "today" ? "Meu dia" : widget ? widgetLabel(widget) : "Widget indisponível";

  return <main className={`np-mobile${widget ? " np-mobile-widget" : ""}`}>
    <header className="np-mobile-header">
      {page === "home" ? <BrandSymbol size={27} /> : <button className="np-icon-btn" aria-label="Voltar ao início" onClick={() => ui.setMobilePage("home")}><ArrowLeft size={22} /></button>}
      <h1>{label}</h1>
      <button className="np-icon-btn" aria-label="Configurações" onClick={() => ui.setPanel("settings")}><Settings size={20} /></button>
    </header>
    {page === "home" && <div className="np-mobile-content">
      <nav className="np-mobile-primary" aria-label="Visualizações">
        <button onClick={() => ui.setMobilePage("today")}><CalendarDays size={24} /> Meu dia</button>
        <button onClick={() => boardId ? void ui.openBoard(boardId) : ui.setPanel("boards")}><LayoutGrid size={24} /> Abrir quadro</button>
      </nav>
      <AndroidNotificationPrompt />
      <section className="np-mobile-section">
        <div className="np-mobile-section-head">
          <h2>{board ? `Widgets · ${board.name}` : "Widgets do quadro"}</h2>
          <button className="np-icon-btn" title="Escolher quadro" aria-label="Escolher quadro" onClick={() => ui.setPanel("boards")}><FolderKanban size={20} /></button>
        </div>
        {shortcuts.length === 0 && <p>Os widgets adicionados ao quadro aparecem aqui.</p>}
        {shortcuts.map((el) => <button key={el.id} className="np-mobile-shortcut" onClick={() => ui.setMobilePage({ widgetId: el.id })}>
          {widgets[el.type].icon}<span>{widgetLabel(el)}</span><ChevronRight size={18} />
        </button>)}
      </section>
    </div>}
    {page === "today" && <div className="np-mobile-content"><MyDay /></div>}
    {widget && <div className="np-mobile-widget-scroll" key={widget.id}>
      <ElementView el={widget} selected={false} editing={false} flash={false} zoom={1} />
    </div>}
  </main>;
}
