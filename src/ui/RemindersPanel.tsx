// Lista de todos os lembretes.
import { addDays, isSameDay } from "date-fns";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { fmt, parseDateTime } from "../lib/dates";
import type { Reminder, Repeat } from "../types";
import "./reminders.css";
import { Bell, Monitor, Pencil, Trash2, Volume2, X } from "lucide-react";
import { confirmDialog } from "./ConfirmDialog";

export const REPEAT_LABEL: Record<Repeat, string> = {
  none: "Não repetir",
  daily: "Todo dia",
  weekdays: "Dias úteis",
  weekly: "Toda semana",
  monthly: "Todo mês",
};

/** "hoje 14:00", "amanhã 09:00", "sex 12/12 09:00" */
export function friendlyTime(s?: string | null): string {
  if (!s) return "—";
  const d = parseDateTime(s);
  if (isNaN(d.getTime())) return "—";
  const now = new Date();
  const hm = fmt(d, "HH:mm");
  if (isSameDay(d, now)) return `hoje ${hm}`;
  if (isSameDay(d, addDays(now, 1))) return `amanhã ${hm}`;
  if (isSameDay(d, addDays(now, -1))) return `ontem ${hm}`;
  return `${fmt(d, "EEE dd/MM")} ${hm}`;
}

export function RemindersPanel() {
  const panel = useUi((s) => s.panel);
  const reminders = useData((s) => s.reminders);
  const next = useData((s) => s.reminderNext);
  const tasks = useData((s) => s.tasks);

  if (panel !== "reminders") return null;

  const all = Object.values(reminders);
  const upcoming = all
    .filter((r) => r.enabled && next[r.id])
    .sort((a, b) => (next[a.id] ?? "").localeCompare(next[b.id] ?? ""));
  const others = all
    .filter((r) => !(r.enabled && next[r.id]))
    .sort((a, b) => (b.lastFired ?? b.createdAt).localeCompare(a.lastFired ?? a.createdAt));

  const row = (r: Reminder) => {
    const task = r.target.kind === "task" && r.target.id ? tasks[r.target.id] : null;
    const title = r.title || task?.title || "Lembrete";
    const where = r.target.kind === "task" ? (task ? `Tarefa: ${task.title}` : "Tarefa removida") : r.target.kind === "element"
          ? "Item do quadro"
          : r.target.kind === "event"
            ? `Evento${r.eventOffset ? ` · ${r.eventOffset >= 60 ? `${Math.floor(r.eventOffset / 60)}h${r.eventOffset % 60 ? String(r.eventOffset % 60).padStart(2, "0") : ""}` : `${r.eventOffset} min`} antes` : ""}${r.repeat !== "none" ? " · repete" : ""}`
            : "Solto";
    const nx = next[r.id];
    return (
      <div className={`rem-row${r.enabled ? "" : " off"}`} key={r.id}>
        <div className="main">
          <div className="ttl">{title}</div>
          <div className="meta">
            <span className="when">{r.enabled && nx ? friendlyTime(nx) : r.lastFired ? `disparou ${friendlyTime(r.lastFired)}` : "—"}</span>
            {r.repeat !== "none" && ` · ${REPEAT_LABEL[r.repeat]}`} · {where}{" "}
            <span className="rem-icons">
              {r.notify && <Bell size={13} />}
              {r.fullscreen && <Monitor size={13} />}
              {r.sound && <Volume2 size={13} />}
            </span>
          </div>
        </div>
        <input
          type="checkbox"
          title={r.enabled ? "Desativar" : "Ativar"}
          checked={r.enabled}
          onChange={(e) => useData.getState().upsertReminder({ id: r.id, title: r.title, enabled: e.target.checked })}
        />
        <button className="np-icon-btn" title="Editar" onClick={() =>
            r.target.kind === "event" && r.target.id
              ? useUi.getState().openEvent({ id: r.target.id })
              : useUi.getState().openReminder({ id: r.id })
          }>
          <Pencil size={16} />
        </button>
        <button
          className="np-icon-btn"
          title="Excluir"
          onClick={async () => {
            if (await confirmDialog(`Excluir o lembrete "${title}"?`)) useData.getState().deleteReminder(r.id);
          }}
        >
          <Trash2 size={18} />
        </button>
      </div>
    );
  };

  return (
    <div className="np-panel">
      <div className="np-panel-header">
        <span>Lembretes</span>
        <button className="np-icon-btn" onClick={() => useUi.getState().setPanel(null)} title="Fechar">
          <X size={18} />
        </button>
      </div>
      <div className="np-panel-body">
        <button className="np-btn primary" onClick={() => useUi.getState().openReminder({ target: { kind: "none" } })}>
          + Novo lembrete
        </button>
        <div className="rem-group">Próximos</div>
        <div className="rem-list">
          {upcoming.map(row)}
          {upcoming.length === 0 && <div className="rem-empty">Nenhum lembrete agendado.</div>}
        </div>
        {others.length > 0 && (
          <>
            <div className="rem-group">Desativados / já disparados</div>
            <div className="rem-list">{others.map(row)}</div>
          </>
        )}
      </div>
    </div>
  );
}
