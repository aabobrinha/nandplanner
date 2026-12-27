// Barra de ferramentas lateral. As ferramentas podem ser arrastadas direto pro quadro.
import { weekKey } from "../lib/dates";
import { ReactNode, useState } from "react";
import { makeElement, Tool, useBoard } from "../store/board";
import { useUi } from "../store/ui";
import { fitAll, zoomBy, zoomAt, viewport, viewportCenterWorld } from "../canvas/ops";
import { CalendarDays, CalendarRange, Eraser, Frame, Hand, HelpCircle, Image, LayoutGrid, Maximize, MousePointer2, Minus, Network, PenLine, Plus, Shapes, SquareKanban, StickyNote, Table, Type, MoveUpRight, Wallet, TvMinimalPlay, ListChecks, Images } from "lucide-react";
import { CanvasElement, EMPTY_FILTERS } from "../types";
import { UndoRedo } from "./UndoRedo";

const IC = { size: 22, strokeWidth: 1.75 };
const TOOLS: { id: Tool; icon: ReactNode; label: string; key: string }[] = [
  { id: "select", icon: <MousePointer2 {...IC} />, label: "Selecionar", key: "V" },
  { id: "hand", icon: <Hand {...IC} />, label: "Mão", key: "H" },
  { id: "sticky", icon: <StickyNote {...IC} />, label: "Post-it", key: "N" },
  { id: "text", icon: <Type {...IC} />, label: "Texto", key: "T" },
  { id: "shape", icon: <Shapes {...IC} />, label: "Forma", key: "S" },
  { id: "arrow", icon: <MoveUpRight {...IC} />, label: "Seta", key: "L" },
  { id: "pen", icon: <PenLine {...IC} />, label: "Caneta", key: "P" },
  { id: "eraser", icon: <Eraser {...IC} />, label: "Borracha", key: "E" },
  { id: "frame", icon: <Frame {...IC} />, label: "Frame", key: "F" },
  { id: "table", icon: <Table {...IC} />, label: "Tabela", key: "" },
  { id: "image", icon: <Image {...IC} />, label: "Imagem", key: "I" },
];

const WIDGETS: { icon: ReactNode; label: string; make: () => [number, number, CanvasElement["data"]]; type: "kanban" | "weekly" | "calendar" | "taskTree" | "budget" | "embed" | "weekGoals" | "assetList" }[] = [
  { type: "kanban", icon: <SquareKanban size={18} />, label: "Kanban", make: () => [1400, 820, { title: "Kanban", filters: { ...EMPTY_FILTERS }, showDone: true }] },
  { type: "weekly", icon: <CalendarRange size={18} />, label: "Planner semanal", make: () => [1400, 560, { weekOffset: 0, title: "Planner semanal" }] },
  { type: "calendar", icon: <CalendarDays size={18} />, label: "Calendário", make: () => [900, 820, { monthOffset: 0, title: "Calendário" }] },
  { type: "weekGoals", icon: <ListChecks size={18} />, label: "Metas da semana", make: () => [1100, 620, { title: "Metas da semana", weekStart: weekKey(new Date()), items: [] }] },
  { type: "budget", icon: <Wallet size={18} />, label: "Gastos do mês", make: () => [1480, 1180, { title: "Gastos do mês", currency: "€", periods: [], currentId: null }] },
  { type: "embed", icon: <TvMinimalPlay size={18} />, label: "Vídeo do YouTube", make: () => [400, 340, { kind: "youtube", src: "" }] },
  { type: "assetList", icon: <Images size={18} />, label: "Assets do jogo", make: () => [1400, 900, { title: "Assets do jogo", types: [], priorities: {} }] },
  { type: "taskTree", icon: <Network size={18} />, label: "Árvore de tarefas", make: () => [1600, 900, { title: "Árvore de tarefas", tagIds: [], showDone: false }] },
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
      {/* barra de ferramentas e desfazer/refazer empilhados numa coluna só (não se sobrepõem) */}
      <div className="np-leftbar">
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
            <span className="np-tool-icon"><LayoutGrid {...IC} /></span>
          </button>
        </div>
        <UndoRedo />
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
              {w.icon} {w.label}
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
              <span className={`np-shape-ico ${s}`} />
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
        <button onClick={fitAll} title="Enquadrar tudo (Shift 1)">
          <Maximize size={18} strokeWidth={1.75} />
        </button>
        <span className="np-zoom-sep" />
        <button onClick={() => zoomBy(1 / 1.2)} title="Menos zoom (Ctrl -)">
          <Minus size={18} strokeWidth={2} />
        </button>
        <button className="np-zoom-value" onClick={() => zoomAt(1, viewport.w / 2, viewport.h / 2)} title="Zoom 100% (Ctrl 0)">
          {Math.round(zoom * 100)}%
        </button>
        <button onClick={() => zoomBy(1.2)} title="Mais zoom (Ctrl +)">
          <Plus size={18} strokeWidth={2} />
        </button>
        <span className="np-zoom-sep" />
        <button onClick={() => useUi.getState().setPanel("help")} title="Ajuda e atalhos (?)">
          <HelpCircle size={18} strokeWidth={1.75} />
        </button>
      </div>
    </>
  );
}
