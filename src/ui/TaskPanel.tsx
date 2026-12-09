// Painel lateral de detalhes da tarefa (useUi.taskPanelId).
import { useEffect, useMemo } from "react";
import { addDays, nextFriday, isFriday } from "date-fns";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { useBoard } from "../store/board";
import { focusElement } from "../canvas/ops";
import { parseDay, parseDateTime, toDay, today, weekKey, weekLabel, fmt } from "../lib/dates";
import { Reminder, TASK_STATUSES, Task } from "../types";
import "./TaskPanel.css";

const stop = (e: React.KeyboardEvent) => e.stopPropagation();

function describeReminder(r: Reminder): string {
  if (r.relative) {
    const { days, time } = r.relative;
    if (days === 0) return `No dia do prazo às ${time}`;
    return `${days} ${days === 1 ? "dia" : "dias"} antes às ${time}`;
  }
  if (r.at) return fmt(parseDateTime(r.at), "dd/MM/yyyy 'às' HH:mm");
  return "Sem horário";
}

function fmtStamp(s?: string) {
  if (!s) return "";
  try {
    return fmt(parseDateTime(s), "dd/MM/yyyy HH:mm");
  } catch {
    return s;
  }
}

export function TaskPanel() {
  const id = useUi((s) => s.taskPanelId);
  const task = useData((s) => (id ? s.tasks[id] : undefined));
  const close = () => useUi.getState().openTask(null);

  useEffect(() => {
    if (!id) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id]);

  // fecha se a tarefa deixou de existir
  useEffect(() => {
    if (id && !task && useData.getState().ready) close();
  }, [id, task]);

  if (!id || !task) return null;
  return <TaskPanelBody task={task} onClose={close} />;
}

function TaskPanelBody({ task, onClose }: { task: Task; onClose: () => void }) {
  const tags = useData((s) => s.tags);
  const reminders = useData((s) => s.reminders);
  const reminderNext = useData((s) => s.reminderNext);
  const elements = useBoard((s) => s.elements);
  const upd = (patch: Partial<Task>) => useData.getState().updateTask(task.id, patch);

  const sortedTags = useMemo(() => Object.values(tags).sort((a, b) => a.order - b.order), [tags]);
  const taskReminders = useMemo(
    () => Object.values(reminders).filter((r) => r.target.kind === "task" && r.target.id === task.id),
    [reminders, task.id],
  );
  const cardEl = useMemo(
    () => Object.values(elements).find((e) => e.type === "taskCard" && (e.data as { taskId: string }).taskId === task.id),
    [elements, task.id],
  );

  const weeks = useMemo(() => {
    const base = parseDay(weekKey(new Date()));
    const list = Array.from({ length: 9 }, (_, i) => toDay(addDays(base, i * 7)));
    if (task.deliveryWeek && !list.includes(task.deliveryWeek)) list.unshift(task.deliveryWeek);
    return list;
  }, [task.deliveryWeek]);

  const setDue = (d: string | null) => upd({ due: d, dueTime: d ? task.dueTime : null });
  const friday = () => {
    const n = new Date();
    return toDay(isFriday(n) ? n : nextFriday(n));
  };
  const toggleTag = (tid: string) =>
    upd({ tagIds: task.tagIds.includes(tid) ? task.tagIds.filter((x) => x !== tid) : [...task.tagIds, tid] });

  const addRel = (days: number) =>
    useData.getState().upsertReminder({
      title: "",
      target: { kind: "task", id: task.id },
      relative: { days, time: "09:00" },
      notify: true,
      fullscreen: false,
      sound: true,
    });

  const remove = () => {
    if (!confirm(`Excluir a tarefa "${task.title || "Sem título"}"?`)) return;
    useData.getState().deleteTask(task.id);
    onClose();
  };

  return (
    <div className="np-panel task-panel" onKeyDown={stop}>
      <div className="np-panel-header">
        <span>Tarefa</span>
        <button className="np-icon-btn" onClick={onClose} title="Fechar (Esc)">
          ✕
        </button>
      </div>
      <div className="np-panel-body">
        <input
          className="tp-title"
          value={task.title}
          placeholder="Título da tarefa"
          onChange={(e) => upd({ title: e.target.value })}
          onKeyDown={stop}
        />

        <div className="tp-section">
          <div className="tp-label">Status</div>
          <div className="tp-seg">
            {TASK_STATUSES.map((s) => (
              <button
                key={s.id}
                className={task.status === s.id ? "active" : ""}
                onClick={() => task.status !== s.id && useData.getState().moveTask(task.id, s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="tp-section">
          <div className="tp-label">Tags</div>
          <div className="tp-chips">
            {sortedTags.length === 0 && <span className="tp-hint">Nenhuma tag criada (Configurações).</span>}
            {sortedTags.map((t) => {
              const on = task.tagIds.includes(t.id);
              return (
                <button
                  key={t.id}
                  className={"tp-chip" + (on ? " on" : "")}
                  style={on ? { background: t.color } : { borderColor: t.color }}
                  onClick={() => toggleTag(t.id)}
                >
                  <span className="tp-dot" style={{ background: t.color }} />
                  {t.name}
                </button>
              );
            })}
          </div>
        </div>

        <div className="tp-section">
          <div className="tp-label">Prazo</div>
          <div className="np-row">
            <input
              type="date"
              className="tp-input"
              value={task.due ?? ""}
              onChange={(e) => setDue(e.target.value || null)}
              onKeyDown={stop}
            />
            <input
              type="time"
              className="tp-input"
              value={task.dueTime ?? ""}
              disabled={!task.due}
              onChange={(e) => upd({ dueTime: e.target.value || null })}
              onKeyDown={stop}
            />
          </div>
          <div className="tp-quick">
            <button onClick={() => setDue(today())}>Hoje</button>
            <button onClick={() => setDue(toDay(addDays(new Date(), 1)))}>Amanhã</button>
            <button onClick={() => setDue(friday())}>Sexta</button>
            <button onClick={() => setDue(null)} disabled={!task.due}>
              Limpar
            </button>
          </div>
        </div>

        <div className="tp-section">
          <div className="tp-label">Semana de entrega</div>
          <div className="np-row">
            <select
              className="tp-input tp-grow"
              value={task.deliveryWeek ?? ""}
              onChange={(e) => upd({ deliveryWeek: e.target.value || null })}
              onKeyDown={stop}
            >
              <option value="">Nenhuma</option>
              {weeks.map((w, i) => (
                <option key={w} value={w}>
                  {weekLabel(w)}
                  {w === weekKey(new Date()) ? " (esta semana)" : i === 1 ? " (próxima)" : ""}
                </option>
              ))}
            </select>
            <button
              className="tp-small"
              disabled={!task.due}
              title={task.due ? "" : "Defina um prazo primeiro"}
              onClick={() => task.due && upd({ deliveryWeek: weekKey(parseDay(task.due)) })}
            >
              Usar semana do prazo
            </button>
          </div>
        </div>

        <div className="tp-section">
          <div className="tp-label">Dia no planner</div>
          <div className="np-row">
            <input
              type="date"
              className="tp-input tp-grow"
              value={task.plannedDay ?? ""}
              onChange={(e) => upd({ plannedDay: e.target.value || null })}
              onKeyDown={stop}
            />
            <button className="tp-small" disabled={!task.plannedDay} onClick={() => upd({ plannedDay: null })}>
              Limpar
            </button>
          </div>
        </div>

        <div className="tp-section">
          <div className="tp-label">Anotações</div>
          <textarea
            className="tp-input tp-notes"
            value={task.notes}
            placeholder="Anotações…"
            onChange={(e) => upd({ notes: e.target.value })}
            onKeyDown={stop}
          />
        </div>

        <div className="tp-section">
          <div className="tp-label">Lembretes</div>
          {taskReminders.length === 0 && <div className="tp-hint">Nenhum lembrete para esta tarefa.</div>}
          {taskReminders.map((r) => {
            const next = reminderNext[r.id];
            return (
              <div key={r.id} className={"tp-rem" + (r.enabled ? "" : " off")}>
                <div className="tp-rem-main">
                  <div className="tp-rem-desc">{describeReminder(r)}</div>
                  <div className="tp-hint">
                    {next ? `Próximo: ${fmt(parseDateTime(next), "dd/MM HH:mm")}` : r.enabled ? "Sem disparo pendente" : "Desativado"}
                  </div>
                </div>
                <span className="tp-icons">
                  {r.notify && <span title="Notificação">🔔</span>}
                  {r.fullscreen && <span title="Tela cheia">🖥️</span>}
                  {r.sound && <span title="Som">🔊</span>}
                </span>
                <input
                  type="checkbox"
                  title={r.enabled ? "Desativar" : "Ativar"}
                  checked={r.enabled}
                  onChange={(e) => useData.getState().upsertReminder({ id: r.id, title: r.title, enabled: e.target.checked })}
                />
                <button
                  className="np-icon-btn"
                  title="Excluir lembrete"
                  onClick={() => useData.getState().deleteReminder(r.id)}
                >
                  🗑
                </button>
              </div>
            );
          })}
          <div className="tp-quick">
            <button disabled={!task.due} onClick={() => addRel(1)}>
              1 dia antes
            </button>
            <button disabled={!task.due} onClick={() => addRel(2)}>
              2 dias antes
            </button>
            <button disabled={!task.due} onClick={() => addRel(0)}>
              No dia
            </button>
            <button onClick={() => useUi.getState().openReminder({ target: { kind: "task", id: task.id } })}>
              Personalizar…
            </button>
          </div>
          {!task.due && <div className="tp-hint">Defina um prazo para usar lembretes relativos.</div>}
        </div>

        {cardEl && (
          <button className="tp-small tp-wide" onClick={() => focusElement(cardEl.id)}>
            📍 Mostrar no quadro
          </button>
        )}

        <div className="tp-footer">
          <button className="np-btn danger" onClick={remove}>
            Excluir tarefa
          </button>
          <div className="tp-hint">
            Criada em {fmtStamp(task.createdAt)}
            <br />
            Atualizada em {fmtStamp(task.updatedAt)}
          </div>
        </div>
      </div>
    </div>
  );
}
