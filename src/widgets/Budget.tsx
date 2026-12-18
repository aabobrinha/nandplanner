// Widget "Gastos do mês": calendário do período com teto diário que se redistribui,
// painel do mês (budget, adições, despesas fixas, resumo) e histórico de períodos.
// Mesma lógica da planilha de gastos — ver src/lib/budget.ts.
import "./Budget.css";
import { memo, useEffect, useMemo, useState } from "react";
import { addDays } from "date-fns";
import { Check, ChevronLeft, ChevronRight, History, Plus, Trash2, X } from "lucide-react";
import { useBoard } from "../store/board";
import { fmt, parseDay, today, toDay, useToday, weekStart } from "../lib/dates";
import { BudgetDay, computePeriod, dayLines, line, MAX_PERIOD_DAYS, money, newPeriod, parseMoney, periodEnd, periodLabel, setPeriodRange } from "../lib/budget";
import type { BudgetLine, BudgetPeriod, ElementOf } from "../types";
import type { ElementProps } from "../canvas/ElementView";
import { confirmDialog } from "../ui/ConfirmDialog";

type BudgetEl = ElementOf<"budget">;
const WEEKDAYS = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];
const stop = (e: React.KeyboardEvent<HTMLInputElement>) => {
  e.stopPropagation();
  if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
};
const num = (v: number) => money(v, "");

/** Lê sempre o estado mais novo do elemento (evita sobrescrever com dados velhos). */
function patchBudget(id: string, fn: (d: BudgetEl["data"]) => Partial<BudgetEl["data"]>) {
  const st = useBoard.getState();
  const cur = st.elements[id];
  if (cur?.type !== "budget") return;
  st.updateData(id, fn(cur.data) as never);
}
function patchPeriod(id: string, periodId: string, fn: (p: BudgetPeriod) => BudgetPeriod) {
  patchBudget(id, (d) => ({ periods: d.periods.map((p) => (p.id === periodId ? fn(p) : p)) }));
}

// ---------------- campos ----------------

function MoneyInput({ value, onCommit, className = "", placeholder = "" }: { value: number | null; onCommit: (v: number | null) => void; className?: string; placeholder?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value == null ? "" : num(value));
  return (
    <input
      data-interactive
      className={`np-bd-money ${className}`}
      inputMode="decimal"
      value={shown}
      placeholder={placeholder}
      onFocus={(e) => {
        setDraft(value == null ? "" : String(value).replace(".", ","));
        requestAnimationFrame(() => e.target.select());
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null) {
          const v = parseMoney(draft);
          if (v !== value && !(draft.trim() && v === null)) onCommit(v);
        }
        setDraft(null);
      }}
      onKeyDown={stop}
    />
  );
}

function TextInput({ value, onCommit, className = "", placeholder = "" }: { value: string; onCommit: (v: string) => void; className?: string; placeholder?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      data-interactive
      className={`np-bd-label ${className}`}
      value={draft ?? value}
      placeholder={placeholder}
      onFocus={() => setDraft(value)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== value) onCommit(draft);
        setDraft(null);
      }}
      onKeyDown={stop}
    />
  );
}

/** Lista editável de linhas (nome + valor). */
function Lines({ lines, onChange, addLabel, compact }: { lines: BudgetLine[]; onChange: (l: BudgetLine[]) => void; addLabel: string; compact?: boolean }) {
  const set = (i: number, patch: Partial<BudgetLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <div className={`np-bd-lines${compact ? " is-compact" : ""}`}>
      {lines.map((l, i) => (
        <div key={l.id} className="np-bd-line">
          <TextInput value={l.label} placeholder={compact ? "" : "Nome"} onCommit={(label) => set(i, { label })} />
          <MoneyInput value={l.amount} placeholder={compact ? "—" : "0,00"} onCommit={(amount) => set(i, { amount })} />
          <button data-interactive className="np-bd-x" title="Remover" onClick={() => onChange(lines.filter((_, j) => j !== i))}>
            <X size={12} />
          </button>
        </div>
      ))}
      <button data-interactive className="np-bd-add" onClick={() => onChange([...lines, line()])}>
        <Plus size={12} /> {addLabel}
      </button>
    </div>
  );
}

// ---------------- calendário ----------------

const WD_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

const DayCell = memo(function DayCell({ elId, period, day, lines, isToday }: { elId: string; period: BudgetPeriod; day: BudgetDay; lines: BudgetLine[]; isToday: boolean }) {
  const d = parseDay(day.date);
  const setLines = (next: BudgetLine[]) => patchPeriod(elId, period.id, (p) => ({ ...p, entries: { ...p.entries, [day.date]: next } }));
  const togglePassed = () =>
    patchPeriod(elId, period.id, (p) => ({ ...p, passedUntil: day.index < p.passedUntil ? day.index : day.index + 1 }));
  const over = day.left < -0.004;
  return (
    <div className={`np-bd-day${day.passed ? ` is-passed ${over ? "is-over" : "is-under"}` : ""}${isToday ? " is-today" : ""}`} data-interactive>
      <div className="np-bd-date">
        <b>{d.getDate()}</b>
        <span>{fmt(d, "MMM").replace(".", "")}</span>
        {isToday && <em>hoje</em>}
        <i className={`np-bd-wd${d.getDay() === 0 || d.getDay() === 6 ? " is-weekend" : ""}`}>{WD_SHORT[d.getDay()]}</i>
      </div>
      <div className="np-bd-max">máx {num(day.max)} €</div>
      <button
        className="np-bd-pass"
        onClick={togglePassed}
        title={day.passed ? "Desmarcar (e os dias seguintes)" : "Marcar o dia como encerrado (marca também os anteriores)"}
      >
        <span>{day.passed ? "Passou" : "Passou?"}</span>
        <i className="np-bd-check">{day.passed && <Check size={11} strokeWidth={3} />}</i>
      </button>
      <Lines lines={lines} onChange={setLines} addLabel="gasto" compact />
      <div className={`np-bd-left${over ? " is-over" : ""}`}>
        {over ? "−" : "+"}
        {num(Math.abs(day.left))}
      </div>
    </div>
  );
});

function Calendar({ el, period, days }: { el: BudgetEl; period: BudgetPeriod; days: BudgetDay[] }) {
  const t = today();
  const first = weekStart(parseDay(period.start));
  const lastDay = parseDay(periodEnd(period));
  const cells: (BudgetDay | string)[] = [];
  const byDate = new Map(days.map((d) => [d.date, d]));
  for (let d = first; d <= lastDay || cells.length % 7 !== 0; d = addDays(d, 1)) {
    const key = toDay(d);
    cells.push(byDate.get(key) ?? key);
  }
  return (
    <div className="np-bd-cal">
      {WEEKDAYS.map((w) => (
        <div key={w} className="np-bd-wd">
          {w}
        </div>
      ))}
      {cells.map((c) =>
        typeof c === "string" ? (
          <div key={c} className="np-bd-day is-out" />
        ) : (
          <DayCell key={c.date} elId={el.id} period={period} day={c} lines={dayLines(period, c.date)} isToday={c.date === t} />
        ),
      )}
    </div>
  );
}

// ---------------- painel ----------------

function Row({ label, value, tone, strong }: { label: string; value: number; tone?: "good" | "bad" | "max"; strong?: boolean }) {
  return (
    <div className={`np-bd-row${tone ? ` is-${tone}` : ""}${strong ? " is-strong" : ""}`}>
      <span>{label}</span>
      <b>{money(value)}</b>
    </div>
  );
}

/** Dias no verde/vermelho (só os que já passaram) e a média de cada lado. */
/** Início e fim do período (datas exatas). Mudar o início mantém o fim; o fim não pode vir antes do início. */
function RangeFields({ period, onChange }: { period: BudgetPeriod; onChange: (p: BudgetPeriod) => void }) {
  const end = periodEnd(period);
  const [error, setError] = useState<string | null>(null);
  const apply = (start: string, endDay: string) => {
    if (!start || !endDay) return;
    const next = setPeriodRange(period, start, endDay);
    if (!next) {
      setError(endDay < start ? "O fim precisa ser no início ou depois dele." : `O período pode ter no máximo ${MAX_PERIOD_DAYS} dias.`);
      return;
    }
    setError(null);
    onChange(next);
  };
  return (
    <>
      <div className="np-bd-field">
        <span>Início</span>
        <input type="date" value={period.start} max={end} onChange={(e) => apply(e.target.value, end)} onKeyDown={(e) => e.stopPropagation()} />
      </div>
      <div className="np-bd-field">
        <span>Fim</span>
        <input type="date" value={end} min={period.start} onChange={(e) => apply(period.start, e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
      </div>
      <div className={`np-bd-range-hint${error ? " is-error" : ""}`}>{error ?? `${period.days} ${period.days === 1 ? "dia" : "dias"} · ${periodLabel(period)}`}</div>
    </>
  );
}

function DayStats({ days }: { days: BudgetDay[] }) {
  const passed = days.filter((d) => d.passed);
  const green = passed.filter((d) => d.left >= -0.004);
  const red = passed.filter((d) => d.left < -0.004);
  const avg = (l: BudgetDay[]) => (l.length ? l.reduce((t, d) => t + Math.abs(d.left), 0) / l.length : 0);
  return (
    <section className="np-bd-stats">
      <h4>Dias ({passed.length} passados)</h4>
      <div className="np-bd-stat-grid">
        <div className="np-bd-stat is-good">
          <b>{green.length}</b>
          <span>dias no verde</span>
          <em>média +{num(avg(green))} €</em>
          <small>economizado por dia</small>
        </div>
        <div className="np-bd-stat is-bad">
          <b>{red.length}</b>
          <span>dias no vermelho</span>
          <em>média −{num(avg(red))} €</em>
          <small>estourado por dia</small>
        </div>
      </div>
      {passed.length > 0 && (
        <div className="np-bd-stat-bar" title={`${green.length} no verde · ${red.length} no vermelho`}>
          <i className="is-good" style={{ flex: green.length }} />
          <i className="is-bad" style={{ flex: red.length }} />
        </div>
      )}
    </section>
  );
}

function Panel({ el, period, s }: { el: BudgetEl; period: BudgetPeriod; s: ReturnType<typeof computePeriod> }) {
  const set = (patch: Partial<BudgetPeriod>) => patchPeriod(el.id, period.id, (p) => ({ ...p, ...patch }));
  return (
    <div className="np-bd-panel" data-interactive data-scroll>
      <div className="np-bd-kpis">
        <div className="np-bd-kpi">
          <span>Utilizável</span>
          <b>{money(s.usable)}</b>
        </div>
        <div className="np-bd-kpi is-max">
          <span>Máx / dia</span>
          <b>{money(s.dailyBase)}</b>
        </div>
        <div className="np-bd-kpi">
          <span>Gasto</span>
          <b>{money(s.spent)}</b>
        </div>
        <div className={`np-bd-kpi ${s.saved < 0 ? "is-bad" : "is-good"}`}>
          <span>Economizado</span>
          <b>
            {s.saved < 0 ? "−" : "+"}
            {money(Math.abs(s.saved))}
          </b>
        </div>
      </div>
      <section>
        <h4>Período</h4>
        <RangeFields period={period} onChange={(p) => patchPeriod(el.id, period.id, () => p)} />
      </section>
      <section>
        <h4>Budget</h4>
        <div className="np-bd-field">
          <span>Budget na conta</span>
          <MoneyInput value={period.account} onCommit={(v) => set({ account: v ?? 0 })} />
        </div>
        <div className="np-bd-sub">Adições ao budget</div>
        <Lines lines={period.additions} onChange={(additions) => set({ additions })} addLabel="adição" />
        <Row label="Budget total do mês" value={s.total} strong />
      </section>
      <section>
        <h4>Despesas fixas</h4>
        <Lines lines={period.fixed} onChange={(fixed) => set({ fixed })} addLabel="despesa fixa" />
        <Row label="Total despesas fixas" value={s.fixed} strong />
      </section>
      <section>
        <h4>Resumo</h4>
        <Row label="Budget utilizável" value={s.usable} />
        <Row label="Total gasto" value={s.spent} />
        <Row label="Sobrou este período" value={s.leftover} tone={s.leftover < 0 ? "bad" : "good"} strong />
        <Row label="Economizado (dias passados)" value={s.saved} tone={s.saved < 0 ? "bad" : undefined} />
        <div className="np-bd-field">
          <span>Poupanças anteriores</span>
          <MoneyInput value={period.previousSavings} onCommit={(v) => set({ previousSavings: v ?? 0 })} />
        </div>
        <Row label="Poupança acumulada" value={s.accumulated} tone={s.accumulated < 0 ? "bad" : "good"} strong />
      </section>
      <p className="np-bd-hint">
        Marque <b>Passou?</b> quando o dia terminar: o que sobrou ou faltou é redistribuído pelos dias seguintes. Nos valores dá para somar: <code>12,5+3</code>.
      </p>
      <DayStats days={s.days} />
    </div>
  );
}

// ---------------- histórico ----------------

function HistoryView({ el, open }: { el: BudgetEl; open: (id: string) => void }) {
  const rows = [...el.data.periods].sort((a, b) => a.start.localeCompare(b.start)).map((p) => ({ p, s: computePeriod(p) }));
  const total = rows.reduce((t, r) => t + r.s.leftover, 0);
  const remove = async (p: BudgetPeriod) => {
    if (!(await confirmDialog(`Excluir o período ${periodLabel(p)}?`))) return;
    patchBudget(el.id, (d) => {
      const periods = d.periods.filter((x) => x.id !== p.id);
      return { periods, currentId: d.currentId === p.id ? (periods[periods.length - 1]?.id ?? null) : d.currentId };
    });
  };
  return (
    <div className="np-bd-history" data-interactive data-scroll>
      <table>
        <thead>
          <tr>
            <th>Período</th>
            <th>Budget na conta</th>
            <th>Adições</th>
            <th>Despesas fixas</th>
            <th>Utilizável</th>
            <th>Total gasto</th>
            <th>Sobrou</th>
            <th>Poupanças anteriores</th>
            <th>Poupança acumulada</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map(({ p, s }) => (
            <tr key={p.id} className={p.id === el.data.currentId ? "is-current" : ""} onClick={() => open(p.id)} title="Abrir este período">
              <td>{periodLabel(p)}</td>
              <td>{money(p.account)}</td>
              <td>{money(s.additions)}</td>
              <td>{money(s.fixed)}</td>
              <td>{money(s.usable)}</td>
              <td>{money(s.spent)}</td>
              <td className={s.leftover < 0 ? "is-bad" : "is-good"}>{money(s.leftover)}</td>
              <td>{money(p.previousSavings)}</td>
              <td className={s.accumulated < 0 ? "is-bad" : "is-good"}>{money(s.accumulated)}</td>
              <td>
                <button
                  className="np-bd-x"
                  title="Excluir período"
                  onClick={(e) => {
                    e.stopPropagation();
                    remove(p);
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={6}>Total acumulado (soma do que sobrou)</td>
            <td className={total < 0 ? "is-bad" : "is-good"}>{money(total)}</td>
            <td colSpan={3} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

// ---------------- widget ----------------

export const Budget = memo(function Budget({ el }: ElementProps<BudgetEl>) {
  const periods = useMemo(() => [...el.data.periods].sort((a, b) => a.start.localeCompare(b.start)), [el.data.periods]);
  const t = useToday();
  const current =
    periods.find((p) => p.id === el.data.currentId) ?? periods.find((p) => p.start <= t && periodEnd(p) >= t) ?? periods[periods.length - 1] ?? null;
  const view = el.data.view ?? "month";
  const s = useMemo(() => (current ? computePeriod(current) : null), [current]);

  // primeiro uso: cria o período atual
  useEffect(() => {
    if (!el.data.periods.length) {
      const p = newPeriod();
      patchBudget(el.id, () => ({ periods: [p], currentId: p.id }));
    }
  }, [el.id, el.data.periods.length]);

  const idx = current ? periods.indexOf(current) : -1;
  const go = (id: string) => patchBudget(el.id, () => ({ currentId: id, view: "month" }));
  const addNext = () => {
    const last = periods[periods.length - 1];
    const p = newPeriod(last);
    patchBudget(el.id, (d) => ({ periods: [...d.periods, p], currentId: p.id, view: "month" }));
  };

  return (
    <div className="np-widget np-budget">
      <div className="np-widget-header">
        <span className="np-widget-title">{el.data.title || "Gastos do mês"}</span>
        {current && view === "month" && (
          <div className="np-bd-nav" data-interactive>
            <button className="np-icon-btn" disabled={idx <= 0} onClick={() => go(periods[idx - 1].id)} title="Período anterior">
              <ChevronLeft size={16} />
            </button>
            <span className="np-bd-period">{periodLabel(current)}</span>
            <button className="np-icon-btn" disabled={idx >= periods.length - 1} onClick={() => go(periods[idx + 1].id)} title="Próximo período">
              <ChevronRight size={16} />
            </button>
          </div>
        )}
        <div className="np-bd-actions" data-interactive>
          <button className="np-btn" onClick={addNext} title="Cria o período seguinte (despesas fixas e poupança são levadas)">
            <Plus size={14} /> Novo período
          </button>
          <button className={`np-btn${view === "history" ? " primary" : ""}`} onClick={() => patchBudget(el.id, () => ({ view: view === "history" ? "month" : "history" }))}>
            <History size={14} /> Histórico
          </button>
        </div>
      </div>
      {view === "history" ? (
        <HistoryView el={el} open={go} />
      ) : current && s ? (
        <div className="np-bd-body">
          <div className="np-bd-cal-wrap" data-scroll>
            <Calendar el={el} period={current} days={s.days} />
          </div>
          <Panel el={el} period={current} s={s} />
        </div>
      ) : null}
    </div>
  );
});

