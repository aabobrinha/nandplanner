import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { requestPermission } from "@tauri-apps/plugin-notification";
import { Pin, PinOff } from "lucide-react";
import { create } from "zustand";
import { isAndroid } from "../lib/platform";
import { isSmoke } from "../lib/supabase";
import { useCloud } from "../store/cloud";
import { useData } from "../store/data";
import { useUi } from "../store/ui";

type AgendaState = {
  pinned: string[];
  allowed: boolean;
  exact: boolean;
  backgroundRestricted: boolean;
  samsung: boolean;
  target?: string | null;
};
type AgendaRequest = { action: string; items?: ReturnType<typeof agendaItems>; key?: string; pinned?: boolean };
const useAgenda = create(() => ({ state: null as AgendaState | null, error: null as string | null, changing: null as string | null }));
let queue: Promise<unknown> = Promise.resolve();

function agendaItems() {
  const { tasks, events } = useData.getState();
  return [
    ...Object.values(tasks).filter((task) => task.status !== "feito").map((task) => ({
      key: `task:${task.id}`, title: task.title || "Tarefa sem título", date: task.due, time: task.dueTime, plannedDay: task.plannedDay,
    })),
    ...Object.values(events).filter((event) => !event.note).map((event) => ({
      key: `event:${event.id}`, title: event.title || "Compromisso sem título", date: event.date,
      time: event.allDay ? null : event.start, repeat: event.repeat, repeatUntil: event.repeatUntil,
      exceptions: event.exceptions, pauses: event.pauses,
    })),
  ];
}

async function send(request: AgendaRequest) {
  const state = await invoke<AgendaState>("android_notifications", { request });
  useAgenda.setState({ state, error: null });
  if (state.target) {
    const [kind, id] = state.target.split(":", 2);
    const data = useData.getState();
    const ui = useUi.getState();
    ui.setMobilePage("today");
    if (kind === "task" && data.tasks[id]) ui.openTask(id);
    if (kind === "event" && data.events[id]) ui.openEvent({ id });
  }
  return state;
}

function queueAgenda<T>(run: () => Promise<T>) {
  const next = queue.then(run);
  queue = next.catch((error) => { useAgenda.setState({ error: String(error) }); });
  return next;
}

const openSettings = (action: "exactSettings" | "notificationSettings" | "batterySettings") => {
  void queueAgenda(() => send({ action })).catch(() => {});
};

export function useAndroidAgenda(ready: boolean) {
  const userId = useCloud((s) => s.userId);
  useEffect(() => {
    if (!isAndroid || !ready || (!userId && !isSmoke)) return;
    let stopped = false;
    let queued = false;
    let refreshOnResume = false;
    const sync = (resume = false) => {
      refreshOnResume ||= resume;
      if (queued) return;
      queued = true;
      void queueAgenda(async () => {
        queued = false;
        if (stopped) return;
        const reopen = refreshOnResume;
        refreshOnResume = false;
        await send({ action: "sync", items: agendaItems() });
        if (reopen && !stopped) await send({ action: "resume" });
      }).catch(() => {});
    };
    const resume = () => sync(document.visibilityState === "visible");
    const unsubscribe = useData.subscribe((state, previous) => {
      if (state.tasks === previous.tasks && state.events === previous.events) return;
      sync();
    });
    sync(true);
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      stopped = true;
      unsubscribe();
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [ready, userId]);
}

export function AndroidPinButton({ itemKey, iconOnly = false }: { itemKey: string; iconOnly?: boolean }) {
  const pinned = useAgenda((s) => s.state?.pinned.includes(itemKey) ?? false);
  const changing = useAgenda((s) => s.changing !== null);
  if (!isAndroid) return null;
  const title = pinned ? "Desafixar notificação" : "Fixar notificação";
  const Icon = pinned ? PinOff : Pin;
  const toggle = async () => {
    useAgenda.setState({ changing: itemKey });
    try {
      await queueAgenda(async () => {
        let state = await send({ action: "sync", items: agendaItems() });
        if (!state.allowed && !pinned) {
          await requestPermission();
          state = await send({ action: "resume" });
          if (!state.allowed) {
            useUi.getState().showToast("Permita notificações nas configurações do Android.");
            return;
          }
        }
        state = await send({ action: "pin", key: itemKey, pinned: !state.pinned.includes(itemKey) });
        useUi.getState().showToast(state.pinned.includes(itemKey) ? "Notificação fixada" : "Notificação desafixada");
      });
    } catch {
      useUi.getState().showToast("Não foi possível atualizar a notificação.");
    } finally {
      useAgenda.setState({ changing: null });
    }
  };
  return <button type="button" className={iconOnly ? "np-icon-btn" : "np-btn"} aria-label={title} aria-pressed={pinned}
    title={title} disabled={changing} onClick={() => void toggle()}>
    <Icon size={17} />{!iconOnly && title}
  </button>;
}

export function AndroidNotificationSettings() {
  const state = useAgenda((s) => s.state);
  const error = useAgenda((s) => s.error);
  if (!isAndroid) return null;
  const test = () => void queueAgenda(async () => {
    await send({ action: "backgroundTest" });
    useUi.getState().showToast("Teste agendado para daqui a 1 minuto. Retire o app dos recentes.");
  }).catch(() => {});
  return <section className="sp-section">
    <h3>Notificações da agenda</h3>
    <button className="np-btn" onClick={() => openSettings("notificationSettings")}>Configurar notificações do Android</button>
    {state?.exact === false && <>
      <span>Autorize alarmes exatos para receber os avisos nos horários previstos.</span>
      <button className="np-btn" onClick={() => openSettings("exactSettings")}>Permitir alarmes exatos</button>
    </>}
    {state?.allowed === false && <span>As notificações estão desativadas no Android.</span>}
    {state?.backgroundRestricted && <span>O Android restringiu o nandplanner em segundo plano.</span>}
    {state?.samsung && <span>Se o Galaxy suspender o nandplanner, adicione-o à lista de apps nunca suspensos.</span>}
    <button className="np-btn" onClick={() => openSettings("batterySettings")}>
      {state?.samsung ? "Abrir apps nunca suspensos" : "Configurações de bateria do app"}
    </button>
    <button className="np-btn" disabled={!state?.allowed || !state.exact} onClick={test}>Testar aviso em 1 minuto</button>
    {error && <p role="alert">Falha nas notificações da agenda. {error}</p>}
  </section>;
}

export function AndroidNotificationPrompt() {
  const state = useAgenda((s) => s.state);
  if (!state) return null;
  if (!state.allowed) return <button className="np-btn" onClick={() => openSettings("notificationSettings")}>Ativar notificações da agenda</button>;
  if (!state.exact) return <button className="np-btn" onClick={() => openSettings("exactSettings")}>Permitir avisos no horário exato</button>;
  if (state.backgroundRestricted) return <button className="np-btn" onClick={() => openSettings("batterySettings")}>Ver restrições de segundo plano</button>;
  return null;
}
