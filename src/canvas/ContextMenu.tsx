// Menu do botão direito no quadro: tags de imagem, juntar imagens por tag, copiar/colar, excluir.
import "./ContextMenu.css";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";
import { ClipboardPaste, Copy, CopyPlus, LayoutGrid, Plus, Tag, Trash2, X } from "lucide-react";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { copyImageElement, copySelection, deleteSelection, duplicateSelection, pasteFromClipboard, setLastPointerWorld } from "./ops";
import { boardImageTagCounts, createImageTag, deleteImageTag, gatherByTag, toggleImageTag } from "./imageTags";
import type { ID } from "../types";

const NO_TAGS: never[] = [];

export const useCtxMenu = create<{ menu: { x: number; y: number; world: { x: number; y: number } } | null }>(() => ({ menu: null }));
export const openCtxMenu = (x: number, y: number, world: { x: number; y: number }) => useCtxMenu.setState({ menu: { x, y, world } });
const close = () => useCtxMenu.setState({ menu: null });

export function ContextMenu() {
  const menu = useCtxMenu((s) => s.menu);
  const selection = useBoard((s) => s.selection);
  const elements = useBoard((s) => s.elements);
  // o seletor devolve a referência guardada (um `?? []` aqui criaria um array novo a cada leitura → loop infinito)
  const storedTags = useData((s) => s.settings.imageTags);
  const tags = storedTags ?? NO_TAGS;
  const ref = useRef<HTMLDivElement>(null);
  const [newTag, setNewTag] = useState("");
  const [pos, setPos] = useState({ x: 0, y: 0 });

  useEffect(() => {
    if (!menu) return;
    setNewTag("");
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key);
      window.removeEventListener("blur", close);
    };
  }, [menu]);

  // mantém o menu dentro da janela
  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    setPos({ x: Math.min(menu.x, window.innerWidth - r.width - 8), y: Math.min(menu.y, window.innerHeight - r.height - 8) });
  }, [menu, selection, tags.length]);

  if (!menu) return null;
  const sel = selection.map((id) => elements[id]).filter(Boolean);
  const images = sel.filter((e) => e.type === "image");
  const imageIds = images.map((e) => e.id);
  const onImage = images.length > 0;
  const tagsOnSel = new Set(images.flatMap((e) => (e.type === "image" ? (e.data.tagIds ?? []) : [])));
  const boardTags = onImage ? tags.filter((t) => tagsOnSel.has(t.id)).map((tag) => ({ tag, count: 0 })) : boardImageTagCounts();

  const run = (fn: () => void) => () => {
    fn();
    close();
  };
  const addTag = () => {
    const name = newTag.trim();
    if (!name) return;
    const t = createImageTag(name);
    if (!tagsOnSel.has(t.id) || images.length > 1) toggleImageTag(imageIds, t.id);
    setNewTag("");
  };
  const removeTagEverywhere = (id: ID, name: string) => {
    if (window.confirm(`Excluir a tag de imagem "${name}"? Ela sai de todas as imagens.`)) deleteImageTag(id);
  };

  return (
    <div className="np-ctx np-overlay-ui" ref={ref} style={{ left: pos.x || menu.x, top: pos.y || menu.y }} onContextMenu={(e) => e.preventDefault()}>
      {onImage && (
        <div className="np-ctx-section">
          <div className="np-ctx-label">
            <Tag size={12} /> Tags {images.length > 1 ? `das ${images.length} imagens` : "da imagem"}
          </div>
          <div className="np-ctx-tags">
            {tags.map((t) => {
              const all = images.every((e) => e.type === "image" && e.data.tagIds?.includes(t.id));
              const some = !all && tagsOnSel.has(t.id);
              return (
                <span key={t.id} className={`np-ctx-tag${all ? " is-on" : some ? " is-some" : ""}`} style={{ ["--tag" as string]: t.color }}>
                  <button onClick={() => toggleImageTag(imageIds, t.id)} title={all ? "Tirar a tag" : "Pôr a tag"}>
                    {t.name}
                  </button>
                  <button className="np-ctx-tag-x" title="Excluir esta tag de todas as imagens" onClick={() => removeTagEverywhere(t.id, t.name)}>
                    <X size={11} />
                  </button>
                </span>
              );
            })}
          </div>
          <div className="np-ctx-new">
            <Plus size={13} />
            <input
              autoFocus={!tags.length}
              placeholder="Nova tag (ex.: darkheart)"
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") addTag();
                if (e.key === "Escape") close();
              }}
            />
          </div>
        </div>
      )}

      {boardTags.length > 0 && (
        <div className="np-ctx-section">
          <div className="np-ctx-label">
            <LayoutGrid size={12} /> Juntar imagens da tag
          </div>
          {boardTags.map(({ tag, count }) => (
            <button key={tag.id} className="np-ctx-item" onClick={run(() => gatherByTag(tag.id))} title="Organiza todas as imagens com esta tag numa grade, dentro de um frame com o nome dela">
              <i className="np-ctx-dot" style={{ background: tag.color }} />
              {tag.name}
              {count > 0 && <small>{count}</small>}
            </button>
          ))}
        </div>
      )}

      <div className="np-ctx-section">
        {images.length === 1 && sel.length === 1 && (
          <button
            className="np-ctx-item"
            onClick={run(async () => {
              const ok = await copyImageElement(images[0].type === "image" ? images[0].data.file : "");
              useUi.getState().showToast(ok ? "Imagem copiada" : "Não deu para copiar a imagem");
            })}
          >
            <Copy size={14} /> Copiar imagem
          </button>
        )}
        {sel.length > 0 && !(images.length === 1 && sel.length === 1) && (
          <button className="np-ctx-item" onClick={run(() => copySelection())}>
            <Copy size={14} /> Copiar
          </button>
        )}
        <button
          className="np-ctx-item"
          onClick={run(() => {
            setLastPointerWorld(menu.world);
            pasteFromClipboard();
          })}
        >
          <ClipboardPaste size={14} /> Colar aqui
        </button>
        {sel.length > 0 && (
          <>
            <button className="np-ctx-item" onClick={run(duplicateSelection)}>
              <CopyPlus size={14} /> Duplicar
            </button>
            <button className="np-ctx-item is-danger" onClick={run(deleteSelection)}>
              <Trash2 size={14} /> Excluir
            </button>
          </>
        )}
      </div>
    </div>
  );
}
