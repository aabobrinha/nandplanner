import { useEffect, useRef, useState } from "react";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { AlarmClock, ArrowLeft, Check, ChevronRight, FolderKanban, Menu, Moon, MoreVertical, Settings, Sun, Volume2 } from "lucide-react";
import { BrandSymbol } from "./BrandSymbol";
import { useCloud } from "../store/cloud";
import { openExportDialog } from "./ExportDialog";
import { openFolderSyncDialog } from "./FolderSyncDialog";

const STATUS_LABEL = { saved: "Salvo", pending: "Alterações pendentes", saving: "Salvando…", error: "Erro ao salvar — tentando de novo" };
const STATUS_SHORT = { saved: "Salvo", pending: "Salvando…", saving: "Salvando…", error: "Erro" };
const GRIDS = [
  { id: "dots", label: "Grade de pontos" },
  { id: "lines", label: "Grade de linhas" },
  { id: "none", label: "Sem grade" },
] as const;
const IC = { size: 20, strokeWidth: 1.75 };

export function TopBar() {
  const trail = useUi((s) => s.trail);
  const boards = useData((s) => s.boards);
  const theme = useData((s) => s.settings.theme);
  const save = useBoard((s) => s.saveStatus);
  const cloudPending = useCloud((s) => s.pending);
  const cloudError = useCloud((s) => s.error);
  const visibleSave = cloudError ? "error" : cloudPending ? "saving" : save;
  const boardId = useBoard((s) => s.boardId);
  const board = boardId ? boards[boardId] : null;
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const ui = useUi.getState();

  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menu]);

  return (
    <div className="np-topbar np-overlay-ui">
      <div className="np-topbar-left">
        <button className="np-icon-btn" title="Quadros" onClick={() => ui.setPanel("boards")}>
          <Menu {...IC} />
        </button>
        <span className="np-logo">
          <BrandSymbol size={22} />
          nandplanner
        </span>
        {trail.length > 1 && (
          <button className="np-icon-btn" title="Voltar" onClick={ui.goBack}>
            <ArrowLeft {...IC} />
          </button>
        )}
        <div className="np-breadcrumb">
          {trail.map((id, i) => {
            const b = boards[id];
            if (!b) return null;
            const last = i === trail.length - 1;
            if (last && editing)
              return (
                <input
                  key={id}
                  autoFocus
                  className="np-board-name-input"
                  defaultValue={b.name}
                  onBlur={(e) => {
                    useData.getState().updateBoard(id, { name: e.target.value.trim() || b.name });
                    setEditing(false);
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter" || e.key === "Escape") (e.target as HTMLInputElement).blur();
                  }}
                />
              );
            return (
              <span key={id} className="np-crumb-wrap">
                {i > 0 && <span className="np-crumb-sep"><ChevronRight size={14} /></span>}
                <button
                  className={`np-crumb${last ? " is-current" : ""}`}
                  onClick={() => (last ? setEditing(true) : ui.openBoard(id))}
                  title={last ? "Clique para renomear" : "Abrir"}
                >
                  {b.name}
                </button>
              </span>
            );
          })}
        </div>
        <span className={`np-save np-save-${visibleSave}`} title={STATUS_LABEL[visibleSave]}>
          <span className="np-save-dot" />
          {STATUS_SHORT[visibleSave]}
        </span>
        <div className="np-menu-wrap" ref={menuRef}>
          <button className="np-icon-btn" title="Mais opções" onClick={() => setMenu((v) => !v)}>
            <MoreVertical {...IC} />
          </button>
          {menu && (
            <div className="np-menu">
              {board &&
                GRIDS.map((g) => (
                  <button
                    key={g.id}
                    className="np-menu-item"
                    onClick={() => {
                      useData.getState().updateBoard(board.id, { grid: g.id });
                      setMenu(false);
                    }}
                  >
                    <span className="np-menu-check">{board.grid === g.id && <Check size={14} strokeWidth={2.5} />}</span>
                    {g.label}
                  </button>
                ))}
              <div className="np-menu-sep" />
              <button
                className="np-menu-item"
                onClick={() => {
                  setMenu(false);
                  setEditing(true);
                }}
              >
                <span className="np-menu-check" />
                Renomear quadro
              </button>
              <button
                className="np-menu-item"
                onClick={() => {
                  setMenu(false);
                  openExportDialog();
                }}
              >
                <span className="np-menu-check" />
                Exportar como imagem…
              </button>
              <button
                className="np-menu-item"
                onClick={() => {
                  setMenu(false);
                  openFolderSyncDialog();
                }}
              >
                <span className="np-menu-check" />
                Pasta para IA (sempre atualizada)…
              </button>
              <button
                className="np-menu-item"
                onClick={() => {
                  setMenu(false);
                  ui.setPanel("settings");
                }}
              >
                <span className="np-menu-check" />
                Configurações
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="np-topbar-right">
        <button className="np-icon-btn" title="Lembretes" onClick={() => ui.setPanel("reminders")}>
          <AlarmClock {...IC} />
        </button>
        <button className="np-icon-btn" title="Sons de alarme" onClick={() => ui.setPanel("sounds")}>
          <Volume2 {...IC} />
        </button>
        <button
          className="np-icon-btn"
          title={theme === "dark" ? "Tema claro" : "Tema escuro"}
          onClick={() => useData.getState().updateSettings({ theme: theme === "dark" ? "light" : "dark" })}
        >
          {theme === "dark" ? <Sun {...IC} /> : <Moon {...IC} />}
        </button>
        <button className="np-icon-btn" title="Configurações" onClick={() => ui.setPanel("settings")}>
          <Settings {...IC} />
        </button>
        <button className="np-share-btn" onClick={() => ui.setPanel("boards")}>
          <FolderKanban size={18} strokeWidth={2} />
          Quadros
        </button>
      </div>
    </div>
  );
}
