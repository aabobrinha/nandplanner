import { ComponentType, memo } from "react";
import { useImageFilter } from "./imageTags";
import { ErrorBoundary } from "../ui/ErrorBoundary";
import { CanvasElement, ElementType } from "../types";
import { Frame, ImageEl, Ink, Shape, Sticky, TextEl } from "./elements/basic";

export interface ElementProps<T extends CanvasElement = CanvasElement> {
  el: T;
  selected: boolean;
  editing: boolean;
  zoom: number;
}

/**
 * Registro de renderizadores. Widgets (kanban, planner, calendário, tabela...)
 * se registram em src/widgets/index.ts com `registerElement`.
 */
const registry: Partial<Record<ElementType, ComponentType<ElementProps<any>>>> = {
  sticky: Sticky,
  text: TextEl,
  shape: Shape,
  image: ImageEl,
  ink: Ink,
  frame: Frame,
};

export function registerElement<T extends ElementType>(type: T, comp: ComponentType<ElementProps<Extract<CanvasElement, { type: T }>>>) {
  registry[type] = comp as ComponentType<ElementProps<any>>;
}

export const ElementView = memo(function ElementView({
  el,
  selected,
  editing,
  flash,
  zoom,
}: {
  el: CanvasElement;
  selected: boolean;
  editing: boolean;
  flash: boolean;
  zoom: number;
}) {
  const Comp = registry[el.type];
  // filtro por tag de imagem ligado: o que não é imagem da tag esmaece
  // (com "aproximar", as imagens da tag aparecem como cópias juntas e as originais somem da vista)
  const filterState = useImageFilter((s) => {
    if (!s.tagId) return "";
    const match = el.type === "image" && !!el.data.tagIds?.includes(s.tagId);
    return match ? (s.gather ? " is-ghost" : "") : " is-dimmed";
  });
  return (
    <div
      className={`np-el np-el-${el.type}${filterState}${selected ? " is-selected" : ""}${editing ? " is-editing" : ""}${flash ? " is-flash" : ""}${el.locked ? " is-locked" : ""}`}
      data-el-id={el.id}
      // frame fica sempre atrás do conteúdo (mesmo criado depois, por cima de itens que já existiam)
      style={{ left: el.x, top: el.y, width: el.w, height: el.h, zIndex: el.type === "frame" ? el.z - 1_000_000 : el.z }}
    >
      <ErrorBoundary name={el.type} silent>
        {Comp ? <Comp el={el} selected={selected} editing={editing} zoom={zoom} /> : <div className="np-missing">{el.type}</div>}
      </ErrorBoundary>
    </div>
  );
});
