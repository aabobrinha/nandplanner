// Widget Árvore de tarefas: cada tag no topo, cada subtag é um ramo, tarefas em fila por prazo.
// Tarefas marcadas só com a tag-mãe ficam no ramo "Geral". Clique abre a tarefa; arrastar funciona como no kanban.
import "./TaskTree.css";
import { memo, useMemo, useRef } from "react";
import { useShrinkToFit } from "../lib/fitText";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { beginTaskDrag } from "../canvas/dnd";
import { daysUntil, fmt, parseDay, weekDueLabel } from "../lib/dates";
import { tagTree } from "../lib/tags";
import { TagChips } from "../ui/TagChips";
import { Check, Clock, Plus } from "lucide-react";
import type { ElementProps } from "../canvas/ElementView";
import type { ElementOf, ID, Tag, Task } from "../types";

/** Prazo mais próximo primeiro; sem prazo no fim. */
const byDue = (a: Task, b: Task) =>
  (a.due ?? "9999").localeCompare(b.due ?? "9999") || (a.dueTime ?? "99").localeCompare(b.dueTime ?? "99") || a.order - b.order;

function Node({ task }: { task: Task }) {
  const done = task.status === "feito";
  const d = task.due ? daysUntil(task.due) : null;
  const cls = done ? " is-done" : d === null ? "" : d < 0 ? " is-overdue" : d <= 2 ? " is-soon" : "";
  return (
    <div
      className={"tt-node" + cls}
      data-task-id={task.id}
      onPointerDown={(e) => beginTaskDrag(e, task.id, { onClick: () => useUi.getState().openTask(task.id) })}
    >
      {done && (
        <span className="tt-done" title="Feita">
          <Check size={12} />
        </span>
      )}
      <div className="tt-node-title">{task.title || "Sem título"}</div>
      <div className="tt-node-due">
        <Clock size={12} />
        {task.due ? task.dueKind === "week" ? weekDueLabel(task.due) : fmt(parseDay(task.due), "EEE dd/MM") + (task.dueTime ? ` ${task.dueTime}` : "") : "sem prazo"}
      </div>
    </div>
  );
}

function Branch({ label, tasks, color, tagIds }: { label?: string; tasks: Task[]; color: string; tagIds: ID[] }) {
  return (
    <div className="tt-branch" style={{ ["--tt-color" as string]: color }}>
      {label && <span className="tt-label">{label}</span>}
      <div className="tt-chain">
        {tasks.map((t) => (
          <div key={t.id} className="tt-link">
            <Node task={t} />
          </div>
        ))}
        <div className="tt-link">
          <button className="tt-add" title="Nova tarefa neste ramo" onClick={() => useUi.getState().newTask({ tagIds })}>
            <Plus size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}

function TagCard({ tag }: { tag: Tag }) {
  const ref = useRef<HTMLDivElement>(null);
  useShrinkToFit(ref, [tag.name]);
  return (
    <div ref={ref} className="tt-tag" style={{ background: tag.color }}>
      <span>{tag.name}</span>
    </div>
  );
}

function Column({ tag, subs, tasks, narrowed }: { tag: Tag; subs: Tag[]; tasks: Task[]; narrowed?: boolean }) {
  const branches = useMemo(() => {
    const subIds = new Set(subs.map((s) => s.id));
    const list = subs.map((s) => ({ key: s.id, label: s.name, tagIds: [s.id], color: s.color, tasks: tasks.filter((t) => t.tagIds.includes(s.id)).sort(byDue) }));
    const general = tasks.filter((t) => t.tagIds.includes(tag.id) && !t.tagIds.some((id) => subIds.has(id))).sort(byDue);
    if (!narrowed && (general.length || subs.length === 0)) list.unshift({ key: tag.id, label: subs.length ? "Geral" : "", tagIds: [tag.id], color: tag.color, tasks: general });
    return list;
  }, [tag, subs, tasks, narrowed]);
  return (
    <div className="tt-col">
      <TagCard tag={tag} />
      <div className="tt-stem" />
      <div className="tt-branches">
        {branches.map((b) => (
          <Branch key={b.key} label={b.label || undefined} tasks={b.tasks} color={b.color} tagIds={b.tagIds} />
        ))}
      </div>
    </div>
  );
}

export const TaskTree = memo(function TaskTree({ el }: ElementProps<ElementOf<"taskTree">>) {
  const tags = useData((s) => s.tags);
  const allTasks = useData((s) => s.tasks);
  const tree = useMemo(() => tagTree(tags), [tags]);
  const picked = el.data.tagIds ?? [];
  const showDone = !!el.data.showDone;
  const set = (patch: Partial<ElementOf<"taskTree">["data"]>) => useBoard.getState().updateData(el.id, patch as never);
  // tag marcada mostra a coluna dela; subtags marcadas restringem a coluna aos ramos delas
  const shown = tree
    .filter((n) => !picked.length || picked.includes(n.tag.id) || n.children.some((c) => picked.includes(c.id)))
    .map((n) => {
      const subs = n.children.filter((c) => picked.includes(c.id));
      return { ...n, children: subs.length ? subs : n.children, narrowed: subs.length > 0 };
    });
  const tasks = useMemo(() => Object.values(allTasks).filter((t) => showDone || t.status !== "feito"), [allTasks, showDone]);

  return (
    <div className="np-widget np-tree">
      <div className="np-widget-header">
        <span className="np-widget-title">{el.data.title || "Árvore de tarefas"}</span>
        <div className="np-kb-filters" data-interactive onPointerDown={(e) => e.stopPropagation()}>
          <TagChips value={picked} onChange={(tagIds) => set({ tagIds })} />
          <label className="np-toggle tt-toggle">
            <input type="checkbox" checked={showDone} onChange={(e) => set({ showDone: e.target.checked })} /> Mostrar feitas
          </label>
        </div>
      </div>
      <div className="tt-body" data-interactive data-scroll>
        {shown.length === 0 && <div className="tt-empty">Crie tags e subtags em Configurações para montar a árvore.</div>}
        {shown.map((n) => {
          const ids = new Set([n.tag.id, ...n.children.map((c) => c.id)]);
          return <Column key={n.tag.id} tag={n.tag} subs={n.children} narrowed={n.narrowed} tasks={tasks.filter((t) => t.tagIds.some((id) => ids.has(id)))} />;
        })}
      </div>
    </div>
  );
});
