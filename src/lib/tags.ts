// Tags e subtags (Tag.parentId). Uma tarefa marcada só com a subtag pertence também à tag-mãe.
import { ID, Tag } from "../types";

const byOrder = (a: Tag, b: Tag) => a.order - b.order || a.name.localeCompare(b.name, "pt-BR");

/** Tags de primeiro nível com as subtags de cada uma (ordenadas). */
export function tagTree(tags: Record<ID, Tag>): { tag: Tag; children: Tag[] }[] {
  const all = Object.values(tags);
  // subtag cuja mãe sumiu vira tag de primeiro nível
  const isRoot = (t: Tag) => !t.parentId || !tags[t.parentId];
  return all
    .filter(isRoot)
    .sort(byOrder)
    .map((tag) => ({ tag, children: all.filter((c) => c.parentId === tag.id).sort(byOrder) }));
}

/** Lista plana na ordem da árvore (mãe, depois as subtags). */
export function flatTags(tags: Record<ID, Tag>): Tag[] {
  return tagTree(tags).flatMap((n) => [n.tag, ...n.children]);
}

/**
 * Tags aceitas por um filtro (TagChips): tag-mãe marcada sozinha = ela + todas as subtags;
 * com subtags marcadas, só elas (a mãe vem junto marcada, mas não amplia o filtro).
 */
export function filterTagSet(ids: ID[], tags: Record<ID, Tag>): Set<ID> {
  const out = new Set<ID>();
  for (const id of ids) {
    if (tags[id]?.parentId) {
      out.add(id);
      continue;
    }
    const subs = Object.values(tags).filter((t) => t.parentId === id).map((t) => t.id);
    if (subs.some((s) => ids.includes(s))) continue;
    out.add(id);
    subs.forEach((s) => out.add(s));
  }
  return out;
}

/** "NAND / PROG" para subtags, "NAND" para tags. */
export function tagLabel(t: Tag, tags: Record<ID, Tag>): string {
  const p = t.parentId ? tags[t.parentId] : undefined;
  return p ? `${p.name} / ${t.name}` : t.name;
}

/** Tag de primeiro nível de uma tag (ela mesma, se não for subtag). */
export function rootOf(t: Tag, tags: Record<ID, Tag>): Tag {
  return (t.parentId && tags[t.parentId]) || t;
}
