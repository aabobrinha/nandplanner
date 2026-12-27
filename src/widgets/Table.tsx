// Widget Tabela: células editáveis (Tab/Enter navegam), linhas e colunas, largura das colunas e cor por célula.
// A barra de cima arrasta o elemento; as células são editadas direto com um clique.
import "./Table.css";
import { memo, useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ArrowLeftToLine, ArrowRightToLine, ArrowUpToLine, Eraser, Plus, Trash2 } from "lucide-react";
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

type Menu = { r: number; c: number; x: number; y: number };
type Mark = { kind: "row" | "col"; i: number } | null;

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
    requestAnimationFrame(() => (document.querySelector(`[data-tbl="${elId}:${nr}:${nc}"]`) as HTMLTextAreaElement | null)?.focus({ preventScroll: true }));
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
  const [menu, setMenu] = useState<Menu | null>(null);
  const [mark, setMark] = useState<Mark>(null); // linha/coluna destacada (o que o botão vai excluir)
  const rootRef = useRef<HTMLDivElement>(null);

  // a célula atual some quando o foco sai da tabela (e a barra de ferramentas some junto)
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest?.(".np-tbl-menu")) setMenu(null);
      if (!rootRef.current?.contains(t)) setCur(null);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, []);
  useEffect(() => {
    if (cur && (cur.r >= rows.length || cur.c >= colWidths.length)) setCur(null);
    setMark(null);
  }, [cur, rows.length, colWidths.length]);
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu]);

  const openMenu = (e: React.MouseEvent, r: number, c: number) => {
    e.preventDefault();
    e.stopPropagation();
    const box = rootRef.current?.getBoundingClientRect();
    if (!box) return;
    // o elemento é escalado pelo zoom: posição em px do quadro
    setMenu({ r, c, x: (e.clientX - box.left) / zoom, y: (e.clientY - box.top) / zoom });
    setCur({ r, c });
  };
  const runMenu = (fn: (d: TableData) => Partial<TableData>) => {
    patch(el.id, fn);
    setMenu(null);
    setMark(null);
  };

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
                <button
                  className="np-tbl-del"
                  title="Excluir a linha da célula selecionada (destacada). Clique com o botão direito numa célula para mais opções."
                  disabled={rows.length <= 1}
                  onPointerEnter={() => setMark({ kind: "row", i: cur.r })}
                  onPointerLeave={() => setMark(null)}
                  onClick={() => act((d) => deleteRow(d, cur.r))}
                >
                  <Trash2 size={13} /> linha
                </button>
                <button
                  className="np-tbl-del"
                  title="Excluir a coluna da célula selecionada (destacada). Clique com o botão direito numa célula para mais opções."
                  disabled={colWidths.length <= 1}
                  onPointerEnter={() => setMark({ kind: "col", i: cur.c })}
                  onPointerLeave={() => setMark(null)}
                  onClick={() => act((d) => deleteCol(d, cur.c))}
                >
                  <Trash2 size={13} /> coluna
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
              const marked = mark && (mark.kind === "row" ? mark.i === r : mark.i === c);
              return (
                <div
                  key={`${r}:${c}`}
                  className={`np-tbl-cell${r === 0 ? " is-head" : ""}${c === row.length - 1 ? " is-last" : ""}${isCur ? " is-cur" : ""}${bg ? " has-color" : ""}${marked ? " is-marked" : ""}`}
                  style={bg ? { background: bg } : undefined}
                  data-interactive
                  onContextMenu={(e) => openMenu(e, r, c)}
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
      {menu && (
        <div
          className="np-tbl-menu"
          data-interactive
          style={{ left: menu.x, top: menu.y, transform: `scale(${1 / zoom})` }}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onPointerLeave={() => setMark(null)}
        >
          <button onClick={() => runMenu((d) => insertRow(d, menu.r))}>
            <ArrowUpToLine size={14} /> Inserir linha acima
          </button>
          <button onClick={() => runMenu((d) => insertRow(d, menu.r + 1))}>
            <ArrowDownToLine size={14} /> Inserir linha abaixo
          </button>
          <button onClick={() => runMenu((d) => insertCol(d, menu.c))}>
            <ArrowLeftToLine size={14} /> Inserir coluna à esquerda
          </button>
          <button onClick={() => runMenu((d) => insertCol(d, menu.c + 1))}>
            <ArrowRightToLine size={14} /> Inserir coluna à direita
          </button>
          <div className="np-tbl-menu-sep" />
          <button
            className="danger"
            disabled={rows.length <= 1}
            onPointerEnter={() => setMark({ kind: "row", i: menu.r })}
            onPointerLeave={() => setMark(null)}
            onClick={() => runMenu((d) => deleteRow(d, menu.r))}
          >
            <Trash2 size={14} /> Excluir esta linha
          </button>
          <button
            className="danger"
            disabled={colWidths.length <= 1}
            onPointerEnter={() => setMark({ kind: "col", i: menu.c })}
            onPointerLeave={() => setMark(null)}
            onClick={() => runMenu((d) => deleteCol(d, menu.c))}
          >
            <Trash2 size={14} /> Excluir esta coluna
          </button>
        </div>
      )}
    </div>
  );
});
