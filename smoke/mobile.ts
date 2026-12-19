import { makeElement, useBoard } from "../src/store/board";
import { useData } from "../src/store/data";
import { useUi } from "../src/store/ui";
import { addDays } from "date-fns";
import { today, toDay } from "../src/lib/dates";
import { EMPTY_FILTERS } from "../src/types";

type Point = { x: number; y: number };
type SmokeMobile = {
  errors: string[];
  agenda?: { key: string }[];
  backgroundTest?: boolean;
  touch?: { from: Point; to: Point } | null;
  ghostVisible?: boolean;
};
const S = (window as Window & { __SMOKE?: SmokeMobile }).__SMOKE!;

async function waitFor(check: () => unknown, label: string) {
  for (let i = 0; i < 150; i++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(label);
}

function clickButton(label: string) {
  const button = [...document.querySelectorAll<HTMLButtonElement>(".np-app button")].find((b) =>
    b.getAttribute("aria-label") === label || b.textContent?.trim() === label);
  if (!button) throw new Error(`Botão ausente: ${label}`);
  button.click();
}

function center(selector: string) {
  const rect = document.querySelector(selector)?.getBoundingClientRect();
  if (!rect) throw new Error(`Elemento ausente: ${selector}`);
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

async function drag(from: Point, to: Point) {
  S.touch = { from, to };
  await waitFor(() => !S.touch, "Chromium não completou o gesto de toque");
}

function androidBack(handled = true) {
  const accepted = window.dispatchEvent(new Event("nandplanner:android-back", { cancelable: true }));
  if (accepted === handled) throw new Error(`Voltar Android deveria estar ${handled ? "tratado" : "livre"}`);
}

export async function runMobileSmoke() {
  const out = document.getElementById("smoke-out")!;
  const passed: string[] = [];
  await waitFor(() => document.querySelector(".np-mobile-primary") && useBoard.getState().boardId, "Tela inicial do Android ausente");
  passed.push("Tela inicial após autenticação");

  const data = useData.getState();
  const day = today();
  const yesterday = toDay(addDays(new Date(), -1));
  const task = data.createTask({ title: "Tarefa única de teste", status: "hoje", due: day, dueTime: "18:00", plannedDay: day }, []);
  const planned = data.createTask({ title: "Tarefa planejada de teste", plannedDay: day }, []);
  const completed = data.createTask({ title: "Tarefa concluída de teste", status: "feito", due: day }, []);
  data.upsertEvent({ title: "Reunião diária de teste", date: yesterday, allDay: false, start: "10:00", end: "11:00", repeat: "daily" });
  data.upsertEvent({ title: "Nota fora da agenda", date: day, allDay: true, note: true });
  const kanban = makeElement("kanban", 0, 0, 1400, 820, { title: "Quadro Kanban de teste", filters: EMPTY_FILTERS, showDone: true });
  const sticky = makeElement("sticky", 500, 1150, 240, 240, { text: "Post-it móvel", color: "#ffe670" });
  useBoard.getState().add([kanban, sticky]);
  await waitFor(() => [...document.querySelectorAll(".np-mobile-shortcut")].some((el) => el.textContent?.includes("Quadro Kanban de teste")), "Atalho do widget ausente");
  clickButton("Quadro Kanban de teste");
  await waitFor(() => document.querySelector(".np-mobile-widget-scroll .np-kanban"), "Widget não abriu separadamente");
  passed.push("Atalho abre o widget do quadro em tela própria");

  androidBack();
  await waitFor(() => document.querySelector(".np-mobile-primary"), "Não voltou ao início");
  androidBack(false);
  clickButton("Meu dia");
  const names = () => [...document.querySelectorAll(".np-mobile-entry-main span")].map((el) => el.textContent);
  await waitFor(() => names().includes("Reunião diária de teste"), "Meu dia não incluiu a reunião recorrente");
  if (names().filter((name) => name === task.title).length !== 1 || !names().includes(planned.title) || names().includes("Nota fora da agenda")) {
    throw new Error("Meu dia precisa unir prazos e planejamento, sem repetir tarefas nem incluir notas");
  }
  passed.push("Meu dia reúne tarefas e compromissos, incluindo recorrências");

  await waitFor(() => S.agenda?.some((item) => item.key === `task:${task.id}`), "Agenda nativa simulada não recebeu tarefa");
  if (S.agenda?.some((item) => item.key === `task:${completed.id}`)) throw new Error("Agenda recebeu tarefa concluída");
  clickButton("Fixar notificação");
  await waitFor(() => document.querySelector('button[aria-label="Desafixar notificação"][aria-pressed="true"]'), "Tarefa não apareceu como fixada");
  clickButton("Desafixar notificação");
  await waitFor(() => !document.querySelector('button[aria-label="Desafixar notificação"]'), "Tarefa continuou fixada");
  passed.push("Botão fixa e desafixa na ponte de notificações simulada");

  clickButton("Configurações");
  await waitFor(() => useUi.getState().panel === "settings", "Painel de configurações não abriu");
  await waitFor(() => [...document.querySelectorAll(".settings-panel button")].some((el) => el.textContent === "Abrir apps nunca suspensos"), "Atalho de bateria Samsung ausente");
  clickButton("Testar aviso em 1 minuto");
  await waitFor(() => S.backgroundTest && document.querySelector(".np-toast")?.textContent?.includes("Retire o app dos recentes"), "Teste em segundo plano não foi agendado pela ponte nativa simulada");
  passed.push("Configurações Samsung oferecem exceção de bateria e agendamento do teste em segundo plano");
  androidBack();
  await waitFor(() => !useUi.getState().panel, "Voltar não fechou o painel");
  if (useUi.getState().mobilePage !== "today") throw new Error("Voltar saiu do Meu dia antes de fechar o painel");
  useUi.getState().openEvent({ date: day });
  await waitFor(() => document.querySelector(".np-modal"), "Diálogo de evento não abriu");
  androidBack();
  await waitFor(() => !useUi.getState().eventDialog, "Voltar não fechou o diálogo");
  if (useUi.getState().mobilePage !== "today") throw new Error("Voltar saiu do Meu dia antes de fechar o diálogo");
  androidBack();
  await waitFor(() => document.querySelector(".np-mobile-primary"), "Não voltou ao início");
  passed.push("Voltar Android fecha painel e diálogo antes de sair do Meu dia; widget volta ao início");
  clickButton("Abrir quadro");
  await waitFor(() => document.querySelector(".np-canvas"), "Quadro não abriu");
  await new Promise((resolve) => setTimeout(resolve, 100));
  useBoard.getState().setCamera({ x: 16, y: 110, zoom: 0.25 });
  const widget = `[data-el-id="${kanban.id}"]`;
  const card = `${widget} [data-task-id="${task.id}"]`;
  const postIt = `[data-el-id="${sticky.id}"]`;
  await waitFor(() => document.querySelector(card) && document.querySelector(postIt), "Cartões de teste ausentes");
  await new Promise((resolve) => setTimeout(resolve, 80));
  const cardElement = document.querySelector(card)!;
  if (getComputedStyle(cardElement).touchAction !== "none" || getComputedStyle(cardElement.closest("[data-scroll]")!).touchAction !== "auto") {
    throw new Error("O cartão deve manter o toque enquanto a lista continua rolável");
  }
  const from = center(card);
  const to = center(`${widget} [data-drop-status="backlog"]`);
  await drag(from, to);
  if (!S.ghostVisible || useData.getState().tasks[task.id].status !== "backlog") throw new Error("Arraste por toque perdeu o cartão no kanban");
  passed.push("Toque do Chromium mantém o cartão durante o arraste e solta na coluna certa");

  const origin = center(postIt);
  if (!document.elementFromPoint(origin.x, origin.y)?.closest(postIt)) throw new Error("Post-it de teste está coberto pela interface");
  await drag(origin, { x: origin.x + 45, y: origin.y + 40 });
  const moved = useBoard.getState().elements[sticky.id];
  if (!moved || moved.x < sticky.x + 150) throw new Error(`Post-it perdeu o arraste por toque (x=${moved?.x})`);
  passed.push("Toque do Chromium arrasta um elemento solto do quadro");

  const parentId = useBoard.getState().boardId!;
  const child = useData.getState().createBoard("Quadro filho de teste");
  await useUi.getState().openBoard(child.id);
  await waitFor(() => useBoard.getState().boardId === child.id, "Quadro filho não abriu");
  androidBack();
  await waitFor(() => useBoard.getState().boardId === parentId, "Voltar não abriu o quadro pai");
  if (useUi.getState().mobilePage !== "board") throw new Error("Voltar saiu do quadro antes de abrir o pai");
  androidBack();
  await waitFor(() => document.querySelector(".np-mobile-primary"), "Voltar não abriu o início a partir do quadro raiz");
  androidBack(false);
  passed.push("Voltar Android percorre quadros e fica livre no início");

  useBoard.getState().add([makeElement("portal", 740, 1150, 300, 200, { targetBoardId: child.id })]);
  await waitFor(() => [...document.querySelectorAll(".np-mobile-shortcut")].some((el) => el.textContent?.includes(child.name)), "Portal ausente no início");
  clickButton(child.name);
  await waitFor(() => document.querySelector(".np-mobile-widget-scroll .np-portal"), "Portal não abriu a sua tela");
  clickButton("Abrir quadro");
  await waitFor(() => useBoard.getState().boardId === child.id, "Portal não abriu seu quadro");
  androidBack();
  await waitFor(() => useBoard.getState().boardId === parentId && document.querySelector(".np-mobile-widget-scroll .np-portal"), "Voltar não restaurou o portal de origem");
  passed.push("Voltar Android retorna ao widget que abriu o quadro");
  if (S.errors.length) throw new Error(S.errors.join("\n"));
  out.textContent = "SMOKE-DONE\n" + passed.map((label) => `PASS ${label}`).join("\n");
}
