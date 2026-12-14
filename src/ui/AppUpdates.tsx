import { useEffect, useRef } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { checkForUpdates, downloadUpdate, installUpdate, useUpdates } from "../store/updates";
import { isSmoke } from "../lib/supabase";
import { isAndroid } from "../lib/platform";
import { useState } from "react";
import "./AppUpdates.css";

const TEXT = {
  idle: "Verifique se há uma nova versão do app.", checking: "Verificando…", current: "Você está usando a versão mais recente.",
  unpublished: "O canal de atualizações ainda não está disponível. Tente novamente mais tarde.", available: isAndroid ? "Há uma nova versão. Baixe o APK e toque no arquivo baixado para instalar." : "Há uma nova versão disponível.",
  downloading: "Baixando e verificando a atualização…", ready: "Atualização pronta para instalar.",
  installing: "Salvando suas alterações antes de reiniciar…", error: "Não foi possível verificar atualizações.",
};

export function UpdateSettings() {
  const phase = useUpdates((s) => s.phase);
  const version = useUpdates((s) => s.version);
  const error = useUpdates((s) => s.error);
  const [current, setCurrent] = useState("");
  useEffect(() => { void getVersion().then(setCurrent).catch(() => {}); }, []);
  const dev = import.meta.env.DEV && !isSmoke;
  return <section className="sp-section app-update-settings">
    <h3>Atualizações do aplicativo</h3>
    {current && <span>Versão {current}</span>}
    <p>{dev ? "A atualização automática fica disponível na versão instalada." : TEXT[phase]}{version && !dev ? ` Versão ${version}.` : ""}</p>
    {error && <p className="update-error" role="alert">{error}</p>}
    <div className="np-row">
      <button className="np-btn" disabled={dev || ["checking", "downloading", "installing", "ready"].includes(phase)} onClick={() => void checkForUpdates()}>Verificar atualizações</button>
      {phase === "available" && <button className="np-btn primary" onClick={() => void downloadUpdate()}>Baixar atualização</button>}
      {phase === "ready" && <button className="np-btn primary" onClick={() => void installUpdate()}>Instalar e reiniciar</button>}
    </div>
  </section>;
}

export function AppUpdates() {
  const state = useUpdates();
  const focus = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (import.meta.env.DEV) return;
    const first = window.setTimeout(() => void checkForUpdates(), 15_000);
    const interval = window.setInterval(() => void checkForUpdates(), 6 * 60 * 60 * 1000);
    return () => { window.clearTimeout(first); window.clearInterval(interval); };
  }, []);
  useEffect(() => { if (state.phase === "installing") focus.current?.focus(); }, [state.phase]);

  if (state.phase === "installing") return <div className="update-installing" tabIndex={-1} ref={focus} onKeyDown={(e) => e.stopPropagation()} role="alert" aria-live="assertive">
    <div><h2>Preparando atualização</h2><p>{TEXT.installing}</p><p>O app será reaberto após a instalação.</p></div>
  </div>;
  if (!["available", "downloading", "ready"].includes(state.phase) || state.dismissed) return null;
  const percent = state.total ? Math.min(100, Math.floor(state.downloaded / state.total * 100)) : null;
  return <aside className="update-notice" aria-live="polite">
    <div className="update-notice-title"><strong>nandplanner {state.version}</strong><button className="np-icon-btn" title="Lembrar depois" disabled={state.phase === "downloading"} onClick={() => useUpdates.setState({ dismissed: true })}>×</button></div>
    <p>{TEXT[state.phase]}</p>
    {state.notes && <details><summary>O que mudou</summary><p className="update-notes">{state.notes}</p></details>}
    {state.phase === "downloading" && <progress max={state.total ?? undefined} value={state.total ? state.downloaded : undefined} aria-label="Progresso do download">{percent === null ? "Baixando…" : `${percent}%`}</progress>}
    {state.error && <p className="update-error" role="alert">{state.error}</p>}
    {state.phase === "available" && <button className="np-btn primary" onClick={() => void downloadUpdate()}>Baixar atualização</button>}
    {state.phase === "ready" && <button className="np-btn primary" onClick={() => void installUpdate()}>Instalar e reiniciar</button>}
  </aside>;
}
