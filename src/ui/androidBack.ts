import { useEffect } from "react";
import { useCtxMenu } from "../canvas/ContextMenu";
import { isAndroid } from "../lib/platform";
import { isSmoke } from "../lib/supabase";
import { useBoard } from "../store/board";
import { useCloud } from "../store/cloud";
import { useUi } from "../store/ui";
import { useUpdates } from "../store/updates";
import { cancelConfirmation } from "./ConfirmDialog";

function goBack() {
  if (useUpdates.getState().phase === "installing" || cancelConfirmation()) return true;
  const ui = useUi.getState();
  const board = useBoard.getState();
  if (ui.eventDialog) ui.openEvent(null);
  else if (ui.reminderDialog) ui.openReminder(null);
  else if (ui.taskDialog) ui.closeTaskDialog();
  else if (ui.panel) ui.setPanel(null);
  else if (ui.taskPanelId) ui.openTask(null);
  else if (ui.mobilePage === "board" && useCtxMenu.getState().menu) useCtxMenu.setState({ menu: null });
  else if (ui.mobilePage === "board" && board.editingId) board.setEditing(null);
  else return ui.goBackMobile();
  return true;
}

export function useAndroidBack(ready: boolean) {
  useEffect(() => {
    if (!isAndroid || !ready) return;
    const back = (event: Event) => {
      if ((isSmoke || useCloud.getState().userId) && goBack()) event.preventDefault();
    };
    window.addEventListener("nandplanner:android-back", back);
    return () => window.removeEventListener("nandplanner:android-back", back);
  }, [ready]);
}
