// "Área do Claude": um frame marcado recebe o que o Claude (ou outra IA) escreve num arquivo da pasta
// sincronizada (`para-o-quadro/<frame>.md`). Cada seção "## Título" vira um cartão de texto dentro do frame.
// O arquivo é a fonte desses cartões: o app só lê; nunca reescreve o arquivo depois de criar o modelo.
import { richPatch } from "./richText";
import type { CanvasElement, ElementOf, ID } from "../types";

export const INBOX_DIR = "para-o-quadro";

/** Frame marcado: opção "Área do Claude" ou "@claude" no título. */
export const isAiFrame = (e: CanvasElement): e is ElementOf<"frame"> => e.type === "frame" && (!!e.data.ai || /@claude\b/i.test(e.data.title));

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/@claude\b/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "frame";

/** Sufixo estável do arquivo (o título pode mudar). */
const idTag = (frameId: ID) => frameId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toLowerCase();
export const inboxFileName = (f: ElementOf<"frame">) => `${slug(f.data.title)}--${idTag(f.id)}.md`;
export const inboxFileFor = (f: ElementOf<"frame">, names: string[]) => names.find((n) => n.endsWith(`--${idTag(f.id)}.md`));

export function inboxTemplate(boardName: string, f: ElementOf<"frame">): string {
  const title = f.data.title.replace(/@claude\b/gi, "").trim() || "Frame";
  return `<!--
Área do Claude no quadro "${boardName}", frame "${title}".
Escreva neste arquivo: o nandplanner mostra o conteúdo dentro do frame alguns segundos depois de salvar.

- Cada seção que começa com "## Título" vira um cartão no frame, na ordem do arquivo.
- Para mudar um cartão, edite a seção; para tirá-lo do quadro, apague a seção.
- Use Markdown simples: **negrito**, *itálico*, ~~riscado~~, listas com "- ", subtítulos "###".
- Este comentário e o texto antes da primeira seção não aparecem no quadro.
- Sugestão: um cartão por mecânica/sistema, com o que foi feito, onde está no código e o que falta.
-->

`;
}

export interface InboxSection {
  key: string;
  title: string;
  body: string;
}

/** Seções "## Título" do arquivo (comentários HTML ignorados; títulos repetidos ganham sufixo). */
export function parseInbox(md: string): InboxSection[] {
  const clean = md.replace(/\r/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const out: InboxSection[] = [];
  const seen = new Map<string, number>();
  let cur: InboxSection | null = null;
  let fence = false;
  for (const line of clean.split("\n")) {
    if (/^\s*```/.test(line)) fence = !fence;
    const m = !fence && /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) {
      const base = slug(m[1]);
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      cur = { key: n > 1 ? `${base}-${n}` : base, title: m[1].trim(), body: "" };
      out.push(cur);
    } else if (cur) cur.body += line + "\n";
  }
  for (const s of out) s.body = s.body.replace(/^\n+|\s+$/g, "");
  return out;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Markdown simples → HTML do subconjunto dos textos do quadro. */
function inline(s: string): string {
  return esc(s)
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*(.+?)\*\*|__(.+?)__/g, (_, a, b) => `<b>${a ?? b}</b>`)
    .replace(/~~(.+?)~~/g, "<s>$1</s>")
    .replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, "$1<i>$2</i>")
    .replace(/(^|[^_\w])_(?!\s)(.+?)_(?!\w)/g, "$1<i>$2</i>")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)");
}

export function sectionHtml(s: InboxSection): string {
  const lines = [`<b>${inline(s.title)}</b>`];
  for (const raw of s.body.split("\n")) {
    if (/^\s*```/.test(raw)) continue;
    const h = /^#{3,6}\s+(.+)$/.exec(raw);
    const li = /^(\s*)[-*+]\s+(.*)$/.exec(raw);
    const task = li && /^\[( |x)\]\s+(.*)$/i.exec(li[2]);
    if (h) lines.push(`<b>${inline(h[1])}</b>`);
    else if (task) lines.push(`${"&nbsp;&nbsp;".repeat(Math.min(3, Math.floor(li![1].length / 2)))}${task[1].trim() ? "☑" : "☐"} ${inline(task[2])}`);
    else if (li) lines.push(`${"&nbsp;&nbsp;".repeat(Math.min(3, Math.floor(li[1].length / 2)))}• ${inline(li[2])}`);
    else lines.push(inline(raw));
  }
  return lines.join("<br>");
}

// ---------- reconciliação com o quadro ----------

export const AI_CARD = { width: 380, gap: 28, pad: 28, fontSize: 16, color: "#1f1f1f" };

export interface InboxPlan {
  add: CanvasElement[];
  update: CanvasElement[];
  remove: ID[];
  frame: ElementOf<"frame"> | null; // frame com altura nova (cresce para caber)
}

/**
 * O que mudar no quadro para o frame mostrar exatamente as seções do arquivo.
 * `measure(data, w)` devolve a altura do texto (textBox.textHeight no app).
 */
export function planInbox(
  frame: ElementOf<"frame">,
  sections: InboxSection[],
  elements: CanvasElement[],
  measure: (d: ElementOf<"text">["data"], w: number) => number,
  newId: () => ID,
): InboxPlan {
  const existing = new Map<string, ElementOf<"text">>();
  const stray: ID[] = [];
  for (const e of elements) {
    if (e.type !== "text" || e.data.aiFrame !== frame.id) continue;
    if (e.data.aiKey && !existing.has(e.data.aiKey)) existing.set(e.data.aiKey, e);
    else stray.push(e.id);
  }
  const { width, gap, pad, fontSize, color } = AI_CARD;
  const cols = Math.max(1, Math.floor((frame.w - pad + gap) / (width + gap)));
  const colW = Math.max(160, Math.min(width, (frame.w - pad * 2 - gap * (cols - 1)) / cols));
  const heights = new Array(cols).fill(pad);
  const zTop = Math.max(frame.z, ...elements.map((e) => e.z)) + 1;
  const plan: InboxPlan = { add: [], update: [], remove: [...stray], frame: null };
  let z = zTop;
  for (const s of sections) {
    const rich = richPatch(sectionHtml(s));
    const data: ElementOf<"text">["data"] = { text: rich.text, html: rich.html, color, fontSize, align: "left", autoWidth: false, aiFrame: frame.id, aiKey: s.key };
    const h = measure(data, colW);
    const c = heights.indexOf(Math.min(...heights));
    const x = Math.round(frame.x + pad + c * (colW + gap));
    const y = Math.round(frame.y + heights[c]);
    heights[c] += h + gap;
    const old = existing.get(s.key);
    if (old) {
      existing.delete(s.key);
      const same = old.x === x && old.y === y && old.w === colW && old.h === h && old.data.text === data.text && (old.data.html ?? null) === (data.html ?? null);
      if (!same) plan.update.push({ ...old, x, y, w: colW, h, data: { ...old.data, ...data } });
    } else {
      plan.add.push({ id: newId(), boardId: frame.boardId, type: "text", x, y, w: colW, h, z: z++, locked: false, groupId: null, data });
    }
  }
  for (const e of existing.values()) plan.remove.push(e.id);
  const bottom = Math.max(...heights) - gap + pad;
  if (sections.length && bottom > frame.h) plan.frame = { ...frame, h: Math.ceil(bottom) };
  return plan;
}

export const planEmpty = (p: InboxPlan) => !p.add.length && !p.update.length && !p.remove.length && !p.frame;
