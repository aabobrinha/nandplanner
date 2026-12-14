// Cartão-portal: abre o quadro de um projeto.
import { memo } from "react";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { useAssetUrl } from "../lib/db";
import { ElementOf } from "../types";
import type { ElementProps } from "../canvas/ElementView";
import { ArrowRight, FolderKanban } from "lucide-react";

export const Portal = memo(function Portal({ el }: ElementProps<ElementOf<"portal">>) {
  const board = useData((s) => s.boards[el.data.targetBoardId]);
  const thumb = useAssetUrl(board?.thumbnail);
  if (!board) return <div className="np-portal is-missing">Quadro excluído</div>;
  return (
    <div className="np-portal" style={{ borderColor: board.color ?? undefined }}>
      <div className="np-portal-thumb">
        {board.thumbnail ? <img src={thumb} alt="" draggable={false} /> : <FolderKanban size={48} />}
      </div>
      <div className="np-portal-info">
        <div className="np-portal-name">{board.name}</div>
        <button data-interactive onPointerDown={(e) => e.stopPropagation()} onClick={() => useUi.getState().openBoard(board.id)}>
          Abrir quadro <ArrowRight size={14} />
        </button>
      </div>
    </div>
  );
});
