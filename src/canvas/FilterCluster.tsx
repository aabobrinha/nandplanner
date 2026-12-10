// Camada (em coordenadas do mundo) com as imagens da tag filtrada "aproximadas": cópias só de exibição,
// no tamanho original, juntas perto de onde já estavam. O quadro não muda; desligar volta tudo ao normal.
import { memo, useMemo } from "react";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { ImageEl } from "./elements/basic";
import { CLUSTER_HEAD, CLUSTER_PAD as PAD, clusterLayout, imagesWithTag, useImageFilter } from "./imageTags";
import { focusElement } from "./ops";
import type { ElementOf } from "../types";


export const FilterCluster = memo(function FilterCluster({ zIndex }: { zIndex: number }) {
  const tagId = useImageFilter((s) => s.tagId);
  const gather = useImageFilter((s) => s.gather);
  const elements = useBoard((s) => s.elements);
  const tags = useData((s) => s.settings.imageTags);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layout = useMemo(() => (tagId && gather ? clusterLayout(imagesWithTag(tagId)) : null), [tagId, gather, elements]);
  if (!layout || !tagId) return null;
  const tag = tags?.find((t) => t.id === tagId);
  const { rect } = layout;
  return (
    <div className="np-cluster" style={{ zIndex }}>
      <div className="np-cluster-bg" style={{ left: rect.x - PAD, top: rect.y - PAD - CLUSTER_HEAD, width: rect.w + PAD * 2, height: rect.h + PAD * 2 + CLUSTER_HEAD }}>
        {tag && (
          <span className="np-cluster-title" style={{ ["--tag" as string]: tag.color }}>
            {tag.name}
          </span>
        )}
      </div>
      {layout.items.map((p) => {
        const el = elements[p.id] as ElementOf<"image"> | undefined;
        if (!el) return null;
        return (
          <div
            key={p.id}
            className="np-cluster-item"
            data-interactive
            style={{ left: p.x, top: p.y, width: p.w, height: p.h }}
            title="Clique para ir até a imagem no lugar dela"
            onClick={() => {
              useImageFilter.setState({ gather: false });
              focusElement(p.id);
            }}
          >
            <ImageEl el={el} />
          </div>
        );
      })}
    </div>
  );
});
