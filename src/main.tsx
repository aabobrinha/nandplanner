import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/nunito";
import "./styles.css";
import "./widgets";
import App from "./App";
import { invoke } from "@tauri-apps/api/core";

// Encaminha erros para o terminal do Rust (aparece no `npm run tauri dev`).
const send = (level: string, msg: unknown) => invoke("frontend_log", { level, msg: String(msg) }).catch(() => {});
window.addEventListener("error", (e) => send("error", `${e.message} @ ${e.filename}:${e.lineno}`));
window.addEventListener("unhandledrejection", (e) => send("rejection", e.reason?.stack ?? e.reason));
const origError = console.error;
console.error = (...args: unknown[]) => {
  origError(...args);
  send("console", args.map((a) => (a instanceof Error ? a.stack : typeof a === "object" ? JSON.stringify(a) : String(a))).join(" "));
};

import { clearFitCache } from "./lib/fitText";

// Espera a fonte carregar antes de desenhar: o ajuste automático do texto dos
// post-its mede com ela (medir com a fonte reserva faz o texto estourar).
Promise.all([
  document.fonts.load("400 16px 'Nunito Variable'"),
  document.fonts.load("800 16px 'Nunito Variable'"),
])
  .catch(() => {})
  .finally(() => {
    clearFitCache();
    ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    );
  });
