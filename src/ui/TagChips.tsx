// Seletor de tags usado nos filtros dos widgets e ao criar/editar tarefas e eventos.
// Mostra só as tags de primeiro nível; marcar uma que tem subtags abre as subtags logo abaixo dela.
// Marcar uma subtag mantém a tag-mãe marcada; desmarcar a mãe desmarca as subtags.
import { useMemo } from "react";
import { useData } from "../store/data";
import { tagTree } from "../lib/tags";
import type { ID, Tag } from "../types";
import "./TagChips.css";

/** `pick`: visual dos painéis (com bolinha de cor); sem ele, visual de filtro dos widgets. */
export function TagChips({ value, onChange, pick }: { value: ID[]; onChange: (ids: ID[]) => void; pick?: boolean }) {
  const tags = useData((s) => s.tags);
  const tree = useMemo(() => tagTree(tags), [tags]);
  const chip = (t: Tag, on: boolean, toggle: () => void) => (
    <button
      key={t.id}
      type="button"
      className={pick ? `tp-chip${on ? " on" : ""}${t.parentId ? " sub" : ""}` : `np-filter-tag${on ? " is-on" : ""}${t.parentId ? " is-sub" : ""}`}
      style={pick && on ? { background: t.color, borderColor: t.color } : { background: on ? t.color : undefined, borderColor: t.color }}
      onClick={toggle}
    >
      {pick && <span className="tp-dot" style={{ background: t.color }} />}
      {t.name}
    </button>
  );
  return (
    <>
      {tree.map(({ tag, children }) => {
        const subIds = children.map((c) => c.id);
        const on = value.includes(tag.id) || subIds.some((id) => value.includes(id));
        return (
          <div key={tag.id} className="np-tagsel">
            {chip(tag, on, () => onChange(on ? value.filter((id) => id !== tag.id && !subIds.includes(id)) : [...value, tag.id]))}
            {on && children.length > 0 && (
              <div className="np-tagsel-subs">
                {children.map((c) => {
                  const cOn = value.includes(c.id);
                  return chip(c, cOn, () => onChange(cOn ? value.filter((id) => id !== c.id) : [...new Set([...value, tag.id, c.id])]));
                })}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
