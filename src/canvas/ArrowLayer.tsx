import { memo, useState } from "react";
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
  const [draft, setDraft] = useState(d.label ?? "");
  const finish = () => {
    const st = useBoard.getState();
    if ((d.label ?? "") !== draft) st.updateData(el.id, { label: draft } as never);
    st.setEditing(null);
  };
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
        <foreignObject x={g.mid.x - 100} y={g.mid.y - 18} width={200} height={36}>
          <input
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
        <foreignObject x={g.mid.x - 120} y={g.mid.y - 16} width={240} height={32} style={{ overflow: "visible" }}>
          <div className="np-arrow-label">
            <span style={{ color: inkColor(d.color) }}>{d.label}</span>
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
