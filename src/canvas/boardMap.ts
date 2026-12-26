// Mapa visual do quadro (map.png da pasta sincronizada): desenho esquemático feito direto num canvas 2D,
// sem mexer na câmera nem no DOM. Mostra posição, cor, texto, imagens (miniaturas), desenhos à mão, setas
// e o código de cada item (P3, I12…) para cruzar com o BOARD.md.
import { readAsset, extOf } from "../lib/db";
import { arrowGeometry, elementBounds, type Rect } from "./geometry";
import type { CanvasElement, ElementOf, ID, Task } from "../types";

const MAX_SIDE = 3600;
const PAD = 80;
const bitmapCache = new Map<string, Promise<ImageBitmap | null>>();
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", svg: "image/svg+xml" };

function bitmap(file: string, w: number, h: number): Promise<ImageBitmap | null> {
  const key = `${file}@${Math.round(w)}x${Math.round(h)}`;
  let p = bitmapCache.get(key);
  if (!p) {
    p = readAsset(file)
      .then((buf) => createImageBitmap(new Blob([buf], { type: MIME[extOf(file)] ?? "image/png" }), { resizeWidth: Math.max(1, Math.round(w)), resizeHeight: Math.max(1, Math.round(h)), resizeQuality: "medium" }))
      .catch(() => null);
    bitmapCache.set(key, p);
  }
  return p;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      const next = line + word;
      if (ctx.measureText(next).width > maxW && line.trim()) {
        out.push(line.trimEnd());
        line = word.trimStart();
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

function drawText(ctx: CanvasRenderingContext2D, text: string, r: Rect, size: number, color: string, align: CanvasTextAlign, vcenter: boolean, weight = 400) {
  if (!text.trim() || size < 3) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px "Nunito Variable", "Segoe UI", sans-serif`;
  ctx.textBaseline = "top";
  ctx.textAlign = align;
  const lines = wrap(ctx, text, Math.max(10, r.w));
  const lh = size * 1.22;
  const total = lines.length * lh;
  let y = vcenter ? r.y + Math.max(0, (r.h - total) / 2) : r.y;
  const x = align === "center" ? r.x + r.w / 2 : align === "right" ? r.x + r.w : r.x;
  for (const l of lines) {
    if (y > r.y + r.h) break;
    ctx.fillText(l, x, y);
    y += lh;
  }
  ctx.restore();
}

/** Desenha o mapa e devolve o PNG. `refs`: códigos do BOARD.md por id. */
export async function renderBoardMap(elements: CanvasElement[], refs: Record<ID, string>, tasks: Record<ID, Task>): Promise<Blob | null> {
  if (!elements.length) return null;
  const els: Record<ID, CanvasElement> = Object.fromEntries(elements.map((e) => [e.id, e]));
  const rects = new Map<ID, Rect>(elements.map((e) => [e.id, elementBounds(e, els)]));
  const arrows = elements.filter((e): e is ElementOf<"arrow"> => e.type === "arrow");
  const geo = new Map(arrows.map((a) => [a.id, arrowGeometry(a, els)]));
  const all: Rect[] = [...elements.filter((e) => e.type !== "arrow").map((e) => rects.get(e.id)!)];
  for (const g of geo.values()) for (const p of g.points) all.push({ x: p.x, y: p.y, w: 0, h: 0 });
  const x0 = Math.min(...all.map((r) => r.x)) - PAD;
  const y0 = Math.min(...all.map((r) => r.y)) - PAD;
  const x1 = Math.max(...all.map((r) => r.x + r.w)) + PAD;
  const y1 = Math.max(...all.map((r) => r.y + r.h)) + PAD;
  const s = Math.min(1, MAX_SIDE / Math.max(x1 - x0, y1 - y0));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round((x1 - x0) * s));
  canvas.height = Math.max(1, Math.round((y1 - y0) * s));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f4f5f1";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // tudo em coordenadas do quadro
  ctx.setTransform(s, 0, 0, s, -x0 * s, -y0 * s);
  const px = 1 / s; // 1 pixel do mapa, em unidades do quadro

  const ordered = [...elements].sort((a, b) => (a.type === "frame" ? a.z - 1e9 : a.z) - (b.type === "frame" ? b.z - 1e9 : b.z));
  const bitmaps = new Map<ID, ImageBitmap | null>();
  await Promise.all(
    elements
      .filter((e): e is ElementOf<"image"> => e.type === "image")
      .map(async (e) => {
        const r = rects.get(e.id)!;
        bitmaps.set(e.id, await bitmap(e.data.file, Math.min(r.w * s * 2, 1200), Math.min(r.h * s * 2, 1200)));
      }),
  );

  for (const e of ordered) {
    if (e.type === "arrow") continue;
    const r = rects.get(e.id)!;
    switch (e.type) {
      case "frame":
        ctx.fillStyle = e.data.color === "transparent" ? "rgba(0,0,0,0)" : e.data.color || "#ffffff";
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = "#9aa39d";
        ctx.lineWidth = 2 * px;
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        drawText(ctx, e.data.title, { x: r.x, y: r.y - 30 * px, w: r.w, h: 28 * px }, 18 * px, "#252927", "left", false, 800);
        break;
      case "sticky":
        ctx.fillStyle = e.data.color;
        ctx.fillRect(r.x, r.y, r.w, r.h);
        drawText(ctx, e.data.text, { x: r.x + 8, y: r.y + 8, w: r.w - 16, h: r.h - 16 }, e.data.fontSize ?? Math.max(12, Math.min(28, r.h / 6)), e.data.textColor ?? "#1f1f1f", "center", true);
        break;
      case "text":
        drawText(ctx, e.data.text, r, e.data.fontSize, /^#(1f1f1f|2b2b2b|252927|000|000000)$/i.test(e.data.color) ? "#252927" : e.data.color, e.data.align ?? "left", false, e.data.bold ? 800 : 400);
        break;
      case "shape": {
        ctx.fillStyle = e.data.fill;
        ctx.strokeStyle = e.data.stroke;
        ctx.lineWidth = Math.max(px, e.data.strokeWidth);
        ctx.beginPath();
        if (e.data.shape === "ellipse") ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
        else ctx.roundRect(r.x, r.y, r.w, r.h, e.data.shape === "round" ? Math.min(24, r.w / 4, r.h / 4) : 0);
        if (e.data.fill !== "transparent") ctx.fill();
        ctx.stroke();
        drawText(ctx, e.data.text, { x: r.x + 10, y: r.y + 10, w: r.w - 20, h: r.h - 20 }, e.data.fontSize ?? 18, e.data.textColor, "center", true);
        break;
      }
      case "image": {
        const bm = bitmaps.get(e.id);
        if (bm) ctx.drawImage(bm, r.x, r.y, r.w, r.h);
        else {
          ctx.fillStyle = "#d5dad5";
          ctx.fillRect(r.x, r.y, r.w, r.h);
        }
        break;
      }
      case "ink": {
        const pts = e.data.points;
        if (pts.length < 2) break;
        ctx.strokeStyle = /^#(1f1f1f|000|000000)$/i.test(e.data.color) ? "#252927" : e.data.color;
        ctx.lineWidth = Math.max(px * 1.5, e.data.size);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(e.x + pts[0][0], e.y + pts[0][1]);
        for (const p of pts.slice(1)) ctx.lineTo(e.x + p[0], e.y + p[1]);
        ctx.stroke();
        break;
      }
      case "taskCard": {
        const t = tasks[e.data.taskId];
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = "#28664f";
        ctx.lineWidth = 2 * px;
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        drawText(ctx, t ? `☐ ${t.title}` : "(tarefa apagada)", { x: r.x + 10, y: r.y + 10, w: r.w - 20, h: r.h - 20 }, 18, "#252927", "left", false, 700);
        break;
      }
      case "table": {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = "#9aa39d";
        ctx.lineWidth = px;
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        const rows = e.data.rows;
        const rh = Math.min(36, r.h / Math.max(1, rows.length));
        rows.forEach((row, i) => drawText(ctx, row.join("  |  "), { x: r.x + 8, y: r.y + i * rh + 6, w: r.w - 16, h: rh }, 13, "#252927", "left", false, i === 0 ? 800 : 400));
        break;
      }
      default: {
        // widgets: caixa com o nome
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = "#9aa39d";
        ctx.lineWidth = 2 * px;
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        const title = "title" in e.data && e.data.title ? String(e.data.title) : e.type;
        drawText(ctx, title, { x: r.x + 14, y: r.y + 14, w: r.w - 28, h: r.h - 28 }, Math.max(20, 16 * px), "#555555", "left", false, 800);
      }
    }
  }

  // setas por cima
  for (const a of arrows) {
    const g = geo.get(a.id)!;
    ctx.strokeStyle = /^#(1f1f1f|2b2b2b|333|000|000000)$/i.test(a.data.color) ? "#252927" : a.data.color;
    ctx.lineWidth = Math.max(px * 1.5, a.data.width);
    ctx.setLineDash(a.data.dash === "dashed" ? [8 * px, 6 * px] : a.data.dash === "dotted" ? [2 * px, 5 * px] : []);
    ctx.stroke(new Path2D(g.d));
    ctx.setLineDash([]);
    const head = (p: { x: number; y: number }, ang: number) => {
      const L = Math.max(12, a.data.width * 4, 10 * px);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - Math.cos(ang - 0.45) * L, p.y - Math.sin(ang - 0.45) * L);
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - Math.cos(ang + 0.45) * L, p.y - Math.sin(ang + 0.45) * L);
      ctx.stroke();
    };
    if (a.data.endHead !== "none") head(g.end, g.endAngle);
    if (a.data.startHead !== "none") head(g.start, g.startAngle);
    if (a.data.label) {
      const size = Math.max(a.data.labelSize ?? 15, 11 * px);
      ctx.font = `700 ${size}px "Nunito Variable", sans-serif`;
      const w = ctx.measureText(a.data.label).width + size;
      ctx.fillStyle = "#f4f5f1";
      ctx.fillRect(g.mid.x - w / 2, g.mid.y - size * 0.75, w, size * 1.5);
      ctx.fillStyle = "#252927";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(a.data.label, g.mid.x, g.mid.y);
    }
  }

  // códigos dos itens (tamanho fixo no mapa)
  const fs = 12 * px;
  ctx.font = `800 ${fs}px "Segoe UI", sans-serif`;
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  for (const e of elements) {
    const ref = refs[e.id];
    if (!ref) continue;
    const r = rects.get(e.id)!;
    const w = ctx.measureText(ref).width + 6 * px;
    // em cima do canto superior esquerdo, sem cobrir o conteúdo
    const by = r.y - fs - 5 * px;
    ctx.fillStyle = "rgba(37,41,39,0.88)";
    ctx.fillRect(r.x, by, w, fs + 4 * px);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(ref, r.x + 3 * px, by + 2 * px);
  }

  return new Promise((res) => canvas.toBlob(res, "image/png"));
}
