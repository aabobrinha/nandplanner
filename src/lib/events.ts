// Ocorrências de eventos (inclui eventos que se repetem).
import { addDays, differenceInCalendarDays, getDate, getDay, lastDayOfMonth } from "date-fns";
import { CalEvent } from "../types";
import { parseDay, toDay } from "./dates";

/** Duração em dias (eventos de vários dias). */
function spanDays(ev: CalEvent): number {
  return ev.endDate && ev.endDate > ev.date ? differenceInCalendarDays(parseDay(ev.endDate), parseDay(ev.date)) : 0;
}

/** O dia de início de uma ocorrência bate com a regra de repetição? */
function startsOn(ev: CalEvent, day: string): boolean {
  if (day < ev.date) return false;
  if (ev.repeatUntil && day > ev.repeatUntil) return false;
  if (ev.exceptions?.includes(day)) return false;
  if (inPause(ev, day)) return false;
  const repeat = ev.repeat ?? "none";
  if (repeat === "none") return day === ev.date;
  const d = parseDay(day);
  const base = parseDay(ev.date);
  switch (repeat) {
    case "daily":
      return true;
    case "weekdays":
      return getDay(d) !== 0 && getDay(d) !== 6;
    case "weekly":
      return differenceInCalendarDays(d, base) % 7 === 0;
    case "monthly": {
      // dia 31 em mês curto cai no último dia do mês (igual ao agendador em Rust)
      const want = getDate(base);
      const last = getDate(lastDayOfMonth(d));
      return getDate(d) === Math.min(want, last);
    }
  }
  return false;
}

/** Dia dentro de umas férias/pausa do evento (igual a `skipped` no agendador em Rust). */
export function inPause(ev: CalEvent, day: string): boolean {
  return !!ev.pauses?.some((p) => day >= p.from && day <= p.to);
}

/** O evento acontece neste dia? (considera repetição e eventos de vários dias) */
export function eventOnDay(ev: CalEvent, day: string): boolean {
  const span = spanDays(ev);
  for (let i = 0; i <= span; i++) {
    if (startsOn(ev, toDay(addDays(parseDay(day), -i)))) return true;
  }
  return false;
}

/** Dia de início da ocorrência que cobre `day` (para cancelar só ela). */
export function occurrenceStart(ev: CalEvent, day: string): string | null {
  const span = spanDays(ev);
  for (let i = 0; i <= span; i++) {
    const s = toDay(addDays(parseDay(day), -i));
    if (startsOn(ev, s)) return s;
  }
  return null;
}

export const isRecurring = (ev: CalEvent) => !!ev.repeat && ev.repeat !== "none";

export const REPEAT_OPTIONS: { id: NonNullable<CalEvent["repeat"]>; label: string }[] = [
  { id: "none", label: "Não repete" },
  { id: "daily", label: "Todo dia" },
  { id: "weekdays", label: "Dias úteis (seg–sex)" },
  { id: "weekly", label: "Toda semana" },
  { id: "monthly", label: "Todo mês" },
];
