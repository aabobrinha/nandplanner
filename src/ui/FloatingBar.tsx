// Barra flutuante de propriedades da seleção (posicionada em coordenadas de tela).
import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { worldToScreen } from "../canvas/geometry";
import {
  bringToFront,
  convertStickiesToTasks,
  deleteSelection,
  duplicateSelection,
  group,
  remindElement,
  selectionBounds,
  sendToBack,
  toggleLock,
  ungroup,
  viewport,
} from "../canvas/ops";
import { AlignMode, alignSelection, distributeSelection } from "../canvas/align";
import { fitTextBoxes, useLiveTextBox } from "../canvas/textBox";
import { PALETTE } from "./ColorPicker";
import { ArrowHead, CanvasElement, Dash, ElementDataMap, ElementType } from "../types";
import { ColorPicker } from "./ColorPicker";
import { isEdited, restoreImage, setCropping, useImageCrop } from "../canvas/imageEdit";
import { AlarmClock, AlignCenter, AlignHorizontalDistributeCenter, AlignLeft, AlignRight, ArrowLeftRight, Circle, Copy, Crop, Ellipsis, Lock, LockOpen, Minus, Plus, RectangleHorizontal, RemoveFormatting, RotateCcw, Square, Trash2, WandSparkles } from "lucide-react";
import "./FloatingBar.css";
import { Bot } from "lucide-react";
import { isAiFrame } from "../lib/aiInbox";
import { useFolderSync } from "../canvas/folderSync";
import { openFolderSyncDialog } from "./FolderSyncDialog";

const st = () => useBoard.getState();

/** Aplica um patch de dados em todos os elementos selecionados de um tipo (um passo de desfazer). */
function patchType<T extends ElementType>(type: T, patch: Partial<ElementDataMap[T]>) {
  const sel = st().selection;
  st().mutate((d) => {
    for (const id of sel) {
      const el = d[id];
      if (el && el.type === type) d[id] = { ...el, data: { ...el.data, ...patch } } as CanvasElement;
    }
  });
}

function patchArrow(patch: Partial<ElementDataMap["arrow"]>) {
  patchType("arrow", patch);
  const first = st().selection.map((id) => st().elements[id]).find((e) => e?.type === "arrow");
  if (first && first.type === "arrow") {
    const d = first.data;
    useData.getState().updateSettings({
      lastArrowStyle: { color: d.color, width: d.width, dash: d.dash, route: d.route, startHead: d.startHead, endHead: d.endHead },
    });
  }
}

const FONT_SIZES = [10, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 56, 72, 96, 120, 144, 192, 256, 320, 400, 500, 640, 800];
const MAX_FONT = 2000;
const STICKY_SIZES = [12, 14, 16, 18, 20, 24, 32, 40];
const HEADS: { id: ArrowHead; label: string }[] = [
  { id: "none", label: "Nenhuma" },
  { id: "arrow", label: "Seta" },
  { id: "triangle", label: "Triângulo" },
  { id: "triangleOpen", label: "Triângulo vazado" },
  { id: "circle", label: "Círculo" },
  { id: "circleOpen", label: "Círculo vazado" },
  { id: "diamond", label: "Losango" },
  { id: "diamondOpen", label: "Losango vazado" },
];

function HeadIcon({ head, flip }: { head: ArrowHead; flip?: boolean }) {
  const filled = !head.endsWith("Open");
  const common = { fill: filled ? "currentColor" : "none", stroke: "currentColor", strokeWidth: 1.5 };
  let shape: ReactNode = null;
  if (head === "arrow") shape = <polyline points="23,2 30,8 23,14" fill="none" stroke="currentColor" strokeWidth={1.5} />;
  else if (head.startsWith("triangle")) shape = <polygon points="22,2 31,8 22,14" {...common} />;
  else if (head.startsWith("circle")) shape = <circle cx="26" cy="8" r="4.5" {...common} />;
  else if (head.startsWith("diamond")) shape = <polygon points="20,8 26,3 32,8 26,13" {...common} />;
  return (
    <svg width="36" height="16" viewBox="0 0 36 16" style={flip ? { transform: "scaleX(-1)" } : undefined}>
      <line x1="2" y1="8" x2={head === "none" ? 32 : 22} y2="8" stroke="currentColor" strokeWidth="1.5" />
      {shape}
    </svg>
  );
}

function DashIcon({ dash }: { dash: Dash }) {
  const da = dash === "solid" ? undefined : dash === "dashed" ? "6 4" : "1.5 4";
  return (
    <svg width="36" height="12" viewBox="0 0 36 12">
      <line x1="2" y1="6" x2="34" y2="6" stroke="currentColor" strokeWidth="2" strokeDasharray={da} strokeLinecap={dash === "dotted" ? "round" : "butt"} />
    </svg>
  );
}

function RouteIcon({ route }: { route: "straight" | "elbow" | "curve" }) {
  const d = route === "straight" ? "M3 12 L25 4" : route === "elbow" ? "M3 12 H14 V4 H25" : "M3 12 C14 12, 14 4, 25 4";
  return (
    <svg width="28" height="16" viewBox="0 0 28 16">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

/** Tamanho da fonte: digitável (Enter/sair do campo aplica, setas ↑↓ mudam de 1 em 1). */
function FontSizeInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState(String(Math.round(value)));
  const apply = () => {
    const v = Number(draft.replace(",", "."));
    if (Number.isFinite(v) && v > 0 && Math.round(v) !== Math.round(value)) onChange(v);
    else setDraft(String(Math.round(value)));
  };
  return (
    <input
      className="np-fb-size"
      title="Tamanho da fonte (digite um valor)"
      inputMode="numeric"
      value={draft}
      onChange={(e) => setDraft(e.target.value.replace(/[^\d.,]/g, ""))}
      onFocus={(e) => e.target.select()}
      onBlur={apply}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        else if (e.key === "Escape") {
          setDraft(String(Math.round(value)));
          (e.target as HTMLInputElement).blur();
        } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          onChange(value + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1));
        }
      }}
    />
  );
}

export function FloatingBar() {
  const selection = useBoard((s) => s.selection);
  const elements = useBoard((s) => s.elements);
  const camera = useBoard((s) => s.camera);
  const editingId = useBoard((s) => s.editingId);
  const boardId = useBoard((s) => s.boardId);
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const anchorRef = useRef<{ key: string; left: number; below: boolean } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const cropId = useImageCrop((s) => s.id);

  const els = selection.map((id) => elements[id]).filter(Boolean);
  // editando texto/post-it/forma: a barra mostra a formatação do trecho selecionado
  const editEl = editingId ? elements[editingId] : undefined;
  const richEditing = !!editEl && (editEl.type === "text" || editEl.type === "sticky" || editEl.type === "shape");
  const visible = (els.length > 0 && !editingId) || richEditing;
  const liveBox = useLiveTextBox((s) => s.box);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!richEditing) return;
    const h = () => setTick((n) => n + 1);
    document.addEventListener("selectionchange", h);
    return () => document.removeEventListener("selectionchange", h);
  }, [richEditing]);
  const key = els.map((e) => e.type + (e.locked ? "L" : "") + (e.groupId ? "G" : "")).join(",");

  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (r && (Math.abs(r.width - size.w) > 1 || Math.abs(r.height - size.h) > 1)) setSize({ w: r.width, h: r.height });
  });

  // (mudanças seguidas de cor viram um passo só pelo histórico — ver MERGE_MS em store/board.ts)

  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest(".np-fb-wrap")) setOpen(null);
    };
    document.addEventListener("pointerdown", h, true);
    return () => document.removeEventListener("pointerdown", h, true);
  }, [open]);

  useEffect(() => setOpen(null), [key]);

  if (!visible) return null;

  const bounds = richEditing ? (liveBox && liveBox.id === editingId ? liveBox : selectionBounds([editingId!])) : selectionBounds(selection);
  if (!bounds) return null;
  const tl = worldToScreen(camera, bounds.x, bounds.y);
  const br = worldToScreen(camera, bounds.x + bounds.w, bounds.y + bounds.h);
  const cx = (tl.x + br.x) / 2;
  const vw = viewport.w || window.innerWidth;
  const vh = viewport.h || window.innerHeight;
  // a barra fica parada enquanto o item só muda de tamanho (ex.: aumentar a fonte várias vezes);
  // ela se reposiciona quando muda a seleção, o lugar do item, a câmera ou a janela
  const anchorKey = [richEditing ? "edit:" + editingId : selection.join(","), Math.round(bounds.x), Math.round(bounds.y), camera.x, camera.y, camera.zoom, vw, vh, size.w > 0].join("|");
  // longe o bastante para não cobrir as bolinhas de criar seta (em cima/embaixo do item)
  const GAP = richEditing ? 14 : 46;
  let left: number;
  let below: boolean;
  const prev = anchorRef.current;
  if (prev && prev.key === anchorKey) {
    ({ left, below } = prev);
  } else {
    left = cx - size.w / 2;
    below = tl.y - size.h - GAP < 56;
    anchorRef.current = { key: anchorKey, left, below };
  }
  left = Math.max(8, Math.min(left, vw - size.w - 8));
  // a altura é sempre recalculada: o lado fica fixo, mas a barra acompanha o item crescendo
  let top = below ? br.y + GAP : tl.y - size.h - GAP;
  top = Math.max(56, Math.min(top, vh - size.h - 8));
  const up = top > vh - 400;

  if (richEditing) {
    return (
      <div ref={ref} className="np-fb np-overlay-ui" style={{ left, top, visibility: size.w ? "visible" : "hidden" }} onPointerDown={(e) => e.preventDefault() /* não tira o foco do texto */}>
        <RichFormatButtons />
      </div>
    );
  }

  const has = (t: ElementType) => els.some((e) => e.type === t);
  const first = <T extends ElementType>(t: T) => els.find((e) => e.type === t) as Extract<CanvasElement, { type: T }> | undefined;
  const sticky = first("sticky");
  const text = first("text");
  const shape = first("shape");
  const ink = first("ink");
  const arrow = first("arrow");
  const frame = first("frame");
  const task = first("taskCard");
  const image = els.length === 1 ? first("image") : undefined;

  const pop = (id: string, label: ReactNode, title: string, body: (close: () => void) => ReactNode, cls = "") => (
    <div className="np-fb-wrap" key={id}>
      <button className={`np-fb-btn ${cls}${open === id ? " is-on" : ""}`} title={title} onClick={() => setOpen(open === id ? null : id)}>
        {label}
      </button>
      {open === id && <div className={`np-fb-pop${up ? " up" : ""}`}>{body(() => setOpen(null))}</div>}
    </div>
  );

  const color = (id: string, value: string | undefined, onChange: (c: string) => void, title: string, kind: "fill" | "text" | "stroke" = "fill", transparent = false) =>
    pop(
      "c:" + id,
      kind === "text" ? (
        <span className="np-fb-textcolor" style={{ borderBottomColor: value }}>A</span>
      ) : (
        <span className={`np-fb-swatch${kind === "stroke" ? " ring" : ""}${value === "transparent" ? " none" : ""}`} style={kind === "stroke" ? { borderColor: value } : { background: value }} />
      ),
      title,
      (close) => <ColorPicker value={value} onChange={onChange} allowTransparent={transparent} onClose={close} />,
    );

  const menu = <V extends string | number>(id: string, label: ReactNode, title: string, items: { v: V; label: ReactNode }[], current: V | undefined | null, onPick: (v: V) => void) =>
    pop(
      id,
      label,
      title,
      (close) => (
        <div className="np-fb-menu">
          {items.map((it) => (
            <button
              key={String(it.v)}
              className={`np-fb-item${it.v === current ? " is-on" : ""}`}
              onClick={() => {
                onPick(it.v);
                close();
              }}
            >
              {it.label}
            </button>
          ))}
        </div>
      ),
    );

  const sep = (k: string) => <span className="np-fb-sep" key={k} />;
  const sections: ReactNode[][] = [];

  // ---- post-it ----
  if (sticky) {
    sections.push([
      color("st-bg", sticky.data.color, (c) => patchType("sticky", { color: c }), "Cor do post-it"),
      menu(
        "st-fs",
        <span className="np-fb-text">{sticky.data.fontSize ? sticky.data.fontSize : "Auto"}</span>,
        "Tamanho da fonte",
        [{ v: 0, label: "Auto" }, ...STICKY_SIZES.map((v) => ({ v, label: String(v) }))],
        sticky.data.fontSize ?? 0,
        (v) => patchType("sticky", { fontSize: v === 0 ? null : v }),
      ),
      color("st-tc", sticky.data.textColor ?? "#1f1f1f", (c) => patchType("sticky", { textColor: c }), "Cor do texto", "text"),
    ]);
  }

  // ---- texto ----
  if (text) {
    const setSize = (v: number) => {
      const size = Math.min(MAX_FONT, Math.max(4, Math.round(v)));
      // largura fixa acompanha a fonte na mesma proporção (mantém as quebras de linha, sem partir palavras)
      st().mutate((d) => {
        for (const id of st().selection) {
          const el = d[id];
          if (el?.type !== "text") continue;
          const w = el.data.autoWidth ? el.w : Math.max(40, (el.w * size) / el.data.fontSize);
          d[id] = { ...el, w, data: { ...el.data, fontSize: size } };
        }
      });
      fitTextBoxes(st().selection);
    };
    const step = (dir: 1 | -1) => {
      const cur = text.data.fontSize;
      // depois da lista continua subindo (+25%)
      const next = dir > 0 ? FONT_SIZES.find((s) => s > cur) ?? cur * 1.25 : [...FONT_SIZES].reverse().find((s) => s < cur) ?? Math.max(4, cur - 2);
      setSize(next);
    };
    const fit = (patch: Partial<ElementDataMap["text"]>) => {
      patchType("text", patch);
      fitTextBoxes(st().selection);
    };
    const al = text.data.align ?? "left";
    sections.push([
      color("tx-c", text.data.color, (c) => patchType("text", { color: c }), "Cor do texto", "text"),
      <button key="fs-" className="np-fb-btn" title="Diminuir fonte" onClick={() => step(-1)}><Minus size={16} /></button>,
      <FontSizeInput key={"fs" + text.data.fontSize} value={text.data.fontSize} onChange={setSize} />,
      <button key="fs+" className="np-fb-btn" title="Aumentar fonte" onClick={() => step(1)}><Plus size={16} /></button>,
      <button key="b" className={`np-fb-btn${text.data.bold ? " is-on" : ""}`} title="Negrito" onClick={() => fit({ bold: !text.data.bold })}><b>B</b></button>,
      <button key="i" className={`np-fb-btn${text.data.italic ? " is-on" : ""}`} title="Itálico" onClick={() => fit({ italic: !text.data.italic })}><i>I</i></button>,
      ...(["left", "center", "right"] as const).map((a) => (
        <button key={a} className={`np-fb-btn${al === a ? " is-on" : ""}`} title={a === "left" ? "Alinhar à esquerda" : a === "center" ? "Centralizar" : "Alinhar à direita"} onClick={() => patchType("text", { align: a })}>
          {a === "left" ? <AlignLeft size={16} /> : a === "center" ? <AlignCenter size={16} /> : <AlignRight size={16} />}
        </button>
      )),
    ]);
  }

  // ---- forma ----
  if (shape) {
    sections.push([
      menu(
        "sh-k",
        shape.data.shape === "rect" ? <RectangleHorizontal size={18} /> : shape.data.shape === "round" ? <Square size={18} /> : <Circle size={18} />,
        "Tipo de forma",
        [
          { v: "rect" as const, label: <><RectangleHorizontal size={16} /> Retângulo</> },
          { v: "round" as const, label: <><Square size={16} /> Arredondado</> },
          { v: "ellipse" as const, label: <><Circle size={16} /> Elipse</> },
        ],
        shape.data.shape,
        (v) => patchType("shape", { shape: v }),
      ),
      color("sh-f", shape.data.fill, (c) => patchType("shape", { fill: c }), "Preenchimento", "fill", true),
      color("sh-s", shape.data.stroke, (c) => patchType("shape", { stroke: c }), "Cor da borda", "stroke", true),
      menu(
        "sh-w",
        <span className="np-fb-text">{shape.data.strokeWidth}px</span>,
        "Espessura da borda",
        [0, 1, 2, 3, 4, 6, 8].map((v) => ({ v, label: `${v}px` })),
        shape.data.strokeWidth,
        (v) => patchType("shape", { strokeWidth: v }),
      ),
      color("sh-t", shape.data.textColor, (c) => patchType("shape", { textColor: c }), "Cor do texto", "text"),
    ]);
  }

  // ---- traço livre ----
  if (ink) {
    sections.push([
      color("ink-c", ink.data.color, (c) => patchType("ink", { color: c }), "Cor do traço"),
      menu(
        "ink-s",
        <span className="np-fb-text">{ink.data.size}px</span>,
        "Espessura",
        [2, 4, 6, 8, 14, 20].map((v) => ({ v, label: `${v}px` })),
        ink.data.size,
        (v) => patchType("ink", { size: v }),
      ),
    ]);
  }

  // ---- seta ----
  if (arrow) {
    const a = arrow.data;
    const headMenu = (id: string, which: "startHead" | "endHead") =>
      menu(
        id,
        <HeadIcon head={a[which]} flip={which === "startHead"} />,
        which === "startHead" ? "Ponta inicial" : "Ponta final",
        HEADS.map((h) => ({ v: h.id, label: <span className="np-fb-headitem"><HeadIcon head={h.id} flip={which === "startHead"} />{h.label}</span> })),
        a[which],
        (v) => patchArrow({ [which]: v }),
      );
    sections.push([
      color("ar-c", a.color, (c) => patchArrow({ color: c }), "Cor da seta"),
      menu("ar-w", <span className="np-fb-text">{a.width}px</span>, "Espessura", [1, 2, 3, 4, 5, 6, 8].map((v) => ({ v, label: `${v}px` })), a.width, (v) => patchArrow({ width: v })),
      menu(
        "ar-d",
        <DashIcon dash={a.dash} />,
        "Traço",
        (["solid", "dashed", "dotted"] as Dash[]).map((v) => ({ v, label: <span className="np-fb-headitem"><DashIcon dash={v} />{v === "solid" ? "Sólida" : v === "dashed" ? "Tracejada" : "Pontilhada"}</span> })),
        a.dash,
        (v) => patchArrow({ dash: v }),
      ),
      menu(
        "ar-r",
        <RouteIcon route={a.route} />,
        "Rota",
        (["straight", "elbow", "curve"] as const).map((v) => ({ v, label: <span className="np-fb-headitem"><RouteIcon route={v} />{v === "straight" ? "Reta" : v === "elbow" ? "Cotovelo" : "Curva"}</span> })),
        a.route,
        (v) => patchArrow({ route: v }),
      ),
      headMenu("ar-sh", "startHead"),
      headMenu("ar-eh", "endHead"),
      <button
        key="swap"
        className="np-fb-btn"
        title="Inverter direção"
        onClick={() => {
          const sel = st().selection;
          st().mutate((d) => {
            for (const id of sel) {
              const el = d[id];
              if (el && el.type === "arrow") {
                d[id] = {
                  ...el,
                  data: { ...el.data, start: el.data.end, end: el.data.start, startHead: el.data.endHead, endHead: el.data.startHead, bends: el.data.bends ? [...el.data.bends].reverse() : el.data.bends },
                };
              }
            }
          });
          patchArrow({});
        }}
      >
        <ArrowLeftRight size={16} />
      </button>,
      <button key="edt" className="np-fb-btn" title="Editar texto" onClick={() => st().setEditing(arrow.id)}>Aa</button>,
    ]);
    if (a.label) {
      // texto no meio da seta: tamanho, negrito, itálico e cor (só do texto)
      sections.push([
        menu(
          "ar-ls",
          <span className="np-fb-text">{a.labelSize ?? 15}</span>,
          "Tamanho do texto da seta",
          [10, 12, 15, 18, 24, 32, 48, 64, 96].map((v) => ({ v, label: String(v) })),
          a.labelSize ?? 15,
          (v) => patchType("arrow", { labelSize: v }),
        ),
        <button key="ar-b" className={`np-fb-btn${a.labelBold ? " is-on" : ""}`} title="Texto da seta em negrito" onClick={() => patchType("arrow", { labelBold: a.labelBold ? null : true })}><b>B</b></button>,
        <button key="ar-i" className={`np-fb-btn${a.labelItalic ? " is-on" : ""}`} title="Texto da seta em itálico" onClick={() => patchType("arrow", { labelItalic: !a.labelItalic })}><i>I</i></button>,
        color("ar-lc", a.labelColor ?? a.color, (c) => patchType("arrow", { labelColor: c }), "Cor do texto da seta", "text"),
      ]);
    }
  }

  // ---- frame ----
  if (frame) {
    sections.push([
      color("fr-c", frame.data.color, (c) => patchType("frame", { color: c }), "Cor do frame", "fill", true),
      <button key="ft" className="np-fb-btn" title="Editar título" onClick={() => st().setEditing(frame.id)}>Título</button>,
      <button
        key="fai"
        className={`np-fb-btn${isAiFrame(frame) ? " is-on" : ""}`}
        title={isAiFrame(frame) ? "Área do Claude: o que ele escrever na pasta para IA aparece aqui (clique para desligar)" : "Área do Claude: deixa o Claude escrever neste frame pela pasta para IA"}
        onClick={() => {
          const on = !isAiFrame(frame);
          patchType("frame", on ? { ai: true } : { ai: false, title: frame.data.title.replace(/\s*@claude\b/gi, "") });
          if (on && !useFolderSync.getState().configs[st().boardId ?? ""]) openFolderSyncDialog();
        }}
      >
        <Bot size={15} /> Área do Claude
      </button>,
    ]);
  }

  // ---- imagem ----
  if (image && !image.locked) {
    const cut = image.data.bgCut;
    sections.push([
      <button
        key="crop"
        className={`np-fb-btn${cropId === image.id ? " is-on" : ""}`}
        title="Cortar (arraste as alças; duplo clique na imagem também)"
        onClick={() => setCropping(cropId === image.id ? null : image.id)}
      >
        <Crop size={18} />
      </button>,
      pop(
        "bg",
        <WandSparkles size={18} />,
        "Remover fundo branco",
        () => (
          <div className="np-fb-bg">
            <label className="np-toggle">
              <input type="checkbox" checked={cut != null} onChange={(e) => patchType("image", { bgCut: e.target.checked ? 20 : undefined })} />
              Remover fundo branco
            </label>
            <label className={"np-fb-bg-force" + (cut == null ? " is-off" : "")}>
              Força
              <input type="range" min={0} max={100} value={cut ?? 20} disabled={cut == null} onChange={(e) => patchType("image", { bgCut: Number(e.target.value) })} />
              <span>{cut ?? 20}</span>
            </label>
          </div>
        ),
        cut != null ? "is-on" : "",
      ),
      ...(isEdited(image)
        ? [
            <button key="rst" className="np-fb-btn" title="Restaurar original (desfaz recorte, fundo e borracha)" onClick={() => st().mutate((d) => void (d[image.id] = restoreImage(image)))}>
              <RotateCcw size={18} />
            </button>,
          ]
        : []),
    ]);
  }

  // ---- cartão de tarefa ----
  if (task) {
    sections.push([
      <button key="ot" className="np-fb-btn wide" onClick={() => useUi.getState().openTask(task.data.taskId)}>Abrir tarefa</button>,
    ]);
  }

  if (has("sticky") || has("text") || has("shape")) {
    sections.push([
      <button key="tsk" className="np-fb-btn wide" title="Converter em tarefa" onClick={convertStickiesToTasks}>Virar tarefa</button>,
    ]);
  }

  // ---- gerais ----
  const anyGrouped = els.some((e) => e.groupId);
  const allLocked = els.every((e) => e.locked);
  const common: ReactNode[] = [
    <button key="dup" className="np-fb-btn" title="Duplicar (Ctrl+D)" onClick={duplicateSelection}><Copy size={18} /></button>,
    <button key="lock" className={`np-fb-btn${allLocked ? " is-on" : ""}`} title={allLocked ? "Destravar" : "Travar"} onClick={toggleLock}>{allLocked ? <Lock size={18} /> : <LockOpen size={18} />}</button>,
    <button
      key="rem"
      className="np-fb-btn"
      title="Criar lembrete"
      onClick={() => remindElement(els[0])}
    >
      <AlarmClock size={18} />
    </button>,
    pop(
      "more",
      <Ellipsis size={18} />,
      "Mais ações",
      (close) => (
        <div className="np-fb-menu">
          {[
            ["Trazer para frente", bringToFront],
            ["Enviar para trás", sendToBack],
            ...(els.length > 1 ? ([["Agrupar", group]] as [string, () => void][]) : []),
            ...(anyGrouped ? ([["Desagrupar", ungroup]] as [string, () => void][]) : []),
            [
              "Copiar link",
              () => {
                navigator.clipboard
                  ?.writeText(`nandplanner://board/${boardId}/element/${els[0].id}`)
                  .then(() => useUi.getState().showToast("Link copiado"))
                  .catch(() => useUi.getState().showToast("Não foi possível copiar o link"));
              },
            ],
          ].map(([label, fn]) => (
            <button
              key={label as string}
              className="np-fb-item"
              onClick={() => {
                (fn as () => void)();
                close();
              }}
            >
              {label as string}
            </button>
          ))}
        </div>
      ),
    ),
  ];

  const multi = els.filter((e) => e.type !== "arrow").length > 1;
  if (multi) {
    const aligns: { v: AlignMode; label: string }[] = [
      { v: "left", label: "Alinhar à esquerda" },
      { v: "center", label: "Centralizar horizontalmente" },
      { v: "right", label: "Alinhar à direita" },
      { v: "top", label: "Alinhar ao topo" },
      { v: "middle", label: "Centralizar verticalmente" },
      { v: "bottom", label: "Alinhar à base" },
    ];
    sections.push([
      pop(
        "align",
        <AlignHorizontalDistributeCenter size={18} />,
        "Alinhar e distribuir",
        (close) => (
          <div className="np-fb-menu">
            {aligns.map((a) => (
              <button key={a.v} className="np-fb-item" onClick={() => { alignSelection(a.v); close(); }}>{a.label}</button>
            ))}
            <button className="np-fb-item" onClick={() => { distributeSelection("h"); close(); }}>Distribuir horizontalmente</button>
            <button className="np-fb-item" onClick={() => { distributeSelection("v"); close(); }}>Distribuir verticalmente</button>
          </div>
        ),
      ),
    ]);
  }

  sections.push(common);
  sections.push([
    <button key="del" className="np-fb-btn danger" title="Excluir (Del)" onClick={deleteSelection}><Trash2 size={18} /></button>,
  ]);

  return (
    <div ref={ref} className="np-fb np-overlay-ui" style={{ left, top, visibility: size.w ? "visible" : "hidden" }}>
      {sections.map((s, i) => (
        <div key={i} className="np-fb-section">
          {i > 0 && sep("s" + i)}
          {s}
        </div>
      ))}
    </div>
  );
}

/** Formatação do trecho selecionado durante a edição (Ctrl+B/I/U também funcionam). */
function RichFormatButtons() {
  const [colors, setColors] = useState(false);
  const cmd = (name: string, value?: string) => {
    document.execCommand("styleWithCSS", false, "false");
    document.execCommand(name, false, value);
    // avisa o editor (o execCommand já dispara "input" no campo editável)
  };
  const on = (name: string) => {
    try {
      return document.queryCommandState(name);
    } catch {
      return false;
    }
  };
  const btn = (name: string, label: ReactNode, title: string) => (
    <button key={name} className={`np-fb-btn${on(name) ? " is-on" : ""}`} title={title} onClick={() => cmd(name)}>
      {label}
    </button>
  );
  return (
    <div className="np-fb-section">
      {btn("bold", <b>B</b>, "Negrito no trecho (Ctrl+B)")}
      {btn("italic", <i>I</i>, "Itálico no trecho (Ctrl+I)")}
      {btn("underline", <u>U</u>, "Sublinhado no trecho (Ctrl+U)")}
      {btn("strikeThrough", <s>S</s>, "Riscado no trecho")}
      <div className="np-fb-wrap">
        <button className={`np-fb-btn${colors ? " is-on" : ""}`} title="Cor do trecho" onClick={() => setColors((v) => !v)}>
          <span className="np-fb-textcolor" style={{ borderBottomColor: "currentColor" }}>A</span>
        </button>
        {colors && (
          <div className="np-fb-pop np-fb-richcolors">
            {PALETTE.map((c) => (
              <button
                key={c}
                className="np-fb-richswatch"
                style={{ background: c }}
                title={c}
                onClick={() => {
                  cmd("foreColor", c);
                  setColors(false);
                }}
              />
            ))}
          </div>
        )}
      </div>
      <button className="np-fb-btn" title="Tirar a formatação do trecho" onClick={() => cmd("removeFormat")}>
        <RemoveFormatting size={16} />
      </button>
    </div>
  );
}
