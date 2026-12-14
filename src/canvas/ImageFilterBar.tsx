// Barra de filtro por tag de imagem (embaixo, no meio) + galeria das imagens da tag.
// Filtrar não mexe em nada: o resto do quadro esmaece e a câmera enquadra as imagens da tag.
import "./ImageFilterBar.css";
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Images, LayoutGrid, Magnet, Maximize, X } from "lucide-react";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { useAssetUrl } from "../lib/db";

function GalleryImg({ file }: { file: string }) {
  return <img src={useAssetUrl(file)} alt="" draggable={false} loading="lazy" />;
}
import { focusElement } from "./ops";
import { clearImageFilter, imagesWithTag, showTag, useImageFilter } from "./imageTags";
import type { CanvasElement, ID } from "../types";

export function ImageFilterBar() {
  const elements = useBoard((s) => s.elements);
  const boardId = useBoard((s) => s.boardId);
  const tags = useData((s) => s.settings.imageTags);
  const active = useImageFilter((s) => s.tagId);
  const gather = useImageFilter((s) => s.gather);
  const [cursor, setCursor] = useState(-1);
  const [gallery, setGallery] = useState(false);

  // trocar de quadro desliga o filtro
  useEffect(() => {
    clearImageFilter();
    setGallery(false);
  }, [boardId]);
  useEffect(() => setCursor(-1), [active]);

  const counts = useMemo(() => {
    const m = new Map<ID, number>();
    for (const e of Object.values(elements)) if (e.type === "image") for (const t of e.data.tagIds ?? []) m.set(t, (m.get(t) ?? 0) + 1);
    return m;
  }, [elements]);
  const used = (tags ?? []).filter((t) => counts.has(t.id));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const list = useMemo(() => (active ? imagesWithTag(active) : []), [active, elements]);

  useEffect(() => {
    if (!gallery) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && setGallery(false);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [gallery]);

  if (!used.length && !active) return null;
  const activeTag = tags?.find((t) => t.id === active);

  const step = (d: number) => {
    if (!list.length) return;
    const i = (cursor + d + list.length) % list.length;
    setCursor(i);
    if (gather) useImageFilter.setState({ gather: false }); // navegar mostra cada uma no lugar dela
    focusElement(list[i].id);
  };

  return (
    <>
      <div className="np-ifb np-overlay-ui">
        <span className="np-ifb-label">
          <Images size={15} /> Imagens
        </span>
        {used.map((t) => (
          <button
            key={t.id}
            className={`np-ifb-tag${active === t.id ? " is-on" : ""}`}
            style={{ ["--tag" as string]: t.color }}
            onClick={() => (active === t.id ? clearImageFilter() : showTag(t.id))}
            title={active === t.id ? "Mostrar tudo de novo" : "Mostrar só as imagens desta tag"}
          >
            {t.name} <small>{counts.get(t.id)}</small>
          </button>
        ))}
        {active && (
          <>
            <span className="np-ifb-sep" />
            <button className="np-ifb-btn" onClick={() => step(-1)} title="Imagem anterior" disabled={!list.length}>
              <ChevronLeft size={16} />
            </button>
            <span className="np-ifb-pos">{cursor >= 0 ? `${cursor + 1}/${list.length}` : `${list.length}`}</span>
            <button className="np-ifb-btn" onClick={() => step(1)} title="Próxima imagem" disabled={!list.length}>
              <ChevronRight size={16} />
            </button>
            <button className={`np-ifb-btn${gather ? " is-on" : ""}`} onClick={() => showTag(active, !gather)} title={gather ? "Mostrar cada imagem no lugar dela" : "Juntar as imagens da tag perto umas das outras (só na tela, nada é movido)"}>
              <Magnet size={15} /> Aproximar
            </button>
            <button className="np-ifb-btn" onClick={() => showTag(active)} title="Enquadrar todas">
              <Maximize size={15} />
            </button>
            <button className="np-ifb-btn" onClick={() => setGallery(true)} title="Ver em galeria (sem mexer no quadro)">
              <LayoutGrid size={15} /> Galeria
            </button>
            <button className="np-ifb-btn" onClick={clearImageFilter} title="Tirar o filtro">
              <X size={16} />
            </button>
          </>
        )}
      </div>

      {gallery && activeTag && (
        <div className="np-gallery np-overlay-ui" onPointerDown={(e) => e.target === e.currentTarget && setGallery(false)}>
          <div className="np-gallery-head">
            <span className="np-gallery-tag" style={{ ["--tag" as string]: activeTag.color }}>
              {activeTag.name}
            </span>
            <span>{list.length} imagens · clique numa para ir até ela no quadro</span>
            <button className="np-icon-btn" onClick={() => setGallery(false)} title="Fechar (Esc)">
              <X size={20} />
            </button>
          </div>
          <div className="np-gallery-grid" data-scroll>
            {list.map((e: CanvasElement, i) =>
              e.type === "image" ? (
                <button
                  key={e.id}
                  className="np-gallery-item"
                  onClick={() => {
                    setGallery(false);
                    setCursor(i);
                    focusElement(e.id);
                  }}
                >
                  <GalleryImg file={e.data.file} />
                </button>
              ) : null,
            )}
          </div>
        </div>
      )}
    </>
  );
}
