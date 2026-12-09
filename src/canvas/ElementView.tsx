import { ComponentType, memo } from "react";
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
  return (
    <div
      className={`np-el np-el-${el.type}${selected ? " is-selected" : ""}${editing ? " is-editing" : ""}${flash ? " is-flash" : ""}${el.locked ? " is-locked" : ""}`}
      data-el-id={el.id}
      style={{ left: el.x, top: el.y, width: el.w, height: el.h, zIndex: el.z }}
    >
      <ErrorBoundary name={el.type} silent>
        {Comp ? <Comp el={el} selected={selected} editing={editing} zoom={zoom} /> : <div className="np-missing">{el.type}</div>}
      </ErrorBoundary>
    </div>
  );
});
