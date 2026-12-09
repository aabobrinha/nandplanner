// Alarmes ativos dentro da janela principal (cartões no topo da tela).
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { ActiveAlarm } from "../types";
import { useData } from "../store/data";
import { goToTarget } from "../App";
import "./reminders.css";
import { Icon } from "./Icon";

export function AlarmBanner() {
  const [alarms, setAlarms] = useState<ActiveAlarm[]>([]);

  useEffect(() => {
    invoke<ActiveAlarm[]>("alarms_active").then(setAlarms).catch(console.error);
    const un = listen<ActiveAlarm[]>("alarms-changed", (e) => setAlarms(e.payload ?? []));
    return () => {
      un.then((f) => f());
    };
  }, []);

  const shown = alarms.filter((a) => !(a.reminderId === "__test__" && a.fullscreen));
  if (shown.length === 0) return null;

  const dismiss = (a: ActiveAlarm) => invoke("alarm_dismiss", { reminderId: a.reminderId });

  return (
    <div className="alarm-banner">
      {shown.map((a) => (
        <div className="alarm-card" key={a.reminderId}>
          <div className="t">
            <Icon name="bell" size={20} className="bell" />
            <span>{a.title}</span>
          </div>
          {a.body && <div className="b">{a.body}</div>}
          <div className="alarm-actions">
            <button className="main" onClick={() => dismiss(a)}>
              Concluir
            </button>
            {a.taskId && (
              <button
                onClick={() => {
                  useData.getState().moveTask(a.taskId!, "feito");
                  dismiss(a);
                }}
              >
                Marcar tarefa como feita
              </button>
            )}
            <button
              onClick={() => {
                goToTarget({ boardId: a.boardId, elementId: a.elementId, taskId: a.taskId });
                dismiss(a);
              }}
            >
              Abrir
            </button>
            <span className="lbl">Adiar:</span>
            {[5, 10, 30].map((m) => (
              <button key={m} onClick={() => invoke("alarm_snooze", { reminderId: a.reminderId, minutes: m })}>
                {m} min
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
