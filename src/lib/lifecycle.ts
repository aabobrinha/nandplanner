import { invoke } from "@tauri-apps/api/core";
import { flushBoardForExit } from "../store/board";
import { useCloud, waitForCloudWrites } from "../store/cloud";

export async function quitApp() {
  try {
    await flushBoardForExit();
    await waitForCloudWrites();
    await invoke("quit_app");
  } catch (e) { useCloud.setState({ error: String(e) }); }
}
