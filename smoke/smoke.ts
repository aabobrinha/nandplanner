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

  const typeInto = (el: HTMLTextAreaElement | HTMLInputElement | HTMLElement, text: string) => {
    if (!(el instanceof HTMLTextAreaElement) && !(el instanceof HTMLInputElement)) {
      // editor com formatação (contenteditable)
      el.innerHTML = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>") + (text.endsWith("\n") ? "<br>" : "");
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };

  // ---- caixa de texto ----
  {
    const tb = await import("/src/canvas/textBox.ts" as string);
    ops.focusElement(ids.text);
    await frames(2);
    await step("texto: fonte passa de 96", async () => {
      B().updateData(ids.text, { fontSize: 96 });
      B().select([ids.text]);
      await frames(2);
      click($$(".np-fb-btn").find((b) => b.title === "Aumentar fonte"));
      await frames(2);
    });
    check("fonte > 96", B().elements[ids.text].data.fontSize > 96, String(B().elements[ids.text].data.fontSize));
    await step("texto: digitar tamanho 300", async () => {
      const inp = document.querySelector<HTMLInputElement>(".np-fb-size");
      if (!inp) throw new Error("campo de tamanho não achado");
      inp.focus();
      typeInto(inp, "300");
      await frames(1); // onChange precisa renderizar o rascunho antes do blur.
      inp.blur();
      await frames(2);
    });
    check("fonte = 300", B().elements[ids.text].data.fontSize === 300, String(B().elements[ids.text].data.fontSize));
    {
      const el = B().elements[ids.text];
      const node = document.querySelector(`[data-el-id="${ids.text}"] .np-text`) as HTMLElement;
      // altura das linhas (scrollHeight soma a sobra dos glifos além do line-height)
      node.style.height = "auto";
      const real = node.offsetHeight;
      node.style.height = "";
      const cs = getComputedStyle(node);
      check("altura da caixa = altura do texto", Math.abs(el.h - real) <= 2, `caixa ${el.w}x${el.h} / texto ${real} lh=${cs.lineHeight} ff=${cs.fontFamily} pad=${cs.padding} ws=${cs.whiteSpace} ow=${cs.overflowWrap} wb=${cs.wordBreak} cw=${node.clientWidth} rects=${(() => { const r = document.createRange(); r.selectNodeContents(node); return [...r.getClientRects()].length; })()} probeH=${tb.textHeight(el.data, el.w)} html=${JSON.stringify(node.innerHTML)}`);
    }
    await step("texto: largura fixa quebra linha e a altura cresce", async () => {
      B().updateData(ids.text, { fontSize: 28, autoWidth: false, text: "uma frase bem comprida que precisa quebrar em várias linhas" });
      B().update(ids.text, { w: 200 });
      tb.fitTextBoxes([ids.text]);
    });
    check("caixa cresceu na altura", B().elements[ids.text].h > 28 * 1.2 * 2, String(B().elements[ids.text].h));
    await step("texto: largura automática acompanha o texto", async () => {
      B().updateData(ids.text, { autoWidth: true, text: "curto" });
      tb.fitTextBoxes([ids.text]);
    });
    check("caixa estreita e de uma linha", B().elements[ids.text].w < 150 && B().elements[ids.text].h < 40, `${B().elements[ids.text].w}x${B().elements[ids.text].h}`);
    await step("texto: vazio some ao sair da edição", async () => {
      const t = makeElement("text", 0, -400, 120, 34, { text: "", color: "#1f1f1f", fontSize: 28, autoWidth: true });
      B().add([t]);
      ids.emptyText = t.id;
      B().select([t.id]);
      B().setEditing(t.id);
      await frames(2);
      B().setEditing(null);
      await frames(2);
    });
    check("texto vazio removido", !B().elements[ids.emptyText]);

    // ---- bug relatado: editar e, sem sair, puxar uma alça → o texto digitado se perdia ----
    // eventos sintéticos não têm ponteiro ativo: captura de ponteiro vira no-op aqui
    Element.prototype.setPointerCapture = function () {};
    Element.prototype.releasePointerCapture = function () {};
    const canvasEl = document.querySelector(".np-canvas") as HTMLElement;
    const drag = async (handle: string, dx: number, dy: number) => {
      const h = document.querySelector<HTMLElement>(`.np-handle-${handle}`);
      if (!h) throw new Error("alça não achada: " + handle);
      const r = h.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const opt = (cx: number, cy: number) => ({ bubbles: true, button: 0, buttons: 1, pointerId: 1, clientX: cx, clientY: cy });
      h.dispatchEvent(new PointerEvent("pointerdown", opt(x, y)));
      await frames(1);
      for (let i = 1; i <= 4; i++) {
        canvasEl.dispatchEvent(new PointerEvent("pointermove", opt(x + (dx * i) / 4, y + (dy * i) / 4)));
        await frames(1);
      }
      canvasEl.dispatchEvent(new PointerEvent("pointerup", opt(x + dx, y + dy)));
      await frames(2);
    };
    const editAndType = async (id: string, text: string) => {
      ops.focusElement(id);
      await frames(2);
      B().select([id]);
      B().setEditing(id);
      await frames(2);
      const ta = document.querySelector<HTMLElement>(`[data-el-id="${id}"] .np-rich-edit`);
      if (!ta) throw new Error("editor não abriu");
      typeInto(ta, text);
      await frames(2);
    };
    for (const [kind, handle, dx, dy] of [
      ["text", "e", 80, 0],
      ["text", "se", 60, 60],
      ["text", "s", 0, 60],
      ["sticky", "se", 60, 60],
      ["sticky", "e", 60, 0],
    ] as [string, string, number, number][]) {
      await step(`editar ${kind} e puxar a alça ${handle} sem sair`, async () => {
        await editAndType(ids[kind], `novo texto ${kind} ${handle}`);
        await drag(handle, dx, dy);
      });
      check(`${kind}/${handle}: texto digitado ficou`, B().elements[ids[kind]].data.text === `novo texto ${kind} ${handle}`, JSON.stringify(B().elements[ids[kind]].data.text) + ` editing=${B().editingId} sel=${B().selection} handles=${$$(".np-handle").length} w=${B().elements[ids[kind]].w}`);
    }
    await step("mover logo depois de digitar", async () => {
      await editAndType(ids.text, "texto antes de mover");
      const node = document.querySelector(`[data-el-id="${ids.text}"]`) as HTMLElement;
      const r = node.getBoundingClientRect();
      // clique no quadro vazio encerra a edição; depois arrasta o texto
      canvasEl.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, clientX: 5, clientY: 500 }));
      canvasEl.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 1, clientX: 5, clientY: 500 }));
      await frames(2);
      void r;
    });
    check("clicar no vazio salva o texto", B().elements[ids.text].data.text === "texto antes de mover", JSON.stringify(B().elements[ids.text].data.text));

    // ---- altura da caixa ----
    await step("texto: puxar para baixo deixa a caixa mais alta", async () => {
      B().updateData(ids.text, { text: "duas\nlinhas", fontSize: 30, autoWidth: false, minH: null });
      tb.fitTextBoxes([ids.text]);
      B().select([ids.text]);
      await frames(2);
      ids.textH0 = String(B().elements[ids.text].h);
      await drag("s", 0, 120);
    });
    check("altura aumentou", B().elements[ids.text].h > Number(ids.textH0) + 50, `${ids.textH0} → ${B().elements[ids.text].h}`);
    await step("texto: puxar para cima não deixa menor que o texto", async () => {
      await drag("s", 0, -600);
    });
    check("altura nunca menor que o texto", Math.abs(B().elements[ids.text].h - tb.textHeight(B().elements[ids.text].data, B().elements[ids.text].w)) < 1, String(B().elements[ids.text].h));
    await step("texto: digitar além da caixa aumenta a moldura", async () => {
      await editAndType(ids.text, "1\n2\n3\n4\n5\n6");
      const box = document.querySelector(".np-sel-box") as HTMLElement;
      const ta = document.querySelector(`[data-el-id="${ids.text}"] .np-rich-edit`) as HTMLElement;
      const a = box.getBoundingClientRect();
      const t = ta.getBoundingClientRect();
      if (t.bottom > a.bottom + 2) throw new Error(`texto passa da moldura: ${t.bottom} > ${a.bottom}`);
      B().setEditing(null);
    });
    if (location.search.includes("stop=edit")) {
      await editAndType(ids.text, "editando um texto\nque cresce enquanto digito\ncom várias linhas\ne a moldura acompanha");
      out.style.display = "none";
      return;
    }
    check("caixa salva com 6 linhas", B().elements[ids.text].h >= 30 * 1.2 * 6 - 1, String(B().elements[ids.text].h));

    // ---- formatação em trechos, cursor e barra parada ----
    await step("texto: negrito só num trecho pela barra", async () => {
      await editAndType(ids.text, "abc palavra fim");
      const ed = document.querySelector(`[data-el-id="${ids.text}"] .np-rich-edit`) as HTMLElement;
      const node = ed.firstChild as Text;
      const r = document.createRange();
      r.setStart(node, 4);
      r.setEnd(node, 11);
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(r);
      await frames(2);
      const bBtn = [...document.querySelectorAll<HTMLButtonElement>(".np-fb .np-fb-btn")].find((b) => b.title.startsWith("Negrito no trecho"));
      if (!bBtn) throw new Error("barra de formatação não apareceu na edição");
      bBtn.click();
      await frames(2);
      sel.collapse(ed, ed.childNodes.length);
      await frames(3);
      ids.caret = String(!!document.querySelector(".np-caret"));
      B().setEditing(null);
      await frames(2);
    });
    {
      const d = B().elements[ids.text].data as any;
      check("trecho em negrito salvo (html) e texto puro igual", /<b>palavra<\/b>/.test(d.html ?? "") && d.text === "abc palavra fim", JSON.stringify([d.text, d.html]));
      check("texto mostra o negrito só no trecho", !!document.querySelector(`[data-el-id="${ids.text}"] .np-text b`));
      check("cursor visível desenhado fora do zoom", ids.caret === "true");
    }
    await step("texto: barra não muda de lugar ao aumentar a fonte", async () => {
      B().updateData(ids.text, { text: "fonte", html: null, fontSize: 24, autoWidth: true } as any);
      B().select([ids.text]);
      await frames(3);
      const bar = () => (document.querySelector(".np-fb") as HTMLElement).getBoundingClientRect();
      const a = bar();
      ids.barA = `${Math.round(a.left)},${Math.round(a.top)}`;
      const plus = [...document.querySelectorAll<HTMLButtonElement>(".np-fb .np-fb-btn")].find((b) => b.title === "Aumentar fonte")!;
      for (let i = 0; i < 4; i++) {
        plus.click();
        await frames(2);
      }
      const b = bar();
      ids.barB = `${Math.round(b.left)},${Math.round(b.top)}`;
    });
    check("barra ficou no mesmo lugar", ids.barA === ids.barB && B().elements[ids.text].data.fontSize > 24, `${ids.barA} → ${ids.barB}`);
    {
      const fb = (document.querySelector(".np-fb") as HTMLElement).getBoundingClientRect();
      const er = (document.querySelector(`[data-el-id="${ids.text}"]`) as HTMLElement).getBoundingClientRect();
      check("barra não cobre o item nem as bolinhas de seta", fb.bottom <= er.top - 30 || fb.top >= er.bottom + 30, `barra ${Math.round(fb.top)}–${Math.round(fb.bottom)} item ${Math.round(er.top)}–${Math.round(er.bottom)}`);
      const cv = document.querySelector(".np-canvas") as HTMLElement;
      cv.scrollTop = 80;
      cv.scrollLeft = 40;
      await frames(2);
      check("quadro nunca fica rolado (cursor/zoom alinhados)", cv.scrollTop === 0 && cv.scrollLeft === 0, `${cv.scrollTop},${cv.scrollLeft}`);
    }
    if (location.search.includes("stop=text")) {
      const a = makeElement("text", 0, -900, 300, 120, { text: "Refs visuais aleatorias", color: "#1f1f1f", fontSize: 140, autoWidth: true });
      const b2 = makeElement("text", 0, -600, 700, 40, { text: "Texto de largura fixa que quebra linha sozinho quando passa da largura", color: "#1f1f1f", fontSize: 40 });
      const c2 = makeElement("text", 900, -600, 120, 34, { text: "editando agora\nsegunda linha", color: "#1f1f1f", fontSize: 48, autoWidth: true });
      B().add([a, b2, c2]);
      tb.fitTextBoxes([a.id, b2.id, c2.id]);
      ops.fitRect({ x: -50, y: -950, w: 1800, h: 700 }, 40, 1);
      B().select([a.id]);
      await frames(3);
      out.style.display = "none";
      return;
    }
  }

  // ---- planner: notas e rodapé de gastos ----
  const wk = () => document.querySelector(`[data-el-id="${ids.weekly}"]`) as HTMLElement;
  await step("planner: nova nota", async () => {
    ops.focusElement(ids.weekly);
    B().select([]);
    await frames(2);
    const btn = [...wk().querySelectorAll<HTMLElement>(".np-wk-add")].find((b) => /Nota/.test(b.textContent ?? ""));
    click(btn);
    await frames(2);
    const ta = wk().querySelector<HTMLTextAreaElement>(".np-wk-note-edit");
    if (!ta) throw new Error("campo da nota não abriu");
    typeInto(ta, "fazer receita X");
    await frames(1);
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  const note = () => Object.values(D().events as Record<string, any>).find((e) => e.note);
  check("nota criada (evento note)", !!note() && note().title === "fazer receita X");
  check("nota aparece no planner", !!wk().querySelector(".np-wk-note"));
  await step("planner: riscar nota", () => click(wk().querySelector(".np-wk-note .np-wk-check")));
  check("nota riscada", note()?.done === true);
  await step("planner: editar nota", async () => {
    D().planDay(note().date, [], "e:" + note().id, null);
    const n = wk().querySelector<HTMLElement>(".np-wk-note")!;
    // clique sem arrastar abre a edição
    n.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: 5, clientY: 5 }));
    window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, clientX: 5, clientY: 5 }));
    await frames(2);
    const ta = wk().querySelector<HTMLTextAreaElement>(".np-wk-note-edit");
    if (!ta) throw new Error("edição não abriu");
    ta.focus();
    typeInto(ta, "fazer receita Y");
    await frames(1);
    ta.blur();
  });
  check("nota editada", note()?.title === "fazer receita Y");

  await step("planner: rodapé sem ligação", () => {});
  check("botão ligar aos gastos", !!wk().querySelector(".np-wkb-link"));
  await step("gastos: período desta semana", async () => {
    const { newPeriod } = await import("/src/lib/budget.ts" as string);
    const p = { ...newPeriod(), start: monday, days: 30, account: 600, entries: { [today]: [{ id: "a", label: "Almoço", amount: 35 }] } };
    B().updateData(ids.budget, { periods: [p], currentId: p.id });
  });
  await step("planner: ligar aos gastos", async () => {
    click(wk().querySelector(".np-wkb-link"));
    await wait(300);
    const opt = wk().querySelector<HTMLElement>(".np-wkb-option");
    if (!opt) throw new Error("lista de gastos vazia");
    click(opt);
  });
  check("rodapé mostra 7 dias", wk().querySelectorAll(".np-wkb-day").length === 7, `${wk().querySelectorAll(".np-wkb-day").length}`);
  {
    const todayCell = wk().querySelector(".np-wkb-day.is-today b")?.textContent ?? "";
    check("hoje: 20 − 35 = −15", /−15,00/.test(todayCell), todayCell);
  }
  await step("gastos: mudar o gasto reflete no planner", () => {
    const p = B().elements[ids.budget].data.periods[0];
    B().updateData(ids.budget, { periods: [{ ...p, entries: { [today]: [{ id: "a", label: "Almoço", amount: 5 }] } }] });
  });
  {
    const todayCell = wk().querySelector(".np-wkb-day.is-today b")?.textContent ?? "";
    check("hoje: 20 − 5 = +15", /\+15,00/.test(todayCell), todayCell);
  }
  // ---- gastos: início e fim exatos ----
  {
    const { addDays } = await import("/node_modules/date-fns/index.js" as string).catch(() => ({ addDays: null as any }));
    const plus = (d: string, n: number) => toDay(addDays ? addDays(new Date(d + "T12:00"), n) : new Date(new Date(d + "T12:00").getTime() + n * 864e5));
    const bel = () => document.querySelector(`[data-el-id="${ids.budget}"]`) as HTMLElement;
    const period = () => B().elements[ids.budget].data.periods[0];
    const dateInputs = () => [...bel().querySelectorAll<HTMLInputElement>('input[type="date"]')];
    await step("gastos: marcar 3 dias como passou", () => {
      B().updateData(ids.budget, { periods: [{ ...period(), passedUntil: 3 }] });
    });
    await step("gastos: escolher o fim", async () => {
      ops.focusElement(ids.budget);
      B().select([]);
      await frames(2);
      const [, end] = dateInputs();
      if (!end) throw new Error("campo Fim não achado (" + dateInputs().length + " campos de data)");
      typeInto(end, plus(monday, 9));
      await frames(2);
    });
    check("fim exato → 10 dias", period().days === 10 && period().start === monday, `${period().start} +${period().days}`);
    await step("gastos: mudar o início mantém o fim", async () => {
      const [start] = dateInputs();
      typeInto(start, plus(monday, 1));
      await frames(2);
    });
    check("início novo, mesmo fim", period().start === plus(monday, 1) && period().days === 9, `${period().start} +${period().days}`);
    check("dias marcados como passou continuam os mesmos", period().passedUntil === 2, String(period().passedUntil));
    check("gasto continua na data dele", !!period().entries[today]);
    await step("gastos: fim antes do início é recusado", async () => {
      const [, end] = dateInputs();
      typeInto(end, plus(monday, -5));
      await frames(2);
    });
    check("período não mudou e aviso aparece", period().days === 9 && !!bel().querySelector(".np-bd-range-hint.is-error"));
    {
      const wds = [...bel().querySelectorAll(".np-bd-day:not(.is-out) .np-bd-wd")].map((e) => e.textContent);
      check("cada dia mostra o dia da semana", wds.length === 9 && wds[0] === "ter", wds.join(","));
    }
    if (location.search.includes("stop=budgetdays")) {
      const card = bel().querySelector(".np-bd-day:not(.is-out)") as HTMLElement;
      const r = card.getBoundingClientRect();
      const cam = B().camera;
      ops.fitRect({ x: (r.left - cam.x) / cam.zoom - 20, y: (r.top - cam.y) / cam.zoom - 20, w: (r.width * 3) / cam.zoom + 40, h: r.height / cam.zoom + 40 }, 20, 3);
      out.style.display = "none";
      return;
    }
  }

  {
    const tel = () => document.querySelector(`[data-el-id="${ids.table}"]`) as HTMLElement;
    const tdata = () => B().elements[ids.table].data as { rows: string[][]; colWidths: number[] };
    const cell = (r: number, c: number) => tel().querySelector(`[data-tbl="${ids.table}:${r}:${c}"]`)!.parentElement as HTMLElement;
    const menuBtn = (label: string) =>
      [...tel().querySelectorAll<HTMLButtonElement>(".np-tbl-menu button")].find((b) => b.textContent!.includes(label));
    const rightClick = async (r: number, c: number) => {
      const el = cell(r, c);
      const b = el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 5, clientY: b.top + 5 }));
      await frames(2);
    };
    await step("tabela: 4 linhas x 3 colunas", async () => {
      B().updateData(ids.table, { rows: [["h1", "h2", "h3"], ["a", "b", "c"], ["d", "e", "f"], ["g", "h", "i"]], colWidths: [1, 1, 1] });
      ops.focusElement(ids.table);
      B().select([]);
      await frames(2);
    });
    await step("tabela: botão direito na linha 2 → menu", () => rightClick(2, 1));
    check("menu da tabela abre com excluir linha/coluna", !!menuBtn("Excluir esta linha") && !!menuBtn("Excluir esta coluna"));
    check("menu do quadro não abriu junto", !useCtxMenu.getState().menu);
    await step("tabela: excluir esta linha", async () => {
      menuBtn("Excluir esta linha")!.click();
      await frames(2);
    });
    check("linha do meio excluída", JSON.stringify(tdata().rows.map((r) => r[0])) === '["h1","a","g"]', JSON.stringify(tdata().rows));
    check("menu fecha depois", !tel().querySelector(".np-tbl-menu"));
    await step("tabela: excluir a coluna do meio", async () => {
      await rightClick(1, 1);
      menuBtn("Excluir esta coluna")!.click();
      await frames(2);
    });
    check("coluna do meio excluída", JSON.stringify(tdata().rows) === '[["h1","h3"],["a","c"],["g","i"]]' && tdata().colWidths.length === 2, JSON.stringify(tdata().rows));
    await step("tabela: inserir linha acima e coluna à esquerda", async () => {
      await rightClick(1, 0);
      menuBtn("Inserir linha acima")!.click();
      await frames(2);
      await rightClick(0, 1);
      menuBtn("Inserir coluna à esquerda")!.click();
      await frames(2);
    });
    check("inseriu nos lugares certos", JSON.stringify(tdata().rows) === '[["h1","","h3"],["","",""],["a","","c"],["g","","i"]]', JSON.stringify(tdata().rows));
    await step("tabela: barra exclui a linha da célula focada", async () => {
      (tel().querySelector(`[data-tbl="${ids.table}:1:0"]`) as HTMLTextAreaElement).focus();
      await frames(2);
      const del = [...tel().querySelectorAll<HTMLButtonElement>(".np-tbl-tools .np-tbl-del")][0];
      del.click();
      await frames(2);
    });
    check("barra excluiu a linha vazia", tdata().rows.length === 3 && tdata().rows[1][0] === "a", JSON.stringify(tdata().rows));
  }

  if (location.search.includes("stop=table")) {
    await (async () => {
      const el = document.querySelector(`[data-tbl="${ids.table}:1:1"]`)!.parentElement as HTMLElement;
      const b = el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 10 }));
      await frames(2);
      (document.querySelectorAll(".np-tbl-menu button")[4] as HTMLElement).dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    })();
    out.style.display = "none";
    return;
  }
  if (location.search.includes("stop=budget")) {
    const r = document.querySelector(`[data-el-id="${ids.budget}"] .np-bd-range-hint`)!.closest("section")!;
    r.scrollIntoView();
    const b = B().elements[ids.budget];
    ops.fitRect({ x: b.x + b.w * 0.7, y: b.y, w: b.w * 0.3, h: b.h * 0.45 }, 20, 3);
    out.style.display = "none";
    return;
  }
  if (location.search.includes("stop=planner")) {
    D().upsertEvent({ title: "ideia: ligar pro João", date: today, allDay: true, note: true, plannerOrder: 1e6 });
    ops.focusElement(ids.weekly);
    B().select([]);
    out.style.display = "none";
    return;
  }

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

  // ---- edição de imagem: recorte, fundo branco, borracha (img2 = 480×300 em 4500,1400) ----
  const IE = await import("/src/canvas/imageEdit.ts" as string);
  const { eraseSegment } = await import("/src/canvas/eraser.ts" as string);
  const px = new Uint8ClampedArray([255, 255, 255, 255, 230, 230, 230, 255, 0, 0, 0, 255]);
  IE.removeWhite(px, 0);
  check("fundo: força 0 tira só o branco puro", px[3] === 0 && px[7] === 255 && px[11] === 255);
  IE.removeWhite(px, 20);
  check("fundo: força 20 tira o cinza claro e mantém o preto", px[7] === 0 && px[11] === 255);
  // a imagem falsa tem 40 px: canvas com outra largura = ainda não pintado (-1)
  const imgCanvas = () => document.querySelector<HTMLCanvasElement>(`[data-el-id="${ids.img2}"] canvas.np-image`);
  const alphaAt = (fx: number, fy: number) => {
    const c = imgCanvas();
    if (!c || c.width !== 40) return -1;
    return c.getContext("2d")!.getImageData(Math.floor(fx * c.width), Math.floor(fy * c.height), 1, 1).data[3];
  };
  const painted = async () => {
    for (let i = 0; i < 100 && imgCanvas()?.width !== 40; i++) await wait(50);
  };
  await step("imagem: modo de recorte", () => {
    B().select([ids.img2]);
    IE.setCropping(ids.img2);
  });
  check("recorte mostra a imagem inteira apagada atrás", !!document.querySelector(`[data-el-id="${ids.img2}"] .np-img-ghost`));
  await step("imagem: cortar", () => {
    const el = B().elements[ids.img2];
    B().mutate((d: any) => void (d[el.id] = IE.cropTo(el, el.x + 10, el.y + 10, el.x + el.w / 2, el.y + el.h + 500)));
  });
  {
    const el = B().elements[ids.img2];
    check("cortar: caixa e frações do recorte", Math.round(el.w) === 230 && Math.round(el.h) === 290 && Math.abs(el.data.crop.x - 10 / 480) < 1e-6, JSON.stringify({ w: el.w, h: el.h, crop: el.data.crop }));
  }
  await step("imagem: remover fundo", async () => {
    B().updateData(ids.img2, { bgCut: 20 });
    await painted();
  });
  check("fundo branco some e o quadrado preto fica", alphaAt(0.05, 0.05) === 0 && alphaAt(0.4, 0.5) === 255, `canto=${alphaAt(0.05, 0.05)} meio=${alphaAt(0.4, 0.5)}`);
  await step("imagem: borracha", async () => {
    B().begin();
    const p = { x: 4500 + 0.4 * 480, y: 1400 + 0.5 * 300 };
    const r = eraseSegment(B().elements, p, p, 40);
    B().mutate((d: any) => {
      for (const u of r.upserts) d[u.id] = u;
    });
    B().commit();
    await wait(200);
  });
  check("borracha apaga o pixel na imagem", B().elements[ids.img2].data.erase?.length === 1 && alphaAt(0.4, 0.5) === 0, `erase=${JSON.stringify(B().elements[ids.img2].data.erase)} alfa=${alphaAt(0.4, 0.5)}`);
  await step("imagem: restaurar original", () => {
    IE.setCropping(null);
    const el = B().elements[ids.img2];
    B().mutate((d: any) => void (d[el.id] = IE.restoreImage(el)));
  });
  {
    const el = B().elements[ids.img2];
    check("restaurar: tamanho e edições originais", Math.round(el.w) === 480 && Math.round(el.x) === 4500 && !IE.isEdited(el), JSON.stringify({ x: el.x, w: el.w, data: el.data }));
  }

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
  {
    const { confirmDialog } = await import("/src/ui/ConfirmDialog.tsx" as string);
    let r1: unknown = "pendente", r2: unknown = "pendente";
    const alvo = add("confirm", "sticky", 9000, 9000, 200, 200, { text: "alvo", color: "#ffe066" });
    B().select([alvo.id]);
    await step("confirmação: Esc cancela", async () => {
      confirmDialog("Excluir teste?", "Detalhe.").then((v: boolean) => (r1 = v));
      await frames(2);
      check("confirmação: diálogo do app aparece", !!document.querySelector(".np-confirm.is-danger h2"));
      const tecla = (key: string) => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      tecla("Delete"); // com o diálogo aberto não apaga a seleção
      tecla("Escape");
      await frames(2);
    });
    check("confirmação: Esc responde não e não vaza para o canvas", r1 === false && !document.querySelector(".np-confirm") && B().selection.length === 1 && !!B().elements[alvo.id], JSON.stringify({ r1, sel: B().selection.length, existe: !!B().elements[alvo.id] }));
    await step("confirmação: botão confirma", async () => {
      confirmDialog("Começar?", undefined, "Começar", false).then((v: boolean) => (r2 = v));
      await frames(2);
      click(document.querySelector(".np-confirm-ok"));
      await frames(2);
    });
    check("confirmação: botão responde sim", r2 === true && !document.querySelector(".np-confirm"), String(r2));
    B().select([]);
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

  // câmera: mexer e trocar de quadro antes de salvar não pode levar a câmera para o outro quadro
  await step("câmera: troca de quadro logo depois de mexer", async () => {
    const homeId = B().boardId;
    ids.homeCam = JSON.stringify(D().boards[homeId].camera);
    await useUi.getState().openBoard(ids.subBoard);
    await wait(100);
    const c = B().camera;
    B().setCamera({ ...c, x: c.x + 321, zoom: 0.37 });
    ids.subCam = JSON.stringify(B().camera);
    useUi.getState().goBack();
    await wait(1200);
    ids.homeCamAfter = JSON.stringify(D().boards[homeId].camera);
  });
  check("quadro anterior guardou a própria câmera", JSON.stringify(D().boards[ids.subBoard].camera) === ids.subCam);
  check("quadro aberto não recebeu a câmera do outro", ids.homeCamAfter !== ids.subCam);
  await step("câmera salva olhando para o vazio: enquadra ao abrir", async () => {
    const homeId = B().boardId;
    D().updateBoard(homeId, { camera: { x: 99999, y: -99999, zoom: 0.3 } });
    await useUi.getState().openBoard(ids.subBoard);
    await wait(100);
    useUi.getState().goBack();
    await wait(300);
  });
  check(
    "itens visíveis depois de abrir",
    $$(".np-el").some((e) => {
      const r = e.getBoundingClientRect();
      return r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
    }),
    `board=${B().boardId === D().settings.homeBoardId ? "home" : B().boardId} cam=${JSON.stringify(B().camera)} els=${$$(".np-el").length}`,
  );
  await step("tema escuro", () => D().updateSettings({ theme: "dark" }));
  await step("zoom/fit", () => ops.fitAll());

  await step("exportar: janela abre e mostra os 4 níveis", async () => {
    const { openExportDialog } = await import("/src/ui/ExportDialog.tsx" as string);
    openExportDialog();
    await frames(3);
  });
  check("janela de exportar com 4 qualidades", $$(".np-export-preset").length === 4, String($$(".np-export-preset").length));
  {
    const exp = await import("/src/canvas/exportImage.ts" as string);
    const { useExportDialog } = await import("/src/ui/ExportDialog.tsx" as string);
    useExportDialog.setState({ open: false });
    // post-it próprio, longe do resto (os passos anteriores mexem nos outros itens)
    add("expSticky", "sticky", 20000, 20000, 200, 200, { text: "exportar", color: "#ffe670" });
    const has = true;
    let res: any = null;
    await step("exportar: renderiza post-it e texto", async () => {
      B().select([ids.expSticky]);
      res = await exp.renderBoardImage({ area: has ? "selection" : "board", scale: 1, format: "png", quality: 1, transparent: false, theme: "light" });
    });
    const camOk = Number.isFinite(B().camera.zoom);
    check("exportar: câmera e seleção restauradas", camOk && B().selection.length === 1);
    if (res) {
      check("exportar: tamanho = área × escala", res.width === 280 && res.height === 280, `${res.width}x${res.height}`);
      let px: number[] = [];
      try {
        // meio do post-it (40 px de margem + 100)
        px = [...res.canvas.getContext("2d").getImageData(140, 140, 1, 1).data];
      } catch (e) {
        px = [-1, String(e) as any];
      }
      check("exportar: post-it amarelo aparece na imagem", px[0] > 200 && px[1] > 180 && px[2] < 160, JSON.stringify(px));
      check("exportar: arquivo PNG gerado", res.blob.size > 1000 && res.blob.type === "image/png", `${res.blob.size}`);
      const big = exp.exportSize({ x: 0, y: 0, w: 20000, h: 20000 }, 4);
      check("exportar: limite de pixels respeitado", big.limited && big.w * big.h <= exp.MAX_PIXELS && big.w <= exp.MAX_SIDE, `${big.w}x${big.h}`);
      if (location.search.includes("stop=export")) {
        document.body.innerHTML = "";
        const img = document.createElement("img");
        img.src = res.canvas.toDataURL();
        img.style.cssText = "position:fixed;left:0;top:0;max-width:100%;background:#888";
        document.body.appendChild(img);
        return;
      }
    }
  }

  await step("pasta para IA: gera BOARD.md, TASKS.md, board.json e mapa", async () => {
    const { buildBoardExport } = await import("/src/lib/boardExport.ts" as string);
    const { renderBoardMap } = await import("/src/canvas/boardMap.ts" as string);
    const { openFolderSyncDialog, useFolderSyncDialog } = await import("/src/ui/FolderSyncDialog.tsx" as string);
    const els = Object.values(B().elements) as any[];
    const d = D();
    const out = buildBoardExport({ board: d.boards[B().boardId!], elements: els, tasks: d.tasks, tags: d.tags, boards: d.boards, imageTags: d.settings.imageTags ?? [], exportedAt: "2026-01-01 00:00" });
    const md: string = out.files["BOARD.md"];
    check("pasta IA: BOARD.md cita o post-it exportado", md.includes("exportar") && /\*\*P\d+\*\* post-it amarelo/.test(md), md.slice(0, 200));
    check("pasta IA: todos os itens têm código", els.filter((e) => e.type !== "arrow").every((e) => out.refs[e.id]));
    const json = JSON.parse(out.files["board.json"]);
    check("pasta IA: board.json válido", json.format === "nandplanner-board-export@1" && json.elements.length === els.filter((e) => e.type !== "arrow").length);
    check("pasta IA: README e TASKS", out.files["README.md"].includes("BOARD.md") && out.files["TASKS.md"].startsWith("# Tarefas"));
    const map = await renderBoardMap(els, out.refs, d.tasks);
    check("pasta IA: mapa PNG", !!map && map.size > 1000 && map.type === "image/png", String(map?.size));
    openFolderSyncDialog();
    await frames(3);
    check("pasta IA: janela abre", !!document.querySelector(".np-fsync"));
    useFolderSyncDialog.setState({ open: false });
  });

  {
    add("aiFrame", "frame", 30000, 30000, 900, 300, { title: "Mecânicas", color: "#ffffff", ai: true });
    const { applyInboxNow } = await import("/src/canvas/folderSync.ts" as string);
    const { buildBoardExport } = await import("/src/lib/boardExport.ts" as string);
    const cards = () => Object.values(B().elements).filter((e: any) => e.type === "text" && e.data.aiFrame === ids.aiFrame) as any[];
    const md1 = "<!-- modelo -->\nignorado\n## Movimento\n- andar em **grid** hex\n- [x] esquiva\n\n## Combate\nturnos *simples*\n";
    await step("área do Claude: arquivo vira cartões no frame", async () => {
      await applyInboxNow(B().boardId, ids.aiFrame, md1);
      await frames(3);
    });
    const c1 = cards();
    const fr = B().elements[ids.aiFrame] as any;
    check("área do Claude: 2 cartões dentro do frame", c1.length === 2 && c1.every((c) => c.x >= fr.x && c.y >= fr.y && c.x + c.w <= fr.x + fr.w && c.y + c.h <= fr.y + fr.h), JSON.stringify(c1.map((c) => [c.x, c.y, c.w, c.h])) + JSON.stringify([fr.x, fr.y, fr.w, fr.h]));
    const mov = c1.find((c) => c.data.aiKey === "movimento");
    check("área do Claude: título em negrito, lista e negrito do Markdown", !!mov && mov.data.html.startsWith("<b>Movimento</b>") && mov.data.html.includes("• andar em <b>grid</b>") && mov.data.text.includes("☑ esquiva"), mov?.data.html);
    check("área do Claude: badge no frame", !!document.querySelector(`[data-el-id="${ids.aiFrame}"] .np-frame-ai`) || !document.querySelector(`[data-el-id="${ids.aiFrame}"]`));
    await step("área do Claude: seção apagada sai do quadro, editada atualiza", async () => {
      await applyInboxNow(B().boardId, ids.aiFrame, "## Combate\nturnos com iniciativa\n" + "linha\n".repeat(30));
      await frames(2);
    });
    const c2 = cards();
    check("área do Claude: reconcilia (1 cartão, mesmo id)", c2.length === 1 && c2[0].id === c1.find((c) => c.data.aiKey === "combate")?.id && c2[0].data.text.includes("iniciativa"), String(c2.length));
    const fr2 = B().elements[ids.aiFrame] as any;
    check("área do Claude: frame cresce para caber", fr2.h >= c2[0].y + c2[0].h - fr2.y, `${fr2.h}`);
    const d = D();
    const out = buildBoardExport({ board: d.boards[B().boardId!], elements: Object.values(B().elements), tasks: d.tasks, tags: d.tags, boards: d.boards, imageTags: [], exportedAt: "x" });
    check("área do Claude: README e BOARD.md indicam o arquivo", /para-o-quadro\/mecanicas--\w+\.md/.test(out.files["README.md"]) && out.files["BOARD.md"].includes("Área do Claude") && out.files["BOARD.md"].includes("nota do Claude"));
  }

  {
    const { useFolderSync } = await import("/src/canvas/folderSync.ts" as string);
    const { buildBoardExport } = await import("/src/lib/boardExport.ts" as string);
    const SM = S as any;
    // PNG 40×40 com um quadrado preto de 20×20 no meio e o resto transparente
    SM.assetPhoto = async () => {
      const c = document.createElement("canvas");
      c.width = c.height = 40;
      c.getContext("2d")!.fillRect(10, 10, 20, 20);
      return (await new Promise<Blob>((r) => c.toBlob((b) => r(b!)))).arrayBuffer();
    };
    const entry = (id: string, type: string) => ({ id, type, title: `Asset ${id}`, photo: `${id}.png`, places: ["Lugar 1", "Lugar 2"], file: `x/${id}.png` });
    const setList = (assets: any[], stamps: Record<string, number>) => (SM.assetList = { content: JSON.stringify({ project: "Jogo", assets }), stamps });
    const root = () => document.querySelector(`[data-el-id="${ids.assets}"]`) as HTMLElement;
    const titles = () => [...root().querySelectorAll(".np-as-name")].map((e) => e.textContent);
    const btn = (text: string) => [...root().querySelectorAll<HTMLElement>("button")].find((b) => b.textContent!.trim().startsWith(text));
    const until = async (ok: () => boolean) => {
      for (let i = 0; i < 120 && !ok(); i++) await wait(50);
    };
    const configs = useFolderSync.getState().configs;
    await step("assets: sem lista mostra como ligar", async () => {
      add("assets", "assetList", 34000, 30000, 1400, 900, { title: "Assets do jogo", types: [], priorities: {} });
      ops.focusElement(ids.assets);
      await until(() => !!root()?.querySelector(".np-as-empty"));
    });
    check("assets: aviso sem lista", !!root().querySelector(".np-as-empty"));
    B().remove([ids.assets]);
    await frames(2);
    await step("assets: lista do projeto aparece separada por tipo", async () => {
      setList([entry("a", "placeholder"), entry("b", "final"), entry("c", "placeholder"), entry("d", "authored"), entry("a", "final"), { id: "ruim", type: "outro", title: "x" }], { "a.png": 1, "b.png": 1, "c.png": 1 });
      useFolderSync.setState({ configs: { [B().boardId]: { dir: "C:/fake/quadro" } } });
      add("assets", "assetList", 34000, 30000, 1400, 900, { title: "Assets do jogo", types: [], priorities: {} });
      ops.focusElement(ids.assets);
      await until(() => root()?.querySelectorAll(".np-as-photo img").length === 3);
    });
    check("assets: ordem Final, Autoral, Placeholder; inválidos e repetidos fora", titles().join() === "Asset b,Asset d,Asset a,Asset c", titles().join());
    const img = root().querySelector<HTMLImageElement>(".np-as-photo img");
    check("assets: foto cortada na arte e sem borrar", img?.naturalWidth === 20 && img.classList.contains("is-pixel"), String(img?.naturalWidth));
    check("assets: sem arquivo de foto mostra o aviso", root().querySelectorAll(".np-as-photo svg").length === 1);
    check("assets: lugares", root().querySelectorAll('[data-asset-id="b"] .np-as-places li').length === 2);
    await step("assets: prioridade alta sobe no grupo", async () => {
      click(root().querySelector('[data-asset-id="c"] .np-as-flag'));
      await frames(1);
      click(btn("Alta"));
    });
    check("assets: prioridade salva e ordena", B().elements[ids.assets].data.priorities.c === 1 && titles().join() === "Asset b,Asset d,Asset c,Asset a", titles().join());
    const d = D();
    const out = buildBoardExport({ board: d.boards[B().boardId!], elements: Object.values(B().elements), tasks: d.tasks, tags: d.tags, boards: d.boards, imageTags: [], exportedAt: "x" });
    check("assets: prioridade vai para o BOARD.md", out.files["BOARD.md"].includes("prioridade alta: c"));
    await step("assets: filtrar por dois tipos", async () => {
      click(btn("Placeholder"));
      await frames(1);
      click(btn("Final"));
    });
    check("assets: filtro", titles().join() === "Asset b,Asset c,Asset a", titles().join());
    await step("assets: arquivo mudou, a lista acompanha", async () => {
      setList([entry("a", "final"), entry("c", "placeholder")], { "a.png": 2, "c.png": 1 });
      await until(() => titles().length === 2);
    });
    check("assets: tipo atualizado sem perder a prioridade", titles().join() === "Asset a,Asset c" && root().querySelector('[data-asset-id="c"] .np-as-flag')!.textContent!.includes("Alta"), titles().join());
    await step("assets: arquivo com erro mantém a última lista", async () => {
      SM.assetList = { content: "{ pela metade", stamps: {} };
      await until(() => !!root().querySelector(".np-as-error"));
    });
    check("assets: mantém a lista e avisa", titles().length === 2 && !!root().querySelector(".np-as-error"));
    await step("assets: limpar prioridade e desfazer", async () => {
      click(root().querySelector('[data-asset-id="c"] .np-as-flag'));
      await frames(1);
      click(btn("Sem prioridade"));
    });
    check("assets: sem prioridade", !("c" in B().elements[ids.assets].data.priorities));
    B().undo();
    check("assets: desfazer devolve a prioridade", B().elements[ids.assets].data.priorities.c === 1);
    const kindOf = (id: string) => root().querySelector(`[data-asset-id="${id}"] .np-as-tag`)!.textContent!.trim();
    const pickKind = async (id: string, label: string) => {
      click(root().querySelector(`[data-asset-id="${id}"] .np-as-tag`));
      await until(() => !!root().querySelector(".np-as-kind .np-as-menu"));
      click([...root().querySelectorAll(".np-as-kind .np-as-menu button")].find((b) => b.textContent!.trim() === label)!);
      await until(() => kindOf(id) === label);
    };
    setList([{ id: "a", title: "Asset a", type: "final" }, { id: "c", title: "Asset c", type: "placeholder" }], {});
    await until(() => !root().querySelector(".np-as-error") && kindOf("a") === "Final");
    click(btn("Todos"));
    await frames(1);
    await pickKind("a", "Placeholder");
    check("assets: tipo trocado salvo", B().elements[ids.assets].data.kinds.a === "placeholder" && !root().querySelector(".np-as-kind .np-as-menu"));
    check("assets: muda de grupo e de contagem", root().querySelectorAll(".np-as-group.is-placeholder .np-as-row").length === 2 && root().querySelector(".np-as-filters .is-final b")!.textContent === "0");
    setList([{ id: "a", title: "Asset A novo", type: "final" }, { id: "c", title: "Asset c", type: "placeholder" }], {});
    await until(() => titles().includes("Asset A novo"));
    check("assets: escolha do usuário vale mais que o arquivo", kindOf("a") === "Placeholder");
    const d2 = D();
    const out2 = buildBoardExport({ board: d2.boards[B().boardId!], elements: Object.values(B().elements), tasks: d2.tasks, tags: d2.tags, boards: d2.boards, imageTags: [], exportedAt: "x" });
    check("assets: tipo escolhido vai para o BOARD.md", out2.files["BOARD.md"].includes("tipo escolhido pelo usuário: a = placeholder"));
    await pickKind("a", "Autoral placeholder");
    check("assets: troca de novo", B().elements[ids.assets].data.kinds.a === "authored");
    SM.assetList = null;
    useFolderSync.setState({ configs });
    B().remove([ids.assets]);
    delete ids.assets;
  }

  await step("seta: texto do meio com tamanho, negrito e cor", async () => {
    if (!B().elements[ids.arrow]) return;
    B().updateData(ids.arrow, { label: "rot", labelSize: 32, labelBold: true, labelColor: "#e03131" } as any);
    ops.focusElement(ids.arrow);
    await frames(3);
  });
  if (B().elements[ids.arrow]) {
    const sp = document.querySelector(`[data-el-id="${ids.arrow}"] .np-arrow-label span`) as HTMLElement | null;
    const cs = sp ? getComputedStyle(sp) : null;
    check("seta: rótulo formatado", !!cs && cs.fontSize === "32px" && Number(cs.fontWeight) >= 700 && cs.color === "rgb(224, 49, 49)", cs ? `${cs.fontSize} ${cs.fontWeight} ${cs.color}` : "sem rótulo");
  }
  await step("kanban: descrição ao passar o mouse", async () => {
    if (!B().elements[ids.kanban]) return;
    D().updateTask(ids.task, { notes: "descrição de teste\nsegunda linha" });
    ops.focusElement(ids.kanban);
    await frames(3);
    const card = document.querySelector(`[data-el-id="${ids.kanban}"] [data-task-id="${ids.task}"]`) as HTMLElement | null;
    if (!card) throw new Error("cartão não achado");
    card.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 450));
    await frames(2);
  });
  if (B().elements[ids.kanban]) {
    const tip = document.querySelector(".np-task-hover");
    check("kanban: descrição aparece ao lado do cartão", !!tip && tip.textContent!.includes("descrição de teste"), tip?.textContent ?? "nada");
    const { hideTaskHover } = await import("/src/widgets/TaskNoteHover.tsx" as string);
    hideTaskHover();
  }

  await step("nuvem: falha de rede mantém a fila e retoma na ordem", async () => {
    // câmera pendente (salva com atraso) entraria na fila no meio do teste
    await (await import("/src/store/board.ts" as string)).flushBoardForExit();
    const { db } = await import("/src/lib/db.ts" as string);
    const { useCloud, retryCloudWrites, waitForCloudWrites } = await import("/src/store/cloud.ts" as string);
    await waitForCloudWrites();
    const mock = (window as any).__SMOKE;
    mock.failWrites = true;
    const row = { ...D().tasks[ids.task], title: "Antes" };
    const first = db.put("tasks", [row]);
    row.title = "Depois";
    const second = db.put("tasks", [row]);
    await wait(100);
    check("nuvem sinaliza gravações pendentes e falha", useCloud.getState().pending === 2 && !!useCloud.getState().error, `pending=${useCloud.getState().pending}`);
    check("nuvem mostra falha na interface", !!document.querySelector(".cloud-status.is-error"));
    mock.failWrites = false;
    await retryCloudWrites(); await Promise.all([first, second]);
    check("nuvem preserva ordem das alterações", mock.tables.tasks.get(row.id).title === "Depois");
    check("fila concluída só após confirmação", useCloud.getState().pending === 0 && !useCloud.getState().error);
    D().updateTask(row.id, { title: "Tarefa A" });
    await waitForCloudWrites();
  });
  await step("nuvem: atualiza registros externos e protege edição local", async () => {
    const { waitForCloudWrites } = await import("/src/store/cloud.ts" as string);
    await B().flushSave(); await waitForCloudWrites();
    const mock = (window as any).__SMOKE;
    const task = { ...mock.tables.tasks.get(ids.task), title: "Alterada em outro dispositivo" };
    mock.tables.tasks.set(task.id, task);
    await D().refresh();
    check("tarefa remota aparece sem recarregar app", D().tasks[ids.task].title === task.title);
    const el = Object.values(B().elements)[0] as any;
    if (el) {
      B().begin(); B().update(el.id, { x: el.x + 15 });
      const accepted = B().applyRemote([]);
      check("gesto em andamento não é sobrescrito", !accepted && !!B().elements[el.id]);
      B().commit(); await B().flushSave(); await waitForCloudWrites();
    }
    useUi.getState().setPanel("settings"); await frames();
    check("configurações mostram a conta e a nuvem", !!document.querySelector(".cloud-account"));
    useUi.getState().setPanel(null);
  });
  await step("atualizador: consulta, falhas e instalação sem perder pendências", async () => {
    const updates = await import("/src/store/updates.ts" as string);
    const cloud = await import("/src/store/cloud.ts" as string);
    const mock = (window as any).__SMOKE;
    await B().flushSave(); await cloud.waitForCloudWrites();
    mock.updateMode = "404"; await updates.checkForUpdates();
    check("canal ainda não publicado tem mensagem própria", updates.useUpdates.getState().phase === "unpublished");
    mock.updateMode = "error"; await updates.checkForUpdates();
    check("erro de consulta não trava o app", updates.useUpdates.getState().phase === "error");
    mock.updateMode = null; await updates.checkForUpdates();
    check("sem nova versão não oferece instalação", updates.useUpdates.getState().phase === "current");
    mock.updateMode = "update"; await updates.checkForUpdates(); await frames();
    check("nova versão aparece na interface", updates.useUpdates.getState().version === "0.3.0" && !!document.querySelector(".update-notice"));
    mock.failDownload = true; await updates.downloadUpdate();
    check("falha na assinatura impede instalação", updates.useUpdates.getState().phase === "available" && !mock.installCalls);
    mock.failDownload = false; await updates.downloadUpdate();
    check("download concluído aguarda ação do usuário", updates.useUpdates.getState().phase === "ready" && !mock.installCalls);
    const el = Object.values(B().elements)[0] as any;
    mock.failWrites = true; B().update(el.id, { x: el.x + 2 });
    await updates.installUpdate();
    check("gravação pendente impede reinício", !mock.installCalls && updates.useUpdates.getState().phase === "ready" && !!updates.useUpdates.getState().error);
    mock.failWrites = false; await cloud.retryCloudWrites(); await cloud.waitForCloudWrites();
    mock.failInstall = true; await updates.installUpdate();
    check("falha do instalador libera nova consulta e download", !mock.installCalls && updates.useUpdates.getState().phase === "error");
    mock.failInstall = false; await updates.checkForUpdates(); await updates.downloadUpdate();
    await updates.installUpdate();
    check("instala só depois de confirmar os dados", mock.installCalls === 1 && cloud.useCloud.getState().pending === 0 && B().saveStatus === "saved");
    updates.useUpdates.setState({ phase: "current", dismissed: true, error: null });
  });
  await wait(500);
  const loops = S.errors.filter((e) => /Maximum update depth|#185|getSnapshot should be cached/.test(e));
  check("sem loop de render", loops.length === 0, loops[0] ?? "");
  check("sem erros no console", S.errors.length === 0, `${S.errors.length} erros`);
  out.textContent = "SMOKE-DONE\n" + steps.join("\n") + "\n--- erros ---\n" + S.errors.join("\n");
}
main().catch((e) => {
  out.textContent = "SMOKE-CRASH " + (e?.stack ?? e) + "\n" + steps.join("\n");
});
