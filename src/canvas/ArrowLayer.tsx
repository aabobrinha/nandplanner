import { memo } from "react";
import { useEditDraft } from "./useEditDraft";
import { useBoard } from "../store/board";
import { ArrowHead, CanvasElement, ElementOf, ID } from "../types";
import { arrowGeometry, intersects, Pt, Rect, unionRects } from "./geometry";
import { inkColor } from "./elements/basic";
import { useTaskRects } from "./taskRects";

function Head({ p, angle, type, color, width }: { p: Pt; angle: number; type: ArrowHead; color: string; width: number }) {
  if (type === "none") return null;
  const s = 6 + width * 2.5;
  const open = type.endsWith("Open");
  const fill = open ? "var(--canvas-bg)" : color;
  const t = `translate(${p.x} ${p.y}) rotate(${(angle * 180) / Math.PI})`;
  if (type === "arrow")
    return <path transform={t} d={`M ${-s} ${-s * 0.6} L 0 0 L ${-s} ${s * 0.6}`} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />;
  if (type.startsWith("triangle"))
    return <path transform={t} d={`M ${-s} ${-s * 0.6} L 0 0 L ${-s} ${s * 0.6} Z`} fill={fill} stroke={color} strokeWidth={width} strokeLinejoin="round" />;
  if (type.startsWith("circle")) return <circle transform={t} cx={-s / 2} cy={0} r={s / 2} fill={fill} stroke={color} strokeWidth={width} />;
  if (type.startsWith("diamond"))
    return <path transform={t} d={`M 0 0 L ${-s / 2} ${-s / 2.4} L ${-s} 0 L ${-s / 2} ${s / 2.4} Z`} fill={fill} stroke={color} strokeWidth={width} strokeLinejoin="round" />;
  return null;
}

const dashArray = (dash: string, w: number) => (dash === "dashed" ? `${w * 4} ${w * 3}` : dash === "dotted" ? `0.1 ${w * 2.5}` : undefined);

const ArrowView = memo(function ArrowView({
  el,
  els,
  selected,
  editing,
}: {
  el: ElementOf<"arrow">;
  els: Record<ID, CanvasElement>;
  selected: boolean;
  editing: boolean;
  rectsVersion: number;
}) {
  const g = arrowGeometry(el, els);
  const d = el.data;
  const ls = d.labelSize ?? 15;
  const labelStyle = {
    fontSize: ls,
    fontWeight: d.labelBold === false ? 400 : d.labelBold ? 800 : 600,
    fontStyle: d.labelItalic ? "italic" : "normal",
    color: inkColor(d.labelColor ?? d.color),
  } as const;
  const { setDraft, done: finish } = useEditDraft(el.id, d.label ?? "", editing, (x) => (x as { label?: string }).label, (label) => ({ label }));
  return (
    <g data-el-id={el.id} className={`np-arrow${selected ? " is-selected" : ""}`}>
      <path d={g.d} className="np-arrow-hit" strokeWidth={Math.max(14, d.width + 10)} />
      {selected && <path d={g.d} className="np-arrow-sel" strokeWidth={d.width + 6} />}
      <path
        d={g.d}
        fill="none"
        stroke={inkColor(d.color)}
        strokeWidth={d.width}
        strokeDasharray={dashArray(d.dash, d.width)}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ pointerEvents: "none" }}
      />
      <Head p={g.start} angle={g.startAngle} type={d.startHead} color={inkColor(d.color)} width={d.width} />
      <Head p={g.end} angle={g.endAngle} type={d.endHead} color={inkColor(d.color)} width={d.width} />
      {editing ? (
        <foreignObject x={g.mid.x - Math.max(100, ls * 8)} y={g.mid.y - ls - 3} width={Math.max(200, ls * 16)} height={ls * 2 + 6}>
          <input
            style={labelStyle}
            data-interactive
            className="np-arrow-input"
            autoFocus
            defaultValue={d.label ?? ""}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={finish}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter" || e.key === "Escape") finish();
            }}
          />
        </foreignObject>
      ) : d.label ? (
        <foreignObject x={g.mid.x - 2000} y={g.mid.y - ls * 1.1 - 4} width={4000} height={ls * 2.2 + 8} style={{ overflow: "visible" }}>
          <div className="np-arrow-label">
            <span style={labelStyle}>{d.label}</span>
          </div>
        </foreignObject>
      ) : null}
    </g>
  );
});

export function ArrowLayer({ view, zIndex }: { view: Rect; zIndex: number }) {
  const elements = useBoard((s) => s.elements);
  const selection = useBoard((s) => s.selection);
  const editingId = useBoard((s) => s.editingId);
  const rectsVersion = useTaskRects((s) => s.version);
  const arrows = Object.values(elements).filter((e): e is ElementOf<"arrow"> => e.type === "arrow");
  const sel = new Set(selection);
  return (
    <svg className="np-arrow-layer" style={{ zIndex }} width={1} height={1}>
      {arrows.map((a) => {
        const g = arrowGeometry(a, elements);
        const r = unionRects(g.points.map((p) => ({ x: p.x - 20, y: p.y - 20, w: 40, h: 40 })));
        if (r && !intersects(r, view)) return null;
        return <ArrowView key={a.id} el={a} els={elements} selected={sel.has(a.id)} editing={editingId === a.id} rectsVersion={rectsVersion} />;
      })}
    </svg>
  );
}
