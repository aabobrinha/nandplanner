// Tarefas: painel lateral de detalhes (useUi.taskPanelId) e modal de nova tarefa (useUi.taskDialog).
// Os dois usam os mesmos campos (TaskFields).
import { useEffect, useMemo, useRef, useState } from "react";
import { addDays, nextFriday, isFriday } from "date-fns";
import { boardReminderPresets, useData } from "../store/data";
import { useUi } from "../store/ui";
import { useBoard } from "../store/board";
import { focusElement } from "../canvas/ops";
import { parseDay, parseDateTime, toDay, today, weekEnd, weekKey, weekLabel, fmt } from "../lib/dates";
import { TagChips } from "./TagChips";
import { ID, Reminder, ReminderPreset, TASK_STATUSES, Task } from "../types";
import { Bell, MapPin, Monitor, Plus, Trash2, Volume2, X } from "lucide-react";
import "./TaskPanel.css";
import { confirmDialog } from "./ConfirmDialog";
import { AndroidPinButton } from "./AndroidNotifications";
import { isAndroid } from "../lib/platform";

const stop = (e: React.KeyboardEvent) => e.stopPropagation();

export function describePreset({ days, time }: ReminderPreset): string {
  if (days === 0) return `No dia do prazo às ${time}`;
  return `${days} ${days === 1 ? "dia" : "dias"} antes às ${time}`;
}

function describeReminder(r: Reminder): string {
  if (r.relative) return describePreset(r.relative);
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

// ---------------- campos compartilhados ----------------

type TaskDraft = Pick<Task, "status" | "tagIds" | "due" | "dueTime" | "dueKind" | "plannedDay" | "notes">;

/** Tags; marcar uma abre as subtags dela (ver TagChips). */
export function TagPicker({ value, onChange }: { value: ID[]; onChange: (ids: ID[]) => void }) {
  const empty = useData((s) => Object.keys(s.tags).length === 0);
  if (empty) return <span className="tp-hint">Nenhuma tag criada (Configurações).</span>;
  return (
    <div className="tp-tags">
      <TagChips pick value={value} onChange={onChange} />
    </div>
  );
}

function TaskFields({ task, onChange }: { task: TaskDraft; onChange: (patch: Partial<Task>) => void }) {
  const isWeek = task.dueKind === "week";
  const dueWeek = task.due ? weekKey(parseDay(task.due)) : "";
  const weeks = useMemo(() => {
    const base = parseDay(weekKey(new Date()));
    const list = Array.from({ length: 9 }, (_, i) => toDay(addDays(base, i * 7)));
    if (dueWeek && !list.includes(dueWeek)) list.unshift(dueWeek);
    return list;
  }, [dueWeek]);

  const setDue = (d: string | null) => onChange({ due: d, dueTime: d ? task.dueTime : null });
  // trocar o tipo mantém a data: dia -> fim da semana dele; semana -> o domingo vira o dia
  const setKind = (week: boolean) =>
    week !== isWeek && onChange(week ? { dueKind: "week", dueTime: null, due: task.due ? weekEnd(dueWeek) : null } : { dueKind: null });
  const friday = () => {
    const n = new Date();
    return toDay(isFriday(n) ? n : nextFriday(n));
  };

  return (
    <>
      <div className="tp-section">
        <div className="tp-label">Status</div>
        <div className="tp-seg">
          {TASK_STATUSES.map((s) => (
            <button key={s.id} type="button" className={task.status === s.id ? "active" : ""} onClick={() => task.status !== s.id && onChange({ status: s.id })}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="tp-section">
        <div className="tp-label">Tags</div>
        <TagPicker value={task.tagIds} onChange={(tagIds) => onChange({ tagIds })} />
      </div>

      <div className="tp-section">
        <div className="tp-label">Prazo</div>
        <div className="tp-seg tp-kind">
          <button type="button" className={isWeek ? "" : "active"} onClick={() => setKind(false)}>
            Dia específico
          </button>
          <button type="button" className={isWeek ? "active" : ""} onClick={() => setKind(true)}>
            Semana
          </button>
        </div>
        {isWeek ? (
          <div className="np-row">
            <select className="tp-input tp-grow" value={dueWeek} onChange={(e) => setDue(e.target.value ? weekEnd(e.target.value) : null)} onKeyDown={stop}>
              <option value="">Sem prazo</option>
              {weeks.map((w, i) => (
                <option key={w} value={w}>
                  {weekLabel(w)}
                  {w === weekKey(new Date()) ? " (esta semana)" : i === 1 ? " (próxima)" : ""}
                </option>
              ))}
            </select>
            <button type="button" className="tp-small" disabled={!task.due} onClick={() => setDue(null)}>
              Limpar
            </button>
          </div>
        ) : (
          <>
            <div className="np-row">
              <input type="date" className="tp-input" value={task.due ?? ""} onChange={(e) => setDue(e.target.value || null)} onKeyDown={stop} />
              <input
                type="time"
                className="tp-input"
                value={task.dueTime ?? ""}
                disabled={!task.due}
                onChange={(e) => onChange({ dueTime: e.target.value || null })}
                onKeyDown={stop}
              />
            </div>
            <div className="tp-quick">
              <button type="button" onClick={() => setDue(today())}>Hoje</button>
              <button type="button" onClick={() => setDue(toDay(addDays(new Date(), 1)))}>Amanhã</button>
              <button type="button" onClick={() => setDue(friday())}>Sexta</button>
              <button type="button" onClick={() => setDue(null)} disabled={!task.due}>
                Limpar
              </button>
            </div>
          </>
        )}
      </div>

      <div className="tp-section">
        <div className="tp-label">Dia no planner</div>
        <div className="np-row">
          <input type="date" className="tp-input tp-grow" value={task.plannedDay ?? ""} onChange={(e) => onChange({ plannedDay: e.target.value || null })} onKeyDown={stop} />
          <button type="button" className="tp-small" disabled={!task.plannedDay} onClick={() => onChange({ plannedDay: null })}>
            Limpar
          </button>
        </div>
      </div>

      <div className="tp-section">
        <div className="tp-label">Anotações</div>
        <textarea className="tp-input tp-notes" value={task.notes} placeholder="Anotações…" onChange={(e) => onChange({ notes: e.target.value })} onKeyDown={stop} />
      </div>
    </>
  );
}

/** Lista editável de lembretes relativos ao prazo (modal de tarefa e configurações do quadro). */
export function ReminderPresetsEditor({ value, onChange }: { value: ReminderPreset[]; onChange: (v: ReminderPreset[]) => void }) {
  const set = (i: number, patch: Partial<ReminderPreset>) => onChange(value.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  const add = (p: ReminderPreset) => onChange([...value, p].sort((a, b) => b.days - a.days));
  const has = (days: number) => value.some((p) => p.days === days);
  return (
    <div className="tp-section">
      {value.length === 0 && <div className="tp-hint">Sem lembretes.</div>}
      {value.map((p, i) => (
        <div key={i} className="tp-rem">
          <Bell size={16} />
          <input className="tp-input tp-num" type="number" min={0} max={365} value={p.days} onChange={(e) => set(i, { days: Math.max(0, Number(e.target.value) || 0) })} onKeyDown={stop} />
          <span className="tp-rem-desc">{p.days === 0 ? "no dia do prazo, às" : p.days === 1 ? "dia antes, às" : "dias antes, às"}</span>
          <input className="tp-input" type="time" value={p.time} onChange={(e) => set(i, { time: e.target.value || "09:00" })} onKeyDown={stop} />
          <span className="tp-grow" />
          <button type="button" className="np-icon-btn" title="Remover" onClick={() => onChange(value.filter((_, k) => k !== i))}>
            <X size={18} />
          </button>
        </div>
      ))}
      <div className="tp-quick">
        {[3, 1, 0].map((d) => (
          <button key={d} type="button" disabled={has(d)} onClick={() => add({ days: d, time: "09:00" })}>
            {d === 0 ? "No dia" : `${d} ${d === 1 ? "dia" : "dias"} antes`}
          </button>
        ))}
        <button type="button" onClick={() => add({ days: 2, time: "09:00" })}>
          <Plus size={14} /> Outro
        </button>
      </div>
    </div>
  );
}

// ---------------- painel de detalhes ----------------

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
  const reminders = useData((s) => s.reminders);
  const reminderNext = useData((s) => s.reminderNext);
  const elements = useBoard((s) => s.elements);
  const change = (patch: Partial<Task>) => {
    const { status, ...rest } = patch;
    // status passa por moveTask (ordem na coluna, doneAt)
    if (status) useData.getState().moveTask(task.id, status);
    if (Object.keys(rest).length) useData.getState().updateTask(task.id, rest);
  };

  const taskReminders = useMemo(
    () => Object.values(reminders).filter((r) => r.target.kind === "task" && r.target.id === task.id &&
      !(isAndroid && r.relative && r.title === "" && r.createdAt === task.createdAt)),
    [reminders, task.id, task.createdAt],
  );
  const cardEl = useMemo(
    () => Object.values(elements).find((e) => e.type === "taskCard" && (e.data as { taskId: string }).taskId === task.id),
    [elements, task.id],
  );

  const addRel = (days: number) =>
    useData.getState().upsertReminder({
      title: "",
      target: { kind: "task", id: task.id },
      relative: { days, time: "09:00" },
      notify: true,
      fullscreen: false,
      sound: true,
    });

  const remove = async () => {
    if (!(await confirmDialog(`Excluir a tarefa "${task.title || "Sem título"}"?`))) return;
    useData.getState().deleteTask(task.id);
    onClose();
  };

  return (
    <div className="np-panel task-panel" onKeyDown={stop}>
      <div className="np-panel-header">
        <span>Tarefa</span>
        <button className="np-icon-btn" onClick={onClose} title="Fechar (Esc)">
          <X size={18} />
        </button>
      </div>
      <div className="np-panel-body">
        <input className="tp-title" value={task.title} placeholder="Título da tarefa" onChange={(e) => change({ title: e.target.value })} onKeyDown={stop} />

        <TaskFields task={task} onChange={change} />

        <div className="tp-section">
          <div className="tp-label">{isAndroid ? "Lembretes manuais" : "Lembretes"}</div>
          {isAndroid && task.status !== "feito" && <AndroidPinButton itemKey={`task:${task.id}`} />}
          {taskReminders.length === 0 && !isAndroid && <div className="tp-hint">Nenhum lembrete para esta tarefa.</div>}
          {taskReminders.map((r) => {
            const next = reminderNext[r.id];
            return (
              <div key={r.id} className={"tp-rem" + (r.enabled ? "" : " off")}>
                <div className="tp-rem-main">
                  <div className="tp-rem-desc">{describeReminder(r)}</div>
                  <div className="tp-hint">
                    {next ? `Próximo: ${fmt(parseDateTime(next), "dd/MM HH:mm")}` : r.enabled ? (task.due || !r.relative ? "Sem disparo pendente" : "Aguardando prazo") : "Desativado"}
                  </div>
                </div>
                <span className="tp-icons">
                  {r.notify && <Bell size={14} />}
                  {r.fullscreen && <Monitor size={14} />}
                  {r.sound && <Volume2 size={14} />}
                </span>
                <input
                  type="checkbox"
                  title={r.enabled ? "Desativar" : "Ativar"}
                  checked={r.enabled}
                  onChange={(e) => useData.getState().upsertReminder({ id: r.id, title: r.title, enabled: e.target.checked })}
                />
                <button className="np-icon-btn" title="Excluir lembrete" onClick={() => useData.getState().deleteReminder(r.id)}>
                  <Trash2 size={16} />
                </button>
              </div>
            );
          })}
          <div className="tp-quick">
            <button onClick={() => addRel(3)}>3 dias antes</button>
            <button onClick={() => addRel(1)}>1 dia antes</button>
            <button onClick={() => addRel(0)}>No dia</button>
            <button onClick={() => useUi.getState().openReminder({ target: { kind: "task", id: task.id } })}>Personalizar…</button>
          </div>
          {!task.due && <div className="tp-hint">Lembretes relativos disparam depois que a tarefa tiver prazo.</div>}
        </div>

        {cardEl && (
          <button className="tp-small tp-wide" onClick={() => {
            if (isAndroid) void useUi.getState().openBoard(cardEl.boardId, { focusElementId: cardEl.id });
            else focusElement(cardEl.id);
          }}>
            <MapPin size={16} /> Mostrar no quadro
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

// ---------------- modal de nova tarefa ----------------

export function TaskDialog() {
  const d = useUi((s) => s.taskDialog);
  if (!d) return null;
  return <TaskDialogBody key={d.at} defaults={d.defaults} />;
}

function TaskDialogBody({ defaults }: { defaults: Partial<Task> }) {
  const boardId = useBoard((s) => s.boardId);
  const [title, setTitle] = useState(defaults.title ?? "");
  const [draft, setDraft] = useState<TaskDraft>({
    status: "backlog",
    tagIds: [],
    due: null,
    dueTime: null,
    dueKind: null,
    plannedDay: null,
    notes: "",
    ...defaults,
  });
  const [presets, setPresets] = useState(() => boardReminderPresets(boardId));
  const titleRef = useRef<HTMLInputElement>(null);
  const close = () => useUi.getState().closeTaskDialog();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const create = () => {
    if (!title.trim()) {
      titleRef.current?.focus();
      return;
    }
    useData.getState().createTask({ ...defaults, ...draft, title: title.trim(), sourceBoardId: defaults.sourceBoardId ?? boardId }, presets);
    close();
  };

  return (
    <div className="np-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="np-modal td-modal" onKeyDown={stop}>
        <div className="np-modal-head">Nova tarefa</div>
        <div className="np-modal-body">
          <input
            ref={titleRef}
            autoFocus
            className="tp-title"
            value={title}
            placeholder="Título da tarefa"
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && create()}
          />
          <TaskFields task={draft} onChange={(p) => setDraft((d) => ({ ...d, ...p }))} />
          {!isAndroid && <div className="tp-section">
            <div className="tp-label">Lembretes</div>
            <ReminderPresetsEditor value={presets} onChange={setPresets} />
            {!draft.due && presets.length > 0 && <div className="tp-hint">Disparam depois que a tarefa tiver prazo.</div>}
          </div>}
        </div>
        <div className="np-modal-foot">
          <span className="tp-grow" />
          <button className="np-btn" onClick={close}>
            Cancelar
          </button>
          <button className="np-btn primary" onClick={create} disabled={!title.trim()}>
            Criar tarefa
          </button>
        </div>
      </div>
    </div>
  );
}
