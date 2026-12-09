import { useEffect, useState } from "react";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import { listen } from "@tauri-apps/api/event";
import { useData } from "./store/data";
import { useBoard } from "./store/board";
import { useUi } from "./store/ui";
import { initAssets } from "./lib/db";
import { Canvas } from "./canvas/Canvas";
import { focusElement } from "./canvas/ops";
import { useShortcuts } from "./ui/shortcuts";
import { Toolbar } from "./ui/Toolbar";
import { TopBar } from "./ui/TopBar";
import { DragGhost } from "./ui/DragGhost";
import { FloatingBar } from "./ui/FloatingBar";
import { TaskDialog, TaskPanel } from "./ui/TaskPanel";
import { ReminderDialog } from "./ui/ReminderDialog";
import { EventDialog } from "./ui/EventDialog";
import { BoardsPanel } from "./ui/BoardsPanel";
import { SoundsPanel } from "./ui/SoundsPanel";
import { SettingsPanel } from "./ui/SettingsPanel";
import { HelpPanel } from "./ui/HelpPanel";
import { RemindersPanel } from "./ui/RemindersPanel";
import { AlarmBanner } from "./ui/AlarmBanner";
import { AlarmWindow } from "./ui/AlarmWindow";

/** Alvo pedido pelo Rust (notificação/alarme): abre o quadro, foca o elemento ou abre a tarefa. */
interface FocusTarget {
  boardId?: string | null;
  elementId?: string | null;
  taskId?: string | null;
}

export async function goToTarget(t: FocusTarget) {
  const ui = useUi.getState();
  if (t.boardId && useData.getState().boards[t.boardId]) {
    await ui.openBoard(t.boardId, { focusElementId: t.elementId ?? undefined });
  } else if (t.elementId && useBoard.getState().elements[t.elementId]) {
    focusElement(t.elementId);
  }
  if (t.taskId) ui.openTask(t.taskId);
}

function MainApp() {
  const ready = useData((s) => s.ready);
  const theme = useData((s) => s.settings.theme);
  const toast = useUi((s) => s.toast);
  const [error, setError] = useState<string | null>(null);
  useShortcuts();

  useEffect(() => {
    (async () => {
      try {
        await initAssets();
        await useData.getState().init();
        const home = useData.getState().settings.homeBoardId;
        if (home) await useUi.getState().openBoard(home);
      } catch (e) {
        console.error(e);
        setError(String(e));
      }
    })();
    const un = listen<FocusTarget>("focus-target", (e) => goToTarget(e.payload));
    // salva pendências ao esconder a janela
    const onHide = () => document.visibilityState === "hidden" && useBoard.getState().flushSave();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      un.then((f) => f());
      document.removeEventListener("visibilitychange", onHide);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  if (error) return <div className="np-fatal">Erro ao iniciar: {error}</div>;
  if (!ready) return <div className="np-loading">NandPlanner</div>;

  return (
    <div className="np-app">
      <ErrorBoundary name="o quadro">
        <Canvas />
      </ErrorBoundary>
      <TopBar />
      <Toolbar />
      <FloatingBar />
      <TaskPanel />
      <TaskDialog />
      <ReminderDialog />
      <EventDialog />
      <BoardsPanel />
      <SoundsPanel />
      <SettingsPanel />
      <HelpPanel />
      <RemindersPanel />
      <AlarmBanner />
      <DragGhost />
      {toast && <div className="np-toast">{toast.text}</div>}
    </div>
  );
}

export default function App() {
  if (window.location.hash.startsWith("#alarm")) return <AlarmWindow />;
  return <MainApp />;
}
