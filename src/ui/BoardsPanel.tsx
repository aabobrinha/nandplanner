// Lista de quadros: abrir, renomear, cor, excluir, criar e colocar portais.
import { useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { makeElement, useBoard } from "../store/board";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { viewportCenterWorld } from "../canvas/ops";
import { parseDateTime } from "../lib/dates";
import { ID } from "../types";
import { ColorPicker } from "./ColorPicker";
import "./BoardsPanel.css";
import { Pencil, Trash2, X } from "lucide-react";
import { confirmDialog } from "./ConfirmDialog";

function friendly(s: string): string {
  try {
    const d = parseDateTime(s);
    if (isNaN(d.getTime())) return "";
    return formatDistanceToNow(d, { addSuffix: true, locale: ptBR });
  } catch {
    return "";
  }
}

/** Coloca um portal para `targetBoardId` no centro da tela do quadro atual. */
function dropPortal(targetBoardId: ID, select = true) {
  const b = useBoard.getState();
  if (!b.boardId) return;
  const c = viewportCenterWorld();
  const el = makeElement("portal", c.x - 170, c.y - 80, 340, 160, { targetBoardId });
  b.add([el]);
  if (select) b.select([el.id]);
}

export function BoardsPanel() {
  const panel = useUi((s) => s.panel);
  const boards = useData((s) => s.boards);
  const homeId = useData((s) => s.settings.homeBoardId);
  const currentId = useBoard((s) => s.boardId);
  const [editing, setEditing] = useState<ID | null>(null);
  const [colorFor, setColorFor] = useState<ID | null>(null);
  const [draft, setDraft] = useState("");
  const [newName, setNewName] = useState<string | null>(null);

  if (panel !== "boards") return null;

  const list = Object.values(boards).sort((a, b) => {
    const ah = a.id === homeId || a.kind === "home" ? 0 : 1;
    const bh = b.id === homeId || b.kind === "home" ? 0 : 1;
    return ah - bh || a.name.localeCompare(b.name, "pt-BR");
  });

  const open = (id: ID) => {
    useUi.getState().openBoard(id);
    useUi.getState().setPanel(null);
  };

  // quadro novo é independente: não cria portal nem cartão em lugar nenhum (dá para colocar depois, em "Colocar portal aqui")
  const create = () => {
    const name = newName?.trim();
    setNewName(null);
    if (!name) return;
    const nb = useData.getState().createBoard(name);
    open(nb.id);
  };

  const remove = async (id: ID) => {
    const b = boards[id];
    if (!b || b.kind === "home" || id === homeId) return;
    if (!(await confirmDialog(`Excluir o quadro "${b.name}"?`, "Todo o conteúdo dele será apagado. Isso não pode ser desfeito."))) return;
    if (currentId === id) useUi.getState().goHome();
    await useData.getState().deleteBoard(id);
  };

  const commitRename = (id: ID) => {
    const name = draft.trim();
    if (name && name !== boards[id]?.name) useData.getState().updateBoard(id, { name });
    setEditing(null);
  };

  return (
    <div className="np-panel np-boards">
      <div className="np-panel-header">
        <span>Quadros</span>
        <button className="np-icon-btn" onClick={() => useUi.getState().setPanel(null)} title="Fechar">
          <X size={18} />
        </button>
      </div>
      <div className="np-panel-body">
        {newName === null ? (
          <button className="np-btn primary" onClick={() => setNewName("")}>
            + Novo quadro
          </button>
        ) : (
          <div className="np-board-new">
            <input
              className="np-board-input"
              autoFocus
              placeholder="Nome do quadro"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") create();
                if (e.key === "Escape") setNewName(null);
              }}
            />
            <button className="np-btn primary" onClick={create} disabled={!newName.trim()}>
              Criar
            </button>
            <button className="np-icon-btn" title="Cancelar" onClick={() => setNewName(null)}>
              <X size={16} />
            </button>
          </div>
        )}
        {list.map((b) => {
          const isHome = b.id === homeId || b.kind === "home";
          const isCurrent = b.id === currentId;
          return (
            <div key={b.id} className={`np-board-row${isCurrent ? " is-current" : ""}`}>
              <div className="np-board-main">
                <button
                  className="np-board-dot"
                  style={{ background: b.color ?? "var(--panel-2)" }}
                  title="Cor do quadro"
                  onClick={() => setColorFor(colorFor === b.id ? null : b.id)}
                />
                <div className="np-board-info">
                  {editing === b.id ? (
                    <input
                      className="np-board-input"
                      autoFocus
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onBlur={() => commitRename(b.id)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Enter") commitRename(b.id);
                        if (e.key === "Escape") setEditing(null);
                      }}
                    />
                  ) : (
                    <button className="np-board-name" onClick={() => open(b.id)} title="Abrir quadro">
                      {b.name}
                    </button>
                  )}
                  <div className="np-board-meta">
                    {isHome && <span className="np-board-badge">Início</span>}
                    {isCurrent && <span className="np-board-badge cur">Aberto</span>}
                    <span>{friendly(b.updatedAt)}</span>
                  </div>
                </div>
              </div>
              <div className="np-board-actions">
                <button className="np-btn" onClick={() => open(b.id)}>
                  Abrir
                </button>
                <button
                  className="np-icon-btn"
                  title="Renomear"
                  onClick={() => {
                    setDraft(b.name);
                    setEditing(b.id);
                  }}
                >
                  <Pencil size={16} />
                </button>
                {!isHome && (
                  <button className="np-icon-btn" title="Excluir quadro" onClick={() => remove(b.id)}>
                    <Trash2 size={18} />
                  </button>
                )}
                {!isCurrent && currentId && (
                  <button
                    className="np-btn"
                    title="Adiciona um portal para este quadro no quadro atual"
                    onClick={() => {
                      dropPortal(b.id);
                      useUi.getState().showToast("Portal adicionado ao quadro atual");
                    }}
                  >
                    Colocar portal aqui
                  </button>
                )}
              </div>
              {colorFor === b.id && (
                <div className="np-board-color">
                  <ColorPicker
                    value={b.color}
                    onChange={(c) => useData.getState().updateBoard(b.id, { color: c })}
                    onClose={() => setColorFor(null)}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
