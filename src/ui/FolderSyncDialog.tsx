// Janela "Pasta para IA": liga o quadro a uma pasta que fica sempre atualizada com uma versão legível
// do quadro (para o Claude ou outra IA ler dentro de um projeto, ex.: o de um jogo).
import "./ExportDialog.css";
import "./FolderSyncDialog.css";
import { useState } from "react";
import { create } from "zustand";
import { open } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { FolderOpen, FolderSync, RefreshCw, Unlink, X } from "lucide-react";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { linkBoardFolder, syncBoardFolder, unlinkBoardFolder, useFolderSync } from "../canvas/folderSync";

export const useFolderSyncDialog = create<{ open: boolean }>(() => ({ open: false }));
export const openFolderSyncDialog = () => useFolderSyncDialog.setState({ open: true });

export function FolderSyncDialog() {
  const isOpen = useFolderSyncDialog((s) => s.open);
  const boardId = useBoard((s) => s.boardId);
  if (!isOpen || !boardId) return null;
  return <Body boardId={boardId} />;
}

function Body({ boardId }: { boardId: string }) {
  const board = useData((s) => s.boards[boardId]);
  const cfg = useFolderSync((s) => s.configs[boardId]);
  const st = useFolderSync((s) => s.status[boardId]);
  const [error, setError] = useState("");
  const [linking, setLinking] = useState(false);
  const close = () => useFolderSyncDialog.setState({ open: false });

  const choose = async () => {
    setError("");
    const dir = await open({ directory: true, title: "Pasta do projeto (ou uma pasta vazia)" }).catch(() => null);
    if (typeof dir !== "string") return;
    setLinking(true);
    try {
      await linkBoardFolder(boardId, dir);
    } catch (e) {
      setError(String(e));
    } finally {
      setLinking(false);
    }
  };
  const busy = linking || !!st?.busy;

  return (
    <div className="np-modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="np-modal np-export np-fsync" onKeyDown={(e) => e.stopPropagation()}>
        <div className="np-export-head">
          <h2>Pasta para IA</h2>
          <button className="np-icon-btn" onClick={close} title="Fechar">
            <X size={18} />
          </button>
        </div>
        <p className="np-fsync-intro">
          Mantém uma cópia de <b>{board?.name ?? "este quadro"}</b> numa pasta, atualizada sozinha alguns segundos depois de cada mudança. Feita para uma IA (como o
          Claude) ler dentro de um projeto: textos em ordem de leitura, setas como ligações, tarefas, imagens e um mapa do quadro.
        </p>
        <ul className="np-fsync-files">
          <li>
            <code>BOARD.md</code> todo o conteúdo, agrupado por região
          </li>
          <li>
            <code>map.png</code> mapa com o código de cada item
          </li>
          <li>
            <code>TASKS.md</code> tarefas · <code>board.json</code> dados exatos · <code>assets/</code> imagens
          </li>
          <li>
            <code>para-o-quadro/</code> onde o Claude escreve: marque um frame como <b>Área do Claude</b> (barra do frame) e o que ele anotar no arquivo do frame aparece
            lá como cartões
          </li>
        </ul>

        {cfg ? (
          <div className="np-fsync-box">
            <div className="np-export-label">Pasta</div>
            <div className="np-fsync-dir" title={cfg.dir}>
              {cfg.dir}
            </div>
            <div className="np-fsync-state">
              {busy ? "Atualizando…" : st?.error ? <span className="np-export-error">{st.error}</span> : st?.at ? `Atualizada em ${st.at}` : "Aguardando a primeira atualização…"}
            </div>
            <div className="np-fsync-actions">
              <button className="np-btn" onClick={() => void revealItemInDir(cfg.dir + "\\BOARD.md").catch((e) => setError(String(e)))}>
                <FolderOpen size={15} /> Abrir pasta
              </button>
              <button className="np-btn" onClick={() => void syncBoardFolder(boardId, true)} disabled={busy}>
                <RefreshCw size={15} /> Atualizar agora
              </button>
              <button className="np-btn" onClick={() => void choose()} disabled={busy}>
                <FolderSync size={15} /> Trocar pasta
              </button>
              <button className="np-btn danger" onClick={() => unlinkBoardFolder(boardId)} disabled={busy}>
                <Unlink size={15} /> Parar
              </button>
            </div>
            <p className="np-export-note">
              Dica: no projeto, peça ao Claude para ler <code>{cfg.dir.split(/[\\/]/).pop()}/README.md</code>. "Parar" não apaga os arquivos já gravados.
            </p>
          </div>
        ) : (
          <div className="np-fsync-box">
            <p className="np-export-note">
              Escolha a pasta do projeto: se ela já tiver arquivos, o nandplanner cria uma subpasta própria lá dentro (nunca sobrescreve os seus). Os valores do controle de
              gastos não são exportados.
            </p>
            <button className="np-btn primary" onClick={() => void choose()} disabled={busy}>
              <FolderSync size={15} /> {linking ? "Gravando…" : "Escolher pasta…"}
            </button>
          </div>
        )}
        {error && <p className="np-export-error">{error}</p>}
      </div>
    </div>
  );
}
