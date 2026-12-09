import { Redo2, Undo2 } from "lucide-react";
import { useBoard } from "../store/board";

export function UndoRedo() {
  const canUndo = useBoard((s) => s.undoStack.length > 0);
  const canRedo = useBoard((s) => s.redoStack.length > 0);
  return (
    <div className="np-undoredo np-overlay-ui">
      <button className="np-tool" title="Desfazer (Ctrl Z)" disabled={!canUndo} onClick={() => useBoard.getState().undo()}>
        <Undo2 size={20} strokeWidth={1.75} />
      </button>
      <button className="np-tool" title="Refazer (Ctrl Y)" disabled={!canRedo} onClick={() => useBoard.getState().redo()}>
        <Redo2 size={20} strokeWidth={1.75} />
      </button>
    </div>
  );
}
