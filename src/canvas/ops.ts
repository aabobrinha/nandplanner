// Operações sobre o quadro usadas por atalhos, barras e menus.
import { YT_CARD, youtubeId } from "../lib/youtube";
import { makeElement, sortedElements, useBoard } from "../store/board";
import { useData } from "../store/data";
import { uid } from "../lib/ids";
import { clearImageFilter, hiddenByFilter, useImageFilter } from "./imageTags";
import { ALLOWED_IMAGE, extOf, readAsset, saveAsset } from "../lib/db";
import { CanvasElement, Endpoint, ID } from "../types";
import { contains, elementBounds, Pt, Rect, screenToWorld, unionRects } from "./geometry";

export const B = () => useBoard.getState();

/** Tamanho do viewport (atualizado pelo Canvas). */
export const viewport = { w: 1200, h: 800, left: 0, top: 0 };

export function viewportCenterWorld(): Pt {
  const { camera } = B();
  return screenToWorld(camera, viewport.w / 2, viewport.h / 2);
}

export function selectionBounds(ids: ID[] = B().selection): Rect | null {
  const els = B().elements;
  return unionRects(ids.map((id) => els[id]).filter(Boolean).map((el) => elementBounds(el, els)));
}

// ---------------- câmera ----------------

export function zoomAt(newZoom: number, sx: number, sy: number) {
  const cam = B().camera;
  const z = Math.min(4, Math.max(0.01, newZoom));
  const w = screenToWorld(cam, sx, sy);
  B().setCamera({ zoom: z, x: sx - w.x * z, y: sy - w.y * z });
}

export function zoomBy(factor: number) {
  zoomAt(B().camera.zoom * factor, viewport.w / 2, viewport.h / 2);
}

export function fitRect(r: Rect, padding = 80, maxZoom = 1.5) {
  const z = Math.min(maxZoom, Math.max(0.01, Math.min((viewport.w - padding * 2) / (r.w || 1), (viewport.h - padding * 2) / (r.h || 1))));
  B().setCamera({ zoom: z, x: viewport.w / 2 - (r.x + r.w / 2) * z, y: viewport.h / 2 - (r.y + r.h / 2) * z });
}

/** Se a câmera não mostra nenhum item do quadro (ex.: câmera salva olhando para o vazio), enquadra tudo. */
export function ensureContentVisible() {
  const { camera: c, elements } = B();
  const els = Object.values(elements);
  if (!els.length) return;
  const view: Rect = { x: -c.x / c.zoom, y: -c.y / c.zoom, w: viewport.w / c.zoom, h: viewport.h / c.zoom };
  const visible = els.some((el) => {
    const b = elementBounds(el, elements);
    return b.x < view.x + view.w && b.x + b.w > view.x && b.y < view.y + view.h && b.y + b.h > view.y;
  });
  if (!visible) fitAll();
}

export function fitAll() {
  const els = B().elements;
  const r = unionRects(Object.values(els).map((el) => elementBounds(el, els)));
  if (r) fitRect(r);
  else B().setCamera({ x: viewport.w / 2, y: viewport.h / 2, zoom: 1 });
}

/** Centraliza e destaca um elemento (link direto, notificação). */
export function focusElement(id: ID) {
  const el = B().elements[id];
  if (!el) return;
  // filtro de imagens ligado: garante que o item apareça (original escondido pelo "aproximar" / item esmaecido)
  const f = useImageFilter.getState();
  if (hiddenByFilter(el)) useImageFilter.setState({ gather: false });
  else if (f.tagId && !(el.type === "image" && el.data.tagIds?.includes(f.tagId))) clearImageFilter();
  fitRect(elementBounds(el, B().elements), 120, 1);
  B().select([id]);
  useBoard.setState({ flashId: id });
  window.setTimeout(() => useBoard.setState({ flashId: null }), 1800);
}

// ---------------- seleção ----------------

/** Expande uma seleção para incluir os grupos inteiros. */
export function expandGroups(ids: ID[]): ID[] {
  const els = B().elements;
  const groups = new Set(ids.map((id) => els[id]?.groupId).filter(Boolean) as ID[]);
  if (groups.size === 0) return ids;
  const out = new Set(ids);
  for (const el of Object.values(els)) if (el.groupId && groups.has(el.groupId)) out.add(el.id);
  return [...out];
}

/** Primeira linha do texto/título de um elemento (para lembretes, toasts...). */
export function elementTitle(el: CanvasElement): string {
  let t = "";
  if (el.type === "sticky" || el.type === "text" || el.type === "shape") t = el.data.text;
  else if (el.type === "frame") t = el.data.title;
  else if (el.type === "arrow") t = el.data.label ?? "";
  else if (el.type === "taskCard") t = useData.getState().tasks[el.data.taskId]?.title ?? "";
  else if (el.type === "embed" || el.type === "kanban" || el.type === "weekly" || el.type === "calendar" || el.type === "budget" || el.type === "weekGoals" || el.type === "assetList" || el.type === "taskTree") t = el.data.title ?? "";
  else if (el.type === "portal") t = useData.getState().boards[el.data.targetBoardId]?.name ?? "";
  return t.split("\n")[0].trim().slice(0, 80);
}

/** Abre o diálogo de lembrete para um elemento (cartão de tarefa → lembrete da tarefa). */
export async function remindElement(el: CanvasElement) {
  const { useUi } = await import("../store/ui");
  const target = el.type === "taskCard" ? { kind: "task" as const, id: el.data.taskId } : { kind: "element" as const, id: el.id, boardId: B().boardId };
  useUi.getState().openReminder({ target, title: elementTitle(el) || undefined });
}

export function selectAll() {
  B().select(Object.values(B().elements).filter((e) => !hiddenByFilter(e)).map((e) => e.id));
}

export function deleteSelection() {
  const ids = B().selection.filter((id) => !B().elements[id]?.locked);
  B().remove(ids);
}

export function toggleLock() {
  const sel = B().selection;
  const els = B().elements;
  const anyUnlocked = sel.some((id) => !els[id]?.locked);
  B().mutate((d) => {
    for (const id of sel) if (d[id]) d[id] = { ...d[id], locked: anyUnlocked } as CanvasElement;
  });
}

export function group() {
  const sel = B().selection;
  if (sel.length < 2) return;
  const g = uid();
  B().mutate((d) => {
    for (const id of sel) if (d[id]) d[id] = { ...d[id], groupId: g } as CanvasElement;
  });
}

export function ungroup() {
  const sel = B().selection;
  B().mutate((d) => {
    for (const id of sel) if (d[id]) d[id] = { ...d[id], groupId: null } as CanvasElement;
  });
}

/** Elementos dentro de um frame (inteiramente contidos). */
export function frameChildren(frame: CanvasElement, els: Record<ID, CanvasElement> = B().elements): ID[] {
  const out: ID[] = [];
  for (const el of Object.values(els)) {
    if (el.id === frame.id || el.type === "arrow") continue;
    if (el.z < frame.z && el.type === "frame") continue;
    if (contains(frame, el)) out.push(el.id);
  }
  return out;
}

// ---------------- copiar / colar / duplicar ----------------

const CLIP_MARK = "nandplanner/elements:";
let internalClip: CanvasElement[] = [];

/** Clona elementos com novos ids, remapeando setas e grupos. */
export function cloneElements(src: CanvasElement[], dx: number, dy: number): CanvasElement[] {
  const idMap = new Map<ID, ID>();
  const groupMap = new Map<ID, ID>();
  src.forEach((el) => idMap.set(el.id, uid()));
  let z = B().nextZ();
  const boardId = B().boardId!;
  const remapEp = (ep: Endpoint): Endpoint => {
    if (ep.kind === "attached") {
      const n = idMap.get(ep.elementId);
      if (n) return { ...ep, elementId: n };
      const orig = B().elements[ep.elementId];
      if (orig) return ep; // continua preso ao original (mesmo quadro)
      return { kind: "free", x: 0, y: 0 };
    }
    return { kind: "free", x: ep.x + dx, y: ep.y + dy };
  };
  return [...src]
    .sort((a, b) => a.z - b.z)
    .map((el) => {
      const c = structuredClone(el) as CanvasElement;
      c.id = idMap.get(el.id)!;
      c.boardId = boardId;
      c.x += dx;
      c.y += dy;
      c.z = z++;
      c.locked = false;
      if (el.groupId) {
        if (!groupMap.has(el.groupId)) groupMap.set(el.groupId, uid());
        c.groupId = groupMap.get(el.groupId)!;
      }
      if (c.type === "arrow") {
        c.data.start = remapEp(c.data.start);
        c.data.end = remapEp(c.data.end);
        if (c.data.bends) c.data.bends = c.data.bends.map((p) => ({ x: p.x + dx, y: p.y + dy }));
      }
      return c;
    });
}

export function duplicateSelection() {
  const els = B().elements;
  const src = expandGroups(B().selection).map((id) => els[id]).filter(Boolean);
  if (!src.length) return;
  const clones = cloneElements(src, 24, 24);
  B().add(clones);
  B().select(clones.map((c) => c.id));
}

/** PNG da imagem salva (a área de transferência do sistema só aceita PNG). */
async function imagePng(file: string): Promise<Blob> {
  const ext = file.split(".").pop()?.toLowerCase() ?? "png";
  const mime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "svg" ? "image/svg+xml" : `image/${ext}`;
  const raw = new Blob([await readAsset(file)], { type: mime });
  if (mime === "image/png") return raw;
  const url = URL.createObjectURL(raw);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const c = document.createElement("canvas");
    c.width = img.naturalWidth || 800;
    c.height = img.naturalHeight || 600;
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("toBlob"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Dimensões do último PNG que copiamos: ao colar uma imagem igual de volta, cola o elemento (com tags e
 * tamanho) em vez de criar outro arquivo. (O navegador recodifica o PNG, então os bytes mudam; as dimensões não.)
 */
let ownImageCopy: { w: number; h: number } | null = null;

async function pngSize(b: Blob): Promise<{ w: number; h: number } | null> {
  try {
    const bmp = await createImageBitmap(b);
    const r = { w: bmp.width, h: bmp.height };
    bmp.close();
    return r;
  } catch {
    return null;
  }
}

/** Copia uma imagem do quadro como imagem de verdade (cola no Discord, Paint, navegador...). */
export async function copyImageElement(file: string): Promise<boolean> {
  try {
    const png = imagePng(file);
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    ownImageCopy = await pngSize(await png);
    return true;
  } catch (err) {
    console.error("[nandplanner] não deu para copiar a imagem", err);
    return false;
  }
}

export async function copySelection(cut = false) {
  const els = B().elements;
  const src = expandGroups(B().selection).map((id) => els[id]).filter(Boolean);
  if (!src.length) return;
  internalClip = structuredClone(src);
  // uma imagem sozinha vai como imagem (para colar fora do app também)
  if (src.length === 1 && src[0].type === "image" && (await copyImageElement(src[0].data.file))) {
    if (cut) deleteSelection();
    return;
  }
  ownImageCopy = null;
  try {
    await navigator.clipboard.writeText(CLIP_MARK + JSON.stringify(src));
  } catch {
    /* sem permissão: usa só a área interna */
  }
  if (cut) deleteSelection();
}

/** Cola elementos (do nandplanner), imagens ou texto. Retorna true se tratou. */
export async function pasteFromClipboard(e?: ClipboardEvent): Promise<boolean> {
  const at = lastPointerWorld ?? viewportCenterWorld();
  // imagens
  const items = e?.clipboardData?.items;
  if (items) {
    for (const it of Array.from(items)) {
      if (it.kind === "file" && it.type.startsWith("image/")) {
        const f = it.getAsFile();
        if (f && ownImageCopy && internalClip.length === 1 && internalClip[0].type === "image") {
          const sz = await pngSize(f);
          if (sz && sz.w === ownImageCopy.w && sz.h === ownImageCopy.h) break; // é a nossa: cola o elemento
        }
        if (f) {
          await insertImageFile(f, at);
          return true;
        }
      }
    }
  }
  if (!e) {
    // sem evento (menu "Colar aqui"): lê imagens pela API assíncrona
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith("image/"));
        if (!type) continue;
        const blob = await item.getType(type);
        if (ownImageCopy && internalClip.length === 1 && internalClip[0].type === "image") {
          const sz = await pngSize(blob);
          if (sz && sz.w === ownImageCopy.w && sz.h === ownImageCopy.h) break;
        }
        await insertImageFile(new File([blob], "colada." + (type.split("/")[1] || "png"), { type }), at);
        return true;
      }
    } catch {
      /* sem permissão: segue com texto */
    }
  }
  const text = e?.clipboardData?.getData("text/plain") ?? (await navigator.clipboard.readText().catch(() => ""));
  let src: CanvasElement[] | null = null;
  if (text.startsWith(CLIP_MARK)) {
    try {
      src = JSON.parse(text.slice(CLIP_MARK.length));
    } catch {
      src = null;
    }
  } else if (!text && internalClip.length) {
    src = internalClip;
  }
  if (src && src.length) {
    const r = unionRects(src.map((el) => ({ x: el.x, y: el.y, w: el.w, h: el.h })))!;
    const clones = cloneElements(src, at.x - (r.x + r.w / 2), at.y - (r.y + r.h / 2));
    B().add(clones);
    B().select(clones.map((c) => c.id));
    return true;
  }
  // link direto para um elemento: nandplanner://board/<id>/element/<id>
  const link = /^nandplanner:\/\/board\/([\w-]+)(?:\/element\/([\w-]+))?/.exec(text.trim());
  if (link) {
    const { useUi } = await import("../store/ui");
    await useUi.getState().openBoard(link[1], { focusElementId: link[2] });
    return true;
  }
  // link do YouTube vira cartão de vídeo
  if (youtubeId(text) && !/\s/.test(text.trim())) {
    const el = makeElement("embed", at.x - YT_CARD.w / 2, at.y - YT_CARD.h / 2, YT_CARD.w, YT_CARD.h, { kind: "youtube", src: text.trim() });
    B().add([el]);
    B().select([el.id]);
    return true;
  }
  if (text.trim()) {
    const el = makeElement("sticky", at.x - 100, at.y - 100, 200, 200, {
      text: text.trim(),
      color: (B().toolOptions.stickyColor as string) ?? "#ffe670",
    });
    B().add([el]);
    B().select([el.id]);
    return true;
  }
  return false;
}

/** Última posição do ponteiro no mundo (para colar no lugar certo). */
export let lastPointerWorld: Pt | null = null;
export function setLastPointerWorld(p: Pt) {
  lastPointerWorld = p;
}

// ---------------- imagens ----------------

export async function insertImageFile(file: File | Blob, at: Pt) {
  const name = (file as File).name ?? "imagem.png";
  let ext = extOf(name) || (file.type.split("/")[1] ?? "png");
  if (ext === "jpeg") ext = "jpg";
  if (!ALLOWED_IMAGE.includes(ext)) {
    const { useUi } = await import("../store/ui");
    useUi.getState().showToast("Tipo de imagem não suportado: " + ext);
    return;
  }
  const stored = await saveAsset(file, ext);
  const url = URL.createObjectURL(file);
  const dims = await new Promise<{ w: number; h: number }>((res) => {
    const img = new Image();
    img.onload = () => res({ w: img.naturalWidth || 400, h: img.naturalHeight || 300 });
    img.onerror = () => res({ w: 400, h: 300 });
    img.src = url;
  });
  URL.revokeObjectURL(url);
  const maxSide = 600;
  const s = Math.min(1, maxSide / Math.max(dims.w, dims.h));
  const w = dims.w * s;
  const h = dims.h * s;
  const el = makeElement("image", at.x - w / 2, at.y - h / 2, w, h, { file: stored, naturalW: dims.w, naturalH: dims.h });
  B().add([el]);
  B().select([el.id]);
}

export function pickImage(at?: Pt) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ALLOWED_IMAGE.map((e) => "." + e).join(",");
  input.multiple = true;
  input.onchange = async () => {
    const files = Array.from(input.files ?? []);
    let p = at ?? viewportCenterWorld();
    for (const f of files) {
      await insertImageFile(f, p);
      p = { x: p.x + 40, y: p.y + 40 };
    }
  };
  input.click();
}

// ---------------- ordem ----------------

export const bringToFront = () => B().bringToFront(B().selection);
export const sendToBack = () => B().sendToBack(B().selection);

// ---------------- tarefas ----------------

/** Converte post-its selecionados em tarefas (cartão de tarefa no mesmo lugar). */
export function convertStickiesToTasks() {
  const els = B().elements;
  const stickies = B().selection.map((id) => els[id]).filter((el) => el && (el.type === "sticky" || el.type === "text" || el.type === "shape"));
  if (!stickies.length) return;
  const data = useData.getState();
  B().begin();
  const newIds: ID[] = [];
  for (const el of stickies) {
    const text = "text" in el.data ? (el.data.text as string) : "";
    const title = text.split("\n")[0].trim() || "Nova tarefa";
    const notes = text.split("\n").slice(1).join("\n").trim();
    const color = el.type === "sticky" ? el.data.color : null;
    const tag = color ? Object.values(data.tags).find((t) => t.color.toLowerCase() === color.toLowerCase()) : undefined;
    const task = data.createTask({ title, notes, status: "backlog", tagIds: tag ? [tag.id] : [], sourceBoardId: B().boardId });
    const card = makeElement("taskCard", el.x, el.y, Math.max(200, el.w), Math.max(110, Math.min(el.h, 160)), { taskId: task.id });
    B().remove([el.id]);
    B().add([card]);
    newIds.push(card.id);
  }
  B().commit();
  B().select(newIds);
}

export { sortedElements };
