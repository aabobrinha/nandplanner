import { CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { sanitizeHtml } from "../lib/richText";

/**
 * Campo editável (contenteditable) que ocupa o elemento durante a edição. Enter quebra a linha;
 * Ctrl+Enter ou Esc encerram. O valor é HTML limpo (ver lib/richText): negrito, itálico, sublinhado,
 * riscado e cor em trechos (Ctrl+B / Ctrl+I / Ctrl+U ou a barra flutuante).
 * O cursor é desenhado por cima, fora do zoom do quadro: o cursor nativo tem 1px no quadro e
 * sumia com o zoom afastado.
 */
export function EditableText({
  value,
  onChange,
  onDone,
  style,
  placeholder,
}: {
  value: string;
  onChange: (html: string) => void;
  onDone: () => void;
  style?: CSSProperties;
  placeholder?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [empty, setEmpty] = useState(!value);
  // conteúdo inicial só uma vez: depois o navegador é dono do DOM (senão o cursor pula)
  useLayoutEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.innerHTML = value;
    t.focus({ preventScroll: true }); // sem isso o navegador rola o quadro e cliques/zoom/barra ficam deslocados
    const r = document.createRange();
    r.selectNodeContents(t);
    r.collapse(false);
    const s = window.getSelection();
    s?.removeAllRanges();
    s?.addRange(r);
    try {
      document.execCommand("styleWithCSS", false, "false");
    } catch {
      /* navegador sem suporte */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const emit = () => {
    const t = ref.current;
    if (!t) return;
    setEmpty(!t.textContent);
    onChange(sanitizeHtml(t.innerHTML));
  };
  return (
    <>
      <div
        ref={ref}
        data-interactive
        className={`np-edit-text np-rich-edit${empty ? " is-empty" : ""}`}
        contentEditable
        suppressContentEditableWarning
        spellCheck={false}
        data-placeholder={placeholder}
        onInput={emit}
        onBlur={onDone}
        onPaste={(e) => {
          // cola só o texto (sem estilos de outros apps)
          e.preventDefault();
          document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
        }}
        onDrop={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
            e.preventDefault();
            onDone();
          } else if (e.key === "Enter") {
            // quebra de linha simples (<br>), não um bloco <div> novo
            e.preventDefault();
            document.execCommand("insertLineBreak");
          }
        }}
        onPointerDown={(e) => e.stopPropagation()}
        style={style}
      />
      <CaretOverlay target={ref} />
    </>
  );
}

/** Cursor piscando em coordenadas de tela, sempre com 2px, na posição do cursor do campo. */
function CaretOverlay({ target }: { target: React.RefObject<HTMLDivElement | null> }) {
  const [pos, setPos] = useState<{ x: number; y: number; h: number; color: string } | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let raf = 0;
    let last: { x: number; y: number; h: number; color: string } | null = null;
    const update = () => {
      raf = 0;
      const t = target.current;
      const sel = window.getSelection();
      if (!t || !sel || !sel.rangeCount || document.activeElement !== t || !sel.isCollapsed) { last = null; return setPos(null); }
      const range = sel.getRangeAt(0);
      if (!t.contains(range.startContainer)) { last = null; return setPos(null); }
      const cs = getComputedStyle(t);
      const r = caretRect(range, t, cs);
      const node = range.startContainer.nodeType === Node.ELEMENT_NODE ? (range.startContainer as Element) : range.startContainer.parentElement;
      const color = node ? getComputedStyle(node).color : cs.color;
      const next = { x: r.x, y: r.y, h: r.h, color };
      if (last && last.x === next.x && last.y === next.y && last.h === next.h && last.color === next.color) return;
      last = next;
      setPos(next);
      setTick((n) => n + 1);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    document.addEventListener("selectionchange", schedule);
    window.addEventListener("resize", schedule);
    const iv = window.setInterval(schedule, 250); // câmera/tamanho mudando sem evento de seleção
    schedule();
    return () => {
      document.removeEventListener("selectionchange", schedule);
      window.removeEventListener("resize", schedule);
      window.clearInterval(iv);
      cancelAnimationFrame(raf);
    };
  }, [target]);
  if (!pos) return null;
  return createPortal(
    <div
      key={tick /* reinicia a piscada a cada movimento */}
      className="np-caret"
      style={{ left: pos.x - 1, top: pos.y, height: Math.max(8, pos.h), background: pos.color }}
    />,
    document.body,
  );
}

/** Posição do cursor (tela). Linhas vazias não têm retângulo: usa o <br> vizinho ou o início do campo. */
function caretRect(range: Range, t: HTMLElement, cs: CSSStyleDeclaration): { x: number; y: number; h: number } {
  const lineH = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
  const scale = t.getBoundingClientRect().height / (t.offsetHeight || 1) || 1; // zoom do quadro
  const rects = range.getClientRects();
  const last = rects[rects.length - 1];
  if (last && last.height) return { x: last.left, y: last.top, h: last.height };
  const box = t.getBoundingClientRect();
  const pl = parseFloat(cs.paddingLeft) * scale;
  const pr = parseFloat(cs.paddingRight) * scale;
  const lineX = cs.textAlign === "center" ? (box.left + pl + box.right - pr) / 2 : cs.textAlign === "right" || cs.textAlign === "end" ? box.right - pr : box.left + pl;
  const c = range.startContainer;
  const o = range.startOffset;
  if (c.nodeType === Node.ELEMENT_NODE) {
    const kids = c.childNodes;
    const at = kids[o] as Element | undefined;
    if (at && at.nodeType === Node.ELEMENT_NODE) {
      const r = at.getBoundingClientRect();
      if (r.height) return { x: at.tagName === "BR" && (!kids[o - 1] || (kids[o - 1] as Element).tagName === "BR") ? lineX : r.left, y: r.top, h: r.height };
    }
    const prev = kids[o - 1] as Element | undefined;
    if (prev && prev.nodeType === Node.ELEMENT_NODE && prev.tagName === "BR") {
      const r = prev.getBoundingClientRect();
      if (r.height) return { x: lineX, y: r.top + lineH * scale, h: lineH * scale };
    }
  }
  return { x: lineX, y: box.top + parseFloat(cs.paddingTop) * scale, h: lineH * scale };
}
