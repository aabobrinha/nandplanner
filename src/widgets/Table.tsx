// Widget Tabela: células editáveis (Tab/Enter navegam), linhas e colunas, largura das colunas e cor por célula.
// A barra de cima arrasta o elemento; as células são editadas direto com um clique.
import "./Table.css";
import { memo, useEffect, useRef, useState } from "react";
import { Eraser, Minus, Plus } from "lucide-react";
import { useBoard } from "../store/board";
import { STICKY_COLORS } from "../ui/Toolbar";
import type { ElementProps } from "../canvas/ElementView";
import type { ElementOf } from "../types";

type TableEl = ElementOf<"table">;
type TableData = TableEl["data"];
type Cell = { r: number; c: number };

const MIN_W = 40; // largura mínima de coluna (px do quadro)

/** Lê o estado mais novo do elemento antes de alterar (evita sobrescrever com dados velhos). */
function patch(id: string, fn: (d: TableData) => Partial<TableData>) {
  const st = useBoard.getState();
  const cur = st.elements[id];
  if (cur?.type !== "table") return;
  st.updateData(id, fn(cur.data) as never);
}

/** Remapeia as cores das células quando linhas/colunas entram ou saem. */
function remapColors(colors: TableData["cellColors"], fn: (r: number, c: number) => Cell | null) {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(colors ?? {})) {
    const [r, c] = k.split(":").map(Number);
    const n = fn(r, c);
    if (n) out[`${n.r}:${n.c}`] = v;
  }
  return out;
}

function insertRow(d: TableData, at: number): Partial<TableData> {
  const cols = d.rows[0]?.length ?? d.colWidths.length;
  const rows = [...d.rows.slice(0, at), Array(cols).fill(""), ...d.rows.slice(at)];
  return { rows, cellColors: remapColors(d.cellColors, (r, c) => ({ r: r >= at ? r + 1 : r, c })) };
}
function deleteRow(d: TableData, at: number): Partial<TableData> {
  if (d.rows.length <= 1) return {};
  return {
    rows: d.rows.filter((_, i) => i !== at),
    cellColors: remapColors(d.cellColors, (r, c) => (r === at ? null : { r: r > at ? r - 1 : r, c })),
  };
}
function insertCol(d: TableData, at: number): Partial<TableData> {
  const w = d.colWidths[Math.max(0, at - 1)] ?? 160;
  return {
    rows: d.rows.map((row) => [...row.slice(0, at), "", ...row.slice(at)]),
    colWidths: [...d.colWidths.slice(0, at), w, ...d.colWidths.slice(at)],
    cellColors: remapColors(d.cellColors, (r, c) => ({ r, c: c >= at ? c + 1 : c })),
  };
}
function deleteCol(d: TableData, at: number): Partial<TableData> {
  if (d.colWidths.length <= 1) return {};
  return {
    rows: d.rows.map((row) => row.filter((_, i) => i !== at)),
    colWidths: d.colWidths.filter((_, i) => i !== at),
    cellColors: remapColors(d.cellColors, (r, c) => (c === at ? null : { r, c: c > at ? c - 1 : c })),
  };
}

function CellInput({ elId, r, c, value, onFocus }: { elId: string; r: number; c: number; value: string; onFocus: () => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const save = (text: string) => {
    if (text === value) return;
    patch(elId, (d) => ({ rows: d.rows.map((row, i) => (i === r ? row.map((v, j) => (j === c ? text : v)) : row)) }));
  };
  const move = (dr: number, dc: number, e: React.KeyboardEvent) => {
    e.preventDefault();
    if (draft !== null) save(draft);
    setDraft(null); // o blur que vem a seguir não salva de novo
    const d = useBoard.getState().elements[elId];
    if (d?.type !== "table") return;
    const rows = d.data.rows.length;
    const cols = d.data.colWidths.length;
    let nr = r + dr;
    let nc = c + dc;
    if (nc >= cols) [nr, nc] = [nr + 1, 0];
    if (nc < 0) [nr, nc] = [nr - 1, cols - 1];
    if (nr < 0) return;
    if (nr >= rows) patch(elId, (x) => insertRow(x, x.rows.length)); // Tab/Enter na última linha cria outra
    requestAnimationFrame(() => (document.querySelector(`[data-tbl="${elId}:${nr}:${nc}"]`) as HTMLTextAreaElement | null)?.focus());
  };
  return (
    <textarea
      data-interactive
      data-tbl={`${elId}:${r}:${c}`}
      className="np-tbl-input"
      rows={1}
      spellCheck={false}
      value={draft ?? value}
      onFocus={(e) => {
        setDraft(value);
        onFocus();
        e.target.select();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null) save(draft);
        setDraft(null);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Tab") move(0, e.shiftKey ? -1 : 1, e);
        else if (e.key === "Enter" && !e.shiftKey) move(1, 0, e);
        else if (e.key === "Escape") e.currentTarget.blur();
      }}
    />
  );
}

export const Table = memo(function Table({ el, selected, zoom }: ElementProps<TableEl>) {
  const { rows, colWidths, cellColors } = el.data;
  const [cur, setCur] = useState<Cell | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // a célula atual some quando o foco sai da tabela (e a barra de ferramentas some junto)
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setCur(null);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, []);
  useEffect(() => {
    if (cur && (cur.r >= rows.length || cur.c >= colWidths.length)) setCur(null);
  }, [cur, rows.length, colWidths.length]);

  // colunas: larguras proporcionais à largura do elemento
  const total = colWidths.reduce((a, b) => a + b, 0) || 1;
  const template = colWidths.map((w) => `minmax(0, ${w / total}fr)`).join(" ");

  const startResize = (e: React.PointerEvent, i: number) => {
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const start = [...colWidths];
    const pxPerUnit = (el.w / total) * zoom; // px de tela por unidade de largura
    const st = useBoard.getState();
    st.begin();
    const move = (ev: PointerEvent) => {
      const du = (ev.clientX - startX) / pxPerUnit;
      const minU = (MIN_W / el.w) * total;
      const a = Math.max(minU, Math.min(start[i] + start[i + 1] - minU, start[i] + du));
      const next = [...start];
      next[i] = a;
      next[i + 1] = start[i] + start[i + 1] - a;
      useBoard.getState().updateData(el.id, { colWidths: next } as never);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      useBoard.getState().commit();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const act = (fn: (d: TableData) => Partial<TableData>) => {
    patch(el.id, fn);
  };
  const setColor = (color: string | null) => {
    if (!cur) return;
    act((d) => {
      const next = { ...(d.cellColors ?? {}) };
      if (color) next[`${cur.r}:${cur.c}`] = color;
      else delete next[`${cur.r}:${cur.c}`];
      return { cellColors: next };
    });
  };
  const showTools = !!cur || selected;

  return (
    <div className="np-widget np-table" ref={rootRef}>
      <div className="np-tbl-bar">
        <span className="np-tbl-grip">Tabela</span>
        {showTools && (
          <div className="np-tbl-tools" data-interactive onPointerDown={(e) => e.preventDefault() /* mantém o foco na célula */}>
            <button title="Inserir linha abaixo (Tab/Enter na última célula também cria)" onClick={() => act((d) => insertRow(d, cur ? cur.r + 1 : d.rows.length))}>
              <Plus size={13} /> linha
            </button>
            <button title="Inserir coluna à direita" onClick={() => act((d) => insertCol(d, cur ? cur.c + 1 : d.colWidths.length))}>
              <Plus size={13} /> coluna
            </button>
            {cur && (
              <>
                <span className="np-tbl-sep" />
                <button title="Excluir a linha da célula" disabled={rows.length <= 1} onClick={() => act((d) => deleteRow(d, cur.r))}>
                  <Minus size={13} /> linha
                </button>
                <button title="Excluir a coluna da célula" disabled={colWidths.length <= 1} onClick={() => act((d) => deleteCol(d, cur.c))}>
                  <Minus size={13} /> coluna
                </button>
                <span className="np-tbl-sep" />
                {STICKY_COLORS.map((c) => (
                  <button key={c} className="np-tbl-swatch" style={{ background: c }} title="Cor da célula" onClick={() => setColor(c)} />
                ))}
                <button title="Sem cor" onClick={() => setColor(null)}>
                  <Eraser size={14} />
                </button>
              </>
            )}
          </div>
        )}
      </div>
      <div className="np-tbl-scroll" data-scroll>
        <div className="np-tbl-grid" style={{ gridTemplateColumns: template }}>
          {rows.map((row, r) =>
            row.map((v, c) => {
              const bg = cellColors?.[`${r}:${c}`];
              const isCur = cur?.r === r && cur?.c === c;
              return (
                <div
                  key={`${r}:${c}`}
                  className={`np-tbl-cell${r === 0 ? " is-head" : ""}${c === row.length - 1 ? " is-last" : ""}${isCur ? " is-cur" : ""}${bg ? " has-color" : ""}`}
                  style={bg ? { background: bg } : undefined}
                >
                  <CellInput elId={el.id} r={r} c={c} value={v} onFocus={() => setCur({ r, c })} />
                </div>
              );
            }),
          )}
          {colWidths.slice(0, -1).map((_, i) => {
            const left = (colWidths.slice(0, i + 1).reduce((a, b) => a + b, 0) / total) * 100;
            return <div key={i} className="np-tbl-resize" style={{ left: `${left}%` }} data-interactive onPointerDown={(e) => startResize(e, i)} title="Arraste para mudar a largura" />;
          })}
        </div>
      </div>
    </div>
  );
});
