// Widget "Metas da semana": três listas próprias (obrigações / quero fazer / se sobrar tempo),
// com prazo por dia da semana e tag. "Nova semana" guarda um resumo, tira o que foi feito e
// desmarca o que se repete toda semana; o que ficou pendente continua.
import "./WeekGoals.css";
import { memo, useEffect, useRef, useState } from "react";
import { addDays } from "date-fns";
import { ArrowLeftRight, Check, MoreHorizontal, Plus, Repeat, RotateCcw, Trash2 } from "lucide-react";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { fmt, parseDay, toDay, useToday, weekKey } from "../lib/dates";
import { uid } from "../lib/ids";
import type { ElementProps } from "../canvas/ElementView";
import type { ElementOf, GoalItem, GoalSection, GoalWeek } from "../types";
import { confirmDialog } from "../ui/ConfirmDialog";

type GoalsEl = ElementOf<"weekGoals">;
type GoalsData = GoalsEl["data"];

const SECTIONS: { id: GoalSection; label: string; hint: string }[] = [
  { id: "must", label: "Obrigações", hint: "o que precisa sair essa semana" },
  { id: "want", label: "Quero fazer", hint: "o foco que você escolheu" },
  { id: "extra", label: "Se sobrar tempo", hint: "bônus" },
];
const DAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

function patch(id: string, fn: (d: GoalsData) => Partial<GoalsData>) {
  const st = useBoard.getState();
  const cur = st.elements[id];
  if (cur?.type !== "weekGoals") return;
  st.updateData(id, fn(cur.data) as never);
}
/** Altera um item de uma lista de metas (usado também pelo planner semanal). */
export const patchItem = (elId: string, itemId: string, p: Partial<GoalItem>) =>
  patch(elId, (d) => ({ items: d.items.map((i) => (i.id === itemId ? { ...i, ...p } : i)) }));

const stopKeys = (e: React.KeyboardEvent) => e.stopPropagation();

/** Ordem na lista: pendentes primeiro, por dia (sem dia no fim); feitas embaixo. */
function sortItems(items: GoalItem[]) {
  return items
    .map((it, i) => ({ it, i }))
    .sort((a, b) => Number(a.it.done) - Number(b.it.done) || (a.it.day ?? 9) - (b.it.day ?? 9) || a.i - b.i)
    .map((x) => x.it);
}

function ItemText({ item, elId }: { item: GoalItem; elId: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null)
    return (
      <span className="np-wg-text" data-interactive onClick={() => setDraft(item.text)} title="Clique para editar">
        {item.text || <i>sem título</i>}
      </span>
    );
  const save = () => {
    const t = draft.trim();
    if (t && t !== item.text) patchItem(elId, item.id, { text: t });
    setDraft(null);
  };
  return (
    <input
      className="np-wg-edit"
      data-interactive
      autoFocus
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        stopKeys(e);
        if (e.key === "Enter") save();
        if (e.key === "Escape") setDraft(null);
      }}
    />
  );
}

function ItemMenu({ item, elId, onClose }: { item: GoalItem; elId: string; onClose: () => void }) {
  const tags = useData((s) => s.tags);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, [onClose]);
  const set = (p: Partial<GoalItem>) => patchItem(elId, item.id, p);
  const tagList = Object.values(tags).sort((a, b) => (a.parentId ? 1 : 0) - (b.parentId ? 1 : 0) || a.order - b.order);
  return (
    <div className="np-wg-menu" ref={ref} data-interactive>
      <div className="np-wg-menu-label">Prazo</div>
      <div className="np-wg-days">
        {DAYS.map((d, i) => (
          <button key={d} className={item.day === i ? "is-on" : ""} onClick={() => set({ day: item.day === i ? null : i })}>
            {d}
          </button>
        ))}
      </div>
      <div className="np-wg-menu-label">Tag</div>
      <div className="np-wg-tags">
        {tagList.map((t) => (
          <button key={t.id} className={item.tagId === t.id ? "is-on" : ""} style={{ ["--tag" as string]: t.color }} onClick={() => set({ tagId: item.tagId === t.id ? null : t.id })}>
            {t.name}
          </button>
        ))}
        {!tagList.length && <span className="np-wg-none">nenhuma tag criada</span>}
      </div>
      <div className="np-wg-menu-row">
        <button className={item.recurring ? "is-on" : ""} onClick={() => set({ recurring: !item.recurring })} title="Volta desmarcada em toda semana nova">
          <Repeat size={13} /> Toda semana
        </button>
      </div>
      <div className="np-wg-menu-row">
        {SECTIONS.filter((s) => s.id !== item.section).map((s) => (
          <button key={s.id} onClick={() => (set({ section: s.id }), onClose())}>
            <ArrowLeftRight size={13} /> {s.label}
          </button>
        ))}
      </div>
      <div className="np-wg-menu-row">
        <button className="is-danger" onClick={() => patch(elId, (d) => ({ items: d.items.filter((i) => i.id !== item.id) }))}>
          <Trash2 size={13} /> Excluir
        </button>
      </div>
    </div>
  );
}

function Item({ item, elId, isCurrentWeek, todayIdx }: { item: GoalItem; elId: string; isCurrentWeek: boolean; todayIdx: number }) {
  const [menu, setMenu] = useState(false);
  const tag = useData((s) => (item.tagId ? s.tags[item.tagId] : undefined));
  const late = isCurrentWeek && !item.done && item.day != null && item.day < todayIdx;
  const isToday = isCurrentWeek && !item.done && item.day === todayIdx;
  return (
    <div className={`np-wg-item${item.done ? " is-done" : ""}`}>
      <button className="np-wg-check" data-interactive onClick={() => patchItem(elId, item.id, { done: !item.done })} title={item.done ? "Desmarcar" : "Feito"}>
        {item.done && <Check size={13} strokeWidth={3} />}
      </button>
      <div className="np-wg-body">
        <ItemText item={item} elId={elId} />
        {(item.day != null || tag || item.recurring) && (
          <div className="np-wg-chips">
            {item.day != null && (
              <span className={`np-wg-chip is-day${late ? " is-late" : isToday ? " is-today" : ""}`} title={late ? "Passou do dia" : isToday ? "É hoje" : "Prazo"}>
                {late ? "atrasada · " : isToday ? "hoje · " : "até "}
                {DAYS[item.day]}
              </span>
            )}
            {tag && (
              <span className="np-wg-chip is-tag" style={{ ["--tag" as string]: tag.color }}>
                {tag.name}
              </span>
            )}
            {item.recurring && (
              <span className="np-wg-chip is-rep" title="Volta toda semana">
                <Repeat size={11} />
              </span>
            )}
          </div>
        )}
      </div>
      <button className="np-wg-more" data-interactive onClick={() => setMenu((m) => !m)} title="Prazo, tag, mover...">
        <MoreHorizontal size={16} />
      </button>
      {menu && <ItemMenu item={item} elId={elId} onClose={() => setMenu(false)} />}
    </div>
  );
}

function AddItem({ elId, section }: { elId: string; section: GoalSection }) {
  const [text, setText] = useState("");
  const add = () => {
    const t = text.trim();
    if (!t) return;
    patch(elId, (d) => ({ items: [...d.items, { id: uid(), text: t, section, done: false, day: null, tagId: null }] }));
    setText("");
  };
  return (
    <div className="np-wg-add" data-interactive>
      <Plus size={14} />
      <input
        value={text}
        placeholder="Adicionar…"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          stopKeys(e);
          if (e.key === "Enter") add();
          if (e.key === "Escape") e.currentTarget.blur();
        }}
        onBlur={add}
      />
    </div>
  );
}

function summary(items: GoalItem[], weekStart: string): GoalWeek {
  const z = () => ({ must: 0, want: 0, extra: 0 });
  const done = z();
  const total = z();
  for (const i of items) {
    total[i.section]++;
    if (i.done) done[i.section]++;
  }
  return { weekStart, done, total };
}

export const WeekGoals = memo(function WeekGoals({ el }: ElementProps<GoalsEl>) {
  const { items, weekStart, history = [] } = el.data;
  const now = parseDay(useToday()); // re-renderiza quando vira o dia
  const thisWeek = weekKey(now);
  const isCurrentWeek = weekStart === thisWeek;
  const todayIdx = (now.getDay() + 6) % 7;
  const range = `${fmt(parseDay(weekStart), "d MMM")} – ${fmt(addDays(parseDay(weekStart), 6), "d MMM")}`;

  const newWeek = async () => {
    const pending = items.filter((i) => !i.done && !i.recurring).length;
    const msg =
      `• O que foi feito sai da lista (fica no resumo)\n• Itens "toda semana" voltam desmarcados` +
      (pending ? `\n• ${pending} pendente(s) continuam` : "");
    if (!(await confirmDialog("Começar uma semana nova?", msg, "Começar", false))) return;
    patch(el.id, (d) => {
      const next = d.weekStart < thisWeek ? thisWeek : toDay(addDays(parseDay(d.weekStart), 7));
      return {
        weekStart: next,
        history: [...(d.history ?? []), summary(d.items, d.weekStart)].slice(-12),
        items: d.items.filter((i) => i.recurring || !i.done).map((i) => ({ ...i, done: false })),
      };
    });
  };

  const must = items.filter((i) => i.section === "must");
  const mustDone = must.filter((i) => i.done).length;

  return (
    <div className="np-widget np-wg">
      <div className="np-widget-header np-wg-header">
        <span className="np-widget-title">{el.data.title || "Metas da semana"}</span>
        <span className={`np-wg-week${isCurrentWeek ? "" : " is-old"}`} title={isCurrentWeek ? "Semana atual" : "Essa lista é de outra semana"}>
          {range}
          {!isCurrentWeek && weekStart < thisWeek && " · semana passada"}
        </span>
        {must.length > 0 && (
          <span className={`np-wg-score${mustDone === must.length ? " is-all" : ""}`}>
            {mustDone}/{must.length} obrigações
          </span>
        )}
        <div className="np-wg-actions" data-interactive>
          <button className="np-btn" onClick={newWeek} title="Fecha esta semana e começa a próxima">
            <RotateCcw size={14} /> Nova semana
          </button>
        </div>
      </div>
      <div className="np-wg-cols">
        {SECTIONS.map((s) => {
          const list = sortItems(items.filter((i) => i.section === s.id));
          const done = list.filter((i) => i.done).length;
          return (
            <div key={s.id} className={`np-wg-col is-${s.id}`}>
              <div className="np-wg-col-head">
                <div>
                  <b>{s.label}</b>
                  <small>{s.hint}</small>
                </div>
                {list.length > 0 && (
                  <span className="np-wg-count">
                    {done}/{list.length}
                  </span>
                )}
              </div>
              {list.length > 0 && (
                <div className="np-wg-bar">
                  <i style={{ width: `${(done / list.length) * 100}%` }} />
                </div>
              )}
              <div className="np-wg-list" data-scroll data-interactive>
                {list.map((it) => (
                  <Item key={it.id} item={it} elId={el.id} isCurrentWeek={isCurrentWeek} todayIdx={todayIdx} />
                ))}
                <AddItem elId={el.id} section={s.id} />
              </div>
            </div>
          );
        })}
      </div>
      {history.length > 0 && (
        <div className="np-wg-history" title="Obrigações feitas nas últimas semanas">
          <span>Semanas anteriores</span>
          {history
            .slice(-6)
            .reverse()
            .map((h) => {
              const ok = h.total.must > 0 && h.done.must === h.total.must;
              return (
                <span key={h.weekStart} className={`np-wg-past${ok ? " is-ok" : ""}`}>
                  {fmt(parseDay(h.weekStart), "d MMM")}: {h.done.must}/{h.total.must}
                  {h.total.want > 0 && ` · ${h.done.want}/${h.total.want} quero`}
                </span>
              );
            })}
        </div>
      )}
    </div>
  );
});
