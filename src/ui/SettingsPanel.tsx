// Painel de configurações (useUi.panel === "settings").
import { useEffect, useMemo, useState } from "react";
import { useCloud } from "../store/cloud";
import { signOutCloud } from "./CloudGate";
import { chooseLocal, leaveLocal, localMode } from "../lib/mode";
import "./CloudGate.css";
import { quitApp } from "../lib/lifecycle";
import { flushBoardForExit } from "../store/board";
import { UpdateSettings } from "./AppUpdates";
import { invoke } from "@tauri-apps/api/core";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { useBoard } from "../store/board";
import { tagTree } from "../lib/tags";
import { DEFAULT_TASK_REMINDERS, Settings, Tag } from "../types";
import "./SettingsPanel.css";
import { ChevronDown, ChevronUp, Moon, Plus, Sun, Trash2, X } from "lucide-react";
import { BrandSymbol } from "./BrandSymbol";
import { ReminderPresetsEditor } from "./TaskPanel";
import { confirmDialog } from "./ConfirmDialog";

const stop = (e: React.KeyboardEvent) => e.stopPropagation();
const SWATCHES = ["#ff9f9f", "#ffb86b", "#ffe670", "#79e08f", "#7fd8e6", "#8fb4ff", "#c2b5ff", "#f3a6e0", "#ddebe2", "#dddddd"];

/** Uma tag (ou subtag): cor, nome, ordem entre irmãs, excluir. */
function TagRow({ t, siblings, i, onAddSub }: { t: Tag; siblings: Tag[]; i: number; onAddSub?: () => void }) {
  const { upsertTag } = useData.getState();
  const move = (dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= siblings.length) return;
    // reatribui ordens sequenciais entre as irmãs para evitar empates
    siblings.forEach((x, k) => {
      const order = k === i ? j : k === j ? i : k;
      if (x.order !== order) upsertTag({ id: x.id, name: x.name, order });
    });
  };
  const remove = async () => {
    const subs = Object.values(useData.getState().tags).filter((x) => x.parentId === t.id).length;
    const title = subs ? `Excluir a tag "${t.name}" e suas ${subs} subtag(s)?` : `Excluir a tag "${t.name}"?`;
    if (await confirmDialog(title, subs ? "Elas serão removidas das tarefas." : "Ela será removida das tarefas.")) useData.getState().deleteTag(t.id);
  };
  return (
    <div className={"sp-tag" + (t.parentId ? " is-sub" : "")}>
      <input
        type="color"
        value={/^#[0-9a-f]{6}$/i.test(t.color) ? t.color : "#dddddd"}
        onChange={(e) => upsertTag({ id: t.id, name: t.name, color: e.target.value })}
        title="Cor personalizada"
      />
      <input className="sp-tag-name" value={t.name} onChange={(e) => upsertTag({ id: t.id, name: e.target.value })} onKeyDown={stop} />
      <button className="np-icon-btn" disabled={i === 0} onClick={() => move(-1)} title="Subir">
        <ChevronUp size={16} />
      </button>
      <button className="np-icon-btn" disabled={i === siblings.length - 1} onClick={() => move(1)} title="Descer">
        <ChevronDown size={16} />
      </button>
      {onAddSub && (
        <button className="np-icon-btn" onClick={onAddSub} title="Nova subtag">
          <Plus size={16} />
        </button>
      )}
      <button className="np-icon-btn" onClick={remove} title={t.parentId ? "Excluir subtag" : "Excluir tag"}>
        <Trash2 size={18} />
      </button>
      {!t.parentId && (
        <div className="sp-swatches">
          {SWATCHES.map((c) => (
            <button
              key={c}
              className={"sp-swatch" + (c.toLowerCase() === t.color.toLowerCase() ? " on" : "")}
              style={{ background: c }}
              onClick={() => upsertTag({ id: t.id, name: t.name, color: c })}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function SettingsPanel() {
  const panel = useUi((s) => s.panel);
  if (panel !== "settings") return null;
  return <SettingsBody />;
}

function SettingsBody() {
  const email = useCloud((s) => s.email);
  const pending = useCloud((s) => s.pending);
  const [accountError, setAccountError] = useState("");
  const logout = async () => {
    try {
      await flushBoardForExit();
      await signOutCloud();
    } catch (e) { setAccountError(String(e)); }
  };
  const settings = useData((s) => s.settings);
  const sounds = useData((s) => s.sounds);
  const tags = useData((s) => s.tags);
  const boardId = useBoard((s) => s.boardId);
  const board = useData((s) => (boardId ? s.boards[boardId] : undefined));
  const set = (p: Partial<Settings>) => useData.getState().updateSettings(p);
  const close = () => useUi.getState().setPanel(null);

  useEffect(() => {
    isEnabled()
      .then((v) => {
        const on = !!v;
        if (on !== useData.getState().settings.autostart) useData.getState().updateSettings({ autostart: on });
      })
      .catch(() => {});
  }, []);

  const toggleAutostart = async (on: boolean) => {
    try {
      if (on) await enable();
      else await disable();
      set({ autostart: !!(await isEnabled()) });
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

  const tree = useMemo(() => tagTree(tags), [tags]);
  const roots = tree.map((n) => n.tag);
  const soundList = useMemo(() => Object.values(sounds).sort((a, b) => a.name.localeCompare(b.name)), [sounds]);

  return (
    <div className="np-panel settings-panel" onKeyDown={stop}>
      <div className="np-panel-header">
        <span>Configurações</span>
        <button className="np-icon-btn" onClick={close} title="Fechar">
          <X size={18} />
        </button>
      </div>
      <div className="np-panel-body">
        <UpdateSettings />
        {localMode ? (
          <section className="sp-section cloud-account">
            <h3>Armazenamento</h3>
            <span>Usando apenas localmente: os dados ficam salvos neste computador, sem conta.</span>
            <button className="np-btn" disabled={pending > 0} onClick={() => void flushBoardForExit().then(leaveLocal)}>Entrar em uma conta</button>
          </section>
        ) : <section className="sp-section cloud-account">
          <h3>Conta e nuvem</h3>
          <span>{email || "Conta de teste"}</span>
          <span>{pending ? `${pending} gravação(ões) pendente(s)` : "Alterações enviadas ao Supabase"}</span>
          <button className="np-btn" disabled={pending > 0} onClick={() => void logout()}>Sair da conta</button>
          <button
            className="np-btn"
            disabled={pending > 0}
            title="Abre os dados salvos neste computador (sem conta e sem internet). Os dados da nuvem não são copiados."
            onClick={() => void flushBoardForExit().then(() => { chooseLocal(); window.location.reload(); }).catch((e) => setAccountError(String(e)))}
          >
            Usar apenas localmente
          </button>
          {accountError && <p role="alert">{accountError}</p>}
        </section>}
        <section className="sp-section">
          <h3>Aparência</h3>
          <div className="sp-seg">
            <button className={settings.theme === "light" ? "active" : ""} onClick={() => set({ theme: "light" })}>
              <Sun size={18} /> Claro
            </button>
            <button className={settings.theme === "dark" ? "active" : ""} onClick={() => set({ theme: "dark" })}>
              <Moon size={18} /> Escuro
            </button>
          </div>
        </section>

        <section className="sp-section">
          <h3>Inicialização</h3>
          <label className="np-toggle">
            <input
              type="checkbox"
              checked={settings.autostart}
              disabled={import.meta.env.DEV && !settings.autostart}
              onChange={(e) => toggleAutostart(e.target.checked)}
            />
            Iniciar com o Windows
          </label>
          {import.meta.env.DEV && <div className="sp-note">Só no app instalado: a versão de desenvolvimento precisa do Vite rodando.</div>}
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
          <div className="sp-note">Subtags viram os ramos da árvore de tarefas. Filtrar por uma tag inclui as subtags dela.</div>
          {tree.map(({ tag, children }, i) => (
            <div key={tag.id} className="sp-tag-group">
              <TagRow
                t={tag}
                siblings={roots}
                i={i}
                onAddSub={() => useData.getState().upsertTag({ name: "Nova subtag", color: tag.color, order: children.length, parentId: tag.id })}
              />
              {children.map((c, k) => (
                <TagRow key={c.id} t={c} siblings={children} i={k} />
              ))}
            </div>
          ))}
          <button
            className="sp-btn"
            onClick={() => useData.getState().upsertTag({ name: "Nova tag", color: SWATCHES[roots.length % SWATCHES.length], order: roots.length, parentId: null })}
          >
            + Nova tag
          </button>
        </section>

        {board && (
          <section className="sp-section">
            <h3>Quadro atual: {board.name}</h3>
            <div className="sp-note">Lembretes criados junto com cada tarefa nova deste quadro (relativos ao prazo).</div>
            <ReminderPresetsEditor
              value={board.defaultReminders ?? DEFAULT_TASK_REMINDERS}
              onChange={(v) => useData.getState().updateBoard(board.id, { defaultReminders: v })}
            />
            {board.defaultReminders && (
              <button className="sp-link" onClick={() => useData.getState().updateBoard(board.id, { defaultReminders: null })}>
                Restaurar padrão (3 dias e 1 dia antes)
              </button>
            )}
          </section>
        )}

        <section className="sp-section">
          <h3>Sobre</h3>
          <div className="sp-about">
            <BrandSymbol size={20} /> <b>nandplanner</b>
          </div>
          <div className="sp-note">Seu trabalho, no seu espaço. Um produto da Nand Interactive.</div>
          <div className="sp-note">
            Fechar a janela apenas esconde o app na bandeja do sistema, para que os lembretes continuem disparando. Use o
            botão abaixo para encerrar de verdade.
          </div>
          <div>
            <button className="sp-btn sp-danger" onClick={() => void quitApp()}>
              Sair do app
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
