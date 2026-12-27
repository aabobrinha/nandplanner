// Exportação de um quadro para uma pasta legível por IA (ex.: o Claude num projeto de jogo).
// Gera: README.md (como ler), BOARD.md (conteúdo em ordem de leitura, agrupado por proximidade/frames,
// com setas como relações), TASKS.md (tarefas dos kanbans/cartões), board.json (dados exatos) e a lista
// de imagens para assets/. O mapa visual (map.png) é desenhado à parte (canvas/boardMap.ts).
import { arrowGeometry, elementBounds, type Rect } from "../canvas/geometry";
import { filterTasks } from "./filters";
import { sanitizeHtml } from "./richText";
import { INBOX_DIR, inboxFileName, isAiFrame } from "./aiInbox";
import { EMPTY_FILTERS } from "../types";
import type { Board, CanvasElement, ElementOf, ID, ImageTag, Tag, Task, TaskStatus } from "../types";

export interface BoardExportInput {
  board: Board;
  elements: CanvasElement[];
  tasks: Record<ID, Task>;
  tags: Record<ID, Tag>;
  boards: Record<ID, Board>;
  imageTags: ImageTag[];
  exportedAt: string; // "YYYY-MM-DD HH:MM"
}
export interface BoardExportOutput {
  files: Record<string, string>;
  assets: string[];
  refs: Record<ID, string>;
}

// ---------------- utilidades ----------------

const PREFIX: Partial<Record<CanvasElement["type"], string>> = {
  sticky: "P",
  text: "T",
  shape: "F",
  image: "I",
  ink: "D",
  frame: "Q",
  table: "TB",
  taskCard: "C",
  kanban: "K",
  portal: "L",
  embed: "E",
};
const TYPE_NAME: Record<CanvasElement["type"], string> = {
  sticky: "post-it",
  text: "texto",
  shape: "forma",
  image: "imagem",
  ink: "desenho à mão",
  arrow: "seta",
  frame: "frame",
  table: "tabela",
  taskCard: "cartão de tarefa",
  portal: "atalho de quadro",
  kanban: "kanban",
  weekly: "planner semanal",
  calendar: "calendário",
  taskTree: "árvore de tarefas",
  embed: "mídia",
  budget: "controle de gastos",
  weekGoals: "metas da semana",
  assetList: "assets do jogo",
};
const STICKY_COLOR_NAMES: Record<string, string> = {
  "#ffe670": "amarelo",
  "#ff9f9f": "vermelho",
  "#79e08f": "verde",
  "#c2b5ff": "roxo",
  "#8fd3ff": "azul",
  "#ffc078": "laranja",
  "#ddebe2": "verde-claro",
  "#f5f5f5": "branco",
};
/** Nome aproximado de uma cor (#rrggbb) em português. */
export function colorName(hex: string): string {
  const known = STICKY_COLOR_NAMES[hex.toLowerCase()];
  if (known) return known;
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d < 0.08) return l > 0.85 ? "branco" : l < 0.2 ? "preto" : "cinza";
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const base = h < 15 || h >= 340 ? "vermelho" : h < 40 ? "laranja" : h < 65 ? "amarelo" : h < 165 ? "verde" : h < 200 ? "ciano" : h < 255 ? "azul" : h < 290 ? "roxo" : "rosa";
  return base + (l < 0.4 ? " escuro" : l > 0.78 ? " claro" : "");
}
const STATUS_LABEL: Record<TaskStatus, string> = { hoje: "Hoje", backlog: "Backlog", fazendo: "Fazendo", feito: "Feito" };
const SHAPE_NAME = { rect: "retângulo", round: "retângulo arredondado", ellipse: "elipse" } as const;

const r0 = (n: number) => Math.round(n);
const oneLine = (s: string, max = 70) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
};
/** Texto com várias linhas dentro de um item de lista: continua indentado. */
const indent = (s: string, pad = "  ") => s.replace(/\r/g, "").trim().split("\n").join("\n" + pad);
const center = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const contains = (outer: Rect, p: { x: number; y: number }) => p.x >= outer.x && p.x <= outer.x + outer.w && p.y >= outer.y && p.y <= outer.y + outer.h;
const touch = (a: Rect, b: Rect, m: number) => a.x - m < b.x + b.w && a.x + a.w + m > b.x && a.y - m < b.y + b.h && a.y + a.h + m > b.y;
const area = (r: Rect) => Math.max(1, r.w) * Math.max(1, r.h);
function overlap(a: Rect, b: Rect) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** HTML da formatação em trechos → Markdown (negrito, itálico, riscado; sublinhado e cor viram texto). */
export function richToMarkdown(d: { text: string; html?: string | null }): string {
  if (!d.html) return d.text;
  const t = document.createElement("template");
  t.innerHTML = sanitizeHtml(d.html);
  let out = "";
  const walk = (n: Node) =>
    n.childNodes.forEach((c) => {
      if (c.nodeType === Node.TEXT_NODE) out += c.textContent ?? "";
      else if (c.nodeType === Node.ELEMENT_NODE) {
        const el = c as HTMLElement;
        const mark = el.tagName === "B" ? "**" : el.tagName === "I" ? "*" : el.tagName === "S" ? "~~" : "";
        if (el.tagName === "BR") out += "\n";
        else {
          out += mark;
          walk(el);
          out += mark;
        }
      }
    });
  walk(t.content);
  return out.replace(/\n$/, "");
}

/** Ordem de leitura: linhas de cima para baixo (itens com topo próximo na mesma linha), esquerda → direita. */
function readingOrder<T>(items: T[], rect: (t: T) => Rect, band = 50): T[] {
  const sorted = [...items].sort((a, b) => rect(a).y - rect(b).y);
  const rows: T[][] = [];
  for (const it of sorted) {
    const row = rows[rows.length - 1];
    if (row && rect(it).y - rect(row[0]).y <= band) row.push(it);
    else rows.push([it]);
  }
  return rows.flatMap((row) => row.sort((a, b) => rect(a).x - rect(b).x));
}

// ---------------- principal ----------------

export function buildBoardExport(input: BoardExportInput): BoardExportOutput {
  const { board, elements, tasks, tags, boards, imageTags, exportedAt } = input;
  const els: Record<ID, CanvasElement> = Object.fromEntries(elements.map((e) => [e.id, e]));
  const bounds = (e: CanvasElement) => elementBounds(e, els);
  const tagName = (id: ID) => tags[id]?.name ?? "?";
  const imgTagName = (id: ID) => imageTags.find((t) => t.id === id)?.name ?? "?";

  // refs estáveis por tipo, em ordem de leitura do quadro
  const refs: Record<ID, string> = {};
  const counters: Record<string, number> = {};
  for (const e of readingOrder(
    elements.filter((e) => e.type !== "arrow"),
    bounds,
  )) {
    const p = PREFIX[e.type] ?? "W";
    counters[p] = (counters[p] ?? 0) + 1;
    refs[e.id] = `${p}${counters[p]}`;
  }

  const shortOf = (e: CanvasElement): string => {
    switch (e.type) {
      case "sticky":
      case "text":
      case "shape":
        return e.data.text ? `"${oneLine(e.data.text, 50)}"` : "";
      case "frame":
        return `"${oneLine(e.data.title, 50)}"`;
      case "taskCard":
        return tasks[e.data.taskId] ? `"${oneLine(tasks[e.data.taskId].title, 50)}"` : "";
      case "image":
        return e.data.tagIds?.length ? `(imagem: ${e.data.tagIds.map(imgTagName).join(", ")})` : "(imagem)";
      default:
        return `(${TYPE_NAME[e.type]})`;
    }
  };
  const label = (e: CanvasElement) => `${refs[e.id]} ${shortOf(e)}`.trim();

  // ---- frames, grupos por proximidade ----
  const frames = elements.filter((e): e is ElementOf<"frame"> => e.type === "frame");
  const content = elements.filter((e) => e.type !== "arrow" && e.type !== "ink" && e.type !== "frame");
  const frameOf = new Map<ID, ID>();
  for (const e of content) {
    const c = center(bounds(e));
    const inside = frames.filter((f) => contains(bounds(f), c)).sort((a, b) => area(bounds(a)) - area(bounds(b)));
    if (inside[0]) frameOf.set(e.id, inside[0].id);
  }
  // fora dos frames: agrupa itens a menos de GAP de distância (união de conjuntos)
  const GAP = 90;
  const loose = content.filter((e) => !frameOf.has(e.id));
  const parent = loose.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const lb = loose.map(bounds);
  for (let i = 0; i < loose.length; i++)
    for (let j = i + 1; j < loose.length; j++) if (touch(lb[i], lb[j], GAP)) parent[find(i)] = find(j);
  const groupsMap = new Map<number, CanvasElement[]>();
  loose.forEach((e, i) => {
    const k = find(i);
    groupsMap.set(k, [...(groupsMap.get(k) ?? []), e]);
  });
  type Group = { title: string; frame?: ElementOf<"frame">; items: CanvasElement[]; rect: Rect };
  const rectOf = (items: CanvasElement[]): Rect => {
    const rs = items.map(bounds);
    const x = Math.min(...rs.map((r) => r.x));
    const y = Math.min(...rs.map((r) => r.y));
    return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
  };
  const groups: Group[] = [];
  for (const f of frames) {
    const items = content.filter((e) => frameOf.get(e.id) === f.id);
    const ai = isAiFrame(f) ? ` — ✦ Área do Claude (escreva em ${INBOX_DIR}/${inboxFileName(f)})` : "";
    groups.push({ title: `Frame "${f.data.title || "sem título"}" (${refs[f.id]})${ai}`, frame: f, items, rect: bounds(f) });
  }
  for (const items of groupsMap.values()) groups.push({ title: "", items, rect: rectOf(items) });
  const ordered = readingOrder(groups, (g) => g.rect, 120);
  ordered.forEach((g, i) => {
    if (g.frame) return;
    // título: o texto de fonte maior do grupo; senão o primeiro item em ordem de leitura
    const texts = g.items.filter((e): e is ElementOf<"text"> => e.type === "text" && !!e.data.text.trim());
    const big = texts.sort((a, b) => b.data.fontSize - a.data.fontSize)[0];
    const first = readingOrder(g.items, bounds)[0];
    const head = big && big.data.fontSize >= 28 && big.data.text.trim().length >= 4 && big.y - g.rect.y <= Math.max(120, g.rect.h * 0.25) ? big : first;
    g.title = `Grupo ${i + 1}${head ? ` — ${shortOf(head) || label(head)}` : ""}`;
  });
  const groupOf = new Map<ID, Group>();
  for (const g of ordered) for (const e of g.items) groupOf.set(e.id, g);
  for (const g of ordered) if (g.frame) groupOf.set(g.frame.id, g);

  // ---- desenhos à mão: o que eles circulam/riscam ----
  const inks = elements.filter((e): e is ElementOf<"ink"> => e.type === "ink");
  const inkNotes = new Map<Group, string[]>();
  const looseInk: string[] = [];
  for (const ink of inks) {
    const ib = bounds(ink);
    const covered = content.filter((e) => overlap(bounds(e), ib) >= area(bounds(e)) * 0.5);
    const line = `- **${refs[ink.id]}** desenho à mão${covered.length ? ` ao redor/por cima de ${covered.map((e) => refs[e.id]).join(", ")}` : " solto"} · @${r0(ib.x)},${r0(ib.y)} (${r0(ib.w)}×${r0(ib.h)})`;
    const counts = new Map<Group, number>();
    for (const e of covered) {
      const g = groupOf.get(e.id);
      if (g) counts.set(g, (counts.get(g) ?? 0) + 1);
    }
    const g = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (g) inkNotes.set(g, [...(inkNotes.get(g) ?? []), line]);
    else looseInk.push(line);
  }

  // ---- setas ----
  const nearest = (p: { x: number; y: number }) => {
    let best: CanvasElement | null = null;
    let bd = 220;
    for (const e of content) {
      const b = bounds(e);
      const dx = Math.max(b.x - p.x, 0, p.x - (b.x + b.w));
      const dy = Math.max(b.y - p.y, 0, p.y - (b.y + b.h));
      const d = Math.hypot(dx, dy);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  };
  type Conn = { from: string; to: string; fromId?: ID; toId?: ID; label: string; text: string };
  const conns: Conn[] = [];
  const connNotes = new Map<Group, string[]>();
  const looseConn: string[] = [];
  const arrowEls = elements.filter((e): e is ElementOf<"arrow"> => e.type === "arrow");
  const arrowGeo = new Map(arrowEls.map((a) => [a.id, arrowGeometry(a, els)]));
  const ends = (a: ElementOf<"arrow">) => {
    const name = (ep: ElementOf<"arrow">["data"]["start"]) => (ep.kind === "attached" && els[ep.elementId] ? refs[ep.elementId] : "?");
    const [x, y] = a.data.startHead !== "none" && a.data.endHead === "none" ? [name(a.data.end), name(a.data.start)] : [name(a.data.start), name(a.data.end)];
    return `${x}–${y}`;
  };
  /** Ponta solta em cima do meio (rótulo) de outra seta: é um "galho" daquela ligação. */
  const onArrow = (self: ID, p: { x: number; y: number }) => {
    for (const o of arrowEls) {
      if (o.id === self) continue;
      const m = arrowGeo.get(o.id)!.mid;
      if (Math.hypot(m.x - p.x, m.y - p.y) < (o.data.label ? 70 : 40)) return o;
    }
    return null;
  };
  for (const a of arrowEls) {
    const g = arrowGeo.get(a.id)!;
    const side = (ep: ElementOf<"arrow">["data"]["start"], p: { x: number; y: number }) => {
      if (ep.kind === "attached" && els[ep.elementId]) {
        const t = els[ep.elementId];
        const task = ep.taskId && tasks[ep.taskId];
        return { id: t.id, text: task ? `${label(t)} › tarefa "${oneLine(task.title, 40)}"` : label(t) };
      }
      const o = onArrow(a.id, p);
      if (o) return { id: undefined as ID | undefined, text: o.data.label ? `(rótulo "${o.data.label}" da ligação ${ends(o)})` : `(meio da ligação ${ends(o)})` };
      const n = nearest(p);
      return n ? { id: n.id, text: `(ponta solta perto de ${label(n)})` } : { id: undefined, text: `(ponta solta em @${r0(p.x)},${r0(p.y)})` };
    };
    let s = side(a.data.start, g.start);
    let t = side(a.data.end, g.end);
    const sh = a.data.startHead !== "none";
    const eh = a.data.endHead !== "none";
    let sym = "──▶";
    if (sh && eh) sym = "◀──▶";
    else if (sh && !eh) [s, t] = [t, s];
    else if (!sh && !eh) sym = "───";
    const lbl = a.data.label?.trim() ?? "";
    const text = `- ${s.text} ${sym} ${t.text}${lbl ? ` — rótulo: "${lbl}"` : ""}${a.data.dash !== "solid" ? ` (linha ${a.data.dash === "dashed" ? "tracejada" : "pontilhada"})` : ""}`;
    conns.push({ from: s.id ? refs[s.id] : "", to: t.id ? refs[t.id] : "", fromId: s.id, toId: t.id, label: lbl, text });
    const home = (s.id && groupOf.get(s.id)) || (t.id && groupOf.get(t.id)) || null;
    if (home) connNotes.set(home, [...(connNotes.get(home) ?? []), text]);
    else looseConn.push(text);
  }

  // ---- linhas dos itens ----
  const assets = new Set<string>();
  const taskLine = (t: Task) => {
    const bits = [STATUS_LABEL[t.status]];
    if (t.due) bits.push(`prazo ${t.dueKind === "week" ? "semana até " : ""}${t.due}${t.dueTime ? " " + t.dueTime : ""}`);
    if (t.tagIds.length) bits.push(`tags: ${t.tagIds.map(tagName).join(", ")}`);
    return `[${t.status === "feito" ? "x" : " "}] ${t.title} (${bits.join(", ")})`;
  };
  const itemLine = (e: CanvasElement): string => {
    const b = bounds(e);
    const pos = ` · @${r0(b.x)},${r0(b.y)}`;
    const head = `- **${refs[e.id]}**`;
    switch (e.type) {
      case "sticky": {
        const color = colorName(e.data.color);
        return `${head} post-it ${color}: ${indent(richToMarkdown(e.data)) || "(vazio)"}${pos}`;
      }
      case "text": {
        const big = e.data.fontSize >= 40 ? " (título)" : "";
        if (e.data.aiKey) return `${head} nota do Claude: ${indent(richToMarkdown(e.data)) || "(vazio)"}${pos}`;
        return `${head} texto${big}: ${indent(richToMarkdown(e.data)) || "(vazio)"}${pos}`;
      }
      case "shape":
        return `${head} ${SHAPE_NAME[e.data.shape]}: ${indent(richToMarkdown(e.data)) || "(sem texto)"}${pos}`;
      case "image": {
        assets.add(e.data.file);
        const t = e.data.tagIds?.length ? ` [tags: ${e.data.tagIds.map(imgTagName).join(", ")}]` : "";
        return `${head} imagem${t} → assets/${e.data.file} (${r0(b.w)}×${r0(b.h)} no quadro)${pos}`;
      }
      case "table": {
        const rows = e.data.rows;
        if (!rows.length) return `${head} tabela vazia${pos}`;
        const cell = (v: string) => v.replace(/\|/g, "\\|").replace(/\n/g, " ");
        const md = [`| ${rows[0].map(cell).join(" | ")} |`, `| ${rows[0].map(() => "---").join(" | ")} |`, ...rows.slice(1).map((r) => `| ${r.map(cell).join(" | ")} |`)];
        return `${head} tabela${pos}\n\n  ${md.join("\n  ")}\n`;
      }
      case "taskCard": {
        const t = tasks[e.data.taskId];
        if (!t) return `${head} cartão de tarefa (tarefa apagada)${pos}`;
        return `${head} tarefa: ${taskLine(t)}${t.notes?.trim() ? `\n  ${indent(t.notes, "  ")}` : ""}${pos}`;
      }
      case "kanban": {
        const f = e.data.filters;
        const filt = f?.tagIds?.length ? ` filtrado por tags: ${f.tagIds.map(tagName).join(", ")}` : "";
        return `${head} kanban "${e.data.title || "Kanban"}"${filt} → tarefas em TASKS.md${pos}`;
      }
      case "portal":
        return `${head} atalho para o quadro "${boards[e.data.targetBoardId]?.name ?? "excluído"}"${pos}`;
      case "embed":
        return `${head} ${e.data.kind === "youtube" ? "vídeo do YouTube" : e.data.kind === "vimeo" ? "vídeo do Vimeo" : e.data.kind}: ${e.data.title ? `"${e.data.title}" ` : ""}${e.data.src}${pos}`;
      case "weekGoals": {
        const items = e.data.items.map((it) => `  - [${it.done ? "x" : " "}] ${it.text}`);
        return `${head} metas da semana "${e.data.title || "Metas"}"${pos}${items.length ? "\n" + items.join("\n") : ""}`;
      }
      case "assetList": {
        const level = { 1: "alta", 2: "média", 3: "baixa" };
        const prios = Object.entries(e.data.priorities ?? {}).sort((a, b) => a[1] - b[1]);
        return `${head} assets do jogo "${e.data.title || "Assets do jogo"}" → lista em ${INBOX_DIR}/assets.json${pos}${prios.map(([id, p]) => `\n  - prioridade ${level[p]}: ${id}`).join("")}${Object.entries(e.data.kinds ?? {}).map(([id, k]) => `\n  - tipo escolhido pelo usuário: ${id} = ${k}`).join("")}`;
      }
      case "budget":
        return `${head} controle de gastos (valores não exportados)${pos}`;
      default:
        return `${head} ${TYPE_NAME[e.type]}${"title" in e.data && e.data.title ? ` "${e.data.title}"` : ""}${pos}`;
    }
  };

  // ---- BOARD.md ----
  const md: string[] = [];
  md.push(`# Quadro: ${board.name}`, "");
  md.push(`Exportado do nandplanner em ${exportedAt}. Gerado automaticamente: não edite (é reescrito a cada mudança no quadro).`);
  md.push(`Itens: ${elements.length} (${Object.entries(counters).map(([k, n]) => `${n} ${k}`).join(", ")}; ${conns.length} setas). Como ler: README.md. Mapa visual: map.png.`, "");
  for (const g of ordered) {
    md.push(`## ${g.title}`, "");
    md.push(`_Região: x ${r0(g.rect.x)}…${r0(g.rect.x + g.rect.w)}, y ${r0(g.rect.y)}…${r0(g.rect.y + g.rect.h)} · ${g.items.length} ${g.items.length === 1 ? "item" : "itens"}_`, "");
    for (const e of readingOrder(g.items, bounds)) md.push(itemLine(e));
    const ink = inkNotes.get(g);
    if (ink?.length) md.push("", ...ink);
    const cs = connNotes.get(g);
    if (cs?.length) md.push("", "Conexões:", ...cs);
    md.push("");
  }
  if (looseInk.length || looseConn.length) {
    md.push("## Outros", "", ...looseInk, ...looseConn, "");
  }

  // ---- TASKS.md ----
  const tk: string[] = [`# Tarefas do quadro: ${board.name}`, ""];
  const kanbans = elements.filter((e): e is ElementOf<"kanban"> => e.type === "kanban");
  const cards = elements.filter((e): e is ElementOf<"taskCard"> => e.type === "taskCard");
  const taskBlock = (t: Task) => `- ${taskLine(t)}${t.notes?.trim() ? `\n  ${indent(t.notes, "  ")}` : ""}`;
  for (const k of kanbans) {
    const list = filterTasks(Object.values(tasks), k.data.filters ?? EMPTY_FILTERS, tags)
      .filter((t) => k.data.showDone !== false || t.status !== "feito")
      .sort((a, b) => a.order - b.order);
    tk.push(`## Kanban "${k.data.title || "Kanban"}" (${refs[k.id]})`, "");
    for (const s of ["fazendo", "hoje", "backlog", "feito"] as TaskStatus[]) {
      const ts = list.filter((t) => t.status === s);
      if (!ts.length) continue;
      tk.push(`### ${STATUS_LABEL[s]} (${ts.length})`, "", ...ts.map(taskBlock), "");
    }
  }
  if (cards.length) {
    tk.push("## Cartões de tarefa soltos no quadro", "");
    for (const c of cards) if (tasks[c.data.taskId]) tk.push(`- (${refs[c.id]}) ${taskBlock(tasks[c.data.taskId]).slice(2)}`);
    tk.push("");
  }
  if (!kanbans.length && !cards.length) tk.push("Este quadro não tem kanban nem cartões de tarefa.", "");

  // ---- board.json ----
  const json = {
    format: "nandplanner-board-export@1",
    board: { id: board.id, name: board.name },
    exportedAt,
    coordinates: "unidades do quadro; x cresce para a direita, y para baixo; (x, y) é o canto superior esquerdo",
    elements: readingOrder(elements.filter((e) => e.type !== "arrow"), bounds).map((e) => {
      const b = bounds(e);
      const data: Record<string, unknown> = { ...e.data };
      if (e.type === "ink") {
        delete data.points;
        data.pointCount = e.data.points.length;
      }
      if (e.type === "budget") return { ref: refs[e.id], id: e.id, type: e.type, x: r0(b.x), y: r0(b.y), w: r0(b.w), h: r0(b.h) };
      return { ref: refs[e.id], id: e.id, type: e.type, group: groupOf.get(e.id)?.title ?? null, x: r0(b.x), y: r0(b.y), w: r0(b.w), h: r0(b.h), z: e.z, groupId: e.groupId ?? null, data };
    }),
    connections: conns.map((c) => ({ from: c.from || null, to: c.to || null, label: c.label || null })),
    tasks: [...new Set([...kanbans.flatMap((k) => filterTasks(Object.values(tasks), k.data.filters ?? EMPTY_FILTERS, tags)), ...cards.map((c) => tasks[c.data.taskId]).filter(Boolean)])].map((t) => ({
      id: t.id,
      title: t.title,
      notes: t.notes,
      status: t.status,
      due: t.due ?? null,
      tags: t.tagIds.map(tagName),
    })),
  };

  // ---- README.md ----
  const aiList = frames.filter(isAiFrame).map((f) => `- \`${INBOX_DIR}/${inboxFileName(f)}\` → frame "${f.data.title.replace(/@claude\b/gi, "").trim() || "Frame"}" (${refs[f.id]})`);
  const readme = `# ${board.name} — quadro exportado do nandplanner

Esta pasta é uma cópia sempre atualizada de um quadro do nandplanner (um app estilo Miro: post-its, textos,
imagens, setas e desenhos espalhados num espaço infinito). Ela é reescrita alguns segundos depois de cada
mudança no quadro. **Não edite os arquivos aqui**: as mudanças seriam perdidas.

## Arquivos

- **BOARD.md**: o conteúdo inteiro, em ordem de leitura. Comece por aqui.
- **map.png**: mapa visual do quadro, com a posição de cada item e o código dele (P3, I12…). Útil para
  entender a disposição: itens próximos costumam ser ideias relacionadas; setas e rabiscos mostram ligações.
- **TASKS.md**: tarefas dos kanbans e cartões de tarefa deste quadro, por status, com descrições.
- **board.json**: os mesmos dados com coordenadas e campos exatos (para consultas precisas).
- **assets/**: as imagens do quadro (referências visuais). Abra-as quando o texto citar \`assets/...\`.

## Como ler o BOARD.md

- O quadro não tem uma ordem fixa: os itens foram agrupados por **frames** (quando existem) e por
  **proximidade** (itens a menos de ${GAP} unidades formam um grupo). O título de cada grupo é o texto de fonte
  maior ou o primeiro item dele.
- Cada item tem um código: P = post-it, T = texto, F = forma, I = imagem, D = desenho à mão, Q = frame,
  TB = tabela, C = cartão de tarefa, K = kanban, L = atalho para outro quadro, E = mídia, W = outros widgets.
  Os códigos podem mudar quando o quadro muda; para algo permanente use o \`id\` do board.json.
- \`@x,y\` é a posição do canto superior esquerdo (x para a direita, y para baixo).
- "Conexões" são as setas: \`A ──▶ B\` (seta de A para B), \`◀──▶\` (dupla), \`───\` (linha sem ponta).
  O rótulo é o texto escrito no meio da seta.
- Desenhos à mão (D) costumam ser círculos ou rabiscos chamando atenção para os itens que cobrem.
- Formatação em trechos aparece como Markdown (**negrito**, *itálico*, ~~riscado~~).

## Escrever no quadro (Área do Claude)

${aiList.length ? `O dono do quadro marcou frames onde você pode escrever. Para cada um existe um arquivo em \`${INBOX_DIR}/\`:

${aiList.join("\n")}

- Edite o arquivo do frame; o nandplanner mostra o conteúdo no frame alguns segundos depois (com o app aberto).
- Cada seção \`## Título\` vira um cartão, na ordem do arquivo. Para mudar um cartão, edite a seção; para
  tirá-lo do quadro, apague a seção. O texto antes da primeira seção e comentários \`<!-- -->\` são ignorados.
- Markdown simples: **negrito**, *itálico*, ~~riscado~~, listas com \`- \` (e \`- [x]\`), subtítulos \`###\`.
- Use para documentar o que foi implementado (mecânicas, sistemas, decisões, onde está no código, o que falta).
  Mantenha cada cartão curto e atualize as seções existentes em vez de duplicar.
- Só os arquivos de \`${INBOX_DIR}/\` são lidos pelo app; o resto da pasta é reescrito a cada mudança.` : `Nenhum frame deste quadro está marcado como "Área do Claude". Se o dono marcar um, aparece aqui o arquivo
\`${INBOX_DIR}/<frame>.md\` em que você pode escrever para o conteúdo aparecer no quadro.`}
`;

  return {
    files: { "README.md": readme, "BOARD.md": md.join("\n"), "TASKS.md": tk.join("\n"), "board.json": JSON.stringify(json, null, 2) },
    assets: [...assets].sort(),
    refs,
  };
}
