// Painel de configurações (useUi.panel === "settings").
import { useEffect, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { Settings } from "../types";
import "./SettingsPanel.css";

const stop = (e: React.KeyboardEvent) => e.stopPropagation();
const SWATCHES = ["#ff9f9f", "#ffb86b", "#ffe670", "#79e08f", "#7fd8e6", "#8fb4ff", "#c2b5ff", "#f3a6e0", "#dddddd"];

export function SettingsPanel() {
  const panel = useUi((s) => s.panel);
  if (panel !== "settings") return null;
  return <SettingsBody />;
}

function SettingsBody() {
  const settings = useData((s) => s.settings);
  const sounds = useData((s) => s.sounds);
  const tags = useData((s) => s.tags);
  const set = (p: Partial<Settings>) => useData.getState().updateSettings(p);
  const close = () => useUi.getState().setPanel(null);

  useEffect(() => {
    isEnabled()
      .then((on) => {
        if (on !== useData.getState().settings.autostart) useData.getState().updateSettings({ autostart: on });
      })
      .catch(() => {});
  }, []);

  const toggleAutostart = async (on: boolean) => {
    try {
      if (on) await enable();
      else await disable();
      set({ autostart: await isEnabled() });
    } catch (e) {
      console.error(e);
      useUi.getState().showToast("Não foi possível alterar a inicialização automática");
    }
  };

  const test = (fullscreen: boolean) =>
    invoke("alarm_test", {
      title: "Teste do nandplanner",
      fullscreen,
      sound: true,
      notify: true,
      soundId: settings.defaultSoundId ?? null,
    }).catch(console.error);

  const sortedTags = useMemo(() => Object.values(tags).sort((a, b) => a.order - b.order), [tags]);
  const soundList = useMemo(() => Object.values(sounds).sort((a, b) => a.name.localeCompare(b.name)), [sounds]);

  const moveTag = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= sortedTags.length) return;
    const a = sortedTags[i];
    const b = sortedTags[j];
    const { upsertTag } = useData.getState();
    // reatribui ordens sequenciais para evitar empates
    sortedTags.forEach((t, k) => {
      const order = k === i ? j : k === j ? i : k;
      if (t.order !== order) upsertTag({ id: t.id, name: t.name, order });
    });
    void a;
    void b;
  };

  const removeTag = (id: string, name: string) => {
    if (confirm(`Excluir a tag "${name}"? Ela será removida das tarefas.`)) useData.getState().deleteTag(id);
  };

  return (
    <div className="np-panel settings-panel" onKeyDown={stop}>
      <div className="np-panel-header">
        <span>Configurações</span>
        <button className="np-icon-btn" onClick={close} title="Fechar">
          ✕
        </button>
      </div>
      <div className="np-panel-body">
        <section className="sp-section">
          <h3>Aparência</h3>
          <div className="sp-seg">
            <button className={settings.theme === "light" ? "active" : ""} onClick={() => set({ theme: "light" })}>
              ☀️ Claro
            </button>
            <button className={settings.theme === "dark" ? "active" : ""} onClick={() => set({ theme: "dark" })}>
              🌙 Escuro
            </button>
          </div>
        </section>

        <section className="sp-section">
          <h3>Inicialização</h3>
          <label className="np-toggle">
            <input type="checkbox" checked={settings.autostart} onChange={(e) => toggleAutostart(e.target.checked)} />
            Iniciar com o Windows
          </label>
        </section>

        <section className="sp-section">
          <h3>Alarmes</h3>
          <label className="np-field">
            Volume: {Math.round(settings.volume * 100)}%
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(settings.volume * 100)}
              onChange={(e) => set({ volume: Number(e.target.value) / 100 })}
              onKeyDown={stop}
            />
          </label>
          <label className="np-field">
            Som padrão
            <select
              value={settings.defaultSoundId ?? ""}
              onChange={(e) => set({ defaultSoundId: e.target.value || null })}
              onKeyDown={stop}
            >
              <option value="">Bipe padrão</option>
              {soundList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <div className="np-row">
            <button className="sp-btn" onClick={() => test(false)}>
              Testar alarme
            </button>
            <button className="sp-btn" onClick={() => test(true)}>
              Testar tela cheia
            </button>
            <button className="sp-link" onClick={() => useUi.setState({ panel: "sounds" })}>
              Gerenciar sons…
            </button>
          </div>
        </section>

        <section className="sp-section">
          <h3>Canvas</h3>
          <label className="np-field">
            Dispositivo de navegação
            <select
              value={settings.inputDevice}
              onChange={(e) => set({ inputDevice: e.target.value as Settings["inputDevice"] })}
              onKeyDown={stop}
            >
              <option value="auto">Automático</option>
              <option value="mouse">Mouse (roda dá zoom)</option>
              <option value="touchpad">Touchpad (dois dedos movem)</option>
            </select>
          </label>
        </section>

        <section className="sp-section">
          <h3>Tags</h3>
          {sortedTags.map((t, i) => (
            <div key={t.id} className="sp-tag">
              <input
                type="color"
                value={/^#[0-9a-f]{6}$/i.test(t.color) ? t.color : "#dddddd"}
                onChange={(e) => useData.getState().upsertTag({ id: t.id, name: t.name, color: e.target.value })}
                title="Cor personalizada"
              />
              <input
                className="sp-tag-name"
                value={t.name}
                onChange={(e) => useData.getState().upsertTag({ id: t.id, name: e.target.value })}
                onKeyDown={stop}
              />
              <button className="np-icon-btn" disabled={i === 0} onClick={() => moveTag(i, -1)} title="Subir">
                ▲
              </button>
              <button
                className="np-icon-btn"
                disabled={i === sortedTags.length - 1}
                onClick={() => moveTag(i, 1)}
                title="Descer"
              >
                ▼
              </button>
              <button className="np-icon-btn" onClick={() => removeTag(t.id, t.name)} title="Excluir tag">
                🗑
              </button>
              <div className="sp-swatches">
                {SWATCHES.map((c) => (
                  <button
                    key={c}
                    className={"sp-swatch" + (c.toLowerCase() === t.color.toLowerCase() ? " on" : "")}
                    style={{ background: c }}
                    onClick={() => useData.getState().upsertTag({ id: t.id, name: t.name, color: c })}
                  />
                ))}
              </div>
            </div>
          ))}
          <button
            className="sp-btn"
            onClick={() =>
              useData.getState().upsertTag({ name: "Nova tag", color: SWATCHES[sortedTags.length % SWATCHES.length], order: sortedTags.length })
            }
          >
            + Nova tag
          </button>
        </section>

        <section className="sp-section">
          <h3>Sobre</h3>
          <div className="sp-about">
            <b>nandplanner</b>
          </div>
          <div className="sp-note">
            Fechar a janela apenas esconde o app na bandeja do sistema, para que os lembretes continuem disparando. Use o
            botão abaixo para encerrar de verdade.
          </div>
          <div>
            <button className="sp-btn sp-danger" onClick={() => invoke("quit_app")}>
              Sair do app
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
