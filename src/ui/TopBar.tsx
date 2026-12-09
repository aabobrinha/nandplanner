import { useState } from "react";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { BrandSymbol, Icon } from "./Icon";

const STATUS_LABEL = { saved: "Salvo", pending: "Alterações pendentes", saving: "Salvando…", error: "Erro ao salvar — tentando de novo" };

export function TopBar() {
  const trail = useUi((s) => s.trail);
  const boards = useData((s) => s.boards);
  const theme = useData((s) => s.settings.theme);
  const save = useBoard((s) => s.saveStatus);
  const boardId = useBoard((s) => s.boardId);
  const board = boardId ? boards[boardId] : null;
  const [editing, setEditing] = useState(false);
  const ui = useUi.getState();

  return (
    <div className="np-topbar np-overlay-ui">
      <div className="np-topbar-left">
        <span className="np-logo">
          <BrandSymbol size={20} />
          NandPlanner
        </span>
        {trail.length > 1 && (
          <button className="np-icon-btn" title="Voltar" onClick={ui.goBack}>
            ←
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
                {i > 0 && <span className="np-crumb-sep">›</span>}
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
      </div>
      <div className="np-topbar-right">
        <span className={`np-save np-save-${save}`} title={STATUS_LABEL[save]}>
          <span className="np-save-dot" /> {STATUS_LABEL[save]}
        </span>
        {board && (
          <select
            className="np-grid-select"
            value={board.grid}
            onChange={(e) => useData.getState().updateBoard(board.id, { grid: e.target.value as typeof board.grid })}
            title="Grade"
          >
            <option value="dots">Pontos</option>
            <option value="lines">Linhas</option>
            <option value="none">Sem grade</option>
          </select>
        )}
        <button className="np-btn" onClick={() => ui.setPanel("boards")}>
          <Icon name="boards" /> Quadros
        </button>
        <button className="np-icon-btn" title="Lembretes" onClick={() => ui.setPanel("reminders")}>
          <Icon name="alarm" />
        </button>
        <button className="np-icon-btn" title="Sons de alarme" onClick={() => ui.setPanel("sounds")}>
          <Icon name="volume" />
        </button>
        <button
          className="np-icon-btn"
          title={theme === "dark" ? "Tema claro" : "Tema escuro"}
          onClick={() => useData.getState().updateSettings({ theme: theme === "dark" ? "light" : "dark" })}
        >
          <Icon name={theme === "dark" ? "sun" : "moon"} />
        </button>
        <button className="np-icon-btn" title="Configurações" onClick={() => ui.setPanel("settings")}>
          <Icon name="settings" />
        </button>
        <button className="np-icon-btn" title="Atalhos (?)" onClick={() => ui.setPanel("help")}>
          ?
        </button>
      </div>
    </div>
  );
}
