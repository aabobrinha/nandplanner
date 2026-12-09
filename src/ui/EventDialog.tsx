// Diálogo para criar/editar eventos do calendário (useUi.eventDialog).
import "./EventDialog.css";
import { useEffect, useState } from "react";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { fmt, parseDay, today } from "../lib/dates";
import { REPEAT_OPTIONS, isRecurring, occurrenceStart } from "../lib/events";
import type { Repeat } from "../types";

const BEFORE_OPTIONS: { v: number; label: string }[] = [
  { v: 0, label: "Na hora" },
  { v: 5, label: "5 min antes" },
  { v: 10, label: "10 min antes" },
  { v: 15, label: "15 min antes" },
  { v: 30, label: "30 min antes" },
  { v: 60, label: "1 h antes" },
  { v: 120, label: "2 h antes" },
  { v: 1440, label: "1 dia antes" },
];

const SWATCHES = ["#ff9f9f", "#ffb86b", "#ffe670", "#79e08f", "#7fd6e8", "#8fa8ff", "#c2b5ff", "#f3a6dc"];

function Form({ id, date }: { id?: string; date?: string }) {
  const ev = useData((s) => (id ? s.events[id] : undefined));
  const tags = useData((s) => s.tags);
  const [title, setTitle] = useState(ev?.title ?? "");
  const [day, setDay] = useState(ev?.date ?? date ?? today());
  const [endDate, setEndDate] = useState(ev?.endDate ?? "");
  const [allDay, setAllDay] = useState(ev?.allDay ?? false);
  const [start, setStart] = useState(ev?.start ?? "09:00");
  const [end, setEnd] = useState(ev?.end ?? "10:00");
  const [tagId, setTagId] = useState(ev?.tagId ?? "");
  const [color, setColor] = useState(ev?.color ?? "");
  const [notes, setNotes] = useState(ev?.notes ?? "");
  const [repeat, setRepeat] = useState<Repeat>(ev?.repeat ?? "none");
  const [repeatUntil, setRepeatUntil] = useState(ev?.repeatUntil ?? "");
  const sounds = useData((s) => s.sounds);
  // lembrete antes de cada ocorrência (novo evento: ligado, 30 min antes)
  const [remOn, setRemOn] = useState(ev ? !!ev.reminder : true);
  const [before, setBefore] = useState(ev?.reminder?.minutesBefore ?? 30);
  const [customBefore, setCustomBefore] = useState(!BEFORE_OPTIONS.some((o) => o.v === (ev?.reminder?.minutesBefore ?? 30)));
  const [notify, setNotify] = useState(ev?.reminder?.notify ?? true);
  const [fullscreen, setFullscreen] = useState(ev?.reminder?.fullscreen ?? false);
  const [sound, setSound] = useState(ev?.reminder?.sound ?? true);
  const [soundId, setSoundId] = useState(ev?.reminder?.soundId ?? "");
  // ocorrência clicada (para cancelar só ela)
  const occ = ev && date && isRecurring(ev) ? occurrenceStart(ev, date) : null;
  const close = () => useUi.getState().openEvent(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const save = () => {
    if (!title.trim() || !day) return false;
    useData.getState().upsertEvent({
      id,
      title: title.trim(),
      date: day,
      endDate: endDate && endDate > day ? endDate : null,
      allDay,
      start: allDay ? null : start,
      end: allDay ? null : end,
      tagId: tagId || null,
      color: color || null,
      notes,
      repeat,
      repeatUntil: repeat !== "none" && repeatUntil ? repeatUntil : null,
      exceptions: ev?.exceptions ?? [],
      reminder:
        remOn && (notify || fullscreen || sound)
          ? { minutesBefore: Math.max(0, Math.round(before)), notify, fullscreen, sound, soundId: soundId || null }
          : null,
    });
    return true;
  };

  return (
    <div className="np-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="np-modal np-ev-modal" onKeyDown={(e) => e.stopPropagation()}>
        <div className="np-ev-head">{id ? (ev && isRecurring(ev) ? "Editar evento recorrente" : "Editar evento") : "Novo evento"}</div>
        <div className="np-ev-body">
          <label className="np-field">
            Título
            <input autoFocus placeholder="Ex.: Reunião IC" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save() && close()} />
          </label>
          <div className="np-row">
            <label className="np-field np-ev-grow">
              Data
              <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
            </label>
            <label className="np-field np-ev-grow">
              Data final (opcional)
              <input type="date" value={endDate} min={day} onChange={(e) => setEndDate(e.target.value)} />
            </label>
          </div>
          <label className="np-toggle">
            <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> Dia inteiro
          </label>
          {!allDay && (
            <div className="np-row">
              <label className="np-field np-ev-grow">
                Início
                <input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
              </label>
              <label className="np-field np-ev-grow">
                Fim
                <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
              </label>
            </div>
          )}
          <div className="np-row">
            <label className="np-field np-ev-grow">
              Repetir
              <select value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)}>
                {REPEAT_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            {repeat !== "none" && (
              <label className="np-field np-ev-grow">
                Até (opcional)
                <input type="date" value={repeatUntil} min={day} onChange={(e) => setRepeatUntil(e.target.value)} />
              </label>
            )}
          </div>
          {ev?.exceptions && ev.exceptions.length > 0 && (
            <div className="np-ev-exceptions">
              Ocorrências canceladas:{" "}
              {ev.exceptions.map((d) => (
                <button
                  key={d}
                  className="np-ev-exc"
                  title="Restaurar esta ocorrência"
                  onClick={() => useData.getState().upsertEvent({ ...ev, exceptions: ev.exceptions!.filter((x) => x !== d) })}
                >
                  {fmt(parseDay(d), "dd/MM")} ✕
                </button>
              ))}
            </div>
          )}
          <div className="np-ev-reminder">
            <label className="np-toggle">
              <input type="checkbox" checked={remOn} onChange={(e) => setRemOn(e.target.checked)} />
              <strong>Lembrar {repeat !== "none" ? "antes de cada ocorrência" : "antes"}</strong>
            </label>
            {remOn && (
              <>
                <div className="np-row">
                  <select
                    className="np-input"
                    value={customBefore ? "custom" : String(before)}
                    onChange={(e) => {
                      if (e.target.value === "custom") setCustomBefore(true);
                      else {
                        setCustomBefore(false);
                        setBefore(Number(e.target.value));
                      }
                    }}
                  >
                    {BEFORE_OPTIONS.map((o) => (
                      <option key={o.v} value={o.v}>
                        {o.label}
                      </option>
                    ))}
                    <option value="custom">Personalizado…</option>
                  </select>
                  {customBefore && (
                    <>
                      <input
                        className="np-input np-ev-min"
                        type="number"
                        min={0}
                        value={before}
                        onChange={(e) => setBefore(Number(e.target.value) || 0)}
                      />
                      <span>min antes</span>
                    </>
                  )}
                </div>
                {allDay && <div className="np-ev-hint">Evento de dia inteiro: conta a partir das 09:00.</div>}
                <div className="np-row np-ev-toggles">
                  <label className="np-toggle">
                    <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> 🔔 Notificação
                  </label>
                  <label className="np-toggle">
                    <input type="checkbox" checked={fullscreen} onChange={(e) => setFullscreen(e.target.checked)} /> 🖥️ Tela cheia
                  </label>
                  <label className="np-toggle">
                    <input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /> 🔊 Som
                  </label>
                </div>
                {sound && (
                  <select className="np-input" value={soundId} onChange={(e) => setSoundId(e.target.value)}>
                    <option value="">Som padrão</option>
                    {Object.values(sounds).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                )}
                {!notify && !fullscreen && !sound && <div className="np-ev-hint warn">Ligue pelo menos uma opção, senão não há lembrete.</div>}
              </>
            )}
          </div>
          <label className="np-field">
            Tag
            <select value={tagId} onChange={(e) => setTagId(e.target.value)}>
              <option value="">Sem tag</option>
              {Object.values(tags)
                .sort((a, b) => a.order - b.order)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
            </select>
          </label>
          <div className="np-field">
            Cor
            <div className="np-ev-swatches">
              <button type="button" className={`np-ev-swatch np-ev-none${color === "" ? " is-on" : ""}`} onClick={() => setColor("")} title="Automática">
                ∅
              </button>
              {SWATCHES.map((c) => (
                <button key={c} type="button" className={`np-ev-swatch${color === c ? " is-on" : ""}`} style={{ background: c }} onClick={() => setColor(c)} />
              ))}
            </div>
          </div>
          <label className="np-field">
            Notas
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
        </div>
        <div className="np-ev-foot">
          {id && occ && ev && (
            <button
              className="np-btn danger"
              title="Cancela só esta data; as outras continuam"
              onClick={() => {
                useData.getState().upsertEvent({ ...ev, exceptions: [...new Set([...(ev.exceptions ?? []), occ])] });
                close();
              }}
            >
              Cancelar só {fmt(parseDay(occ), "dd/MM")}
            </button>
          )}
          {id && (
            <button
              className="np-btn danger"
              onClick={() => {
                if (ev && isRecurring(ev) && !confirm("Excluir todas as ocorrências deste evento?")) return;
                useData.getState().deleteEvent(id);
                close();
              }}
            >
              {ev && isRecurring(ev) ? "Excluir série" : "Excluir"}
            </button>
          )}
          <span className="np-ev-grow" />
          <button
            className="np-btn"
            title="Salvar e criar um lembrete"
            onClick={() => {
              if (!save()) return;
              close();
              useUi.getState().openReminder({ target: { kind: "none" }, title: title.trim() });
            }}
          >
            Criar lembrete
          </button>
          <button className="np-btn" onClick={close}>
            Cancelar
          </button>
          <button
            className="np-btn primary"
            onClick={() => {
              if (save()) close();
            }}
          >
            Salvar
          </button>
        </div>
      </div>
    </div>
  );
}

export function EventDialog() {
  const d = useUi((s) => s.eventDialog);
  if (!d) return null;
  return <Form key={d.id ?? d.date ?? "new"} id={d.id} date={d.date} />;
}
