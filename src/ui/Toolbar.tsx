// Barra de ferramentas lateral. As ferramentas podem ser arrastadas direto pro quadro.
import { ReactNode, useState } from "react";
import { makeElement, Tool, useBoard } from "../store/board";
import { useUi } from "../store/ui";
import { fitAll, zoomBy, zoomAt, viewport, viewportCenterWorld } from "../canvas/ops";
import { CanvasElement, EMPTY_FILTERS } from "../types";
import { Icon, IconName } from "./Icon";

const TOOLS: { id: Tool; icon: ReactNode; label: string; key: string }[] = [
  { id: "select", icon: "⬉", label: "Selecionar", key: "V" },
  { id: "hand", icon: <Icon name="hand" size={20} />, label: "Mão", key: "H" },
  { id: "sticky", icon: <Icon name="sticky" size={20} />, label: "Post-it", key: "N" },
  { id: "text", icon: "T", label: "Texto", key: "T" },
  { id: "shape", icon: "◻", label: "Forma", key: "S" },
  { id: "arrow", icon: "↗", label: "Seta", key: "L" },
  { id: "pen", icon: "✎", label: "Caneta", key: "P" },
  { id: "eraser", icon: "⌫", label: "Borracha", key: "E" },
  { id: "frame", icon: "⬚", label: "Frame", key: "F" },
  { id: "table", icon: "▦", label: "Tabela", key: "" },
  { id: "image", icon: <Icon name="image" size={20} />, label: "Imagem", key: "I" },
];

const WIDGETS: { icon: IconName; label: string; make: () => [number, number, CanvasElement["data"]]; type: "kanban" | "weekly" | "calendar" | "taskTree" }[] = [
  { type: "kanban", icon: "kanban", label: "Kanban", make: () => [1400, 820, { title: "Kanban", filters: { ...EMPTY_FILTERS }, showDone: true }] },
  { type: "weekly", icon: "week", label: "Planner semanal", make: () => [1400, 560, { weekOffset: 0, title: "Planner semanal" }] },
  { type: "calendar", icon: "calendar", label: "Calendário", make: () => [900, 820, { monthOffset: 0, title: "Calendário" }] },
  { type: "taskTree", icon: "tree", label: "Árvore de tarefas", make: () => [1600, 900, { title: "Árvore de tarefas", tagIds: [], showDone: false }] },
];

function insertWidget(w: (typeof WIDGETS)[number]) {
  const b = useBoard.getState();
  if (!b.boardId) return;
  const [width, height, data] = w.make();
  const c = viewportCenterWorld();
  const el = makeElement(w.type, c.x - width / 2, c.y - height / 2, width, height, data as never);
  b.add([el]);
  b.select([el.id]);
}

export const STICKY_COLORS = ["#ffe670", "#ff9f9f", "#79e08f", "#c2b5ff", "#8fd3ff", "#ffc078", "#ddebe2", "#f5f5f5"];
export const PEN_COLORS = ["#252927", "#e03131", "#2f9e44", "#1971c2", "#9c36b5", "#f08c00", "#ffffff"];

export function Toolbar() {
  const tool = useBoard((s) => s.tool);
  const opts = useBoard((s) => s.toolOptions);
  const zoom = useBoard((s) => s.camera.zoom);
  const set = useBoard.getState().setTool;
  const setOpt = useBoard.getState().setToolOption;
  const [widgetsOpen, setWidgetsOpen] = useState(false);

  return (
    <>
      <div className="np-toolbar np-overlay-ui">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={`np-tool${tool === t.id ? " is-active" : ""}`}
            title={`${t.label}${t.key ? ` (${t.key})` : ""}`}
            onClick={() => set(t.id)}
            draggable={["sticky", "text", "shape", "frame", "table"].includes(t.id)}
            onDragStart={(e) => {
              e.dataTransfer.setData("application/x-np-tool", t.id);
              e.dataTransfer.effectAllowed = "copy";
            }}
          >
            <span className="np-tool-icon">{t.icon}</span>
          </button>
        ))}
        <div className="np-toolbar-sep" />
        <button className={`np-tool${widgetsOpen ? " is-active" : ""}`} title="Inserir widget" onClick={() => setWidgetsOpen(!widgetsOpen)}>
          <Icon name="widgets" size={20} />
        </button>
        <button className="np-tool" title="Lembretes" onClick={() => useUi.getState().setPanel("reminders")}>
          <Icon name="alarm" size={20} />
        </button>
      </div>

      {widgetsOpen && (
        <div className="np-tool-options np-widget-menu np-overlay-ui">
          {WIDGETS.map((w) => (
            <button
              key={w.type}
              className="np-btn"
              onClick={() => {
                insertWidget(w);
                setWidgetsOpen(false);
              }}
            >
              <Icon name={w.icon} /> {w.label}
            </button>
          ))}
        </div>
      )}

      {/* opções da ferramenta */}
      {tool === "sticky" && (
        <div className="np-tool-options np-overlay-ui">
          {STICKY_COLORS.map((c) => (
            <button key={c} className={`np-swatch${opts.stickyColor === c ? " is-on" : ""}`} style={{ background: c }} onClick={() => setOpt("stickyColor", c)} />
          ))}
        </div>
      )}
      {tool === "shape" && (
        <div className="np-tool-options np-overlay-ui">
          {(["rect", "round", "ellipse"] as const).map((s) => (
            <button key={s} className={`np-opt${opts.shape === s ? " is-on" : ""}`} onClick={() => setOpt("shape", s)}>
              {s === "rect" ? "▭" : s === "round" ? "▢" : "◯"}
            </button>
          ))}
        </div>
      )}
      {tool === "pen" && (
        <div className="np-tool-options np-overlay-ui">
          {PEN_COLORS.map((c) => (
            <button key={c} className={`np-swatch${opts.penColor === c ? " is-on" : ""}`} style={{ background: c }} onClick={() => setOpt("penColor", c)} />
          ))}
          <div className="np-toolbar-sep v" />
          {[2, 4, 8, 14].map((s) => (
            <button key={s} className={`np-opt${opts.penSize === s ? " is-on" : ""}`} onClick={() => setOpt("penSize", s)}>
              <span className="np-dot" style={{ width: s + 2, height: s + 2 }} />
            </button>
          ))}
        </div>
      )}
      {tool === "eraser" && (
        <div className="np-tool-options np-overlay-ui">
          {[8, 16, 32, 64].map((s) => (
            <button key={s} className={`np-opt${opts.eraserSize === s ? " is-on" : ""}`} onClick={() => setOpt("eraserSize", s)}>
              <span className="np-dot hollow" style={{ width: Math.min(28, s / 2 + 4), height: Math.min(28, s / 2 + 4) }} />
            </button>
          ))}
        </div>
      )}

      <div className="np-zoom np-overlay-ui">
        <button onClick={() => zoomBy(1 / 1.2)} title="Menos zoom (Ctrl -)">
          −
        </button>
        <button className="np-zoom-value" onClick={() => zoomAt(1, viewport.w / 2, viewport.h / 2)} title="Zoom 100% (Ctrl 0)">
          {Math.round(zoom * 100)}%
        </button>
        <button onClick={() => zoomBy(1.2)} title="Mais zoom (Ctrl +)">
          +
        </button>
        <button onClick={fitAll} title="Enquadrar tudo (Shift 1)">
          ⛶
        </button>
      </div>
    </>
  );
}
