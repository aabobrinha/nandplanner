// Tipos compartilhados do nandplanner.
// Datas: "YYYY-MM-DD" (dia) e "YYYY-MM-DDTHH:MM" (data/hora local, sem fuso).
// O mesmo formato é lido pelo agendador em Rust (src-tauri/src/scheduler.rs).

export type ID = string;

// ---------------- Quadros ----------------

export type GridMode = "lines" | "dots" | "none";

export interface Camera {
  x: number; // deslocamento em pixels de tela
  y: number;
  zoom: number; // 0.01 .. 4
}

export interface Board {
  id: ID;
  name: string;
  kind: "home" | "project";
  camera: Camera;
  grid: GridMode;
  color?: string;
  thumbnail?: string | null; // nome de arquivo em assets
  /** lembretes criados com cada tarefa nova deste quadro (null/ausente = DEFAULT_TASK_REMINDERS) */
  defaultReminders?: ReminderPreset[] | null;
  createdAt: string;
  updatedAt: string;
}

// ---------------- Elementos do canvas ----------------

export type ArrowHead =
  | "none"
  | "arrow"
  | "triangle"
  | "triangleOpen"
  | "circle"
  | "circleOpen"
  | "diamond"
  | "diamondOpen";

export type Dash = "solid" | "dashed" | "dotted";

/** Ponta de seta: solta (coordenadas do mundo) ou presa a um elemento. */
export type Endpoint =
  | { kind: "free"; x: number; y: number }
  // ax/ay: posição relativa dentro do elemento (0..1); se ausente, gruda na borda mais próxima do centro
  // taskId: preso num cartão de tarefa dentro do widget (kanban); ax/ay são relativos ao cartão
  | { kind: "attached"; elementId: ID; ax?: number; ay?: number; taskId?: ID };

export interface ElementDataMap {
  /** html: formatação em trechos (lib/richText); `text` é sempre o texto puro */
  sticky: { text: string; html?: string | null; color: string; fontSize?: number | null; textColor?: string };
  /** autoWidth: largura acompanha a linha mais longa (criado com um clique); puxar a lateral fixa a largura */
  text: { text: string; html?: string | null; color: string; fontSize: number; bold?: boolean; italic?: boolean; align?: "left" | "center" | "right"; autoWidth?: boolean; minH?: number | null; aiFrame?: ID | null; aiKey?: string | null };
  shape: {
    shape: "rect" | "round" | "ellipse";
    text: string;
    html?: string | null;
    fill: string;
    stroke: string;
    strokeWidth: number;
    textColor: string;
    fontSize?: number | null;
  };
  /** tagIds: tags de imagem (Settings.imageTags), separadas das tags de tarefa */
  image: {
    file: string;
    naturalW?: number;
    naturalH?: number;
    tagIds?: ID[];
    /** recorte em frações da imagem inteira (0..1); ausente = inteira */
    crop?: { x: number; y: number; w: number; h: number };
    /** remoção de fundo branco ligada, com esta força (0..100) */
    bgCut?: number;
    /** traços da borracha: [x1, y1, x2, y2, raio] em frações da imagem inteira */
    erase?: number[][];
  };
  /** points relativos a (x, y), em coordenadas do mundo: [x, y, pressão] */
  ink: { points: number[][]; color: string; size: number };
  arrow: {
    start: Endpoint;
    end: Endpoint;
    route: "straight" | "elbow" | "curve";
    color: string;
    width: number;
    dash: Dash;
    startHead: ArrowHead;
    endHead: ArrowHead;
    label?: string;
    /** formatação do texto no meio da seta (padrão: 15px, seminegrito, cor da seta) */
    labelSize?: number | null;
    labelBold?: boolean | null;
    labelItalic?: boolean | null;
    labelColor?: string | null;
    bends?: { x: number; y: number }[]; // pontos de quebra (mundo)
    jumps?: boolean;
  };
  /** ai: "Área do Claude" (recebe o arquivo para-o-quadro/<frame>.md da pasta para IA) */
  frame: { title: string; color: string; ai?: boolean };
  table: { rows: string[][]; colWidths: number[]; cellColors?: Record<string, string> };
  taskCard: { taskId: ID };
  portal: { targetBoardId: ID };
  kanban: { title?: string; filters: TaskFilters; showDone?: boolean };
  /** budget: widget "Gastos do mês" ligado (pode estar em outro quadro); o rodapé mostra a sobra de cada dia */
  weekly: { weekOffset: number; title?: string; budget?: { boardId: ID; elementId: ID } | null };
  calendar: { monthOffset: number; title?: string };
  /** árvore de tarefas: tags no topo, subtags como ramos, tarefas por prazo */
  taskTree: { title?: string; tagIds: ID[]; showDone?: boolean };
  embed: { kind: "video" | "pdf" | "youtube" | "vimeo" | "link"; src: string; title?: string };
  /** planejamento de gastos: períodos (ex.: 15 → 14) com orçamento diário */
  budget: { title?: string; currency: string; periods: BudgetPeriod[]; currentId: ID | null; view?: "month" | "history" };
  /** metas da semana: listas próprias (obrigações / quero fazer / se sobrar tempo), reiniciadas a cada semana */
  weekGoals: { title?: string; weekStart: string; items: GoalItem[]; history?: GoalWeek[] };
  /** assets de um projeto, lidos de para-o-quadro/assets.json (lib/assetList). types: filtro (vazio = todos); priorities: id do asset → 1 alta … 3 baixa; kinds: tipo escolhido pelo usuário, que vale mais que o do arquivo */
  assetList: { title?: string; types?: ("final" | "authored" | "placeholder")[]; priorities?: Record<string, 1 | 2 | 3>; kinds?: Record<string, "final" | "authored" | "placeholder"> };
}

export type GoalSection = "must" | "want" | "extra";

export interface GoalItem {
  id: ID;
  text: string;
  section: GoalSection;
  done: boolean;
  /** prazo dentro da semana: 0 = segunda … 6 = domingo */
  day?: number | null;
  tagId?: ID | null;
  /** volta (desmarcada) em toda semana nova */
  recurring?: boolean;
}

/** resumo de uma semana encerrada (para o histórico) */
export interface GoalWeek {
  weekStart: string;
  done: Record<GoalSection, number>;
  total: Record<GoalSection, number>;
}

/** Linha de valor (gasto do dia, adição ao budget, despesa fixa). */
export interface BudgetLine {
  id: ID;
  label: string;
  amount: number | null;
}

export interface BudgetPeriod {
  id: ID;
  start: string; // "YYYY-MM-DD"
  days: number;
  account: number; // budget na conta
  additions: BudgetLine[];
  fixed: BudgetLine[];
  previousSavings: number;
  entries: Record<string, BudgetLine[]>; // gastos por dia; ausente = Almoço/Jantar em branco
  passedUntil: number; // quantos dias (desde o início) já "passaram"
}

export type ElementType = keyof ElementDataMap;

export interface BaseElement<T extends ElementType = ElementType> {
  id: ID;
  boardId: ID;
  type: T;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  locked?: boolean;
  groupId?: ID | null;
  data: ElementDataMap[T];
}

export type CanvasElement = { [K in ElementType]: BaseElement<K> }[ElementType];
export type ElementOf<T extends ElementType> = BaseElement<T>;

// ---------------- Tarefas ----------------

export type TaskStatus = "hoje" | "backlog" | "fazendo" | "feito";

export const TASK_STATUSES: { id: TaskStatus; label: string }[] = [
  { id: "hoje", label: "Hoje" },
  { id: "backlog", label: "Backlog" },
  { id: "fazendo", label: "Fazendo" },
  { id: "feito", label: "Feito" },
];

export interface Task {
  id: ID;
  title: string;
  notes: string;
  status: TaskStatus;
  order: number; // ordem dentro da coluna
  tagIds: ID[];
  due?: string | null; // prazo "YYYY-MM-DD"
  dueTime?: string | null; // "HH:MM"
  dueKind?: "week" | null; // "week" = prazo de semana: `due` guarda o domingo (fim) da semana
  /** legado: semana de entrega, convertida em prazo de semana ao carregar */
  deliveryWeek?: string | null;
  plannedDay?: string | null; // dia no planner semanal "YYYY-MM-DD"
  plannerOrder?: number | null; // ordem dentro do dia no planner (separada da ordem do kanban)
  doneAt?: string | null;
  createdAt: string;
  updatedAt: string;
  sourceBoardId?: ID | null;
}

export interface Tag {
  id: ID;
  name: string;
  color: string;
  order: number; // ordem entre irmãs
  /** tag-mãe (subtag); null/ausente = tag de primeiro nível */
  parentId?: ID | null;
}

export type DueFilter = "all" | "overdue" | "today" | "week" | "nextWeek" | "noDue" | "range";

export interface TaskFilters {
  tagIds: ID[]; // vazio = todas
  due: DueFilter;
  from?: string | null; // para "range"
  to?: string | null;
  search?: string;
}

export const EMPTY_FILTERS: TaskFilters = { tagIds: [], due: "all", from: null, to: null, search: "" };

// ---------------- Calendário ----------------

export interface CalEvent {
  id: ID;
  title: string;
  date: string; // "YYYY-MM-DD"
  endDate?: string | null;
  start?: string | null; // "HH:MM"
  end?: string | null;
  allDay: boolean;
  color?: string | null;
  tagIds?: ID[];
  /** antigo (uma tag só); lido quando não há tagIds */
  tagId?: ID | null;
  notes?: string;
  createdAt: string;
  /** repetição (reuniões semanais etc.) */
  repeat?: Repeat;
  /** posição no dia do planner semanal (mesma escala de Task.plannerOrder) */
  plannerOrder?: number | null;
  /** nota/ideia do planner ("fazer receita X"): não é tarefa nem compromisso; dia inteiro, sem lembrete */
  note?: boolean;
  /** nota riscada */
  done?: boolean;
  /** último dia em que ainda se repete (inclusive) */
  repeatUntil?: string | null;
  /** ocorrências canceladas ("YYYY-MM-DD") */
  exceptions?: string[];
  /** férias/pausas: intervalos (inclusive) sem ocorrências */
  pauses?: DateRange[];
  /** lembrete automático antes de cada ocorrência; null = sem lembrete */
  reminder?: EventReminder | null;
}

export interface DateRange {
  from: string; // "YYYY-MM-DD"
  to: string;
}

export interface EventReminder {
  minutesBefore: number;
  notify: boolean;
  fullscreen: boolean;
  sound: boolean;
  soundId?: ID | null;
}

// ---------------- Lembretes ----------------

export type Repeat = "none" | "daily" | "weekdays" | "weekly" | "monthly";

export interface ReminderTarget {
  kind: "none" | "task" | "element" | "event";
  id?: ID | null;
  boardId?: ID | null;
}

export interface Reminder {
  id: ID;
  title: string;
  note?: string;
  target: ReminderTarget;
  at?: string | null; // "YYYY-MM-DDTHH:MM"
  relative?: { days: number; time: string } | null; // relativo ao prazo da tarefa
  /** lembrete de evento: minutos antes de cada ocorrência (horário vem do evento) */
  eventOffset?: number | null;
  repeat: Repeat;
  notify: boolean;
  fullscreen: boolean;
  sound: boolean;
  soundId?: ID | null; // null = som padrão
  enabled: boolean;
  lastFired?: string | null;
  snoozedUntil?: string | null;
  createdAt: string;
}

/** Lembrete relativo ao prazo: `days` dias antes, às `time`. */
export interface ReminderPreset {
  days: number;
  time: string; // "HH:MM"
}

export const DEFAULT_TASK_REMINDERS: ReminderPreset[] = [
  { days: 3, time: "09:00" },
  { days: 1, time: "09:00" },
];

export interface ActiveAlarm {
  reminderId: ID;
  title: string;
  body: string;
  taskId?: ID | null;
  elementId?: ID | null;
  boardId?: ID | null;
  firedAt: string;
  fullscreen: boolean;
  sound: boolean;
}

export interface Sound {
  id: ID;
  name: string;
  file: string;
  createdAt: string;
}

// ---------------- Configurações ----------------

export interface Settings {
  id: "app";
  theme: "light" | "dark";
  defaultSoundId?: ID | null;
  volume: number; // 0..1
  autostart: boolean;
  inputDevice: "auto" | "mouse" | "touchpad";
  homeBoardId?: ID | null;
  /** cores recentes do seletor */
  recentColors: string[];
  /** último estilo de seta usado */
  lastArrowStyle?: Partial<ElementDataMap["arrow"]>;
  /** tags de imagem (projetos/ideias, ex.: "darkheart"); não são as tags de tarefa */
  imageTags?: ImageTag[];
}

export interface ImageTag {
  id: ID;
  name: string;
  color: string;
}

export const DEFAULT_SETTINGS: Settings = {
  id: "app",
  theme: "light",
  defaultSoundId: null,
  volume: 1,
  autostart: true,
  inputDevice: "auto",
  homeBoardId: null,
  recentColors: [],
};
