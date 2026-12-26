import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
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
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { ExportDialog } from "./ui/ExportDialog";
import { TaskNoteHover } from "./widgets/TaskNoteHover";
import { FolderSyncDialog } from "./ui/FolderSyncDialog";
import { startFolderSync } from "./canvas/folderSync";
import { RemindersPanel } from "./ui/RemindersPanel";
import { AlarmBanner } from "./ui/AlarmBanner";
import { AlarmWindow } from "./ui/AlarmWindow";
import { CloudGate } from "./ui/CloudGate";
import { CloudStatus } from "./ui/CloudStatus";
import { useCloud } from "./store/cloud";
import { isSmoke, supabase } from "./lib/supabase";
import { localMode } from "./lib/mode";
import { quitApp } from "./lib/lifecycle";
import { AppUpdates } from "./ui/AppUpdates";
import { useUpdates } from "./store/updates";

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
  const updatePhase = useUpdates((s) => s.phase);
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

  useEffect(() => {
    if (ready) startFolderSync();
  }, [ready]);

  useEffect(() => {
    if (!ready || isSmoke || localMode) return; // modo local: nada para sincronizar
    let stopped = false;
    let refreshing = false;
    const refresh = async () => {
      if (refreshing || stopped || useCloud.getState().pending || useBoard.getState().editingId) return;
      refreshing = true;
      try { await useData.getState().refresh(); }
      catch (e) { if (!stopped) useCloud.setState({ error: String(e) }); }
      finally { refreshing = false; }
    };
    const timer = window.setInterval(() => void refresh(), 30_000);
    let debounce: number | undefined;
    const schedule = () => { window.clearTimeout(debounce); debounce = window.setTimeout(() => void refresh(), 800); };
    const channel = !isSmoke && supabase ? supabase.channel("nandplanner-records")
      .on("postgres_changes", { event: "*", schema: "public", table: "np_records" }, () => {
        void invoke("cloud_invalidate").then(schedule).catch(console.error);
      }).subscribe((status) => { if (status === "SUBSCRIBED") schedule(); }) : null;
    const unsubscribe = useCloud.subscribe((state, previous) => { if (!state.pending && previous.pending) schedule(); });
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      stopped = true; window.clearInterval(timer); window.clearTimeout(debounce); unsubscribe();
      if (channel) void supabase?.removeChannel(channel);
      window.removeEventListener("online", refresh); window.removeEventListener("focus", refresh);
    };
  }, [ready]);

  if (error) return <div className="np-fatal">Erro ao iniciar: {error}<button className="np-btn" onClick={() => window.location.reload()}>Tentar novamente</button></div>;
  if (!ready) return <div className="np-loading">nandplanner</div>;

  return (
    <div className="np-app" inert={updatePhase === "installing"}>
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
      <ConfirmDialog />
      <ExportDialog />
      <TaskNoteHover />
      <FolderSyncDialog />
      {toast && <div className="np-toast">{toast.text}</div>}
    </div>
  );
}

export default function App() {
  useEffect(() => {
    if (window.location.hash.startsWith("#alarm")) return;
    const unlisten = listen("quit-requested", () => void quitApp());
    return () => { void unlisten.then((off) => off()); };
  }, []);
  if (window.location.hash.startsWith("#alarm")) return <AlarmWindow />;
  return <><CloudGate><MainApp /></CloudGate><CloudStatus /><AppUpdates /></>;
}
