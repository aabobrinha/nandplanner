// Widget Kanban no canvas: Fazer (Hoje + Backlog) · Fazendo · Feito.
// O cabeçalho arrasta o widget; colunas e cartões são interativos (data-interactive).
import { memo, useLayoutEffect, useMemo, useRef } from "react";
import { Plus } from "lucide-react";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { beginTaskDrag, useTaskDrag } from "../canvas/dnd";
import { activeFilterCount, filterTasks } from "../lib/filters";
import { weekLabel } from "../lib/dates";
import { DueFilter, ElementOf, EMPTY_FILTERS, Task, TaskFilters, TaskStatus } from "../types";
import { TaskCardView } from "./TaskCardView";
import { measureTaskRects } from "../canvas/taskRects";
import type { ElementProps } from "../canvas/ElementView";
import { TagChips } from "../ui/TagChips";
import "./kanban.css";

const DUE_OPTIONS: { id: DueFilter; label: string }[] = [
  { id: "all", label: "Qualquer prazo" },
  { id: "overdue", label: "Atrasadas" },
  { id: "today", label: "Para hoje" },
  { id: "week", label: "Esta semana" },
  { id: "nextWeek", label: "Próxima semana" },
  { id: "noDue", label: "Sem prazo" },
  { id: "range", label: "Intervalo..." },
];

function Section({ elId, status, label, tasks, big }: { elId: string; status: TaskStatus; label: string; tasks: Task[]; big?: boolean }) {
  const over = useTaskDrag((s) => s.drag?.over === `status:${status}:${elId}`);
  const add = () => {
    const f = (useBoard.getState().elements[elId] as ElementOf<"kanban"> | undefined)?.data.filters;
    // tarefa nova herda as tags filtradas, se forem de uma tag só (a mãe e/ou subtags dela)
    const ids = f?.tagIds ?? [];
    const tags = useData.getState().tags;
    const roots = new Set(ids.map((id) => tags[id]?.parentId || id));
    useUi.getState().newTask({ status, tagIds: roots.size === 1 ? [...ids] : [] });
  };
  return (
    <div className={`np-kb-section${over ? " is-over" : ""}${big ? " is-big" : ""}`} data-drop-status={status} data-interactive>
      <div className="np-kb-section-title">
        {label}
      </div>
      <div className="np-kb-cards" data-scroll>
        {tasks.map((t) => (
          <div
            key={t.id}
            data-task-id={t.id}
            className="np-kb-card"
            onPointerDown={(e) => beginTaskDrag(e, t.id, { onClick: () => useUi.getState().openTask(t.id) })}
          >
            <TaskCardView task={t} size="sm" variant="sticky" />
          </div>
        ))}
        <button className="np-kb-add" title="Nova tarefa" onClick={add}>
          <Plus size={16} />
        </button>
      </div>
    </div>
  );
}

function FilterBar({ el }: { el: ElementOf<"kanban"> }) {
  const tasks = useData((s) => s.tasks);
  const f = el.data.filters ?? EMPTY_FILTERS;
  const set = (patch: Partial<TaskFilters>) => useBoard.getState().updateData(el.id, { filters: { ...f, ...patch } } as never);
  const weeks = useMemo(() => [...new Set(Object.values(tasks).map((t) => t.deliveryWeek).filter(Boolean) as string[])].sort(), [tasks]);
  const n = activeFilterCount(f);
  return (
    <div className="np-kb-filters" data-interactive onPointerDown={(e) => e.stopPropagation()}>
      <TagChips value={f.tagIds} onChange={(tagIds) => set({ tagIds })} />
      <select value={f.due} onChange={(e) => set({ due: e.target.value as DueFilter })}>
        {DUE_OPTIONS.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      {f.due === "range" && (
        <>
          <input type="date" value={f.from ?? ""} onChange={(e) => set({ from: e.target.value || null })} />
          <span>até</span>
          <input type="date" value={f.to ?? ""} onChange={(e) => set({ to: e.target.value || null })} />
        </>
      )}
      <select value={f.deliveryWeek ?? ""} onChange={(e) => set({ deliveryWeek: e.target.value || null })}>
        <option value="">Qualquer entrega</option>
        {weeks.map((w) => (
          <option key={w} value={w}>
            Entrega: {weekLabel(w)}
          </option>
        ))}
      </select>
      <input className="np-kb-search" placeholder="Buscar..." value={f.search ?? ""} onChange={(e) => set({ search: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
      {n > 0 && (
        <button className="np-filter-clear" onClick={() => set({ ...EMPTY_FILTERS })}>
          Limpar ({n})
        </button>
      )}
    </div>
  );
}

export const Kanban = memo(function Kanban({ el }: ElementProps<ElementOf<"kanban">>) {
  const allTasks = useData((s) => s.tasks);
  const tags = useData((s) => s.tags);
  const f = el.data.filters ?? EMPTY_FILTERS;
  const by = useMemo(() => {
    const list = filterTasks(Object.values(allTasks), f, tags).sort((a, b) => a.order - b.order);
    const out: Record<TaskStatus, Task[]> = { hoje: [], backlog: [], fazendo: [], feito: [] };
    for (const t of list) out[t.status]?.push(t);
    return out;
  }, [allTasks, f, tags]);

  // mede a posição de cada cartão (setas podem prender num cartão específico)
  const rootRef = useRef<HTMLDivElement>(null);
  const elW = el.w;
  useLayoutEffect(() => {
    const node = rootRef.current;
    const wrap = (node?.closest("[data-el-id]") as HTMLElement | null) ?? node;
    if (!node || !wrap) return;
    let raf = 0;
    const measure = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        measureTaskRects(el.id, wrap, elW);
      });
    };
    measure();
    node.addEventListener("scroll", measure, true);
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    node.querySelectorAll("[data-scroll]").forEach((n) => ro.observe(n));
    return () => {
      cancelAnimationFrame(raf);
      node.removeEventListener("scroll", measure, true);
      ro.disconnect();
    };
  });

  return (
    <div className="np-kanban np-kb-miro" ref={rootRef}>
      <div className="np-widget-header">
        <span className="np-widget-title">{el.data.title || "Kanban"}</span>
        <FilterBar el={el} />
      </div>
      <div className="np-kb-columns">
        <div className="np-kb-col">
          <div className="np-kb-col-title">FAZER</div>
          <Section elId={el.id} status="hoje" label="Hoje" tasks={by.hoje} />
          <Section elId={el.id} status="backlog" label="Backlog" tasks={by.backlog} big />
        </div>
        <div className="np-kb-divider" />
        <div className="np-kb-col">
          <div className="np-kb-col-title">FAZENDO</div>
          <Section elId={el.id} status="fazendo" label="" tasks={by.fazendo} big />
        </div>
        <div className="np-kb-divider" />
        <div className="np-kb-col">
          <div className="np-kb-col-title">FEITO</div>
          <Section elId={el.id} status="feito" label="" tasks={by.feito} big />
        </div>
      </div>
    </div>
  );
});
