// TODO(tarefa 7.1 tabela)
import { memo } from "react";
import type { ElementProps } from "../canvas/ElementView";
import type { ElementOf } from "../types";

export const Table = memo(function Table({ el }: ElementProps<ElementOf<"table">>) {
  return <div className="np-widget np-missing">7.1 tabela ({el.w}×{el.h})</div>;
});
