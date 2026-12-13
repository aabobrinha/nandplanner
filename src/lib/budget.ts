// Planejamento de gastos por período (ex.: dia 15 de um mês ao dia 14 do seguinte).
// Mesma lógica da planilha "Calendário de Gastos Mensais":
// - Budget utilizável = budget na conta + adições − despesas fixas
// - Gasto máximo de cada dia = o que ainda resta ÷ dias que faltam
// - Dia marcado como "passou" desconta o gasto real; dia aberto desconta o próprio máximo
//   (assim o que sobrou/faltou num dia passado é redistribuído pelos dias seguintes)
import { addDays, addMonths, differenceInCalendarDays } from "date-fns";
import type { BudgetLine, BudgetPeriod } from "../types";
import { fmt, parseDay, toDay } from "./dates";
import { uid } from "./ids";

export const DEFAULT_DAY_LABELS = ["Almoço", "Jantar"];

export const sumLines = (lines: BudgetLine[] | undefined) => (lines ?? []).reduce((s, l) => s + (l.amount ?? 0), 0);

export const periodDate = (p: BudgetPeriod, i: number) => toDay(addDays(parseDay(p.start), i));
export const periodEnd = (p: BudgetPeriod) => periodDate(p, p.days - 1);

export interface BudgetDay {
  date: string;
  index: number;
  spent: number;
  max: number;
  left: number;
  passed: boolean;
}

export interface BudgetSummary {
  additions: number;
  total: number; // budget total do mês
  fixed: number;
  usable: number;
  dailyBase: number; // gasto máximo / dia (fixo, sem redistribuir)
  spent: number;
  leftover: number; // sobrou este mês
  saved: number; // economizado nos dias passados
  accumulated: number; // poupança acumulada
  days: BudgetDay[];
}

export function computePeriod(p: BudgetPeriod): BudgetSummary {
  const additions = sumLines(p.additions);
  const total = (p.account ?? 0) + additions;
  const fixed = sumLines(p.fixed);
  const usable = total - fixed;
  const n = Math.max(1, p.days);
  const dailyBase = usable / n;
  const days: BudgetDay[] = [];
  let rem = usable;
  let spent = 0;
  let saved = 0;
  for (let i = 0; i < n; i++) {
    const date = periodDate(p, i);
    const s = sumLines(p.entries[date]);
    const max = rem / (n - i);
    const passed = i < p.passedUntil;
    rem -= passed ? s : max;
    spent += s;
    if (passed) saved += dailyBase - s;
    days.push({ date, index: i, spent: s, max, left: max - s, passed });
  }
  const leftover = usable - spent;
  return { additions, total, fixed, usable, dailyBase, spent, leftover, saved, accumulated: leftover + (p.previousSavings ?? 0), days };
}

/** Linhas do dia (padrão: Almoço e Jantar em branco). */
export const dayLines = (p: BudgetPeriod, date: string): BudgetLine[] =>
  p.entries[date] ?? DEFAULT_DAY_LABELS.map((label) => ({ id: label, label, amount: null }));

export const line = (label = "", amount: number | null = null): BudgetLine => ({ id: uid(), label, amount });

export const MAX_PERIOD_DAYS = 366;

/**
 * Novo início e/ou fim do período. Os gastos ficam nas datas deles; os dias marcados como "passou"
 * continuam os mesmos (a contagem é a partir do início, então é recalculada).
 */
export function setPeriodRange(p: BudgetPeriod, start: string, end: string): BudgetPeriod | null {
  const days = differenceInCalendarDays(parseDay(end), parseDay(start)) + 1;
  if (days < 1 || days > MAX_PERIOD_DAYS) return null;
  // último dia marcado como passou (data) → posição no novo período
  let passedUntil = 0;
  if (p.passedUntil > 0) {
    const lastPassed = periodDate(p, p.passedUntil - 1);
    passedUntil = Math.min(days, Math.max(0, differenceInCalendarDays(parseDay(lastPassed), parseDay(start)) + 1));
  }
  return { ...p, start, days, passedUntil };
}

/** Duração padrão: do dia de início até a véspera do mesmo dia no mês seguinte. */
export const defaultDays = (start: string) => differenceInCalendarDays(addMonths(parseDay(start), 1), parseDay(start));

export function newPeriod(prev?: BudgetPeriod): BudgetPeriod {
  let start: string;
  if (prev) start = toDay(addDays(parseDay(prev.start), prev.days));
  else {
    const now = new Date();
    const d = new Date(now.getFullYear(), now.getMonth() - (now.getDate() >= 15 ? 0 : 1), 15);
    start = toDay(d);
  }
  const prevSum = prev ? computePeriod(prev) : null;
  return {
    id: uid(),
    start,
    days: defaultDays(start),
    account: 0,
    // adições recomeçam zeradas (mantém os nomes); despesas fixas se repetem
    additions: (prev?.additions ?? []).map((l) => line(l.label, null)),
    fixed: (prev?.fixed ?? [line("Alojamento"), line("Propina da Faculdade"), line("Plano de Celular"), line("Plano de Saúde")]).map((l) => line(l.label, l.amount)),
    previousSavings: prevSum ? Math.round(prevSum.accumulated * 100) / 100 : 0,
    entries: {},
    passedUntil: 0,
  };
}

const MONTH = (d: string) => fmt(parseDay(d), "MMM").replace(".", "");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function periodLabel(p: BudgetPeriod, withYear = true): string {
  const a = parseDay(p.start);
  const end = periodEnd(p);
  const b = parseDay(end);
  const year = withYear ? ` ${b.getFullYear()}` : "";
  return `${a.getDate()} ${cap(MONTH(p.start))} → ${b.getDate()} ${cap(MONTH(end))}${year}`;
}

export function money(v: number, currency = "€"): string {
  const s = v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency ? `${s} ${currency}` : s;
}

/** Aceita "12,50", "12.50", "1.234,5", "= 3+4,5" (soma simples). */
export function parseMoney(text: string): number | null {
  const t = text.trim().replace(/^=/, "").replace(/\s|€|R\$/g, "");
  if (!t) return null;
  const parts = t.split(/(?=[+-])/);
  let total = 0;
  for (const raw of parts) {
    let s = raw;
    if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
    const v = Number(s);
    if (!Number.isFinite(v)) return null;
    total += v;
  }
  return Math.round(total * 100) / 100;
}
