// Rodapé do planner semanal ligado ao "Gastos do mês": mostra quanto sobra em cada dia
// (gasto máximo do dia − o que já foi gasto). O widget de gastos pode estar em outro quadro.
import { useEffect, useMemo, useState } from "react";
import { Link2, Unlink, Wallet } from "lucide-react";
import { useBoard } from "../store/board";
import { useData } from "../store/data";
import { useUi } from "../store/ui";
import { db } from "../lib/db";
import { BudgetDay, computePeriod, money } from "../lib/budget";
import { focusElement } from "../canvas/ops";
import type { CanvasElement, ElementOf, ID } from "../types";

type BudgetEl = ElementOf<"budget">;
type Link = { boardId: ID; elementId: ID };

/** Todos os widgets de gastos, de todos os quadros (o quadro aberto vem da memória, os outros do banco). */
async function findBudgets(): Promise<{ boardId: ID; boardName: string; el: BudgetEl }[]> {
  const { boards } = useData.getState();
  const open = useBoard.getState();
  const out: { boardId: ID; boardName: string; el: BudgetEl }[] = [];
  for (const b of Object.values(boards)) {
    const els: CanvasElement[] = b.id === open.boardId ? Object.values(open.elements) : await db.list<CanvasElement>("elements", b.id);
    for (const el of els) if (el.type === "budget") out.push({ boardId: b.id, boardName: b.name, el });
  }
  return out;
}

/** O widget de gastos ligado, sempre atualizado: do quadro aberto ao vivo; de outro quadro, relido ao focar a janela. */
function useLinkedBudget(link: Link | null | undefined): BudgetEl | null | undefined {
  const openBoardId = useBoard((s) => s.boardId);
  const local = useBoard((s) => (link && s.boardId === link.boardId ? s.elements[link.elementId] : undefined));
  const [remote, setRemote] = useState<BudgetEl | null | undefined>(undefined);
  const isLocal = !!link && openBoardId === link.boardId;
  useEffect(() => {
    if (!link || isLocal) return;
    let alive = true;
    const load = () =>
      db
        .list<CanvasElement>("elements", link.boardId)
        .then((rows) => {
          const el = rows.find((r) => r.id === link.elementId);
          if (alive) setRemote(el?.type === "budget" ? el : null);
        })
        .catch(() => alive && setRemote(null));
    load();
    window.addEventListener("focus", load);
    return () => {
      alive = false;
      window.removeEventListener("focus", load);
    };
  }, [link?.boardId, link?.elementId, isLocal]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!link) return null;
  if (isLocal) return local?.type === "budget" ? local : null;
  return remote; // undefined = carregando
}

function Picker({ onPick, onClose }: { onPick: (l: Link) => void; onClose: () => void }) {
  const [list, setList] = useState<Awaited<ReturnType<typeof findBudgets>> | null>(null);
  useEffect(() => {
    findBudgets().then(setList).catch(() => setList([]));
  }, []);
  return (
    <div className="np-wkb-picker" onPointerDown={(e) => e.stopPropagation()}>
      <div className="np-wkb-picker-title">Ligar a qual controle de gastos?</div>
      {list === null && <div className="np-wkb-hint">Procurando…</div>}
      {list?.length === 0 && <div className="np-wkb-hint">Nenhum "Gastos do mês" encontrado. Crie um pelo menu de widgets.</div>}
      {list?.map((b) => (
        <button key={b.el.id} className="np-wkb-option" onClick={() => onPick({ boardId: b.boardId, elementId: b.el.id })}>
          <Wallet size={14} />
          <span>{b.el.data.title || "Gastos do mês"}</span>
          <small>{b.boardName}</small>
        </button>
      ))}
      <button className="np-wkb-cancel" onClick={onClose}>
        Cancelar
      </button>
    </div>
  );
}

export function BudgetFooter({ el, days, todayStr }: { el: ElementOf<"weekly">; days: string[]; todayStr: string }) {
  const link = el.data.budget;
  const budget = useLinkedBudget(link);
  const [picking, setPicking] = useState(false);
  const setLink = (l: Link | null) => {
    useBoard.getState().updateData(el.id, { budget: l } as never);
    setPicking(false);
  };

  // dia → situação no período do controle de gastos que o contém
  const byDate = useMemo(() => {
    const m = new Map<string, BudgetDay>();
    for (const p of budget?.data.periods ?? []) for (const d of computePeriod(p).days) m.set(d.date, d);
    return m;
  }, [budget]);

  const open = () => {
    if (!link) return;
    if (useBoard.getState().boardId === link.boardId) focusElement(link.elementId);
    else useUi.getState().openBoard(link.boardId, { focusElementId: link.elementId });
  };

  if (!link || budget === null)
    return (
      <div className="np-wkb is-empty" data-interactive>
        {budget === null && link && <span className="np-wkb-hint">O controle de gastos ligado foi excluído.</span>}
        <button className="np-wkb-link" onClick={() => setPicking(true)} title="Mostra no rodapé quanto dinheiro sobra em cada dia">
          <Link2 size={14} /> Ligar ao controle de gastos
        </button>
        {picking && <Picker onPick={setLink} onClose={() => setPicking(false)} />}
      </div>
    );

  const cur = budget?.data.currency ?? "€";
  return (
    <div className="np-wkb" data-interactive>
      {days.map((d) => {
        const info = byDate.get(d);
        if (!info) return <div key={d} className="np-wkb-day is-out" title="Fora dos períodos do controle de gastos">—</div>;
        const over = info.left < 0;
        return (
          <button
            key={d}
            className={`np-wkb-day${over ? " is-over" : " is-ok"}${info.passed ? " is-passed" : ""}${d === todayStr ? " is-today" : ""}`}
            onClick={open}
            title={`Máximo do dia: ${money(info.max, cur)} · gasto: ${money(info.spent, cur)}${info.passed ? " · dia fechado" : ""}\nClique para abrir o controle de gastos`}
          >
            <small>{info.passed ? (over ? "estourou" : "sobrou") : "sobra"}</small>
            <b>
              {over ? "−" : "+"}
              {money(Math.abs(info.left), cur)}
            </b>
          </button>
        );
      })}
      <div className="np-wkb-tools">
        <button title="Trocar o controle de gastos" onClick={() => setPicking(true)}>
          <Wallet size={13} />
        </button>
        <button title="Desligar do controle de gastos" onClick={() => setLink(null)}>
          <Unlink size={13} />
        </button>
      </div>
      {picking && <Picker onPick={setLink} onClose={() => setPicking(false)} />}
    </div>
  );
}
