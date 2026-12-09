// Janela de alarme em tela cheia (janela separada, sem stores inicializados).
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { ActiveAlarm } from "../types";
import "./AlarmWindow.css";
import { AlarmClock, Check } from "lucide-react";

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export function AlarmWindow() {
  const [alarms, setAlarms] = useState<ActiveAlarm[]>([]);
  const [now, setNow] = useState(new Date());
  const ref = useRef<ActiveAlarm[]>([]);
  ref.current = alarms;

  useEffect(() => {
    document.body.style.margin = "0";
    document.body.style.background = "transparent";
    invoke<ActiveAlarm[]>("alarms_active").then(setAlarms).catch(console.error);
    const un = listen<ActiveAlarm[]>("alarms-changed", (e) => setAlarms(e.payload ?? []));
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => {
      un.then((f) => f());
      window.clearInterval(t);
    };
  }, []);

  const dismiss = (a: ActiveAlarm) => invoke("alarm_dismiss", { reminderId: a.reminderId });
  const snooze = (a: ActiveAlarm, minutes: number) => invoke("alarm_snooze", { reminderId: a.reminderId, minutes });
  const open = async (a: ActiveAlarm) => {
    await invoke("focus_main", { payload: { boardId: a.boardId, elementId: a.elementId, taskId: a.taskId } });
    await dismiss(a);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const first = ref.current[0];
      if (!first) return;
      if (e.key === "Escape" || e.key === "Enter") {
        e.preventDefault();
        dismiss(first);
      } else if (e.key === "s" || e.key === "S") {
        e.preventDefault();
        snooze(first, 5);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (alarms.length === 0) return <div className="alarmwin" style={{ opacity: 0.4 }} />;

  return (
    <div className="alarmwin">
      <div className="aw-bell"><AlarmClock size={96} /></div>
      <div className="aw-clock">{hhmm(now)}</div>
      <div className="aw-list">
        {alarms.map((a) => (
          <div className="aw-item" key={a.reminderId}>
            <div className="aw-title">{a.title}</div>
            {a.body && <div className="aw-body">{a.body}</div>}
            <div className="aw-actions">
              <button className="aw-main" onClick={() => dismiss(a)}>
                <Check size={20} /> Concluir
              </button>
              {[5, 10, 30].map((m) => (
                <button key={m} onClick={() => snooze(a, m)}>
                  Adiar {m} min
                </button>
              ))}
              <button onClick={() => open(a)}>Abrir no NandPlanner</button>
            </div>
          </div>
        ))}
      </div>
      {alarms.length > 1 && (
        <button className="aw-all" onClick={() => invoke("alarm_dismiss_all")}>
          Parar todos
        </button>
      )}
      <div className="aw-hint">Enter / Esc = concluir · S = adiar 5 min</div>
    </div>
  );
}
