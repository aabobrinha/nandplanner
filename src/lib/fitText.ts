// Calcula o maior tamanho de fonte em que o texto cabe na caixa (com quebra de linha).
import { DependencyList, RefObject, useLayoutEffect } from "react";
const ctx = document.createElement("canvas").getContext("2d")!;
const cache = new Map<string, number>();

/** Mesma fonte usada na interface (Nunito empacotada). */
export const UI_FONT = "'Nunito Variable', 'Segoe UI', sans-serif";

/** Limpa o cache (ex.: quando a fonte termina de carregar). */
export function clearFitCache() {
  cache.clear();
}

/** Quantas linhas o texto ocupa com esse tamanho (quebra por palavra, como o CSS). */
export function countLines(text: string, w: number, size: number, family = UI_FONT): number {
  ctx.font = `${size}px ${family}`;
  let count = 0;
  for (const line of (text || " ").split("\n")) {
    if (!line) {
      count++;
      continue;
    }
    let cur = "";
    for (const word of line.split(/\s+/)) {
      const test = cur ? cur + " " + word : word;
      if (cur && ctx.measureText(test).width > w) {
        count++;
        cur = word;
      } else cur = test;
      // palavra maior que a linha quebra no meio (word-break)
      while (ctx.measureText(cur).width > w && cur.length > 1) {
        let cut = cur.length - 1;
        while (cut > 1 && ctx.measureText(cur.slice(0, cut)).width > w) cut--;
        count++;
        cur = cur.slice(cut);
      }
    }
    count++;
  }
  return count;
}

function fits(text: string, w: number, h: number, size: number, family: string, lineHeight: number): boolean {
  ctx.font = `${size}px ${family}`;
  const lines = text.split("\n");
  let count = 0;
  for (const line of lines) {
    if (!line) {
      count++;
      continue;
    }
    const words = line.split(/\s+/);
    let cur = "";
    for (const word of words) {
      if (ctx.measureText(word).width > w) return false;
      const test = cur ? cur + " " + word : word;
      if (ctx.measureText(test).width > w) {
        count++;
        cur = word;
      } else cur = test;
    }
    count++;
  }
  return count * size * lineHeight <= h;
}

export function fitFontSize(
  text: string,
  w: number,
  h: number,
  { min = 8, max = 64, family = UI_FONT, lineHeight = 1.25 } = {},
): number {
  const t = text || " ";
  const key = `${t}|${Math.round(w)}|${Math.round(h)}|${min}|${max}`;
  const c = cache.get(key);
  if (c) return c;
  let lo = min,
    hi = max;
  while (hi - lo > 0.5) {
    const mid = (lo + hi) / 2;
    if (fits(t, w, h, mid, family, lineHeight)) lo = mid;
    else hi = mid;
  }
  const r = Math.floor(lo);
  if (cache.size > 2000) cache.clear();
  cache.set(key, r);
  return r;
}

/**
 * Diminui a fonte do primeiro filho de `ref` (o texto) até o conteúdo caber na caixa, sem cortar.
 * Para caixas de tamanho fixo (cartões do kanban, tags da árvore...). Medição real no DOM.
 */
export function useShrinkToFit(ref: RefObject<HTMLElement | null>, deps: DependencyList, min = 8) {
  useLayoutEffect(() => {
    const box = ref.current;
    const text = box?.firstElementChild as HTMLElement | null;
    if (!box || !text) return;
    const run = () => {
      text.style.fontSize = "";
      let size = parseFloat(getComputedStyle(text).fontSize);
      while ((box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1) && size > min) {
        size -= 1;
        text.style.fontSize = size + "px";
      }
    };
    run();
    document.fonts.ready.then(run); // a fonte (Nunito) pode chegar depois da 1ª medição
    const ro = new ResizeObserver(run);
    ro.observe(box);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
