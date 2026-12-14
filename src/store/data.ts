// Dados globais (fora do canvas): quadros, tarefas, tags, eventos, lembretes, sons, configurações.
// Cada alteração é enviada para a conta autenticada no Supabase.
import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { db } from "../lib/db";
import { recordTasks, useBoard } from "./board";
import { useCloud, waitForCloudWrites } from "./cloud";
import { useUi } from "./ui";
import { uid } from "../lib/ids";
import { nowSeconds, today, weekEnd } from "../lib/dates";
import {
  Board,
  CalEvent,
  CanvasElement,
  DEFAULT_SETTINGS,
  DEFAULT_TASK_REMINDERS,
  EMPTY_FILTERS,
  ID,
  Reminder,
  ReminderPreset,
  Settings,
  Sound,
  Tag,
  Task,
  TaskStatus,
} from "../types";

export const TAG_COLORS = {
  ICAD: "#ff9f9f",
  NAND: "#79e08f",
  UPB: "#c2b5ff",
  PESSOAL: "#ffe670",
};

interface DataState {
  ready: boolean;
  boards: Record<ID, Board>;
  tasks: Record<ID, Task>;
  tags: Record<ID, Tag>;
  events: Record<ID, CalEvent>;
  reminders: Record<ID, Reminder>;
  sounds: Record<ID, Sound>;
  settings: Settings;
  /** próximo disparo de cada lembrete, calculado no Rust */
  reminderNext: Record<ID, string | null>;

  init(): Promise<void>;
  refresh(): Promise<void>;

  // quadros
  createBoard(name: string, kind?: Board["kind"]): Board;
  updateBoard(id: ID, patch: Partial<Board>): void;
  deleteBoard(id: ID): Promise<void>;

  // tarefas
  /** Cria a tarefa e os lembretes relativos ao prazo (`reminders`; ausente = padrão do quadro de origem). */
  createTask(partial: Partial<Task> & { title: string }, reminders?: ReminderPreset[]): Task;
  updateTask(id: ID, patch: Partial<Task>): void;
  deleteTask(id: ID): void;
  moveTask(id: ID, status: TaskStatus, beforeId?: ID | null): void;
  /**
   * Reordena um dia do planner. `keys` = itens do dia na ordem da tela ("t:<tarefa>" / "e:<evento>");
   * `moved` entra antes de `beforeKey` (null = no fim). Uma tarefa vinda de outro dia passa a ser planejada nele.
   */
  planDay(day: string, keys: string[], moved: string, beforeKey: string | null): void;
  /** aplica um estado salvo de tarefas (desfazer/refazer) sem registrar histórico */
  applyTaskSnapshot(snap: Map<ID, Task | null>): void;

  // tags
  upsertTag(tag: Partial<Tag> & { name: string }): Tag;
  deleteTag(id: ID): void;

  // eventos
  upsertEvent(ev: Partial<CalEvent> & { title: string; date: string }): CalEvent;
  deleteEvent(id: ID): void;

  // lembretes
  upsertReminder(r: Partial<Reminder> & { title: string }): Reminder;
  deleteReminder(id: ID): void;
  reloadReminders(): Promise<void>;

  // sons
  upsertSound(s: Sound): void;
  deleteSound(id: ID): void;

  updateSettings(patch: Partial<Settings>): void;
}

const byId = <T extends { id: ID }>(rows: T[]) => Object.fromEntries(rows.map((r) => [r.id, r])) as Record<ID, T>;

const logErr = (e: unknown) => console.error("[nandplanner] erro ao salvar", e);

export const useData = create<DataState>((set, get) => ({
  ready: false,
  boards: {},
  tasks: {},
  tags: {},
  events: {},
  reminders: {},
  sounds: {},
  settings: DEFAULT_SETTINGS,
  reminderNext: {},

  init() {
    // StrictMode chama efeitos duas vezes: inicializa só uma vez.
    initPromise ??= doInit().catch((e) => { initPromise = null; throw e; });
    return initPromise;
  },
  async refresh() {
    const before = get();
    if (!before.ready || useCloud.getState().pending) return;
    const currentBoard = useBoard.getState().boardId;
    const elementsBefore = useBoard.getState().elements;
    const [boards, tasks, tags, events, reminders, sounds, settings, elements] = await Promise.all([
      db.list<Board>("boards"), db.list<Task>("tasks"), db.list<Tag>("tags"),
      db.list<CalEvent>("events"), db.list<Reminder>("reminders"), db.list<Sound>("sounds"),
      db.list<Settings>("settings"), currentBoard ? db.list<CanvasElement>("elements", currentBoard) : Promise.resolve([]),
    ]);
    const after = get();
    if (useCloud.getState().pending || useBoard.getState().boardId !== currentBoard || useBoard.getState().elements !== elementsBefore ||
        before.boards !== after.boards || before.tasks !== after.tasks || before.events !== after.events ||
        before.reminders !== after.reminders || before.tags !== after.tags || before.sounds !== after.sounds || before.settings !== after.settings) return;
    if (currentBoard && !useBoard.getState().applyRemote(elements)) return;
    set({ boards: byId(boards), tasks: byId(tasks), tags: byId(tags), events: byId(events),
      reminders: byId(reminders), sounds: byId(sounds), settings: { ...DEFAULT_SETTINGS, ...settings.find((s) => s.id === "app") } });
    if (currentBoard && !boards.some((b) => b.id === currentBoard)) {
      const fallback = boards.find((b) => b.kind === "home") ?? boards[0];
      if (fallback) await useUi.getState().openBoard(fallback.id, { replace: true });
      else useBoard.setState({ boardId: null, selection: [], undoStack: [], redoStack: [] });
    }
    const next = await invoke<Record<ID, string | null>>("reminders_next");
    set({ reminderNext: next });
    useCloud.setState({ error: null });
  },

  // ---------- quadros ----------
  createBoard(name, kind = "project") {
    const now = nowSeconds();
    const b: Board = {
      id: uid(),
      name,
      kind,
      camera: { x: 0, y: 0, zoom: 1 },
      grid: "dots",
      createdAt: now,
      updatedAt: now,
    };
    set((s) => ({ boards: { ...s.boards, [b.id]: b } }));
    db.put("boards", [b]).catch(logErr);
    return b;
  },
  updateBoard(id, patch) {
    const cur = get().boards[id];
    if (!cur) return;
    const b = { ...cur, ...patch, updatedAt: nowSeconds() };
    set((s) => ({ boards: { ...s.boards, [id]: b } }));
    db.put("boards", [b]).catch(logErr);
  },
  async deleteBoard(id) {
    const boards = { ...get().boards };
    delete boards[id];
    set({ boards });
    // lembretes que levavam a itens deste quadro continuam valendo, mas sem destino
    for (const r of Object.values(get().reminders))
      if (r.target.kind === "element" && r.target.boardId === id) get().upsertReminder({ id: r.id, title: r.title, target: { kind: "none" } });
    await db.delete("boards", [id]);
    await db.deleteByParent("elements", id);
  },

  // ---------- tarefas ----------
  createTask(partial, reminders) {
    const now = nowSeconds();
    const status = partial.status ?? "backlog";
    const maxOrder = Math.max(0, ...Object.values(get().tasks).filter((t) => t.status === status).map((t) => t.order));
    const t: Task = {
      id: uid(),
      notes: "",
      status,
      order: maxOrder + 1,
      tagIds: [],
      due: null,
      dueTime: null,
      plannedDay: null,
      doneAt: null,
      createdAt: now,
      updatedAt: now,
      ...partial,
    };
    set((s) => ({ tasks: { ...s.tasks, [t.id]: t } }));
    const presets = reminders ?? boardReminderPresets(t.sourceBoardId);
    const rems: Reminder[] = presets.map((p) => ({
      id: uid(),
      title: "",
      target: { kind: "task", id: t.id },
      at: null,
      relative: { days: p.days, time: p.time },
      repeat: "none",
      notify: true,
      fullscreen: false,
      sound: true,
      soundId: null,
      enabled: true,
      lastFired: null,
      snoozedUntil: null,
      createdAt: now,
    }));
    if (rems.length) set((s) => ({ reminders: { ...s.reminders, ...byId(rems) } }));
    db.put("tasks", [t])
      .then(() => db.put("reminders", rems))
      .then(() => (rems.length ? get().reloadReminders() : undefined))
      .catch(logErr);
    recordTasks(new Map([[t.id, null]]));
    return t;
  },
  updateTask(id, patch) {
    const cur = get().tasks[id];
    if (!cur) return;
    const t: Task = { ...cur, ...patch, updatedAt: nowSeconds() };
    if (patch.status && patch.status !== cur.status) {
      t.doneAt = patch.status === "feito" ? nowSeconds() : null;
    }
    // mudou de dia no planner por outro caminho: a ordem do dia antigo não vale mais (vai para o fim)
    if ("plannedDay" in patch && patch.plannedDay !== cur.plannedDay && !("plannerOrder" in patch)) t.plannerOrder = null;
    set((s) => ({ tasks: { ...s.tasks, [id]: t } }));
    db.put("tasks", [t]).catch(logErr);
    recordTasks(new Map([[id, cur]]));
    // prazo mudou: lembretes relativos mudam de horário
    if ("due" in patch || "status" in patch) get().reloadReminders().catch(logErr);
  },
  deleteTask(id) {
    const tasks = { ...get().tasks };
    const cur = tasks[id];
    delete tasks[id];
    set({ tasks });
    if (cur) recordTasks(new Map([[id, cur]]));
    db.delete("tasks", [id]).catch(logErr);
    // remove lembretes ligados
    const rems = Object.values(get().reminders).filter((r) => r.target.kind === "task" && r.target.id === id);
    rems.forEach((r) => get().deleteReminder(r.id));
  },
  moveTask(id, status, beforeId) {
    const all = Object.values(get().tasks)
      .filter((t) => t.status === status && t.id !== id)
      .sort((a, b) => a.order - b.order);
    const idx = beforeId ? all.findIndex((t) => t.id === beforeId) : -1;
    const insertAt = idx === -1 ? all.length : idx;
    const ordered = [...all.slice(0, insertAt), get().tasks[id], ...all.slice(insertAt)].filter(Boolean);
    const now = nowSeconds();
    const changed: Task[] = [];
    const tasks = { ...get().tasks };
    ordered.forEach((t, i) => {
      const order = i + 1;
      if (t.id === id) {
        const cur = tasks[id];
        const nt: Task = {
          ...cur,
          status,
          order,
          updatedAt: now,
          doneAt: status === "feito" ? cur.doneAt ?? now : null,
        };
        // ir para "Hoje" (vindo do backlog/fazendo) planeja para hoje: planner e calendário acompanham
        if (status === "hoje" && cur.status !== "hoje" && cur.status !== "feito" && cur.plannedDay !== today()) {
          nt.plannedDay = today();
          nt.plannerOrder = null;
        }
        tasks[id] = nt;
        changed.push(nt);
      } else if (t.order !== order) {
        tasks[t.id] = { ...t, order };
        changed.push(tasks[t.id]);
      }
    });
    const prev = get().tasks;
    set({ tasks });
    db.put("tasks", changed).catch(logErr);
    recordTasks(new Map(changed.map((t) => [t.id, prev[t.id] ?? null])));
    get().reloadReminders().catch(logErr);
  },
  planDay(day, keys, moved, beforeKey) {
    const rest = keys.filter((k) => k !== moved);
    const idx = beforeKey ? rest.indexOf(beforeKey) : -1;
    rest.splice(idx === -1 ? rest.length : idx, 0, moved);
    const prev = get().tasks;
    const tasks = { ...prev };
    const events = { ...get().events };
    const now = nowSeconds();
    const changed: Task[] = [];
    const changedEv: CalEvent[] = [];
    rest.forEach((k, i) => {
      const id = k.slice(2);
      if (k.startsWith("e:")) {
        const ev = events[id];
        if (!ev || ev.plannerOrder === i) return;
        events[id] = { ...ev, plannerOrder: i };
        changedEv.push(events[id]);
        return;
      }
      const cur = tasks[id];
      if (!cur || (cur.plannerOrder === i && cur.plannedDay === day)) return;
      tasks[id] = { ...cur, plannedDay: day, plannerOrder: i, updatedAt: now };
      changed.push(tasks[id]);
    });
    if (changed.length) {
      set({ tasks });
      db.put("tasks", changed).catch(logErr);
      recordTasks(new Map(changed.map((t) => [t.id, prev[t.id] ?? null])));
    }
    if (changedEv.length) {
      set({ events });
      db.put("events", changedEv).catch(logErr);
    }
  },
  applyTaskSnapshot(snap) {
    const tasks = { ...get().tasks };
    const puts: Task[] = [];
    const dels: ID[] = [];
    for (const [id, t] of snap) {
      if (t) {
        tasks[id] = structuredClone(t);
        puts.push(tasks[id]);
      } else {
        delete tasks[id];
        dels.push(id);
      }
    }
    set({ tasks });
    db.put("tasks", puts).catch(logErr);
    db.delete("tasks", dels).catch(logErr);
    get().reloadReminders().catch(logErr);
  },

  // ---------- tags ----------
  upsertTag(tag) {
    const cur = tag.id ? get().tags[tag.id] : undefined;
    const t: Tag = {
      color: "#dddddd",
      order: Object.keys(get().tags).length,
      ...cur,
      ...tag,
      id: tag.id ?? uid(),
    } as Tag;
    set((s) => ({ tags: { ...s.tags, [t.id]: t } }));
    db.put("tags", [t]).catch(logErr);
    return t;
  },
  deleteTag(id) {
    // a tag e as subtags dela
    const ids = [id, ...Object.values(get().tags).filter((t) => t.parentId === id).map((t) => t.id)];
    const tags = { ...get().tags };
    ids.forEach((x) => delete tags[x]);
    set({ tags });
    db.delete("tags", ids).catch(logErr);
    const affected = Object.values(get().tasks).filter((t) => t.tagIds.some((x) => ids.includes(x)));
    affected.forEach((t) => get().updateTask(t.id, { tagIds: t.tagIds.filter((x) => !ids.includes(x)) }));
  },

  // ---------- eventos ----------
  upsertEvent(ev) {
    const cur = ev.id ? get().events[ev.id] : undefined;
    const e: CalEvent = {
      allDay: true,
      createdAt: nowSeconds(),
      ...cur,
      ...ev,
      id: ev.id ?? uid(),
    } as CalEvent;
    set((s) => ({ events: { ...s.events, [e.id]: e } }));
    db.put("events", [e]).then(() => syncEventReminder(e)).catch(logErr);
    return e;
  },
  deleteEvent(id) {
    const events = { ...get().events };
    delete events[id];
    set({ events });
    db.delete("events", [id]).catch(logErr);
    if (get().reminders[eventReminderId(id)]) get().deleteReminder(eventReminderId(id));
  },

  // ---------- lembretes ----------
  upsertReminder(r) {
    const cur = r.id ? get().reminders[r.id] : undefined;
    const rem: Reminder = {
      target: { kind: "none" },
      repeat: "none",
      notify: true,
      fullscreen: false,
      sound: true,
      soundId: null,
      enabled: true,
      lastFired: null,
      snoozedUntil: null,
      createdAt: nowSeconds(),
      ...cur,
      ...r,
      id: r.id ?? uid(),
    } as Reminder;
    // Ao mudar o horário, permite disparar de novo.
    if (cur && (r.at !== undefined || r.relative !== undefined || r.repeat !== undefined)) {
      rem.lastFired = null;
      rem.createdAt = nowSeconds();
    }
    set((s) => ({ reminders: { ...s.reminders, [rem.id]: rem } }));
    db.put("reminders", [rem]).then(() => get().reloadReminders()).catch(logErr);
    return rem;
  },
  deleteReminder(id) {
    const reminders = { ...get().reminders };
    delete reminders[id];
    set({ reminders });
    db.delete("reminders", [id]).catch(logErr);
  },
  async reloadReminders() {
    await waitForCloudWrites();
    const before = get().reminders;
    const [rows, next] = await Promise.all([
      db.list<Reminder>("reminders"),
      invoke<Record<ID, string | null>>("reminders_next"),
    ]);
    if (!useCloud.getState().pending && get().reminders === before) set({ reminders: byId(rows), reminderNext: next });
  },

  // ---------- sons ----------
  upsertSound(snd) {
    set((s) => ({ sounds: { ...s.sounds, [snd.id]: snd } }));
    db.put("sounds", [snd]).catch(logErr);
  },
  deleteSound(id) {
    const sounds = { ...get().sounds };
    delete sounds[id];
    set({ sounds });
    db.delete("sounds", [id]).catch(logErr);
    if (get().settings.defaultSoundId === id) get().updateSettings({ defaultSoundId: null });
  },

  updateSettings(patch) {
    const st = { ...get().settings, ...patch };
    set({ settings: st });
    db.put("settings", [st]).catch(logErr);
  },
}));


let initPromise: Promise<void> | null = null;

async function doInit() {
    const [boards, tasks, tags, events, reminders, sounds, settingsRows] = await Promise.all([
      db.list<Board>("boards"),
      db.list<Task>("tasks"),
      db.list<Tag>("tags"),
      db.list<CalEvent>("events"),
      db.list<Reminder>("reminders"),
      db.list<Sound>("sounds"),
      db.list<Settings>("settings"),
    ]);
    // semana de entrega (antiga) vira prazo de semana
    const legacy = tasks.filter((t) => t.deliveryWeek !== undefined);
    for (const t of legacy) {
      if (t.deliveryWeek && !t.due) Object.assign(t, { due: weekEnd(t.deliveryWeek), dueTime: null, dueKind: "week" });
      delete t.deliveryWeek;
    }
    if (legacy.length) db.put("tasks", legacy).catch(logErr);
    const settings = { ...DEFAULT_SETTINGS, ...(settingsRows.find((s) => s.id === "app") ?? {}) };
    useData.setState({
      boards: byId(boards),
      tasks: byId(tasks),
      tags: byId(tags),
      events: byId(events),
      reminders: byId(reminders),
      sounds: byId(sounds),
      settings,
    });
    await seedIfEmpty();
    useData.setState({ ready: true });
    useData.getState().reloadReminders().catch(logErr);

    // O agendador (Rust) altera lembretes ao disparar/adiar.
    listen<string>("data-changed", (e) => {
      if (e.payload === "reminders") useData.getState().reloadReminders().catch(logErr);
    });
    // Atualiza "próximo disparo" a cada minuto.
    setInterval(() => useData.getState().reloadReminders().catch(logErr), 60_000);
  }

/** Lembretes padrão das tarefas novas de um quadro. */
export function boardReminderPresets(boardId?: ID | null): ReminderPreset[] {
  const b = boardId ? useData.getState().boards[boardId] : undefined;
  return b?.defaultReminders ?? DEFAULT_TASK_REMINDERS;
}

export const eventReminderId = (eventId: ID) => `evrem-${eventId}`;

/**
 * Mantém o lembrete automático de um evento (X minutos antes de cada ocorrência).
 * O horário é calculado no Rust a partir do evento (data/início/repetição/exceções).
 */
function syncEventReminder(ev: CalEvent) {
  const st = useData.getState();
  const rid = eventReminderId(ev.id);
  const cur = st.reminders[rid];
  const cfg = ev.reminder;
  if (!cfg) {
    if (cur) st.deleteReminder(rid);
    return;
  }
  const scheduleChanged =
    !cur ||
    cur.eventOffset !== cfg.minutesBefore ||
    cur.repeat !== (ev.repeat ?? "none") ||
    cur.at !== `${ev.date}T${ev.allDay ? "09:00" : ev.start ?? "09:00"}`;
  const rem: Reminder = {
    id: rid,
    title: ev.title,
    note: ev.allDay || !ev.start ? "Dia inteiro" : `Às ${ev.start}${ev.end ? ` – ${ev.end}` : ""}`,
    target: { kind: "event", id: ev.id },
    // `at` guarda o início da 1ª ocorrência só para referência; o Rust usa o evento
    at: `${ev.date}T${ev.allDay ? "09:00" : ev.start ?? "09:00"}`,
    relative: null,
    eventOffset: cfg.minutesBefore,
    repeat: ev.repeat ?? "none",
    notify: cfg.notify,
    fullscreen: cfg.fullscreen,
    sound: cfg.sound,
    soundId: cfg.soundId ?? null,
    enabled: cur?.enabled ?? true,
    lastFired: scheduleChanged ? null : cur?.lastFired ?? null,
    snoozedUntil: cur?.snoozedUntil ?? null,
    createdAt: scheduleChanged ? nowSeconds() : cur!.createdAt,
  };
  useData.setState((s) => ({ reminders: { ...s.reminders, [rid]: rem } }));
  db.put("reminders", [rem]).then(() => st.reloadReminders()).catch(logErr);
}

/** Primeira execução: tags padrão e quadro Home com kanban, planner e calendário. */
async function seedIfEmpty() {
  const s = useData.getState();
  if (Object.keys(s.tags).length === 0) {
    (Object.entries(TAG_COLORS) as [string, string][]).forEach(([name, color], i) =>
      s.upsertTag({ name, color, order: i }),
    );
  }
  const homeId = s.settings.homeBoardId;
  if (homeId && s.boards[homeId]) return;
  const existingHome = Object.values(s.boards).find((b) => b.kind === "home");
  if (existingHome) {
    s.updateSettings({ homeBoardId: existingHome.id });
    return;
  }
  const home = s.createBoard("Organização", "home");
  home.camera = { x: 0, y: 0, zoom: 0.8 };
  s.updateBoard(home.id, { camera: home.camera });
  s.updateSettings({ homeBoardId: home.id });

  const base = { boardId: home.id, locked: false, groupId: null };
  const els: CanvasElement[] = [
    {
      ...base,
      id: uid(),
      type: "text",
      x: -260,
      y: -560,
      w: 520,
      h: 80,
      z: 1,
      data: { text: "ORGANIZAÇÃO", color: "#1f1f1f", fontSize: 56, bold: true, align: "center" },
    },
    {
      ...base,
      id: uid(),
      type: "kanban",
      x: -700,
      y: -420,
      w: 1400,
      h: 820,
      z: 2,
      data: { title: "Kanban", filters: { ...EMPTY_FILTERS }, showDone: true },
    },
    {
      ...base,
      id: uid(),
      type: "weekly",
      x: -700,
      y: 500,
      w: 1400,
      h: 560,
      z: 3,
      data: { weekOffset: 0, title: "Planner semanal" },
    },
    {
      ...base,
      id: uid(),
      type: "calendar",
      x: 820,
      y: -420,
      w: 900,
      h: 820,
      z: 4,
      data: { monthOffset: 0, title: "Calendário" },
    },
  ];
  await db.put("elements", els);
  // tarefa de exemplo
  const icad = Object.values(useData.getState().tags).find((t) => t.name === "ICAD");
  s.createTask({ title: "Bem-vindo ao nandplanner! Arraste-me para Fazendo", status: "hoje", tagIds: icad ? [icad.id] : [], due: today() }, []);
}
