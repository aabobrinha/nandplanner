// Motor do canvas: câmera, ferramentas, seleção, mover/redimensionar, desenhar, setas.
import { FilterCluster } from "./FilterCluster";
import { ImageFilterBar } from "./ImageFilterBar";
import { hiddenByFilter, useImageFilter } from "./imageTags";
import { TEXT_MIN_W, textHeight, useLiveTextBox } from "./textBox";
import { ErrorBoundary } from "../ui/ErrorBoundary";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";
import "./canvas.css";
import { makeElement, sortedElements, useBoard } from "../store/board";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { CanvasElement, ElementOf, Endpoint, ID } from "../types";
import { ElementView } from "./ElementView";
import { ArrowLayer } from "./ArrowLayer";
import { inkPath } from "./elements/basic";
import { eraseSegment } from "./eraser";
import { cropTo, setCropping, useImageCrop } from "./imageEdit";
import { arrowGeometry, elementBounds, endpointBox, intersects, normRect, Pt, Rect, screenToWorld, unionRects, viewportWorld, worldToScreen } from "./geometry";
import { cloneElements, expandGroups, frameChildren, pickImage, setLastPointerWorld, viewport, zoomAt } from "./ops";
import { Guide, snapMove } from "./snap";
import { kanbanColumnAt } from "./dnd";
import { ContextMenu, openCtxMenu } from "./ContextMenu";
import { taskRectsOf, useTaskRects } from "./taskRects";

type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

type Gesture =
  | { kind: "pan"; sx: number; sy: number; cx: number; cy: number }
  | { kind: "marquee"; start: Pt; cur: Pt; base: ID[] }
  | { kind: "move"; start: Pt; orig: Map<ID, CanvasElement>; moved: boolean; ids: ID[]; clientX: number; clientY: number; altCloned: boolean }
  | { kind: "resize"; handle: Handle; box: Rect; orig: Map<ID, CanvasElement>; start: Pt; keepRatio: boolean; crop?: ID }
  | { kind: "draw"; points: number[][] }
  | { kind: "erase"; last: Pt }
  | { kind: "create"; start: Pt; cur: Pt }
  | { kind: "arrow"; id: ID; start: Pt; fromElement: ID | null; moved: boolean; viaDot: boolean }
  | { kind: "arrowEnd"; id: ID; which: "start" | "end" }
  | { kind: "bend"; id: ID; index: number };

/** Estado visual dos gestos: só o Overlay re-renderiza com ele. */
interface CanvasUi {
  gestureKind: Gesture["kind"] | null;
  marquee: Rect | null; // mundo
  create: Rect | null; // mundo
  guides: Guide[];
  hoverAttach: AttachHit | null;
}
export const useCanvasUi = create<CanvasUi>(() => ({ gestureKind: null, marquee: null, create: null, guides: [], hoverAttach: null }));
const setGuides = (guides: Guide[]) => {
  if (guides.length || useCanvasUi.getState().guides.length) useCanvasUi.setState({ guides });
};
const setHoverAttach = (h: AttachHit | null) => {
  const cur = useCanvasUi.getState().hoverAttach;
  const same = cur === h || (cur && h && cur.id === h.id && cur.taskId === h.taskId && cur.anchor?.[0] === h.anchor?.[0] && cur.anchor?.[1] === h.anchor?.[1] && !h.exact && !cur.exact);
  if (!same) useCanvasUi.setState({ hoverAttach: h });
};

/**
 * Chave de "culling": muda só quando a câmera anda meio viewport ou o zoom muda
 * de faixa. O canvas re-renderiza só nessas horas; o resto do pan/zoom é CSS puro.
 */
function cullKey(cam: { x: number; y: number; zoom: number }, w: number, h: number) {
  const zb = Math.round(Math.log2(cam.zoom) * 3);
  return `${zb}|${Math.floor(cam.x / (w / 2))}|${Math.floor(cam.y / (h / 2))}`;
}

const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const ATTACHABLE_EXCLUDE = new Set(["arrow", "ink"]);

const DEFAULT_ARROW: ElementOf<"arrow">["data"] = {
  start: { kind: "free", x: 0, y: 0 },
  end: { kind: "free", x: 0, y: 0 },
  route: "curve",
  color: "#2b2b2b",
  width: 2,
  dash: "solid",
  startHead: "none",
  endHead: "arrow",
  label: "",
};

function arrowStyle(): Partial<ElementOf<"arrow">["data"]> {
  return useData.getState().settings.lastArrowStyle ?? {};
}

/** Pontos de ancoragem (relativos 0..1): meio de cada lado. */
const ANCHORS: [number, number][] = [
  [0.5, 0],
  [1, 0.5],
  [0.5, 1],
  [0, 0.5],
];
/** Elementos grandes que "contêm" outros: só recebem seta se não houver nada menor ali. */
const CONTAINER_TYPES = new Set(["frame", "kanban", "weekly", "calendar", "taskTree", "budget", "weekGoals"]);

/** Onde a ponta da seta vai prender. anchor = lado fixo; exact = ponto exato (Ctrl). */
interface AttachHit {
  id: ID;
  anchor: [number, number] | null;
  exact?: boolean;
  taskId?: ID; // cartão de tarefa dentro do widget (kanban)
}

/** Caixa (mundo) do alvo: o elemento ou o cartão de tarefa. */
function hitBox(h: AttachHit, els: Record<ID, CanvasElement>): Rect | null {
  const el = els[h.id];
  if (!el) return null;
  if (h.taskId) {
    const r = taskRectsOf(el.id)?.[h.taskId];
    if (r) return { x: el.x + r.x, y: el.y + r.y, w: r.w, h: r.h };
  }
  return el;
}

/** Cartão de tarefa do widget sob o ponto (com tolerância). */
function taskAt(el: CanvasElement, p: Pt, tol: number): { taskId: ID; d: number } | null {
  const rects = taskRectsOf(el.id);
  if (!rects) return null;
  let best: { taskId: ID; d: number } | null = null;
  for (const [taskId, r] of Object.entries(rects)) {
    const x = el.x + r.x,
      y = el.y + r.y;
    const d = Math.hypot(Math.max(x - p.x, 0, p.x - (x + r.w)), Math.max(y - p.y, 0, p.y - (y + r.h)));
    if (d <= tol && (!best || d < best.d)) best = { taskId, d };
  }
  return best;
}

/**
 * Escolhe o elemento para prender a seta:
 * 1) o item visível (mais acima) sob o ponteiro, ignorando frames/widgets grandes;
 * 2) um item com a borda perto do ponteiro (tolerância em pixels de tela);
 * 3) só então um frame/widget sob o ponteiro.
 * Perto do meio de um lado, a ponta gruda nesse lado (âncora).
 */
function attachTargetAt(p: Pt, exclude: Set<string>, precise = false): AttachHit | null {
  const st = useBoard.getState();
  const zoom = st.camera.zoom;
  const tol = 14 / zoom;
  const els = sortedElements(st.elements);
  let inside: CanvasElement | null = null;
  let near: CanvasElement | null = null;
  let nearD = Infinity;
  let container: CanvasElement | null = null;
  let task: ID | undefined;
  for (let i = els.length - 1; i >= 0; i--) {
    const el = els[i];
    if (exclude.has(el.id) || ATTACHABLE_EXCLUDE.has(el.type)) continue;
    const dx = Math.max(el.x - p.x, 0, p.x - (el.x + el.w));
    const dy = Math.max(el.y - p.y, 0, p.y - (el.y + el.h));
    const d = Math.hypot(dx, dy);
    // kanban: prende no cartão de tarefa sob o ponteiro
    if (el.type === "kanban" && d === 0) {
      const t = taskAt(el, p, tol);
      if (t && !exclude.has(`${el.id}:${t.taskId}`)) {
        inside = el;
        task = t.taskId;
        break;
      }
    }
    if (CONTAINER_TYPES.has(el.type)) {
      if (d === 0 && !container) container = el;
      continue;
    }
    if (d === 0) {
      inside = el;
      break;
    }
    if (d <= tol && d < nearD) {
      near = el;
      nearD = d;
    }
  }
  const found = inside ?? near ?? container;
  if (!found) return null;
  const el = hitBox({ id: found.id, anchor: null, taskId: task }, st.elements) ?? found;
  if (precise && inside) {
    const ax = Math.min(1, Math.max(0, (p.x - el.x) / (el.w || 1)));
    const ay = Math.min(1, Math.max(0, (p.y - el.y) / (el.h || 1)));
    return { id: found.id, anchor: [ax, ay], exact: true, taskId: task };
  }
  // âncora: perto do meio de um lado (raio cresce um pouco com o tamanho do item)
  const snapR = Math.max(18 / zoom, Math.min(el.w, el.h) * 0.18);
  let anchor: [number, number] | null = null;
  let best = snapR;
  for (const a of ANCHORS) {
    const d = Math.hypot(el.x + a[0] * el.w - p.x, el.y + a[1] * el.h - p.y);
    if (d < best) {
      best = d;
      anchor = a;
    }
  }
  return { id: found.id, anchor, taskId: task };
}

function hitToEndpoint(h: AttachHit | null, p: Pt): Endpoint {
  if (!h) return { kind: "free", x: p.x, y: p.y };
  const ep: Endpoint = h.anchor ? { kind: "attached", elementId: h.id, ax: h.anchor[0], ay: h.anchor[1] } : { kind: "attached", elementId: h.id };
  if (h.taskId) ep.taskId = h.taskId;
  return ep;
}

const DOT_ANCHOR: Record<string, [number, number]> = { n: [0.5, 0], e: [1, 0.5], s: [0.5, 1], w: [0, 0.5] };

function isInside(p: Pt, el: Rect | undefined): boolean {
  return !!el && p.x >= el.x && p.x <= el.x + el.w && p.y >= el.y && p.y <= el.y + el.h;
}

function isTouchpadWheel(e: WheelEvent): boolean {
  const mode = useData.getState().settings.inputDevice;
  if (mode === "mouse") return false;
  if (mode === "touchpad") return true;
  // Mouse: deltaY grande, inteiro e sem deltaX. Touchpad: deltas pequenos/fracionados e em X.
  if (e.deltaMode !== 0) return false;
  if (e.deltaX !== 0) return true;
  return !(Math.abs(e.deltaY) >= 40 && Number.isInteger(e.deltaY));
}

export function Canvas() {
  const ref = useRef<HTMLDivElement>(null);
  const elements = useBoard((s) => s.elements);
  const selection = useBoard((s) => s.selection);
  const editingId = useBoard((s) => s.editingId);
  const tool = useBoard((s) => s.tool);
  const spaceDown = useBoard((s) => s.spaceDown);
  const flashId = useBoard((s) => s.flashId);
  const boardId = useBoard((s) => s.boardId);
  const grid = useData((s) => (boardId ? s.boards[boardId]?.grid : "dots") ?? "dots");
  const [size, setSize] = useState({ w: 1200, h: 800 });
  // re-renderiza só quando a faixa de culling muda (não a cada quadro de pan/zoom)
  useBoard((s) => cullKey(s.camera, size.w, size.h));
  const gestureKind = useCanvasUi((s) => s.gestureKind);
  const worldRef = useRef<HTMLDivElement>(null);
  const drawPathRef = useRef<SVGPathElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const touches = useRef(new Map<number, Pt>());
  const pinch = useRef<{ d: number; zoom: number; w: Pt } | null>(null);
  const dotSideRef = useRef("e");

  // ---------- tamanho do viewport ----------
  useLayoutEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      viewport.w = r.width;
      viewport.h = r.height;
      viewport.left = r.left;
      viewport.top = r.top;
      setSize({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const toLocal = useCallback((clientX: number, clientY: number): Pt => ({ x: clientX - viewport.left, y: clientY - viewport.top }), []);
  const toWorld = useCallback(
    (clientX: number, clientY: number): Pt => {
      const l = toLocal(clientX, clientY);
      return screenToWorld(useBoard.getState().camera, l.x, l.y);
    },
    [toLocal],
  );

  // ---------- câmera aplicada direto no DOM (sem re-render do React) ----------
  const gridRef = useRef(grid);
  gridRef.current = grid;
  const applyCamera = useCallback(() => {
    const cam = useBoard.getState().camera;
    const world = worldRef.current;
    const root = ref.current;
    if (!world || !root) return;
    world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.zoom})`;
    const bg = gridBackground(gridRef.current, cam);
    root.style.backgroundImage = (bg.backgroundImage as string) ?? "none";
    root.style.backgroundSize = (bg.backgroundSize as string) ?? "";
    root.style.backgroundPosition = (bg.backgroundPosition as string) ?? "";
  }, []);
  useLayoutEffect(() => {
    let idle: number | undefined;
    let raf = 0;
    let prev = useBoard.getState().camera;
    const unsub = useBoard.subscribe((s) => {
      if (s.camera === prev) return;
      prev = s.camera;
      // durante o movimento a camada vai para a GPU (pan liso); parado, o texto volta nítido
      ref.current?.classList.add("is-moving");
      window.clearTimeout(idle);
      idle = window.setTimeout(() => ref.current?.classList.remove("is-moving"), 160);
      if (!raf)
        raf = requestAnimationFrame(() => {
          raf = 0;
          applyCamera();
        });
    });
    return () => {
      unsub();
      cancelAnimationFrame(raf);
      window.clearTimeout(idle);
    };
  }, [applyCamera]);
  useLayoutEffect(() => applyCamera());

  // ---------- roda / pinça ----------
  useEffect(() => {
    const el = ref.current!;
    const onWheel = (e: WheelEvent) => {
      // deixa rolar listas internas dos widgets (ex.: colunas do kanban)
      const t = e.target as HTMLElement;
      const scrollable = t.closest?.("[data-scroll]") as HTMLElement | null;
      if (scrollable && !e.ctrlKey && scrollable.scrollHeight > scrollable.clientHeight) {
        return;
      }
      e.preventDefault();
      const cam = useBoard.getState().camera;
      const l = toLocal(e.clientX, e.clientY);
      if (e.ctrlKey || !isTouchpadWheel(e)) {
        // zoom (pinça do touchpad chega como ctrl+roda)
        const delta = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
        const factor = Math.exp(-delta * (e.ctrlKey && isTouchpadWheel(e) ? 0.01 : 0.0015));
        zoomAt(cam.zoom * factor, l.x, l.y);
      } else {
        useBoard.getState().setCamera({ ...cam, x: cam.x - e.deltaX, y: cam.y - e.deltaY });
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [toLocal]);

  // ---------- ponteiro ----------
  /**
   * Pan (botão do meio, espaço ou ferramenta Mão) é tratado na fase de captura,
   * antes de qualquer widget: funciona até em cima do kanban, planner e calendário.
   */
  const onPointerDownCapture = (e: React.PointerEvent) => {
    const st = useBoard.getState();
    // toque: o segundo dedo sobre um pan vira pinça (zoom + mover)
    if (e.pointerType === "touch") {
      if (e.isPrimary) touches.current.clear(); // primeiro dedo de um toque novo: nada de toques presos
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.current.size === 2 && (!gesture.current || gesture.current.kind === "pan")) {
        const [a, b] = [...touches.current.values()];
        const m = toLocal((a.x + b.x) / 2, (a.y + b.y) / 2);
        pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: st.camera.zoom, w: screenToWorld(st.camera, m.x, m.y) };
        gesture.current = null;
        ref.current!.setPointerCapture(e.pointerId);
        e.preventDefault();
        e.stopPropagation();
        return;
      }
    }
    // ferramenta Seta: começa a seta em qualquer lugar (inclusive sobre kanban, planner, imagens)
    if (e.button === 0 && st.tool === "arrow" && !st.spaceDown) {
      const target = e.target as HTMLElement;
      if (target.closest(".np-overlay-ui") || target.closest("[data-arrow-end], [data-bend]")) return;
      e.preventDefault();
      e.stopPropagation();
      if (st.editingId) st.setEditing(null); // salva o rascunho; daqui em diante lê o estado novo
      ref.current!.setPointerCapture(e.pointerId);
      const w = toWorld(e.clientX, e.clientY);
      const hit = attachTargetAt(w, new Set(), e.ctrlKey);
      startArrow(w, hitToEndpoint(hit, w), hit?.id ?? null);
      return;
    }
    const target = e.target as HTMLElement;
    // toque com um dedo no espaço vazio move o quadro (no celular não há roda nem espaço)
    const touchPan = e.pointerType === "touch" && st.tool === "select" &&
      !target.closest("[data-el-id], [data-handle], [data-arrow-end], [data-connect], [data-bend], [data-interactive], .np-overlay-ui");
    const isPan = e.button === 1 || (e.button === 0 && (st.spaceDown || st.tool === "hand" || touchPan));
    if (!isPan) return;
    // com a Mão, campos de texto continuam clicáveis
    if (e.button === 0 && st.tool === "hand" && !st.spaceDown && target.closest("input, textarea, select")) return;
    e.preventDefault();
    e.stopPropagation();
    const cam = st.camera;
    gesture.current = { kind: "pan", sx: e.clientX, sy: e.clientY, cx: cam.x, cy: cam.y };
    ref.current!.setPointerCapture(e.pointerId);
    useCanvasUi.setState({ gestureKind: "pan" });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest("[data-interactive]") || target.closest(".np-overlay-ui")) return;
    if (e.button !== 0) return;
    // encerra (e salva) a edição ANTES de ler o estado: o gesto abaixo copia os elementos, e uma cópia
    // feita antes guardaria o texto antigo e o gravaria por cima do que foi digitado
    if (useBoard.getState().editingId) useBoard.getState().setEditing(null);
    const st = useBoard.getState();
    const w = toWorld(e.clientX, e.clientY);

    const handleEl = target.closest("[data-handle]") as HTMLElement | null;
    const endEl = target.closest("[data-arrow-end]") as HTMLElement | null;
    const dotEl = target.closest("[data-connect]") as HTMLElement | null;
    const bendEl = target.closest("[data-bend]") as HTMLElement | null;
    ref.current!.setPointerCapture(e.pointerId);

    if (endEl) {
      st.begin();
      gesture.current = { kind: "arrowEnd", id: st.selection[0], which: endEl.dataset.arrowEnd as "start" | "end" };
      useCanvasUi.setState({ gestureKind: "arrowEnd" });
      return;
    }
    if (bendEl) {
      st.begin();
      const id = st.selection[0];
      let index = Number(bendEl.dataset.bend);
      const a = st.elements[id];
      if (bendEl.dataset.bendNew && a?.type === "arrow") {
        // cria um ponto de quebra novo no meio do segmento
        const bends = [...(a.data.bends ?? [])];
        bends.splice(index, 0, w);
        st.updateData(id, { bends } as never);
      }
      gesture.current = { kind: "bend", id, index };
      return;
    }
    if (handleEl) {
      const box = unionRects(st.selection.map((id) => st.elements[id]).filter(Boolean).map((el) => elementBounds(el, st.elements)));
      if (!box) return;
      st.begin();
      // imagem em modo de recorte: as alças cortam em vez de redimensionar
      const crop = useImageCrop.getState().id === st.selection[0] ? st.selection[0] : undefined;
      gesture.current = {
        kind: "resize",
        handle: handleEl.dataset.handle as Handle,
        box,
        orig: new Map(st.selection.map((id) => [id, structuredClone(st.elements[id])])),
        start: w,
        keepRatio: !crop && st.selection.some((id) => st.elements[id]?.type === "image"),
        crop,
      };
      useCanvasUi.setState({ gestureKind: "resize" });
      return;
    }
    if (dotEl) {
      // arrastar a bolinha: a seta sai fixa daquele lado
      const from = st.selection[0];
      const side = dotEl.dataset.connect ?? "e";
      const a = DOT_ANCHOR[side];
      startArrow(w, { kind: "attached", elementId: from, ax: a[0], ay: a[1] }, from, side);
      return;
    }

    const elNode = target.closest("[data-el-id]") as HTMLElement | null;
    const hitId = elNode?.dataset.elId ?? null;

    switch (st.tool) {
      case "select": {
        if (hitId && st.elements[hitId]) {
          const hit = st.elements[hitId];
          let sel = st.selection;
          const groupIds = expandGroups([hitId]);
          if (e.shiftKey) {
            sel = sel.includes(hitId) ? sel.filter((x) => !groupIds.includes(x)) : [...sel, ...groupIds];
          } else if (!sel.includes(hitId)) {
            sel = groupIds;
          }
          st.select(sel);
          if (hit.locked && sel.length === 1) return;
          startMove(sel, w, e);
        } else {
          gesture.current = { kind: "marquee", start: w, cur: w, base: e.shiftKey ? st.selection : [] };
          if (!e.shiftKey) st.select([]);
          useCanvasUi.setState({ gestureKind: "marquee", marquee: normRect(w, w) });
        }
        return;
      }
      case "pen":
        gesture.current = { kind: "draw", points: [[w.x, w.y, e.pressure || 0.5]] };
        useCanvasUi.setState({ gestureKind: "draw" });
        return;
      case "eraser":
        st.begin();
        gesture.current = { kind: "erase", last: w };
        eraseAt(w, w);
        return;
      case "image":
        pickImage(w);
        st.setTool("select");
        return;
      default:
        gesture.current = { kind: "create", start: w, cur: w };
        useCanvasUi.setState({ gestureKind: "create", create: normRect(w, w) });
    }
  };

  function startMove(sel: ID[], w: Pt, e: React.PointerEvent) {
    const st = useBoard.getState();
    const ids = new Set(sel.filter((id) => !st.elements[id]?.locked));
    // frames levam junto o que está dentro
    for (const id of [...ids]) {
      const el = st.elements[id];
      if (el?.type === "frame") frameChildren(el).forEach((c) => !st.elements[c].locked && ids.add(c));
    }
    st.begin();
    useCanvasUi.setState({ gestureKind: "move" });
    gesture.current = {
      kind: "move",
      start: w,
      ids: [...ids],
      orig: new Map([...ids].map((id) => [id, structuredClone(st.elements[id])])),
      moved: false,
      clientX: e.clientX,
      clientY: e.clientY,
      altCloned: false,
    };
  }

  function startArrow(w: Pt, start: Endpoint, fromId: ID | null, dotSide?: string) {
    const st = useBoard.getState();
    const el = makeElement("arrow", w.x, w.y, 1, 1, {
      ...DEFAULT_ARROW,
      ...arrowStyle(),
      start,
      end: { kind: "free", x: w.x, y: w.y },
      label: "",
      bends: [],
    });
    st.begin();
    st.add([el]);
    gesture.current = { kind: "arrow", id: el.id, start: w, fromElement: fromId, moved: false, viaDot: !!dotSide };
    dotSideRef.current = dotSide ?? "e";
    useCanvasUi.setState({ gestureKind: "arrow", hoverAttach: null });
  }

  function eraseAt(a: Pt, b: Pt) {
    const st = useBoard.getState();
    const r = ((st.toolOptions.eraserSize as number) ?? 16) / st.camera.zoom / 2;
    const { removed, upserts } = eraseSegment(st.elements, a, b, r);
    if (!removed.length && !upserts.length) return;
    st.mutate((d) => {
      removed.forEach((id) => delete d[id]);
      upserts.forEach((u) => (d[u.id] = u));
    });
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pinch.current;
    if (p) {
      const [a, b] = [...touches.current.values()];
      if (!b) return;
      const m = toLocal((a.x + b.x) / 2, (a.y + b.y) / 2);
      const z = Math.min(4, Math.max(0.01, (p.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / p.d));
      useBoard.getState().setCamera({ zoom: z, x: m.x - p.w.x * z, y: m.y - p.w.y * z });
      return;
    }
    const w = toWorld(e.clientX, e.clientY);
    setLastPointerWorld(w);
    const g = gesture.current;
    if (!g) {
      // ferramenta Seta parada: mostra onde a seta vai começar
      if (useBoard.getState().tool === "arrow") setHoverAttach(attachTargetAt(w, new Set(), e.ctrlKey));
      return;
    }
    const st = useBoard.getState();

    switch (g.kind) {
      case "pan":
        st.setCamera({ ...st.camera, x: g.cx + (e.clientX - g.sx), y: g.cy + (e.clientY - g.sy) });
        return;
      case "marquee": {
        g.cur = w;
        const r = normRect(g.start, w);
        const hits = Object.values(st.elements)
          .filter((el) => intersects(r, elementBounds(el, st.elements)) && !hiddenByFilter(el))
          .map((el) => el.id);
        const next = expandGroups([...new Set([...g.base, ...hits])]);
        if (next.length !== st.selection.length || next.some((id, i) => id !== st.selection[i])) st.select(next);
        useCanvasUi.setState({ marquee: r });
        return;
      }
      case "move": {
        if (!g.moved && Math.hypot(e.clientX - g.clientX, e.clientY - g.clientY) < 3) return;
        // Alt+arrastar duplica
        if (!g.moved && e.altKey && !g.altCloned) {
          const clones = cloneElements([...g.orig.values()], 0, 0);
          st.add(clones);
          g.orig = new Map(clones.map((c) => [c.id, structuredClone(c)]));
          g.ids = clones.map((c) => c.id);
          st.select(g.ids);
          g.altCloned = true;
        }
        g.moved = true;
        let dx = w.x - g.start.x;
        let dy = w.y - g.start.y;
        // guias inteligentes
        const moving = unionRects([...g.orig.values()].filter((el) => el.type !== "arrow").map((el) => ({ x: el.x + dx, y: el.y + dy, w: el.w, h: el.h })));
        // no toque não encaixa: o dedo é impreciso e o item ficava pulando entre as guias
        if (moving && !e.ctrlKey && e.pointerType !== "touch") {
          const snap = snapMove(moving, new Set(g.ids), st.elements, viewportWorld(st.camera, size.w, size.h), st.camera.zoom);
          dx += snap.dx;
          dy += snap.dy;
          setGuides(snap.guides);
        } else setGuides([]);
        st.mutate((d) => {
          for (const [id, o] of g.orig) {
            const cur = d[id];
            if (!cur) continue;
            if (o.type === "arrow" && cur.type === "arrow") {
              const mv = (ep: Endpoint): Endpoint => (ep.kind === "free" ? { kind: "free", x: ep.x + dx, y: ep.y + dy } : ep);
              d[id] = {
                ...cur,
                x: o.x + dx,
                y: o.y + dy,
                data: { ...cur.data, start: mv(o.data.start), end: mv(o.data.end), bends: (o.data.bends ?? []).map((p) => ({ x: p.x + dx, y: p.y + dy })) },
              };
            } else d[id] = { ...cur, x: o.x + dx, y: o.y + dy } as CanvasElement;
          }
        });
        return;
      }
      case "resize":
        doResize(g, w, e.shiftKey);
        return;
      case "draw": {
        const last = g.points[g.points.length - 1];
        const minDist = 1.5 / st.camera.zoom;
        if (Math.hypot(w.x - last[0], w.y - last[1]) >= minDist) {
          g.points.push([w.x, w.y, e.pressure || 0.5]);
          drawPathRef.current?.setAttribute("d", inkPath(g.points, (st.toolOptions.penSize as number) ?? 4));
        }
        return;
      }
      case "erase":
        eraseAt(g.last, w);
        g.last = w;
        return;
      case "create":
        g.cur = w;
        useCanvasUi.setState({ create: normRect(g.start, w) });
        return;
      case "arrow":
      case "arrowEnd": {
        const id = g.id;
        const which = g.kind === "arrow" ? "end" : g.which;
        if (g.kind === "arrow") g.moved = g.moved || Math.hypot(w.x - g.start.x, w.y - g.start.y) > 4 / st.camera.zoom;
        const a = st.elements[id];
        if (!a || a.type !== "arrow") return;
        // não deixa a seta nascer e morrer no mesmo item enquanto ainda está saindo dele
        const other = which === "end" ? a.data.start : a.data.end;
        const exclude = new Set<string>([id]);
        if (other.kind === "attached" && g.kind === "arrow") {
          const box = endpointBox(other, st.elements);
          if (!g.moved || (box && isInside(w, box))) exclude.add(other.taskId ? `${other.elementId}:${other.taskId}` : other.elementId);
        }
        // Alt: ponta solta; Ctrl: ponto exato dentro do item
        const hit = e.altKey ? null : attachTargetAt(w, exclude, e.ctrlKey);
        if (hit && !hit.anchor && other.kind === "attached" && other.elementId === hit.id && other.taskId === hit.taskId) {
          // seta do item para ele mesmo: precisa de lado fixo, senão vira um ponto
          const el = hitBox(hit, st.elements)!;
          let best = Infinity;
          for (const an of ANCHORS) {
            const d = Math.hypot(el.x + an[0] * el.w - w.x, el.y + an[1] * el.h - w.y);
            if (d < best) {
              best = d;
              hit.anchor = an;
            }
          }
        }
        setHoverAttach(hit);
        st.updateData(id, { [which]: hitToEndpoint(hit, w) } as never);
        return;
      }
      case "bend": {
        const a = st.elements[g.id];
        if (!a || a.type !== "arrow") return;
        const bends = [...(a.data.bends ?? [])];
        bends[g.index] = w;
        st.updateData(g.id, { bends } as never);
        return;
      }
    }
  };

  function doResize(g: Extract<Gesture, { kind: "resize" }>, w: Pt, shift: boolean) {
    const st = useBoard.getState();
    const { box, handle } = g;
    let x1 = box.x,
      y1 = box.y,
      x2 = box.x + box.w,
      y2 = box.y + box.h;
    if (handle.includes("w")) x1 = Math.min(w.x, x2 - 8);
    if (handle.includes("e")) x2 = Math.max(w.x, x1 + 8);
    if (handle.includes("n")) y1 = Math.min(w.y, y2 - 8);
    if (handle.includes("s")) y2 = Math.max(w.y, y1 + 8);
    if ((shift || g.keepRatio) && handle.length === 2) {
      const ratio = box.w / (box.h || 1);
      const nw = x2 - x1;
      const nh = y2 - y1;
      if (nw / ratio > nh) {
        const h = nw / ratio;
        if (handle.includes("n")) y1 = y2 - h;
        else y2 = y1 + h;
      } else {
        const ww = nh * ratio;
        if (handle.includes("w")) x1 = x2 - ww;
        else x2 = x1 + ww;
      }
    }
    if (g.crop) {
      const o = g.orig.get(g.crop);
      if (o?.type === "image") st.mutate((d) => void (d[o.id] = cropTo(o, x1, y1, x2, y2)));
      return;
    }
    const sx = (x2 - x1) / (box.w || 1);
    const sy = (y2 - y1) / (box.h || 1);
    const mapX = (x: number) => x1 + (x - box.x) * sx;
    const mapY = (y: number) => y1 + (y - box.y) * sy;
    st.mutate((d) => {
      for (const [id, o] of g.orig) {
        if (!d[id] || o.locked) continue;
        if (o.type === "arrow") {
          const mp = (ep: Endpoint): Endpoint => (ep.kind === "free" ? { kind: "free", x: mapX(ep.x), y: mapY(ep.y) } : ep);
          d[id] = { ...o, data: { ...o.data, start: mp(o.data.start), end: mp(o.data.end), bends: (o.data.bends ?? []).map((p) => ({ x: mapX(p.x), y: mapY(p.y) })) } };
          continue;
        }
        const n = { ...o, x: mapX(o.x), y: mapY(o.y), w: Math.max(8, o.w * sx), h: Math.max(8, o.h * sy) } as CanvasElement;
        if (n.type === "ink" && o.type === "ink") {
          n.data = { ...o.data, points: o.data.points.map(([px, py, pr]) => [px * sx, py * sy, pr]) };
        }
        if (n.type === "text" && o.type === "text") {
          if (g.orig.size === 1 && handle.length === 2) {
            // canto: escala a fonte (e a largura junto), a altura segue o texto
            const k = sx;
            n.data = { ...o.data, fontSize: Math.max(4, Math.round(o.data.fontSize * k * 10) / 10) };
            n.w = Math.max(TEXT_MIN_W, o.w * k);
            if (o.data.minH) n.data.minH = o.data.minH * k;
          } else if (handle === "e" || handle === "w") {
            // lateral: fixa a largura; o texto quebra linha nela
            n.data = { ...o.data, autoWidth: false };
            n.w = Math.max(TEXT_MIN_W, n.w);
          } else if (handle === "n" || handle === "s") {
            // cima/baixo: altura escolhida à mão (espaço extra abaixo do texto); nunca menor que o texto
            n.w = o.w;
            n.data = { ...o.data, minH: n.h };
          }
          n.h = Math.max(textHeight(n.data, n.w), n.data.minH ?? 0);
          if (g.orig.size === 1) {
            if (handle.includes("w")) n.x = o.x + o.w - n.w;
            if (handle.includes("n")) n.y = o.y + o.h - n.h;
            else if (handle.length === 2 || handle === "e" || handle === "w") n.y = o.y;
          }
        }
        d[id] = n;
      }
    });
  }

  const onPointerUp = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    if (pinch.current) {
      if (touches.current.size < 2) pinch.current = null; // o dedo que sobrar não faz nada até soltar
      try {
        ref.current?.releasePointerCapture(e.pointerId);
      } catch {
        /* ok */
      }
      return;
    }
    const g = gesture.current;
    gesture.current = null;
    useCanvasUi.setState({ gestureKind: null, marquee: null, create: null, guides: [], hoverAttach: null });
    try {
      ref.current?.releasePointerCapture(e.pointerId);
    } catch {
      /* ok */
    }
    if (!g) return;
    const st = useBoard.getState();
    const w = toWorld(e.clientX, e.clientY);

    switch (g.kind) {
      case "move": {
        if (!g.moved) {
          st.cancel();
          // clique simples em item já selecionado dentro de multi-seleção: seleciona só ele
          const target = (e.target as HTMLElement).closest("[data-el-id]") as HTMLElement | null;
          const id = target?.dataset.elId;
          if (id && !e.shiftKey && st.selection.length > 1) st.select(expandGroups([id]));
          break;
        }
        // cartão de tarefa solto sobre o kanban: entra no kanban
        if (g.ids.length === 1) {
          const el = st.elements[g.ids[0]];
          if (el?.type === "taskCard") {
            const col = kanbanColumnAt(e.clientX, e.clientY);
            if (col) {
              st.cancel();
              useData.getState().moveTask(el.data.taskId, col.status, col.beforeId);
              st.remove([el.id]);
              break;
            }
          }
        }
        st.commit();
        break;
      }
      case "resize":
      case "erase":
      case "bend":
        st.commit();
        break;
      case "arrowEnd":
        st.commit();
        break;
      case "arrow": {
        const a = st.elements[g.id];
        if (!g.moved && a?.type === "arrow") {
          if (g.fromElement && g.viaDot) {
            // clique na bolinha: cria uma cópia ligada ao lado
            const src = st.elements[g.fromElement];
            st.remove([g.id]);
            if (src) connectDuplicate(src, dotSideRef.current);
          } else st.remove([g.id]);
          st.commit();
          break;
        }
        st.commit();
        st.select([g.id]);
        if (st.tool === "arrow") st.setTool("select");
        break;
      }
      case "draw": {
        const pts = g.points;
        if (pts.length < 2) pts.push([pts[0][0] + 0.1, pts[0][1] + 0.1, pts[0][2]]);
        const size = (st.toolOptions.penSize as number) ?? 4;
        let x1 = Infinity,
          y1 = Infinity,
          x2 = -Infinity,
          y2 = -Infinity;
        for (const [x, y] of pts) {
          x1 = Math.min(x1, x);
          y1 = Math.min(y1, y);
          x2 = Math.max(x2, x);
          y2 = Math.max(y2, y);
        }
        const ox = x1 - size;
        const oy = y1 - size;
        const el = makeElement("ink", ox, oy, x2 - x1 + size * 2, y2 - y1 + size * 2, {
          points: pts.map(([x, y, p]) => [x - ox, y - oy, p]),
          color: (st.toolOptions.penColor as string) ?? "#1f1f1f",
          size,
        });
        st.add([el]);
        drawPathRef.current?.setAttribute("d", "");
        break;
      }
      case "create":
        createAt(normRect(g.start, w), Math.hypot(w.x - g.start.x, w.y - g.start.y) * st.camera.zoom > 8);
        break;
      case "marquee":
      case "pan":
        break;
    }
  };

  function createAt(r: Rect, dragged: boolean) {
    const st = useBoard.getState();
    const c = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    const sized = (dw: number, dh: number): Rect => (dragged ? r : { x: c.x - dw / 2, y: c.y - dh / 2, w: dw, h: dh });
    let el: CanvasElement | null = null;
    switch (st.tool) {
      case "sticky": {
        const b = sized(200, 200);
        el = makeElement("sticky", b.x, b.y, b.w, b.h, { text: "", color: (st.toolOptions.stickyColor as string) ?? "#ffe670" });
        break;
      }
      case "text": {
        // arrastado: largura fixa (quebra linha); um clique: a largura acompanha o texto
        const b = dragged ? r : { x: r.x, y: r.y - 20, w: 120, h: 34 };
        el = makeElement("text", b.x, b.y, Math.max(b.w, TEXT_MIN_W), 34, { text: "", color: "#1f1f1f", fontSize: 28, align: "left", autoWidth: !dragged });
        break;
      }
      case "shape": {
        const b = sized(220, 140);
        el = makeElement("shape", b.x, b.y, b.w, b.h, {
          shape: (st.toolOptions.shape as "rect" | "round" | "ellipse") ?? "rect",
          text: "",
          fill: "#ffffff",
          stroke: "#2b2b2b",
          strokeWidth: 2,
          textColor: "#1f1f1f",
        });
        break;
      }
      case "frame": {
        const b = sized(800, 560);
        el = makeElement("frame", b.x, b.y, b.w, b.h, { title: "Frame", color: "rgba(255,255,255,0.6)" });
        break;
      }
      case "table": {
        const b = sized(480, 200);
        el = makeElement("table", b.x, b.y, b.w, b.h, {
          rows: [
            ["", "", ""],
            ["", "", ""],
            ["", "", ""],
          ],
          colWidths: [160, 160, 160],
        });
        break;
      }
    }
    if (!el) return;
    st.add([el]);
    if (el.type === "frame") {
      // frame fica atrás do conteúdo
      st.sendToBack([el.id]);
    }
    st.select([el.id]);
    st.setTool("select");
    if (el.type === "sticky" || el.type === "text" || el.type === "shape") st.setEditing(el.id);
  }

  function connectDuplicate(src: CanvasElement, side: string) {
    const st = useBoard.getState();
    const gap = 100;
    const dx = side === "e" ? src.w + gap : side === "w" ? -(src.w + gap) : 0;
    const dy = side === "s" ? src.h + gap : side === "n" ? -(src.h + gap) : 0;
    const [copy] = cloneElements([src], dx, dy);
    if ("text" in copy.data) (copy.data as { text: string }).text = "";
    if (copy.type === "taskCard") return; // não duplica tarefas
    const arrow = makeElement("arrow", 0, 0, 1, 1, {
      ...DEFAULT_ARROW,
      ...arrowStyle(),
      start: { kind: "attached", elementId: src.id },
      end: { kind: "attached", elementId: copy.id },
      label: "",
      bends: [],
    });
    st.add([copy, arrow]);
    st.select([copy.id]);
    if (copy.type === "sticky" || copy.type === "shape" || copy.type === "text") st.setEditing(copy.id);
  }

  const onDoubleClick = (e: React.MouseEvent) => {
    // o canvas captura o ponteiro no pointerdown, então e.target pode ser o próprio canvas:
    // o que vale é o que está de fato embaixo do mouse
    const target = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null) ?? (e.target as HTMLElement);
    if (target.closest("[data-interactive]") || target.closest(".np-overlay-ui, [data-handle], [data-connect]")) return;
    const st = useBoard.getState();
    let id = (target.closest("[data-el-id]") as HTMLElement | null)?.dataset.elId;
    if (!id) {
      // dentro da caixa do elemento selecionado (ex.: área vazia de um texto) também conta
      const p = toWorld(e.clientX, e.clientY);
      id = st.selection
        .map((x) => st.elements[x])
        .find((x) => x && x.type !== "arrow" && p.x >= x.x && p.x <= x.x + x.w && p.y >= x.y && p.y <= x.y + x.h)?.id;
    }
    const el = id ? st.elements[id] : null;
    if (el) {
      if (el.locked) return;
      if (["sticky", "text", "shape", "frame", "arrow"].includes(el.type)) {
        st.select([el.id]);
        st.setEditing(el.id);
      } else if (el.type === "taskCard") useUi.getState().openTask(el.data.taskId);
      else if (el.type === "portal") useUi.getState().openBoard(el.data.targetBoardId);
      else if (el.type === "image") {
        st.select([el.id]);
        setCropping(el.id);
      }
      return;
    }
    if (st.tool === "select") {
      const w = toWorld(e.clientX, e.clientY);
      const s = makeElement("sticky", w.x - 100, w.y - 100, 200, 200, { text: "", color: (st.toolOptions.stickyColor as string) ?? "#ffe670" });
      st.add([s]);
      st.select([s.id]);
      st.setEditing(s.id);
    }
  };

  // ---------- botão direito ----------
  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const target = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null) ?? (e.target as HTMLElement);
    if (target.closest("[data-interactive]") || target.closest(".np-overlay-ui")) return;
    const st = useBoard.getState();
    if (st.editingId) st.setEditing(null);
    const id = (target.closest("[data-el-id]") as HTMLElement | null)?.dataset.elId;
    if (id && st.elements[id] && !st.selection.includes(id)) st.select(expandGroups([id]));
    if (!id) st.select([]);
    openCtxMenu(e.clientX, e.clientY, toWorld(e.clientX, e.clientY));
  };

  // ---------- arrastar arquivos (imagens) ----------
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    // ferramenta arrastada da barra
    const toolId = e.dataTransfer.getData("application/x-np-tool");
    if (toolId) {
      const p = toWorld(e.clientX, e.clientY);
      useBoard.getState().setTool(toolId as never);
      createAt({ x: p.x, y: p.y, w: 0, h: 0 }, false);
      return;
    }
    const files = Array.from(e.dataTransfer.files);
    let p = toWorld(e.clientX, e.clientY);
    const { insertImageFile } = await import("./ops");
    for (const f of files) {
      if (f.type.startsWith("image/")) {
        await insertImageFile(f, p);
        p = { x: p.x + 40, y: p.y + 40 };
      }
    }
  };

  // ---------- render ----------
  const camera = useBoard.getState().camera;
  const view = viewportWorld(camera, size.w, size.h);
  // margem de 1 viewport: cobre o pan até a próxima mudança de faixa (cullKey)
  const margin = Math.max(view.w, view.h);
  const cull: Rect = { x: view.x - margin, y: view.y - margin, w: view.w + margin * 2, h: view.h + margin * 2 };
  const sorted = sortedElements(elements);
  const visible = sorted.filter((el) => el.type !== "arrow" && intersects(cull, el));
  const maxZ = sorted.length ? sorted[sorted.length - 1].z : 0;
  // zoom por faixa (para widgets que queiram simplificar em zoom baixo)
  const zoomLevel = Math.pow(2, Math.round(Math.log2(camera.zoom) * 3) / 3);
  const selSet = new Set(selection);

  const filtering = useImageFilter((s) => !!s.tagId);
  const cursor =
    gestureKind === "pan"
      ? "grabbing"
      : spaceDown || tool === "hand"
        ? "grab"
        : tool === "pen"
          ? "crosshair"
          : tool === "eraser"
            ? "cell"
            : tool === "select"
              ? "default"
              : "crosshair";


  return (
    <div
      ref={ref}
      className={`np-canvas${filtering ? " is-filtering" : ""}`}
      data-canvas
      style={{ cursor }}
      onPointerDownCapture={onPointerDownCapture}
      onPointerDown={onPointerDown}
      // botão do meio: impede o "autoscroll" do navegador (rouba o mouse)
      onMouseDownCapture={(e) => e.button === 1 && e.preventDefault()}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
      onContextMenu={onContextMenu}
      onAuxClick={(e) => e.preventDefault()}
    >
      <div className="np-world" ref={worldRef}>
        {visible.map((el) => (
          <ElementView key={el.id} el={el} selected={selSet.has(el.id)} editing={editingId === el.id} flash={flashId === el.id} zoom={zoomLevel} />
        ))}
        <ErrorBoundary name="setas" silent>
          <ArrowLayer view={cull} zIndex={maxZ + 1} />
        </ErrorBoundary>
        <FilterCluster zIndex={maxZ + 3} />
        <svg className="np-arrow-layer" style={{ zIndex: maxZ + 2, display: gestureKind === "draw" ? undefined : "none" }} width={1} height={1}>
          <path ref={drawPathRef} fill={(useBoard.getState().toolOptions.penColor as string) ?? "#1f1f1f"} />
        </svg>
      </div>
      <ContextMenu />
      <ImageFilterBar />
      <Overlay arrowGesture={gesture.current?.kind === "arrow" || gesture.current?.kind === "arrowEnd"} />
    </div>
  );
}

function gridBackground(grid: string, cam: { x: number; y: number; zoom: number }): React.CSSProperties {
  if (grid === "none") return {};
  let step = 32 * cam.zoom;
  while (step < 14) step *= 4;
  while (step > 120) step /= 4;
  const pos = `${cam.x % step}px ${cam.y % step}px`;
  if (grid === "dots") {
    return {
      backgroundImage: `radial-gradient(circle, var(--grid) ${Math.max(1, Math.min(1.6, step / 20))}px, transparent 0)`,
      backgroundSize: `${step}px ${step}px`,
      backgroundPosition: pos,
    };
  }
  return {
    backgroundImage: `linear-gradient(var(--grid) 1px, transparent 1px), linear-gradient(90deg, var(--grid) 1px, transparent 1px)`,
    backgroundSize: `${step}px ${step}px`,
    backgroundPosition: pos,
  };
}

// ---------------- camada de seleção (coordenadas de tela) ----------------

function Overlay({ arrowGesture }: { arrowGesture: boolean }) {
  const camera = useBoard((s) => s.camera);
  const elements = useBoard((s) => s.elements);
  const selection = useBoard((s) => s.selection);
  const tool = useBoard((s) => s.tool);
  const editing = useBoard((s) => !!s.editingId);
  const { gestureKind, marquee, create: createRect, guides, hoverAttach } = useCanvasUi();
  useTaskRects((s) => s.version); // pontas presas a cartões acompanham rolagem/reordenação
  void arrowGesture;
  const toS = (p: Pt) => worldToScreen(camera, p.x, p.y);
  const sel = selection.map((id) => elements[id]).filter(Boolean);
  const single = sel.length === 1 ? sel[0] : null;
  const liveText = useLiveTextBox((s) => s.box);
  // texto em edição: a moldura acompanha o que está sendo digitado
  const box = single && liveText?.id === single.id ? liveText : unionRects(sel.map((el) => elementBounds(el, elements)));
  const moving = gestureKind === "move" || gestureKind === "draw";
  const showHandles = box && !moving && tool === "select" && !(single?.type === "arrow") && !sel.every((el) => el.locked);

  let selRect: Rect | null = null;
  if (box) {
    const a = toS({ x: box.x, y: box.y });
    selRect = { x: a.x, y: a.y, w: box.w * camera.zoom, h: box.h * camera.zoom };
  }

  const items: React.ReactNode[] = [];

  // contorno de cada selecionado (multi)
  if (sel.length > 1) {
    for (const el of sel) {
      if (el.type === "arrow") continue;
      const a = toS(el);
      items.push(<div key={"o" + el.id} className="np-sel-outline" style={{ left: a.x, top: a.y, width: el.w * camera.zoom, height: el.h * camera.zoom }} />);
    }
  }

  if (selRect && !(single?.type === "arrow")) {
    items.push(<div key="box" className={`np-sel-box${sel.some((e) => e.locked) ? " is-locked" : ""}`} style={{ left: selRect.x, top: selRect.y, width: selRect.w, height: selRect.h }} />);
  }

  if (showHandles && selRect) {
    for (const h of HANDLES) {
      const x = selRect.x + (h.includes("w") ? 0 : h.includes("e") ? selRect.w : selRect.w / 2);
      const y = selRect.y + (h.includes("n") ? 0 : h.includes("s") ? selRect.h : selRect.h / 2);
      items.push(<div key={h} data-handle={h} className={`np-handle np-handle-${h}`} style={{ left: x, top: y }} />);
    }
  }

  // bolinhas de conexão
  if (single && !moving && !editing && tool === "select" && !single.locked && !["arrow", "ink", "kanban", "weekly", "calendar", "taskTree", "budget", "weekGoals", "frame"].includes(single.type) && selRect) {
    const off = 22;
    const dots: [string, number, number][] = [
      ["n", selRect.x + selRect.w / 2, selRect.y - off],
      ["e", selRect.x + selRect.w + off, selRect.y + selRect.h / 2],
      ["s", selRect.x + selRect.w / 2, selRect.y + selRect.h + off],
      ["w", selRect.x - off, selRect.y + selRect.h / 2],
    ];
    for (const [k, x, y] of dots) items.push(<div key={"c" + k} data-connect={k} className="np-connect-dot" style={{ left: x, top: y }} title="Arraste para criar seta; clique para criar um item ligado" />);
  }

  // pontas e quebras da seta selecionada
  if (single?.type === "arrow" && !moving) {
    const g = arrowGeometry(single, elements);
    const s = toS(g.start);
    const e = toS(g.end);
    items.push(<div key="as" data-arrow-end="start" className="np-arrow-end" style={{ left: s.x, top: s.y }} />);
    items.push(<div key="ae" data-arrow-end="end" className="np-arrow-end" style={{ left: e.x, top: e.y }} />);
    const bends = single.data.bends ?? [];
    bends.forEach((b, i) => {
      const p = toS(b);
      items.push(<div key={"b" + i} data-bend={i} className="np-bend" style={{ left: p.x, top: p.y }} />);
    });
    if (single.data.route !== "elbow") {
      // alças "+" no meio de cada trecho para criar quebra
      const pts = [g.start, ...bends, g.end];
      for (let i = 0; i < pts.length - 1; i++) {
        const m = toS({ x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 });
        items.push(<div key={"bn" + i} data-bend={i} data-bend-new="1" className="np-bend is-new" style={{ left: m.x, top: m.y }} />);
      }
    }
  }

  const aiming = gestureKind === "arrow" || gestureKind === "arrowEnd" || (tool === "arrow" && !gestureKind);
  const box2 = aiming && hoverAttach ? hitBox(hoverAttach, elements) : null;
  if (aiming && hoverAttach && box2) {
    const el = box2;
    const a = toS(el);
    const auto = !hoverAttach.anchor;
    items.push(<div key="ha" className={`np-attach-hint${auto ? " is-auto" : ""}`} style={{ left: a.x, top: a.y, width: el.w * camera.zoom, height: el.h * camera.zoom }} />);
    for (const [ax, ay] of ANCHORS) {
      const p = toS({ x: el.x + ax * el.w, y: el.y + ay * el.h });
      const on = hoverAttach.anchor?.[0] === ax && hoverAttach.anchor?.[1] === ay;
      items.push(<div key={`an${ax}${ay}`} className={`np-anchor-dot${on ? " is-on" : ""}`} style={{ left: p.x, top: p.y }} />);
    }
    if (hoverAttach.exact && hoverAttach.anchor) {
      const p = toS({ x: el.x + hoverAttach.anchor[0] * el.w, y: el.y + hoverAttach.anchor[1] * el.h });
      items.push(<div key="anx" className="np-anchor-dot is-on" style={{ left: p.x, top: p.y }} />);
    }
  }

  if (marquee) {
    const r = normRect(toS(marquee), toS({ x: marquee.x + marquee.w, y: marquee.y + marquee.h }));
    items.push(<div key="mq" className="np-marquee" style={{ left: r.x, top: r.y, width: r.w, height: r.h }} />);
  }
  if (createRect) {
    const r = normRect(toS(createRect), toS({ x: createRect.x + createRect.w, y: createRect.y + createRect.h }));
    if (r.w > 8 || r.h > 8) items.push(<div key="cr" className="np-marquee is-create" style={{ left: r.x, top: r.y, width: r.w, height: r.h }} />);
  }

  for (const [i, gd] of guides.entries()) {
    if (gd.axis === "x") {
      const a = toS({ x: gd.pos, y: gd.from });
      items.push(<div key={"g" + i} className={`np-guide v${gd.gap ? " gap" : ""}`} style={{ left: a.x, top: a.y, height: (gd.to - gd.from) * camera.zoom }} />);
    } else {
      const a = toS({ x: gd.from, y: gd.pos });
      items.push(<div key={"g" + i} className={`np-guide h${gd.gap ? " gap" : ""}`} style={{ left: a.x, top: a.y, width: (gd.to - gd.from) * camera.zoom }} />);
    }
  }

  return <div className="np-overlay">{items}</div>;
}

