// Biblioteca de sons de alarme.
import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { ALLOWED_SOUND, deleteAsset, importAsset } from "../lib/db";
import { uid } from "../lib/ids";
import { nowSeconds } from "../lib/dates";
import "./reminders.css";
import { Pencil, Play, Square, Trash2, X } from "lucide-react";
import { confirmDialog } from "./ConfirmDialog";

export function SoundsPanel() {
  const panel = useUi((s) => s.panel);
  const sounds = useData((s) => s.sounds);
  const settings = useData((s) => s.settings);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [playing, setPlaying] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  if (panel !== "sounds") return null;

  const list = Object.values(sounds).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const play = (key: string, file: string | null) => {
    setPlaying(key);
    invoke("sound_preview", { file });
  };
  const stop = () => {
    setPlaying(null);
    invoke("sound_stop");
  };

  const importSounds = async () => {
    setErr(null);
    try {
      const sel = await open({ multiple: true, filters: [{ name: "Áudio", extensions: ALLOWED_SOUND }] });
      if (!sel) return;
      const paths = Array.isArray(sel) ? sel : [sel];
      for (const p of paths) {
        const file = await importAsset(p);
        const base = p.split(/[\\/]/).pop() ?? "Som";
        useData.getState().upsertSound({
          id: uid(),
          name: base.replace(/\.[^.]+$/, ""),
          file,
          createdAt: nowSeconds(),
        });
      }
    } catch (e) {
      setErr(String(e));
    }
  };

  const commitRename = (id: string) => {
    const s = sounds[id];
    if (s && name.trim()) useData.getState().upsertSound({ ...s, name: name.trim() });
    setEditing(null);
  };

  const isDefault = (id: string | null) => (settings.defaultSoundId ?? null) === id;

  return (
    <div className="np-panel">
      <div className="np-panel-header">
        <span>Sons de alarme</span>
        <button className="np-icon-btn" onClick={() => useUi.getState().setPanel(null)} title="Fechar">
          <X size={18} />
        </button>
      </div>
      <div className="np-panel-body">
        <button className="np-btn primary" onClick={importSounds}>
          + Importar sons…
        </button>
        <div className="rem-sub">Formatos: {ALLOWED_SOUND.join(", ")}</div>
        {err && <div className="rem-err">{err}</div>}

        <div className="rem-list">
          <div className="rem-row">
            <div className="main">
              <div className="ttl">Bipe padrão</div>
              <div className="meta">Som interno</div>
            </div>
            {isDefault(null) ? (
              <span className="rem-badge">Padrão</span>
            ) : (
              <button className="np-btn" onClick={() => useData.getState().updateSettings({ defaultSoundId: null })}>
                Tornar padrão
              </button>
            )}
            <button className="np-icon-btn" title="Ouvir" onClick={() => play("builtin", null)}>
              <Play size={14} />
            </button>
            {playing === "builtin" && (
              <button className="np-icon-btn" title="Parar" onClick={stop}>
                <Square size={14} />
              </button>
            )}
          </div>
          {list.map((s) => (
            <div className="rem-row" key={s.id}>
              <div className="main">
                {editing === s.id ? (
                  <input
                    type="text"
                    autoFocus
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={() => commitRename(s.id)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Enter") commitRename(s.id);
                      if (e.key === "Escape") setEditing(null);
                    }}
                  />
                ) : (
                  <div
                    className="ttl"
                    title="Clique duas vezes para renomear"
                    onDoubleClick={() => {
                      setEditing(s.id);
                      setName(s.name);
                    }}
                  >
                    {s.name}
                  </div>
                )}
                <div className="meta">{s.file}</div>
              </div>
              {isDefault(s.id) ? (
                <span className="rem-badge">Padrão</span>
              ) : (
                <button className="np-btn" onClick={() => useData.getState().updateSettings({ defaultSoundId: s.id })}>
                  Tornar padrão
                </button>
              )}
              <button className="np-icon-btn" title="Ouvir" onClick={() => play(s.id, s.file)}>
                <Play size={14} />
              </button>
              {playing === s.id && (
                <button className="np-icon-btn" title="Parar" onClick={stop}>
                  <Square size={14} />
                </button>
              )}
              <button
                className="np-icon-btn"
                title="Renomear"
                onClick={() => {
                  setEditing(s.id);
                  setName(s.name);
                }}
              >
                <Pencil size={16} />
              </button>
              <button
                className="np-icon-btn"
                title="Excluir"
                onClick={async () => {
                  if (!(await confirmDialog(`Excluir o som "${s.name}"?`))) return;
                  useData.getState().deleteSound(s.id);
                  deleteAsset(s.file).catch(console.error);
                }}
              >
                <Trash2 size={18} />
              </button>
            </div>
          ))}
          {list.length === 0 && <div className="rem-empty">Nenhum som importado ainda.</div>}
        </div>

        <label className="np-field">
          Volume: {Math.round(settings.volume * 100)}%
          <input
            className="rem-range"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={settings.volume}
            onChange={(e) => useData.getState().updateSettings({ volume: Number(e.target.value) })}
          />
        </label>
      </div>
    </div>
  );
}
