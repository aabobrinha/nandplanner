import { addDays } from "date-fns";
import { ID, Tag, Task, TaskFilters } from "../types";
import { filterTagSet } from "./tags";
import { parseDay, toDay, today, weekKey } from "./dates";

/** Filtra tarefas; filtrar por uma tag-mãe inclui as subtags dela (ou só as subtags marcadas). */
export function filterTasks(tasks: Task[], f: TaskFilters, tags: Record<ID, Tag>): Task[] {
  const tagSet = filterTagSet(f.tagIds, tags);
  const t0 = today();
  const wk = weekKey(new Date());
  const weekEnd = toDay(addDays(parseDay(wk), 6));
  const nextWk = toDay(addDays(parseDay(wk), 7));
  const nextWkEnd = toDay(addDays(parseDay(wk), 13));
  const q = (f.search ?? "").trim().toLowerCase();
  return tasks.filter((t) => {
    if (f.tagIds.length && !t.tagIds.some((id) => tagSet.has(id))) return false;
    if (q && !(t.title.toLowerCase().includes(q) || t.notes.toLowerCase().includes(q))) return false;
    if (f.deliveryWeek && t.deliveryWeek !== f.deliveryWeek) return false;
    switch (f.due) {
      case "overdue":
        return !!t.due && t.due < t0 && t.status !== "feito";
      case "today":
        return t.due === t0;
      case "week":
        return !!t.due && t.due >= wk && t.due <= weekEnd;
      case "nextWeek":
        return !!t.due && t.due >= nextWk && t.due <= nextWkEnd;
      case "noDue":
        return !t.due;
      case "range":
        if (!t.due) return false;
        if (f.from && t.due < f.from) return false;
        if (f.to && t.due > f.to) return false;
        return true;
      default:
        return true;
    }
  });
}

export function activeFilterCount(f: TaskFilters): number {
  return (f.tagIds.length ? 1 : 0) + (f.due !== "all" ? 1 : 0) + (f.deliveryWeek ? 1 : 0) + (f.search?.trim() ? 1 : 0);
}
