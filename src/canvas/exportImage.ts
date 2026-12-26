// Exportar o quadro como imagem (PNG/JPEG).
// Como funciona: enquadra a área para todos os itens serem renderizados, clona o DOM do mundo
// (com as imagens originais, as fontes e o CSS embutidos) e rasteriza em blocos via SVG <foreignObject>,
// cada bloco desenhado 1:1 numa tela final. Assim o resultado é igual ao que aparece no app,
// com as imagens na resolução original até o limite de pixels.
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { readAsset, extOf } from "../lib/db";
import { elementBounds, unionRects, type Rect } from "./geometry";
import { fitRect, viewport } from "./ops";

export type ExportArea = "board" | "selection" | "view";
export type ExportFormat = "png" | "jpeg";
export interface ExportOptions {
  area: ExportArea;
  /** pixels de saída por unidade do quadro (antes do limite) */
  scale: number;
  format: ExportFormat;
  quality: number; // jpeg
  transparent: boolean; // png
  theme: "light" | "dark";
}

/** limites seguros de uma tela (canvas) no WebView2 */
export const MAX_SIDE = 16384;
export const MAX_PIXELS = 120_000_000;
const TILE = 2048;
const PAD = 40;

// ---------------- área e tamanho ----------------

export function exportBounds(area: ExportArea): Rect | null {
  const { elements, selection, camera } = useBoard.getState();
  if (area === "view") {
    return { x: -camera.x / camera.zoom, y: -camera.y / camera.zoom, w: viewport.w / camera.zoom, h: viewport.h / camera.zoom };
  }
  const ids = area === "selection" ? selection : Object.keys(elements);
  const r = unionRects(ids.map((id) => elements[id]).filter(Boolean).map((el) => elementBounds(el, elements)));
  return r ? { x: r.x - PAD, y: r.y - PAD, w: r.w + PAD * 2, h: r.h + PAD * 2 } : null;
}

/** Tamanho final em pixels; `limited` quando a escala pedida não cabe nos limites. */
export function exportSize(r: Rect, scale: number) {
  let s = scale;
  s = Math.min(s, MAX_SIDE / r.w, MAX_SIDE / r.h, Math.sqrt(MAX_PIXELS / (r.w * r.h)));
  const w = Math.max(1, Math.round(r.w * s));
  const h = Math.max(1, Math.round(r.h * s));
  return { w, h, scale: s, limited: s < scale - 1e-6 };
}

/** Quantas vezes as imagens do quadro são maiores (em pixels) do que aparecem: a escala que mantém a resolução original. */
export function nativeImageScale(area: ExportArea): number {
  const { elements, selection } = useBoard.getState();
  const ids = new Set(area === "selection" ? selection : Object.keys(elements));
  let best = 1;
  document.querySelectorAll<HTMLImageElement>(".np-world [data-el-id] img").forEach((img) => {
    const host = img.closest<HTMLElement>("[data-el-id]");
    const el = host && elements[host.dataset.elId!];
    if (!el || !ids.has(el.id) || el.type !== "image" || !img.naturalWidth) return;
    best = Math.max(best, img.naturalWidth / Math.max(1, el.w));
  });
  return best;
}

// ---------------- recursos embutidos ----------------

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", svg: "image/svg+xml" };
const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";

const blobToDataUrl = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });

/** Arquivo do app (protocolo de assets) → nome do arquivo. */
function assetName(src: string): string | null {
  if (!/^(https?:\/\/asset\.localhost|asset:)/.test(src)) return null;
  const path = decodeURIComponent(src.split("?")[0]);
  return path.split(/[\\/]/).pop() || null;
}

async function toDataUrl(src: string, cache: Map<string, Promise<string>>): Promise<string> {
  if (!src || src.startsWith("data:")) return src || BLANK;
  let p = cache.get(src);
  if (!p) {
    p = (async () => {
      const name = assetName(src);
      if (name) {
        const buf = await readAsset(name);
        return blobToDataUrl(new Blob([buf], { type: MIME[extOf(name)] ?? "application/octet-stream" }));
      }
      const res = await fetch(src);
      return blobToDataUrl(await res.blob());
    })().catch(() => BLANK);
    cache.set(src, p);
  }
  return p;
}

let fontCss: Promise<string> | null = null;
/** Todo o CSS do app, com as fontes (@font-face) embutidas como data URL. */
function appCss(): Promise<string> {
  fontCss ??= (async () => {
    const parts: string[] = [];
    for (const sheet of [...document.styleSheets]) {
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      for (const rule of [...rules]) {
        let text = rule.cssText;
        if (rule instanceof CSSFontFaceRule) {
          const urls = [...text.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map((m) => m[1]);
          for (const u of urls) {
            if (u.startsWith("data:")) continue;
            try {
              const abs = new URL(u, sheet.href ?? location.href).href;
              const data = await blobToDataUrl(await (await fetch(abs)).blob());
              text = text.split(u).join(data);
            } catch {
              /* fonte não embutida: cai na fonte do sistema */
            }
          }
        }
        parts.push(text);
      }
    }
    return parts.join("\n").split("]]>").join("]] >");
  })();
  return fontCss;
}

/** Variáveis do tema claro (regra :root), aplicadas no contêiner da imagem. */
function rootVars(): string {
  for (const sheet of [...document.styleSheets]) {
    try {
      for (const rule of [...sheet.cssRules]) {
        if (rule instanceof CSSStyleRule && rule.selectorText === ":root") return rule.style.cssText;
      }
    } catch {
      /* folha de outra origem */
    }
  }
  return "";
}

const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** Copia o nó do mundo trocando o que não sobrevive à serialização (valores de campos, canvas, imagens, iframes). */
async function cloneForExport(src: Element, cache: Map<string, Promise<string>>): Promise<Element> {
  const clone = src.cloneNode(true) as Element;
  const a = [src, ...src.querySelectorAll("*")];
  const b = [clone, ...clone.querySelectorAll("*")];
  const jobs: Promise<void>[] = [];
  a.forEach((orig, i) => {
    const c = b[i];
    if (orig instanceof HTMLTextAreaElement) c.textContent = orig.value;
    else if (orig instanceof HTMLInputElement) {
      if (orig.type === "checkbox" || orig.type === "radio") {
        if (orig.checked) c.setAttribute("checked", "");
        else c.removeAttribute("checked");
      } else c.setAttribute("value", orig.value);
    } else if (orig instanceof HTMLSelectElement) {
      c.querySelectorAll("option").forEach((o, j) => (j === orig.selectedIndex ? o.setAttribute("selected", "") : o.removeAttribute("selected")));
    } else if (orig instanceof HTMLCanvasElement) {
      const img = document.createElement("img");
      img.setAttribute("class", orig.getAttribute("class") ?? "");
      img.setAttribute("style", orig.getAttribute("style") ?? "");
      try {
        img.setAttribute("src", orig.toDataURL("image/png"));
      } catch {
        img.setAttribute("src", BLANK);
      }
      c.replaceWith(img);
    } else if (orig instanceof HTMLIFrameElement) {
      const box = document.createElement("div");
      box.setAttribute("style", (orig.getAttribute("style") ?? "") + ";width:100%;height:100%;background:#111");
      c.replaceWith(box);
    } else if (orig instanceof HTMLImageElement) {
      c.removeAttribute("loading");
      c.removeAttribute("srcset");
      jobs.push(toDataUrl(orig.currentSrc || orig.src, cache).then((d) => c.setAttribute("src", d)));
    } else if (orig instanceof SVGImageElement) {
      const href = orig.href.baseVal;
      jobs.push(toDataUrl(href, cache).then((d) => c.setAttribute("href", d)));
    }
  });
  await Promise.all(jobs);
  return clone;
}

// ---------------- render ----------------

const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

/** Renderiza a área do quadro e devolve o arquivo. `onProgress(feito, total)`. */
export async function renderBoardImage(opts: ExportOptions, onProgress?: (done: number, total: number, stage: string) => void) {
  const st = useBoard.getState();
  const region = exportBounds(opts.area);
  if (!region) throw new Error("Não há nada para exportar.");
  const size = exportSize(region, opts.scale);
  const world = document.querySelector(".np-world");
  if (!world) throw new Error("Quadro não está aberto.");

  // 1) todos os itens da área renderizados (sem culling), sem seleção nem edição
  const before = { camera: st.camera, selection: st.selection };
  if (st.editingId) st.setEditing(null);
  st.select([]);
  fitRect(region, 0, 4);
  onProgress?.(0, 1, "Preparando");
  await wait(120);
  await Promise.all([...world.querySelectorAll("img")].map((img) => img.decode().catch(() => undefined)));
  await wait(30);

  // 2) clona cada filho do mundo (elementos com seus limites; setas e camadas sempre)
  const cache = new Map<string, Promise<string>>();
  const els = useBoard.getState().elements;
  const ser = new XMLSerializer();
  type Part = { rect: Rect | null; html: string };
  const parts: Part[] = [];
  try {
    for (const child of [...world.children]) {
      const id = (child as HTMLElement).dataset?.elId;
      const el = id ? els[id] : undefined;
      if (id && !el) continue;
      const rect = el ? elementBounds(el, els) : null;
      if (rect && !rectsTouch(rect, region, 200)) continue;
      parts.push({ rect, html: ser.serializeToString(await cloneForExport(child, cache)) });
    }
  } finally {
    useBoard.getState().setCamera(before.camera);
    useBoard.getState().select(before.selection);
  }

  // 3) rasteriza em blocos
  const css = await appCss();
  const vars = escAttr(rootVars());
  const bodyStyle = getComputedStyle(document.body);
  const bg = opts.transparent && opts.format === "png" ? "transparent" : themeBg(opts.theme);
  const canvas = document.createElement("canvas");
  canvas.width = size.w;
  canvas.height = size.h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Imagem grande demais para este computador.");
  if (bg !== "transparent") {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size.w, size.h);
  }
  const s = size.scale;
  const cols = Math.ceil(size.w / TILE);
  const rows = Math.ceil(size.h / TILE);
  const total = cols * rows;
  let done = 0;
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const px = tx * TILE;
      const py = ty * TILE;
      const pw = Math.min(TILE, size.w - px);
      const ph = Math.min(TILE, size.h - py);
      const wr: Rect = { x: region.x + px / s, y: region.y + py / s, w: pw / s, h: ph / s };
      const inner = parts.filter((p) => !p.rect || rectsTouch(p.rect, wr, 200)).map((p) => p.html).join("");
      const svg =
        `<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}" viewBox="0 0 ${wr.w} ${wr.h}">` +
        `<foreignObject x="0" y="0" width="${wr.w}" height="${wr.h}">` +
        `<div xmlns="http://www.w3.org/1999/xhtml" style="${vars};position:absolute;inset:0;overflow:hidden;font-family:${escAttr(bodyStyle.fontFamily)};color:var(--text)">` +
        `<style><![CDATA[${css}]]></style>` +
        `<div data-theme="${opts.theme}" class="np-canvas np-exporting" style="position:absolute;left:0;top:0;width:${wr.w}px;height:${wr.h}px;overflow:hidden;background:none;cursor:default">` +
        `<div class="np-world" style="transform:translate(${-wr.x}px,${-wr.y}px)">${inner}</div></div></div></foreignObject></svg>`;
      await drawSvg(ctx, svg, px, py, pw, ph);
      done++;
      onProgress?.(done, total, "Desenhando");
    }
  }

  // 4) arquivo
  onProgress?.(total, total, "Gerando arquivo");
  const type = opts.format === "png" ? "image/png" : "image/jpeg";
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, type, opts.quality));
  if (!blob) throw new Error("Não foi possível gerar a imagem (grande demais?). Tente uma qualidade menor.");
  return { blob, width: size.w, height: size.h, canvas };
}

function rectsTouch(a: Rect, b: Rect, m: number) {
  return a.x - m < b.x + b.w && a.x + a.w + m > b.x && a.y - m < b.y + b.h && a.y + a.h + m > b.y;
}

function themeBg(theme: "light" | "dark") {
  const probe = document.createElement("div");
  probe.dataset.theme = theme;
  probe.style.cssText = "position:absolute;width:0;height:0;background:var(--canvas-bg)";
  // o tema claro vem de :root; dentro de um nó data-theme="light" as variáveis do :root continuam valendo
  document.body.appendChild(probe);
  const c = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return c || (theme === "dark" ? "#1a1d1b" : "#f4f5f1");
}

async function drawSvg(ctx: CanvasRenderingContext2D, svg: string, x: number, y: number, w: number, h: number) {
  // data URL (não blob:): um SVG com foreignObject vindo de blob "contamina" a tela e impede gerar o arquivo
  const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  {
    const img = new Image();
    img.decoding = "sync";
    img.src = url;
    await img.decode().catch(
      () =>
        new Promise<void>((res, rej) => {
          img.onload = () => res();
          img.onerror = () => rej(new Error("Falha ao desenhar uma parte do quadro."));
        }),
    );
    ctx.drawImage(img, x, y, w, h);
  }
}

/** Nome de arquivo seguro a partir do nome do quadro. */
export function exportFileName(format: ExportFormat): string {
  const id = useBoard.getState().boardId;
  const name = (id && useData.getState().boards[id]?.name) || "quadro";
  return `${name.replace(/[\\/:*?"<>|]+/g, "-").trim() || "quadro"}.${format === "png" ? "png" : "jpg"}`;
}
