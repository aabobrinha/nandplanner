// Janela "Exportar como imagem": qualidade (do arquivo leve ao máximo), área, fundo e tema.
import "./ExportDialog.css";
import { useMemo, useState } from "react";
import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { Download, X } from "lucide-react";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import {
  exportBounds,
  exportFileName,
  exportSize,
  nativeImageScale,
  renderBoardImage,
  type ExportArea,
  type ExportFormat,
} from "../canvas/exportImage";

export const useExportDialog = create<{ open: boolean }>(() => ({ open: false }));
export const openExportDialog = () => useExportDialog.setState({ open: true });

type PresetId = "max" | "high" | "medium" | "light";
interface Preset {
  id: PresetId;
  label: string;
  desc: string;
  scale: (native: number) => number;
  format: ExportFormat;
  quality: number;
  /** bytes por pixel, só para a estimativa */
  bpp: number;
}
export const PRESETS: Preset[] = [
  {
    id: "max",
    label: "Máxima",
    desc: "Imagens na resolução original e texto nítido mesmo com muito zoom. Arquivo bem grande (PNG).",
    scale: (n) => Math.min(4, Math.max(2, n)),
    format: "png",
    quality: 1,
    bpp: 1.6,
  },
  { id: "high", label: "Alta", desc: "Tudo bem legível no tamanho real do quadro (PNG).", scale: () => 1, format: "png", quality: 1, bpp: 1.3 },
  { id: "medium", label: "Média", desc: "Boa para mandar para alguém: texto normal legível, arquivo menor (JPEG).", scale: () => 0.6, format: "jpeg", quality: 0.88, bpp: 0.22 },
  { id: "light", label: "Leve", desc: "Visão geral bem pequena; texto miúdo pode ficar ilegível (JPEG).", scale: () => 0.3, format: "jpeg", quality: 0.78, bpp: 0.14 },
];

const fmtMB = (bytes: number) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(bytes >= 1e8 ? 0 : 1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);
const fmtPx = (n: number) => n.toLocaleString("pt-BR");

export function ExportDialog() {
  const open = useExportDialog((s) => s.open);
  if (!open) return null;
  return <ExportBody />;
}

function ExportBody() {
  const selection = useBoard((s) => s.selection);
  const theme = useData((s) => s.settings.theme);
  const [preset, setPreset] = useState<PresetId>("high");
  const [area, setArea] = useState<ExportArea>(selection.length ? "selection" : "board");
  const [transparent, setTransparent] = useState(false);
  const [exportTheme, setExportTheme] = useState<"light" | "dark">(theme === "dark" ? "dark" : "light");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const close = () => !busy && useExportDialog.setState({ open: false });

  const region = useMemo(() => exportBounds(area), [area]);
  const native = useMemo(() => nativeImageScale(area), [area]);
  const sizes = useMemo(
    () => (region ? PRESETS.map((p) => ({ id: p.id, ...exportSize(region, p.scale(native)), bpp: p.bpp })) : []),
    [region, native],
  );
  const cur = PRESETS.find((p) => p.id === preset)!;

  const run = async () => {
    setError("");
    const path = await save({
      defaultPath: exportFileName(cur.format),
      filters: [cur.format === "png" ? { name: "Imagem PNG", extensions: ["png"] } : { name: "Imagem JPEG", extensions: ["jpg", "jpeg"] }],
    }).catch(() => null);
    if (!path) return;
    setBusy("Preparando…");
    try {
      const { blob, width, height } = await renderBoardImage(
        { area, scale: cur.scale(native), format: cur.format, quality: cur.quality, transparent: transparent && cur.format === "png", theme: exportTheme },
        (done, total, stage) => setBusy(stage === "Desenhando" ? `Desenhando ${done}/${total}…` : `${stage}…`),
      );
      setBusy("Salvando…");
      await invoke("export_write", await blob.arrayBuffer(), { headers: { "x-path": encodeURIComponent(path) } });
      useExportDialog.setState({ open: false });
      useUi.getState().showToast(`Imagem salva (${fmtPx(width)} × ${fmtPx(height)} px, ${fmtMB(blob.size)})`);
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="np-modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="np-modal np-export" onKeyDown={(e) => e.stopPropagation()}>
        <div className="np-export-head">
          <h2>Exportar como imagem</h2>
          <button className="np-icon-btn" onClick={close} disabled={!!busy} title="Fechar">
            <X size={18} />
          </button>
        </div>

        <div className="np-export-label">Qualidade</div>
        <div className="np-export-presets">
          {PRESETS.map((p) => {
            const sz = sizes.find((s) => s.id === p.id);
            return (
              <button key={p.id} className={`np-export-preset${preset === p.id ? " is-on" : ""}`} onClick={() => setPreset(p.id)} disabled={!!busy}>
                <span className="np-export-preset-top">
                  <b>{p.label}</b>
                  {sz && <span>≈ {fmtMB(sz.w * sz.h * sz.bpp)}</span>}
                </span>
                <span className="np-export-desc">{p.desc}</span>
                {sz && (
                  <span className="np-export-px">
                    {fmtPx(sz.w)} × {fmtPx(sz.h)} px{sz.limited ? " · reduzido para caber no limite" : ""}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="np-export-row">
          <div className="np-export-label">Área</div>
          <div className="np-export-seg">
            <button className={area === "board" ? "is-on" : ""} onClick={() => setArea("board")} disabled={!!busy}>
              Quadro inteiro
            </button>
            <button className={area === "selection" ? "is-on" : ""} onClick={() => setArea("selection")} disabled={!!busy || !selection.length} title={selection.length ? "" : "Selecione itens no quadro antes"}>
              Seleção{selection.length ? ` (${selection.length})` : ""}
            </button>
            <button className={area === "view" ? "is-on" : ""} onClick={() => setArea("view")} disabled={!!busy}>
              O que está na tela
            </button>
          </div>
        </div>
        <div className="np-export-row">
          <div className="np-export-label">Tema</div>
          <div className="np-export-seg">
            <button className={exportTheme === "light" ? "is-on" : ""} onClick={() => setExportTheme("light")} disabled={!!busy}>
              Claro
            </button>
            <button className={exportTheme === "dark" ? "is-on" : ""} onClick={() => setExportTheme("dark")} disabled={!!busy}>
              Escuro
            </button>
          </div>
        </div>
        <label className={`np-export-check${cur.format !== "png" ? " is-disabled" : ""}`} title={cur.format !== "png" ? "JPEG não tem transparência" : ""}>
          <input type="checkbox" checked={transparent && cur.format === "png"} disabled={cur.format !== "png" || !!busy} onChange={(e) => setTransparent(e.target.checked)} />
          Fundo transparente
        </label>

        {error && <p className="np-export-error">{error}</p>}
        <div className="np-export-foot">
          <span className="np-export-note">{busy ?? (region ? "Os tamanhos são estimativas." : "O quadro está vazio.")}</span>
          <button className="np-btn" onClick={close} disabled={!!busy}>
            Cancelar
          </button>
          <button className="np-btn primary" onClick={() => void run()} disabled={!!busy || !region}>
            <Download size={15} /> {busy ? "Exportando…" : "Exportar"}
          </button>
        </div>
      </div>
    </div>
  );
}
