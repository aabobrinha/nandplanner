// Seletor de cor em popover: paleta, cores do quadro, recentes, matiz/saturação, hex e conta-gotas.
import { useMemo, useRef, useState } from "react";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import "./ColorPicker.css";
import { Pipette } from "lucide-react";

export const PALETTE = [
  "#1f1f1f", "#6b6b6b", "#b0b0b0", "#ffffff",
  "#e03131", "#f76707", "#f59f00", "#ffe670",
  "#2f9e44", "#79e08f", "#1971c2", "#8fd3ff",
  "#6741d9", "#c2b5ff", "#c2255c", "#ff9f9f",
];

type EyeDropperCtor = new () => { open(): Promise<{ sRGBHex: string }> };

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const rgbToHex = (r: number, g: number, b: number) =>
  "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max ? d / max : 0, max];
}
function hsvToHex(h: number, s: number, v: number): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return rgbToHex(f(5) * 255, f(3) * 255, f(1) * 255);
}

/** Cores usadas pelos elementos do quadro atual (únicas, máx. 16). */
function boardColors(): string[] {
  const out = new Set<string>();
  const add = (c?: string | null) => {
    if (c && /^#[0-9a-f]{6}$/i.test(c)) out.add(c.toLowerCase());
  };
  for (const el of Object.values(useBoard.getState().elements)) {
    const d = el.data as unknown as Record<string, string | undefined>;
    switch (el.type) {
      case "sticky":
        add(d.color);
        add(d.textColor);
        break;
      case "text":
      case "ink":
      case "arrow":
      case "frame":
        add(d.color);
        break;
      case "shape":
        add(d.fill);
        add(d.stroke);
        add(d.textColor);
        break;
    }
    if (out.size >= 16) break;
  }
  return [...out].slice(0, 16);
}

export function ColorPicker({
  value,
  onChange,
  allowTransparent,
  onClose,
}: {
  value?: string;
  onChange: (color: string) => void;
  allowTransparent?: boolean;
  onClose?: () => void;
}) {
  const recent = useData((s) => s.settings.recentColors);
  const colors = useMemo(boardColors, []);
  const initial = hexToRgb(value ?? "") ?? [255, 230, 112];
  const [hsv, setHsv] = useState<[number, number, number]>(() => rgbToHsv(...initial));
  const [hex, setHex] = useState(() => (hexToRgb(value ?? "") ? rgbToHex(...initial) : ""));
  const areaRef = useRef<HTMLDivElement>(null);

  const pushRecent = (c: string) => {
    const cur = useData.getState().settings.recentColors;
    const next = [c, ...cur.filter((x) => x.toLowerCase() !== c.toLowerCase())].slice(0, 10);
    useData.getState().updateSettings({ recentColors: next });
  };

  const pick = (c: string, remember = true) => {
    onChange(c);
    if (remember && c !== "transparent") pushRecent(c);
  };

  const setFromHex = (h: string) => {
    const rgb = hexToRgb(h);
    if (rgb) setHsv(rgbToHsv(...rgb));
  };

  const dragArea = (e: React.PointerEvent, commit: boolean) => {
    const r = areaRef.current!.getBoundingClientRect();
    const s = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const v = 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    const n: [number, number, number] = [hsv[0], s, v];
    setHsv(n);
    const c = hsvToHex(...n);
    setHex(c);
    onChange(c);
    if (commit) pushRecent(c);
  };

  const eyedrop = async () => {
    const Ctor = (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;
    if (!Ctor) return;
    try {
      const res = await new Ctor().open();
      setFromHex(res.sRGBHex);
      setHex(res.sRGBHex);
      pick(res.sRGBHex);
    } catch {
      /* cancelado */
    }
  };

  const hueHex = hsvToHex(hsv[0], 1, 1);
  const swatch = (c: string, key: string) => (
    <button
      key={key}
      className={`np-cp-sw${value?.toLowerCase() === c.toLowerCase() ? " is-on" : ""}`}
      style={{ background: c }}
      title={c}
      onClick={() => {
        setFromHex(c);
        setHex(c);
        pick(c);
      }}
    />
  );

  return (
    <div className="np-cp" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="np-cp-grid">
        {allowTransparent && (
          <button
            className={`np-cp-sw np-cp-none${value === "transparent" ? " is-on" : ""}`}
            title="Transparente"
            onClick={() => pick("transparent", false)}
          />
        )}
        {PALETTE.map((c) => swatch(c, "p" + c))}
      </div>

      {colors.length > 0 && (
        <>
          <div className="np-cp-label">Cores do quadro</div>
          <div className="np-cp-grid">{colors.map((c) => swatch(c, "b" + c))}</div>
        </>
      )}
      {recent.length > 0 && (
        <>
          <div className="np-cp-label">Recentes</div>
          <div className="np-cp-grid">{recent.map((c) => swatch(c, "r" + c))}</div>
        </>
      )}

      <div
        ref={areaRef}
        className="np-cp-area"
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${hueHex})` }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          dragArea(e, false);
        }}
        onPointerMove={(e) => e.buttons && dragArea(e, false)}
        onPointerUp={(e) => dragArea(e, true)}
      >
        <span className="np-cp-knob" style={{ left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%` }} />
      </div>
      <input
        className="np-cp-hue"
        type="range"
        min={0}
        max={359}
        value={Math.round(hsv[0])}
        onChange={(e) => {
          const n: [number, number, number] = [Number(e.target.value), hsv[1] || 0.5, hsv[2] || 1];
          setHsv(n);
          const c = hsvToHex(...n);
          setHex(c);
          onChange(c);
        }}
        onPointerUp={() => pushRecent(hsvToHex(...hsv))}
      />

      <div className="np-cp-row">
        <span className="np-cp-preview" style={{ background: hex && hexToRgb(hex) ? hex : "transparent" }} />
        <input
          className="np-cp-hex"
          placeholder="#rrggbb"
          value={hex}
          maxLength={7}
          onChange={(e) => {
            const v = e.target.value;
            setHex(v);
            const norm = v.startsWith("#") ? v : "#" + v;
            if (/^#[0-9a-f]{6}$/i.test(norm)) {
              setFromHex(norm);
              pick(norm.toLowerCase());
            }
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") onClose?.();
          }}
        />
        {"EyeDropper" in window && (
          <button className="np-cp-eye" title="Conta-gotas" onClick={eyedrop}>
            <Pipette size={18} />
          </button>
        )}
      </div>
    </div>
  );
}
