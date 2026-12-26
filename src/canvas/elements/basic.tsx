// Elementos básicos: post-it, texto, forma, imagem, traço, frame.
import { CSSProperties, memo, ReactNode, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { elementHtml, htmlToText, richKey, richPatch, sanitizeHtml } from "../../lib/richText";
import { getStroke } from "perfect-freehand";
import { useAssetUrl } from "../../lib/db";
import { useData } from "../../store/data";
import { useBoard } from "../../store/board";
import { countLines, fitFontSize } from "../../lib/fitText";
import { EditableText } from "../EditableText";
import { useEditDraft } from "../useEditDraft";
import { fitTextBoxes, textBoxSize, useLiveTextBox } from "../textBox";
import { ElementOf } from "../../types";
import { isAiFrame } from "../../lib/aiInbox";
import { fullRect, imageBase, isEdited, paintImage, useImageCrop } from "../imageEdit";

/** Preto padrão do canvas acompanha o tema (no escuro vira claro); cores escolhidas ficam como estão. */
const AUTO_INK = new Set(["#1f1f1f", "#2b2b2b", "#252927", "#000", "#000000"]);
export const inkColor = (c?: string | null) => (!c || AUTO_INK.has(c.toLowerCase()) ? "var(--ink)" : c);

type RichData = { text: string; html?: string | null };
const readKey = (d: unknown) => richKey(d as RichData);
const normKey = (html: string) => richKey(richPatch(html));

/** Edição com estado local (HTML com formatação): só grava no fim (um passo de desfazer), por qualquer caminho de saída. */
function useDraftRich(id: string, data: RichData, editing: boolean, after?: (id: string) => void) {
  return useEditDraft(id, elementHtml(data), editing, readKey, (html) => richPatch(html), after, normKey);
}

/** Conteúdo exibido: HTML formatado ou o texto puro. Um filho só (os contêineres são flex). */
function RichView({ data, className, style, placeholder }: { data: RichData; className: string; style?: CSSProperties; placeholder?: ReactNode }) {
  const html = useMemo(() => (data.html ? sanitizeHtml(data.html) : null), [data.html]);
  return (
    <div className={className} style={style}>
      {html ? <div className="np-rich" dangerouslySetInnerHTML={{ __html: html }} /> : <div className="np-rich">{data.text || placeholder}</div>}
    </div>
  );
}

export const Sticky = memo(function Sticky({ el, editing }: { el: ElementOf<"sticky">; editing: boolean }) {
  const { draft, setDraft, done } = useDraftRich(el.id, el.data, editing);
  const pad = Math.max(8, Math.min(el.w, el.h) * 0.08);
  const text = editing ? htmlToText(draft) : el.data.text;
  const innerW = el.w - pad * 2;
  const innerH = el.h - pad * 2;
  // tamanho automático: começa grande (texto curto) e diminui conforme o texto cresce
  const size = el.data.fontSize ?? fitFontSize(text, innerW, innerH, { min: 6, max: Math.max(14, Math.min(el.h / 3.2, 72)) });
  const style = {
    fontSize: size,
    color: el.data.textColor ?? "#1f1f1f",
    padding: pad,
  };
  // centraliza o texto na vertical também durante a edição (textarea não centraliza sozinho)
  const textH = countLines(text, innerW, size) * size * 1.25;
  const padTop = Math.max(pad, (el.h - textH) / 2);
  return (
    <div className="np-sticky" style={{ background: el.data.color }}>
      {editing ? (
        <EditableText value={draft} onChange={setDraft} onDone={done} style={{ ...style, paddingTop: padTop, paddingBottom: 0, textAlign: "center" }} />
      ) : (
        <RichView data={el.data} className="np-sticky-text" style={style} />
      )}
    </div>
  );
});

/** Ao terminar de editar: texto vazio some (como no Miro); senão a caixa se ajusta ao conteúdo. */
const fitOne = (id: string) => {
  const st = useBoard.getState();
  const el = st.elements[id];
  if (el?.type === "text" && !el.data.text.trim()) st.remove([id]);
  else fitTextBoxes([id]);
};

export const TextEl = memo(function TextEl({ el, editing }: { el: ElementOf<"text">; editing: boolean }) {
  const { draft, setDraft, done } = useDraftRich(el.id, el.data, editing, fitOne);
  const style = {
    fontSize: el.data.fontSize,
    color: inkColor(el.data.color),
    fontWeight: el.data.bold ? 800 : 400,
    fontStyle: el.data.italic ? "italic" : "normal",
    textAlign: el.data.align ?? "left",
  } as const;
  // enquanto digita, o campo e a moldura de seleção crescem com o texto (a caixa salva é ajustada ao terminar)
  const live = editing ? textBoxSize(el.data, el.w, draft) : null;
  const al = el.data.align ?? "left";
  const left = live && el.data.autoWidth ? (al === "center" ? (el.w - live.w) / 2 : al === "right" ? el.w - live.w : 0) : 0;
  const liveH = live ? Math.max(live.h, el.data.minH ?? 0) : 0;
  useLayoutEffect(() => {
    if (!live) return;
    const cur = useLiveTextBox.getState().box;
    const next = { id: el.id, x: el.x + left, y: el.y, w: live.w, h: liveH };
    if (!cur || cur.id !== next.id || cur.x !== next.x || cur.y !== next.y || cur.w !== next.w || cur.h !== next.h) useLiveTextBox.setState({ box: next });
  });
  useLayoutEffect(() => {
    if (!editing) return;
    return () => {
      if (useLiveTextBox.getState().box?.id === el.id) useLiveTextBox.setState({ box: null });
    };
  }, [editing, el.id]);
  if (live) {
    return (
      <EditableText
        value={draft}
        onChange={setDraft}
        onDone={done}
        // +2px: o campo editável reserva espaço para o cursor no fim da linha e quebraria antes do texto exibido
        style={{ ...style, left, top: 0, right: "auto", bottom: "auto", width: live.w + 2, height: liveH }}
        placeholder="Digite..."
      />
    );
  }
  return (
    <RichView data={el.data} className="np-text" style={style} placeholder={<span className="np-placeholder">Texto</span>} />
  );
});

export const Shape = memo(function Shape({ el, editing }: { el: ElementOf<"shape">; editing: boolean }) {
  const { draft, setDraft, done } = useDraftRich(el.id, el.data, editing);
  const d = el.data;
  const text = editing ? htmlToText(draft) : d.text;
  const pad = 10;
  const size = d.fontSize ?? fitFontSize(text, el.w * (d.shape === "ellipse" ? 0.7 : 1) - pad * 2, el.h * (d.shape === "ellipse" ? 0.7 : 1) - pad * 2, { max: 32 });
  const sw = d.strokeWidth;
  const style = { fontSize: size, color: d.textColor, padding: pad };
  return (
    <div className="np-shape">
      <svg width="100%" height="100%" style={{ position: "absolute", inset: 0, overflow: "visible" }}>
        {d.shape === "ellipse" ? (
          <ellipse cx={el.w / 2} cy={el.h / 2} rx={Math.max(0, el.w / 2 - sw / 2)} ry={Math.max(0, el.h / 2 - sw / 2)} fill={d.fill} stroke={d.stroke} strokeWidth={sw} />
        ) : (
          <rect
            x={sw / 2}
            y={sw / 2}
            width={Math.max(0, el.w - sw)}
            height={Math.max(0, el.h - sw)}
            rx={d.shape === "round" ? Math.min(24, el.w / 4, el.h / 4) : 0}
            fill={d.fill}
            stroke={d.stroke}
            strokeWidth={sw}
          />
        )}
      </svg>
      {editing ? (
        <EditableText
          value={draft}
          onChange={setDraft}
          onDone={done}
          style={{ ...style, textAlign: "center", paddingTop: Math.max(pad, (el.h - countLines(text, el.w - pad * 2, size) * size * 1.25) / 2), paddingBottom: 0 }}
        />
      ) : (
        <RichView data={d} className="np-shape-text" style={style} />
      )}
    </div>
  );
});

/** Imagem com fundo removido e/ou borracha: desenhada num canvas a partir do original. */
function PaintedImage({ el, style }: { el: ElementOf<"image">; style?: CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { file, bgCut, erase } = el.data;
  useEffect(() => {
    let alive = true;
    imageBase(file, bgCut).then((base) => alive && base && ref.current && paintImage(ref.current, base, erase));
    return () => {
      alive = false;
    };
  }, [file, bgCut, erase]);
  return <canvas ref={ref} className="np-image" style={style} />;
}

export const ImageEl = memo(function ImageEl({ el }: { el: ElementOf<"image"> }) {
  const allTags = useData((s) => s.settings.imageTags);
  const cropping = useImageCrop((s) => s.id === el.id);
  const src = useAssetUrl(el.data.file);
  const tags = (el.data.tagIds ?? []).map((id) => allTags?.find((t) => t.id === id)).filter((t) => !!t);
  let img = <img className="np-image" src={src} draggable={false} decoding="async" alt="" />;
  if (isEdited(el) || cropping) {
    // a imagem inteira, posicionada atrás da janela do recorte
    const f = fullRect(el);
    const pos: CSSProperties = { position: "absolute", left: f.x - el.x, top: f.y - el.y, width: f.w, height: f.h };
    const painted = el.data.bgCut != null || !!el.data.erase?.length;
    img = (
      <>
        {cropping && <img className="np-image np-img-ghost" src={src} style={pos} draggable={false} alt="" />}
        <div className="np-img-crop">
          {painted ? <PaintedImage el={el} style={pos} /> : <img className="np-image" src={src} style={pos} draggable={false} decoding="async" alt="" />}
        </div>
      </>
    );
  }
  if (!tags.length) return isEdited(el) || cropping ? <div className={"np-img-wrap" + (cropping ? " is-cropping" : "")}>{img}</div> : img;
  return (
    <div className={"np-img-wrap" + (cropping ? " is-cropping" : "")}>
      {img}
      <div className="np-img-tags">
        {tags.map((t) => (
          <span key={t.id} className="np-img-tag" style={{ ["--tag" as string]: t.color }}>
            {t.name}
          </span>
        ))}
      </div>
    </div>
  );
});

export function inkPath(points: number[][], size: number): string {
  const stroke = getStroke(points, { size, thinning: 0.5, smoothing: 0.5, streamline: 0.5, simulatePressure: points.every((p) => p[2] === 0.5 || p[2] === undefined) });
  if (!stroke.length) return "";
  const d = stroke.reduce(
    (acc, [x0, y0], i, arr) => {
      const [x1, y1] = arr[(i + 1) % arr.length];
      acc.push(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
      return acc;
    },
    ["M", ...stroke[0], "Q"] as (string | number)[],
  );
  d.push("Z");
  return d.join(" ");
}

export const Ink = memo(function Ink({ el }: { el: ElementOf<"ink"> }) {
  return (
    <svg className="np-ink" width={el.w} height={el.h} style={{ overflow: "visible" }}>
      <path d={inkPath(el.data.points, el.data.size)} fill={inkColor(el.data.color)} />
    </svg>
  );
});

export const Frame = memo(function Frame({ el, editing }: { el: ElementOf<"frame">; editing: boolean }) {
  const { draft, setDraft, done } = useEditDraft(el.id, el.data.title, editing, (d) => (d as { title?: string }).title, (title) => ({ title }));
  return (
    <div className="np-frame" style={{ background: el.data.color }}>
      <div className="np-frame-title">
        {editing ? (
          <input
            data-interactive
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={done}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter" || e.key === "Escape") done();
            }}
          />
        ) : (
          el.data.title || "Frame"
        )}
        {!editing && isAiFrame(el) && (
          <span className="np-frame-ai" title="Área do Claude: recebe o que ele escreve na pasta para IA (para-o-quadro/)">
            ✦ Área do Claude
          </span>
        )}
      </div>
    </div>
  );
});
