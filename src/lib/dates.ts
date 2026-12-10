// Datas locais em texto (sem fuso), no mesmo formato lido pelo Rust.
import { addDays, format, parse, startOfWeek } from "date-fns";
import { ptBR } from "date-fns/locale";
import { create } from "zustand";

export const DAY = "yyyy-MM-dd";
export const DATETIME = "yyyy-MM-dd'T'HH:mm";

export const toDay = (d: Date) => format(d, DAY);
export const toDateTime = (d: Date) => format(d, DATETIME);
export const today = () => toDay(new Date());

// O app passa dias aberto na bandeja: quem mostra "hoje" (planner, calendário, prazos...) assina o dia
// atual por aqui e re-renderiza quando ele vira. Checa a cada minuto e ao voltar o foco (timers dormem
// com a janela escondida / o PC suspenso).
const useDay = create(() => ({ day: today() }));
const refreshDay = () => {
  const d = today();
  if (d !== useDay.getState().day) useDay.setState({ day: d });
};
if (typeof window !== "undefined") {
  setInterval(refreshDay, 60_000);
  window.addEventListener("focus", refreshDay);
  document.addEventListener("visibilitychange", refreshDay);
}
/** Dia de hoje ("YYYY-MM-DD"), que atualiza o componente quando vira o dia. */
export const useToday = () => useDay((s) => s.day);
export const nowDateTime = () => toDateTime(new Date());
export const nowSeconds = () => format(new Date(), "yyyy-MM-dd'T'HH:mm:ss");

export const parseDay = (s: string) => parse(s, DAY, new Date());
export const parseDateTime = (s: string) => parse(s.slice(0, 16), DATETIME, new Date());

/** Segunda-feira da semana de `d`. */
export const weekStart = (d: Date) => startOfWeek(d, { weekStartsOn: 1 });
export const weekKey = (d: Date) => toDay(weekStart(d));

export const fmt = (d: Date, f: string) => format(d, f, { locale: ptBR });

/** "12/12" ou "12/12 14:00" */
export function shortDue(day?: string | null, time?: string | null): string {
  if (!day) return "";
  const s = format(parseDay(day), "dd/MM");
  return time ? `${s} ${time}` : s;
}

export function weekLabel(monday: string): string {
  const a = parseDay(monday);
  const b = addDays(a, 6);
  return `${format(a, "dd/MM")} – ${format(b, "dd/MM")}`;
}

/** Prazo de semana: o `due` é o domingo da semana escolhida. */
export const weekEnd = (monday: string) => toDay(addDays(parseDay(monday), 6));

/** "esta semana", "próx. semana" ou "sem. 15/12" (segunda da semana do prazo) */
export function weekDueLabel(due: string): string {
  const wk = parseDay(weekKey(parseDay(due)));
  const n = Math.round((wk.getTime() - weekStart(new Date()).getTime()) / (7 * 86400000));
  return n === 0 ? "esta semana" : n === 1 ? "próx. semana" : "sem. " + format(wk, "dd/MM");
}

export function daysUntil(day: string): number {
  const a = parseDay(today()).getTime();
  const b = parseDay(day).getTime();
  return Math.round((b - a) / 86400000);
}
