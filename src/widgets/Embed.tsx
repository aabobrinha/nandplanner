// TODO(tarefa 7.6 vídeo/PDF/YouTube)
import { memo } from "react";
import type { ElementProps } from "../canvas/ElementView";
import type { ElementOf } from "../types";

export const Embed = memo(function Embed({ el }: ElementProps<ElementOf<"embed">>) {
  return <div className="np-widget np-missing">7.6 vídeo/PDF/YouTube ({el.w}×{el.h})</div>;
});
