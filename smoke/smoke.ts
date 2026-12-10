// Teste de fumaça: monta o app com backend falso e exercita tudo, procurando erros/loops.
/* eslint-disable @typescript-eslint/no-explicit-any */
const S = (window as any).__SMOKE as { errors: string[]; log: string[] };
const out = document.getElementById("smoke-out")!;
const steps: string[] = [];
const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const frames = async (n = 3) => {
  await wait(40 * n);
};
const $$ = (s: string) => [...document.querySelectorAll<HTMLElement>(s)];
function check(name: string, ok: boolean, extra = "") {
  steps.push(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " — " + extra : ""}`);
}
async function step(name: string, fn: () => unknown) {
  const before = S.errors.length;
  try {
    await fn();
    await frames();
  } catch (e: any) {
    S.errors.push(`[${name}] threw: ${e?.stack ?? e}`);
  }
  const errs = S.errors.slice(before);
  steps.push(`${errs.length ? "ERR " : "ok  "} ${name}${errs.length ? "\n      " + errs.join("\n      ") : ""}`);
}
function click(el: Element | null | undefined) {
  if (!el) throw new Error("elemento não encontrado");
  (el as HTMLElement).click();
}

async function main() {
  out.textContent = "started";
  for (let i = 0; i < 200 && !document.querySelector(".np-canvas"); i++) await wait(50);
  check("app montou o canvas", !!document.querySelector(".np-canvas"));

  const { useBoard, makeElement } = await import("/src/store/board.ts" as string);
  const { useData } = await import("/src/store/data.ts" as string);
  const { useUi } = await import("/src/store/ui.ts" as string);
  const tagsMod = await import("/src/canvas/imageTags.ts" as string);
  const { openCtxMenu, useCtxMenu } = await import("/src/canvas/ContextMenu.tsx" as string);
  const ops = await import("/src/canvas/ops.ts" as string);
  const B = () => useBoard.getState();
  const D = () => useData.getState();
  const { toDay, weekKey } = await import("/src/lib/dates.ts" as string);
  const today = toDay(new Date());
  const monday = weekKey(new Date());

  const ids: Record<string, string> = {};
  const add = (key: string, type: string, x: number, y: number, w: number, h: number, data: any) => {
    const el = makeElement(type, x, y, w, h, data);
    B().add([el]);
    ids[key] = el.id;
    return el;
  };

  await step("dados: tarefas e eventos", () => {
    const t1 = D().createTask({ title: "Tarefa A", status: "hoje", tagIds: [], plannedDay: today }, []);
    D().createTask({ title: "Tarefa B", status: "backlog", tagIds: [], due: today }, []);
    ids.task = t1.id;
    D().upsertEvent({ title: "Reunião X", date: today, start: "10:00", end: "11:00" } as any);
  });

  await step("elementos básicos", () => {
    add("sticky", "sticky", 0, 0, 200, 200, { text: "post-it", color: "#ffe670" });
    add("text", "text", 250, 0, 300, 60, { text: "Texto", color: "#222", fontSize: 24 });
    add("shape", "shape", 600, 0, 200, 120, { shape: "round", text: "forma", fill: "#fff", stroke: "#333", strokeWidth: 2, textColor: "#222" });
    add("frame", "frame", -100, -100, 1000, 400, { title: "Frame", color: "#eee" });
    add("ink", "ink", 0, 300, 200, 50, { points: [[0, 0, 0.5], [100, 30, 0.5], [200, 10, 0.5]], color: "#000", size: 4 });
    add("table", "table", 900, 0, 400, 200, { rows: [["a", "b"], ["c", "d"]], colWidths: [1, 1] });
    add("arrow", "arrow", 0, 0, 1, 1, { start: { elementId: ids.sticky, x: 0, y: 0 }, end: { elementId: ids.text, x: 0, y: 0 }, route: "straight", color: "#333", width: 2, dash: "solid", startHead: "none", endHead: "arrow", label: "rot" });
  });

  await step("widgets", () => {
    add("kanban", "kanban", 0, 600, 1400, 820, { title: "Kanban", filters: { tagIds: [], due: "all", from: null, to: null, search: "" }, showDone: true });
    add("weekly", "weekly", 0, 1500, 1400, 560, { weekOffset: 0, title: "Planner" });
    add("calendar", "calendar", 1500, 600, 900, 820, { monthOffset: 0, title: "Cal" });
    add("weekGoals", "weekGoals", 1500, 1500, 1100, 620, { title: "Metas", weekStart: monday, items: [{ id: "g1", text: "meta", section: "must", done: false, day: 2 }] });
    add("budget", "budget", 2600, 0, 1480, 1180, { title: "Gastos", currency: "€", periods: [], currentId: null });
    add("embedEmpty", "embed", 2600, 1300, 400, 340, { kind: "youtube", src: "" });
    add("embedYt", "embed", 3100, 1300, 400, 340, { kind: "youtube", src: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
    add("tree", "taskTree", 0, 2200, 1600, 900, { title: "Árvore", tagIds: [], showDone: false });
    add("taskCard", "taskCard", 1500, 2200, 300, 120, { taskId: ids.task });
    const nb = D().createBoard("Sub", "project");
    ids.subBoard = nb.id;
    add("portal", "portal", 1900, 2200, 300, 200, { targetBoardId: nb.id });
  });
  check("meta com dia aparece no planner", $$(".np-wk-goal").length > 0 && $$(".np-wk-goal").length === $$(".np-weekly").length,`${$$(".np-wk-goal").length}`);
  await step("marcar meta pelo planner", () => click(document.querySelector(".np-wk-goal .np-wk-check")));
  check("meta marcada na lista", B().elements[ids.weekGoals].data.items[0].done === true);
  check("todos os elementos renderizados", $$(".np-el").length >= Object.keys(ids).length - 1, `${$$(".np-el").length} .np-el`);

  await step("imagens e tags", () => {
    for (let i = 0; i < 5; i++) add("img" + i, "image", 4500 + i * 900 * (i % 2), i * 700, 400 + i * 40, 300, { file: `img${i}.png` });
    const t = tagsMod.createImageTag("darkheart");
    const t2 = tagsMod.createImageTag("outra");
    ids.tag = t.id;
    ids.tag2 = t2.id;
    tagsMod.toggleImageTag([ids.img0, ids.img1, ids.img3], t.id);
    tagsMod.toggleImageTag([ids.img4], t2.id);
  });
  await step("enquadrar imagens", () => ops.fitRect({ x: 4400, y: -100, w: 3000, h: 3200 }, 40, 1));
  check("rótulos de tag nas imagens", $$(".np-img-tag").length === 4, `${$$(".np-img-tag").length}`);

  await step("menu de contexto (imagem com tag)", () => {
    B().select([ids.img0]);
    openCtxMenu(300, 300, { x: 0, y: 0 });
  });
  check("menu abriu", !!document.querySelector(".np-ctx"), document.querySelector(".np-ctx") ? "" : "sem .np-ctx");
  await step("menu de contexto (fundo vazio)", () => {
    useCtxMenu.setState({ menu: null });
    B().select([]);
    openCtxMenu(300, 300, { x: 0, y: 0 });
  });
  await step("fecha menu", () => useCtxMenu.setState({ menu: null }));

  // ações do menu: abre o menu na seleção dada e clica no item pelo texto
  const ctxClick = async (sel: string[], label: RegExp) => {
    B().select(sel);
    openCtxMenu(300, 300, { x: 100, y: 100 });
    await frames(2);
    const btn = $$(".np-ctx-item").find((b) => label.test((b.textContent ?? "").trim()));
    if (!btn) throw new Error("item do menu não achado: " + label + " em [" + $$(".np-ctx-item").map((b) => b.textContent).join(" | ") + "]");
    btn.click();
    await frames(2);
    useCtxMenu.setState({ menu: null });
  };
  if (location.search.includes("stop=ctx")) {
    B().select([ids.sticky]);
    openCtxMenu(700, 120, { x: 0, y: 0 });
    out.style.display = "none";
    return;
  }
  await step("menu: trazer/enviar/travar/destravar", async () => {
    await ctxClick([ids.sticky], /Trazer para frente/);
    await ctxClick([ids.sticky], /Enviar para trás/);
    await ctxClick([ids.sticky], /^Travar/);
    if (!B().elements[ids.sticky].locked) throw new Error("não travou");
    await ctxClick([ids.sticky], /^Destravar/);
  });
  await step("menu: agrupar/desagrupar", async () => {
    await ctxClick([ids.sticky, ids.text], /^Agrupar/);
    if (!B().elements[ids.sticky].groupId) throw new Error("não agrupou");
    await ctxClick([ids.sticky, ids.text], /^Desagrupar/);
  });
  await step("menu: lembrete de item", async () => {
    await ctxClick([ids.shape], /Criar lembrete/);
    await wait(100);
    if (!useUi.getState().reminderDialog) throw new Error("diálogo de lembrete não abriu");
    useUi.getState().openReminder(null);
  });
  await step("menu: abrir tarefa do cartão", async () => {
    await ctxClick([ids.taskCard], /Abrir tarefa/);
    if (useUi.getState().taskPanelId !== ids.task) throw new Error("tarefa não abriu");
    useUi.getState().openTask(null);
  });
  await step("menu: post-it aqui / ver tudo", async () => {
    const n = Object.keys(B().elements).length;
    await ctxClick([], /Post-it aqui/);
    if (Object.keys(B().elements).length !== n + 1) throw new Error("post-it não criado");
    B().setEditing(null);
    B().undo();
    await ctxClick([], /Ver o quadro todo/);
  });

  await step("filtro + aproximar", () => tagsMod.showTag(ids.tag, true));
  check("cópias aproximadas = 3", $$(".np-cluster-item").length === 3, `${$$(".np-cluster-item").length}`);
  check("originais escondidos = 3", $$(".np-el.is-ghost").length === 3, `${$$(".np-el.is-ghost").length}`);
  check("resto esmaecido", $$(".np-el.is-dimmed").length > 0);
  {
    const boxes = $$(".np-cluster-item").map((e) => e.getBoundingClientRect());
    let overlap = false;
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlap = true;
    }
    check("cópias não se sobrepõem", !overlap);
  }
  if (location.search.includes("stop=cluster")) { out.textContent = "STOP"; out.style.display = "none"; return; }
  await step("nova imagem com a tag entra no grupo", () => {
    add("img5", "image", -3000, -3000, 500, 400, { file: "img5.png", tagIds: [ids.tag] });
  });
  check("cópias aproximadas = 4", $$(".np-cluster-item").length === 4, `${$$(".np-cluster-item").length}`);
  await step("mover/editar quadro com filtro ativo", () => {
    B().update(ids.sticky, { x: 50 });
    B().undo();
    B().redo();
  });
  await step("clicar numa cópia (vai até a original)", () => click($$(".np-cluster-item")[0]));
  check("aproximar desligou ao clicar", tagsMod.useImageFilter.getState().gather === false);
  check("nada escondido sem aproximar", $$(".np-el.is-ghost").length === 0 && $$(".np-cluster-item").length === 0);
  await step("barra: botões", async () => {
    for (const b of $$(".np-ifb-btn")) {
      if ((b as HTMLButtonElement).disabled) continue;
      if (/Tirar o filtro/.test(b.title)) continue;
      b.click();
      await frames(2);
      if (document.querySelector(".np-gallery")) {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
        await frames(2);
      }
    }
  });
  await step("trocar de tag com aproximar", () => tagsMod.showTag(ids.tag2, true));
  await step("apagar tag ativa", () => tagsMod.deleteImageTag(ids.tag2));
  check("filtro de tag apagada não esconde nada", $$(".np-el.is-ghost").length === 0);
  await step("limpar filtro", () => tagsMod.clearImageFilter());
  check("sem filtro: nada esmaecido", $$(".np-el.is-dimmed").length === 0 && $$(".np-el.is-ghost").length === 0);

  await step("edição de texto (sticky/text/shape/frame)", async () => {
    for (const k of ["sticky", "text", "shape", "frame"]) {
      B().select([ids[k]]);
      B().setEditing(ids[k]);
      await frames(2);
      B().setEditing(null);
      await frames(2);
    }
  });
  await step("selecionar tudo, duplicar, desfazer", () => {
    ops.selectAll();
    ops.duplicateSelection();
    B().undo();
    B().select([]);
  });
  for (const p of ["boards", "sounds", "settings", "help", "reminders"]) {
    await step("painel " + p, () => useUi.getState().setPanel(p));
    await step("fechar painel " + p, () => useUi.getState().setPanel(null));
  }
  await step("diálogo de tarefa", async () => {
    useUi.getState().openTask(ids.task);
    await frames(3);
    useUi.getState().openTask(null);
  });
  await step("trocar de quadro com filtro ligado", async () => {
    tagsMod.showTag(ids.tag, true);
    await frames(2);
    await useUi.getState().openBoard(ids.subBoard);
    await frames(3);
    useUi.getState().goBack();
    await wait(200);
  });
  check("filtro zerado ao trocar de quadro", !tagsMod.useImageFilter.getState().tagId);
  await step("tema escuro", () => D().updateSettings({ theme: "dark" }));
  await step("zoom/fit", () => ops.fitAll());

  await wait(500);
  const loops = S.errors.filter((e) => /Maximum update depth|#185|getSnapshot should be cached/.test(e));
  check("sem loop de render", loops.length === 0, loops[0] ?? "");
  check("sem erros no console", S.errors.length === 0, `${S.errors.length} erros`);
  out.textContent = "SMOKE-DONE\n" + steps.join("\n") + "\n--- erros ---\n" + S.errors.join("\n");
}
main().catch((e) => {
  out.textContent = "SMOKE-CRASH " + (e?.stack ?? e) + "\n" + steps.join("\n");
});
