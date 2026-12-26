// Caixa de texto que acompanha o conteúdo (como no Miro):
// - a altura é sempre a do texto (nunca corta, nunca sobra espaço);
// - com `autoWidth` (texto criado com um clique) a largura cresce com a linha mais longa;
//   puxar a lateral fixa a largura e o texto passa a quebrar linha.
// Mede com um elemento escondido com o mesmo CSS de `.np-text`, então bate com o que aparece na tela.
import { create } from "zustand";
import { useBoard } from "../store/board";
import { elementHtml } from "../lib/richText";
import type { ElementOf, ID } from "../types";

type TextData = ElementOf<"text">["data"];

export const TEXT_LINE_HEIGHT = 1.2;
export const TEXT_MIN_W = 40;

let probe: HTMLDivElement | null = null;
function getProbe(): HTMLDivElement {
  if (!probe) {
    probe = document.createElement("div");
    probe.setAttribute("aria-hidden", "true");
    Object.assign(probe.style, {
      position: "absolute",
      left: "-100000px",
      top: "0",
      visibility: "hidden",
      pointerEvents: "none",
      fontFamily: "var(--font)",
      lineHeight: String(TEXT_LINE_HEIGHT),
      overflowWrap: "break-word",
      wordBreak: "normal",
    } as CSSStyleDeclaration);
    document.body.appendChild(probe);
  }
  return probe;
}

/** Conteúdo medido, em HTML (com a formatação em trechos). `content` já em HTML quando vem do editor. */
const htmlOf = (d: TextData, content?: string) => (content === undefined ? elementHtml(d) : content);

function styleProbe(d: TextData, html: string) {
  const p = getProbe();
  p.style.fontSize = `${d.fontSize}px`;
  p.style.fontWeight = d.bold ? "800" : "400";
  p.style.fontStyle = d.italic ? "italic" : "normal";
  // linha vazia no fim ainda ocupa altura (um <br> final sozinho não cria linha)
  p.innerHTML = html ? (/<br>$/.test(html) ? html + "\u200b" : html) : "\u200b";
  return p;
}

/** Largura natural (sem quebra) do texto: a linha mais longa, com folga para o cursor. */
export function naturalTextWidth(d: TextData, content?: string): number {
  const html = htmlOf(d, content);
  const p = styleProbe(d, html.replace(/<br>$/, "") ? html : "Digite...");
  p.style.whiteSpace = "pre";
  p.style.width = "auto";
  return Math.max(TEXT_MIN_W, Math.ceil(p.getBoundingClientRect().width + d.fontSize * 0.35));
}

/** Altura do texto quebrando na largura `w`. */
export function textHeight(d: TextData, w: number, content?: string): number {
  const p = styleProbe(d, htmlOf(d, content));
  p.style.whiteSpace = "pre-wrap";
  p.style.width = `${w}px`;
  return Math.max(Math.ceil(d.fontSize * TEXT_LINE_HEIGHT), Math.ceil(p.getBoundingClientRect().height));
}

/** Tamanho que a caixa deve ter para o texto (largura só muda com autoWidth). */
export function textBoxSize(d: TextData, w: number, content?: string): { w: number; h: number } {
  const nw = d.autoWidth ? naturalTextWidth(d, content) : w;
  // altura puxada à mão (minH) vale, mas nunca menor que o texto
  return { w: nw, h: Math.max(textHeight(d, nw, content), d.minH ?? 0) };
}

/** Caixa do texto em edição, enquanto digita (a seleção acompanha sem gravar nada até terminar). */
export const useLiveTextBox = create<{ box: { id: ID; x: number; y: number; w: number; h: number } | null }>(() => ({ box: null }));

/** Ajusta a caixa dos textos `ids` ao conteúdo (junta no mesmo passo de desfazer da mudança que o causou). */
export function fitTextBoxes(ids: ID[]) {
  const st = useBoard.getState();
  const patches: [ID, { w: number; h: number; x: number }][] = [];
  for (const id of ids) {
    const el = st.elements[id];
    if (el?.type !== "text") continue;
    const s = textBoxSize(el.data, el.w);
    if (Math.abs(s.w - el.w) < 0.5 && Math.abs(s.h - el.h) < 0.5) continue;
    // texto centralizado/à direita cresce para os dois lados/para a esquerda
    const al = el.data.align ?? "left";
    const x = al === "center" ? el.x + (el.w - s.w) / 2 : al === "right" ? el.x + el.w - s.w : el.x;
    patches.push([id, { ...s, x }]);
  }
  if (!patches.length) return;
  st.mutate((d) => {
    for (const [id, p] of patches) if (d[id]) d[id] = { ...d[id], ...p };
  });
}
