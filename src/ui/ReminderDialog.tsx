// Criar/editar lembrete (useUi.reminderDialog).
import { ReactNode, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { addDays, addHours, addMinutes, nextMonday, set as setTime } from "date-fns";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { nowDateTime, toDateTime, weekDueLabel } from "../lib/dates";
import type { Repeat, ReminderTarget } from "../types";
import { REPEAT_LABEL, friendlyTime } from "./RemindersPanel";
import "./reminders.css";
import { Bell, Monitor, Play, Square, Volume2, X } from "lucide-react";

const stop = (e: React.KeyboardEvent) => e.stopPropagation();
const DAY_CHOICES = [0, 1, 2, 3, 7];

export function ReminderDialog() {
  const d = useUi((s) => s.reminderDialog);
  if (!d) return null;
  return <Dialog key={d.id ?? "new"} />;
}

function Dialog() {
  const d = useUi.getState().reminderDialog!;
  const data = useData.getState();
  const existing = d.id ? data.reminders[d.id] : undefined;
  const target: ReminderTarget = existing?.target ?? d.target ?? { kind: "none" };
  const task = target.kind === "task" && target.id ? data.tasks[target.id] : undefined;
  const hasDue = !!task?.due;

  const sounds = useData((s) => s.sounds);
  const settings = useData((s) => s.settings);
  const nextMap = useData((s) => s.reminderNext);

  const [title, setTitle] = useState(existing?.title ?? d.title ?? "");
  const [note, setNote] = useState(existing?.note ?? "");
  const [mode, setMode] = useState<"rel" | "abs">(existing ? (existing.relative ? "rel" : "abs") : hasDue ? "rel" : "abs");
  const [days, setDays] = useState<number>(existing?.relative?.days ?? 1);
  const [time, setTime2] = useState(existing?.relative?.time ?? "09:00");
  const [at, setAt] = useState(existing?.at ?? toDateTime(addHours(new Date(), 1)));
  const [repeat, setRepeat] = useState<Repeat>(existing?.repeat ?? "none");
  const [notify, setNotify] = useState(existing?.notify ?? true);
  const [fullscreen, setFullscreen] = useState(existing?.fullscreen ?? false);
  const [sound, setSound] = useState(existing?.sound ?? true);
  const [soundId, setSoundId] = useState<string>(existing?.soundId ?? "");
  const [err, setErr] = useState<string | null>(null);

  const close = () => useUi.getState().openReminder(null);
  const relMode = mode === "rel" && hasDue;
  const past = !relMode && !!at && at < nowDateTime();
  const effectiveTitle = title.trim() || task?.title || "";

  const soundFile = (): string | null => {
    const id = soundId || settings.defaultSoundId;
    return (id && sounds[id]?.file) || null;
  };

  const chip = (label: string, date: Date) => (
    <button type="button" className="rem-chip" key={label} onClick={() => { setMode("abs"); setAt(toDateTime(date)); }}>
      {label}
    </button>
  );
  const at9 = (dt: Date) => setTime(dt, { hours: 9, minutes: 0, seconds: 0, milliseconds: 0 });
  const now = new Date();

  const save = () => {
    if (!notify && !fullscreen && !sound) return setErr("Ative ao menos uma forma de aviso (notificação, tela cheia ou som).");
    if (!effectiveTitle && target.kind !== "element") return setErr("Informe um título.");
    if (!relMode && !at) return setErr("Informe data e hora.");
    if (relMode && !time) return setErr("Informe o horário.");
    const rem = useData.getState().upsertReminder({
      id: existing?.id,
      title: effectiveTitle || "Lembrete",
      note: note.trim(),
      target,
      at: relMode ? null : at,
      relative: relMode ? { days: Math.max(0, Math.round(days) || 0), time } : null,
      repeat,
      notify,
      fullscreen,
      sound,
      soundId: soundId || null,
      enabled: true,
    });
    close();
    window.setTimeout(() => {
      const nx = useData.getState().reminderNext[rem.id];
      useUi.getState().showToast(nx ? `Lembrete salvo — próximo: ${friendlyTime(nx)}` : "Lembrete salvo");
    }, 700);
  };

  const test = () =>
    invoke("alarm_test", {
      title: effectiveTitle || "Teste de lembrete",
      fullscreen,
      sound,
      notify,
      soundId: soundId || null,
    });

  const toggle = (on: boolean, set: (v: boolean) => void, icon: ReactNode, label: string) => (
    <button type="button" className={`rem-tog${on ? " on" : ""}`} onClick={() => set(!on)}>
      {icon}
      {label}
    </button>
  );

  const nextNow = existing ? nextMap[existing.id] : null;

  return (
    <div className="np-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="np-modal" onKeyDown={(e) => e.key === "Escape" && close()}>
        <div className="rem-head">
          <span>{existing ? "Editar lembrete" : "Novo lembrete"}</span>
          <button className="np-icon-btn" onClick={close} title="Fechar">
            <X size={18} />
          </button>
        </div>
        <div className="rem-body">
          {target.kind !== "none" && (
            <div className="rem-sub">
              {target.kind === "task" ? `Tarefa: ${task?.title ?? "—"}${task?.due ? ` (prazo ${task.dueKind === "week" ? weekDueLabel(task.due) : task.due.split("-").reverse().join("/")})` : ""}` : "Anexado a um item do quadro"}
            </div>
          )}
          <label className="np-field">
            Título {task && "(opcional — usa o título da tarefa)"}
            <input
              autoFocus
              value={title}
              placeholder={task?.title ?? "Ex.: Ligar para o cliente"}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                stop(e);
                if (e.key === "Enter") save();
              }}
            />
          </label>
          <label className="np-field">
            Nota
            <textarea value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={stop} style={{ minHeight: 52 }} />
          </label>

          <div className="np-field">
            Quando
            {hasDue && (
              <div className="rem-seg">
                <button type="button" className={relMode ? "on" : ""} onClick={() => setMode("rel")}>
                  Relativo ao prazo
                </button>
                <button type="button" className={!relMode ? "on" : ""} onClick={() => setMode("abs")}>
                  Data e hora
                </button>
              </div>
            )}
          </div>
          {relMode ? (
            <>
              <div className="rem-chips">
                {DAY_CHOICES.map((n) => (
                  <button type="button" key={n} className={`rem-chip${days === n ? " on" : ""}`} onClick={() => setDays(n)}>
                    {n === 0 ? "No dia" : n === 1 ? "1 dia antes" : `${n} dias antes`}
                  </button>
                ))}
                <span className={`rem-chip${!DAY_CHOICES.includes(days) ? " on" : ""}`}>
                  <input type="number" min={0} value={days} onChange={(e) => setDays(Number(e.target.value))} onKeyDown={stop} /> dias
                </span>
              </div>
              <label className="np-field">
                às
                <input type="time" value={time} onChange={(e) => setTime2(e.target.value)} onKeyDown={stop} />
              </label>
            </>
          ) : (
            <>
              <input
                type="datetime-local"
                className="np-input"
                value={at}
                onChange={(e) => setAt(e.target.value)}
                onKeyDown={stop}
              />
              <div className="rem-chips">
                {chip("+10 min", addMinutes(now, 10))}
                {chip("+30 min", addMinutes(now, 30))}
                {chip("+1 h", addHours(now, 1))}
                {chip("+3 h", addHours(now, 3))}
                {chip("Amanhã 09:00", at9(addDays(now, 1)))}
                {chip("Próx. segunda 09:00", at9(nextMonday(now)))}
              </div>
              {past && <div className="rem-warn">Esse horário já passou — o lembrete pode disparar imediatamente.</div>}
            </>
          )}

          <label className="np-field">
            Repetir
            <select value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)} onKeyDown={stop}>
              {(Object.keys(REPEAT_LABEL) as Repeat[]).map((r) => (
                <option key={r} value={r}>
                  {REPEAT_LABEL[r]}
                </option>
              ))}
            </select>
          </label>

          <div className="rem-toggles">
            {toggle(notify, setNotify, <Bell size={22} className="ic" />, "Notificação")}
            {toggle(fullscreen, setFullscreen, <Monitor size={22} className="ic" />, "Tela cheia")}
            {toggle(sound, setSound, <Volume2 size={22} className="ic" />, "Som")}
          </div>

          {sound && (
            <div className="np-field">
              Som
              <div className="np-row">
                <select style={{ flex: 1 }} value={soundId} onChange={(e) => setSoundId(e.target.value)} onKeyDown={stop}>
                  <option value="">Som padrão</option>
                  {Object.values(sounds).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <button type="button" className="np-btn" title="Ouvir" onClick={() => invoke("sound_preview", { file: soundFile() })}>
                  <Play size={14} />
                </button>
                <button type="button" className="np-btn" title="Parar" onClick={() => invoke("sound_stop")}>
                  <Square size={14} />
                </button>
              </div>
              <a
                href="#"
                style={{ fontSize: 12, color: "var(--accent)" }}
                onClick={(e) => {
                  e.preventDefault();
                  useUi.getState().setPanel("sounds");
                }}
              >
                Gerenciar sons…
              </a>
            </div>
          )}

          {existing && nextNow && <div className="rem-sub">Próximo disparo: {friendlyTime(nextNow)}</div>}
          {err && <div className="rem-err">{err}</div>}
        </div>
        <div className="rem-foot">
          {existing && (
            <button
              className="np-btn danger"
              onClick={() => {
                useData.getState().deleteReminder(existing.id);
                close();
              }}
            >
              Excluir
            </button>
          )}
          <button className="np-btn" onClick={test}>
            Testar
          </button>
          <span className="spacer" />
          <button className="np-btn" onClick={close}>
            Cancelar
          </button>
          <button className="np-btn primary" onClick={save}>
            Salvar
          </button>
        </div>
      </div>
    </div>
  );
}
