import { useEffect, useRef, useState } from "react";
import { editFlush, useBoard } from "../store/board";

/**
 * Rascunho de um texto editado no canvas (post-it, texto, forma, título de frame, rótulo de seta).
 * - ao entrar em edição, o rascunho recomeça do valor atual;
 * - ao SAIR da edição por qualquer caminho (Esc, perder o foco, clicar no quadro, trocar de ferramenta...),
 *   o rascunho é salvo. Antes, clicar no quadro encerrava a edição sem passar pelo blur e o texto se perdia.
 * `read` lê o valor salvo no elemento; `write` grava (um passo de desfazer).
 */
export function useEditDraft(
  id: string,
  initial: string,
  editing: boolean,
  read: (data: unknown) => string | undefined,
  write: (v: string) => object,
  /** chamado depois de salvar (ex.: ajustar a caixa do texto ao conteúdo) */
  after?: (id: string) => void,
  /** forma canônica do rascunho para comparar com `read` (ex.: HTML → [texto, html]) */
  norm?: (v: string) => string,
) {
  const [draft, setDraft] = useState(initial);
  const [wasEditing, setWas] = useState(false);
  if (editing && !wasEditing) {
    setWas(true);
    setDraft(initial);
  } else if (!editing && wasEditing) setWas(false);

  const latest = useRef(draft);
  latest.current = editing && !wasEditing ? initial : draft;
  const fns = useRef({ read, write, after, norm });
  fns.current = { read, write, after, norm };

  const save = () => {
    const st = useBoard.getState();
    const el = st.elements[id];
    if (!el) return;
    const v = latest.current;
    const cur = fns.current.norm ? fns.current.norm(v) : v;
    if ((fns.current.read(el.data) ?? "") !== cur) st.updateData(id, fns.current.write(v) as never);
    fns.current.after?.(id);
  };

  // saiu da edição (ou o elemento sumiu durante a edição): salva o que foi digitado
  // também registra o salvamento para o board chamar na hora em que a edição termina (ver editFlush)
  useEffect(() => {
    if (!editing) return;
    const fn = () => save();
    editFlush.fn = fn;
    return () => {
      if (editFlush.fn === fn) editFlush.fn = null;
      save();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, id]);

  const done = () => {
    save();
    useBoard.getState().setEditing(null);
  };
  return { draft, setDraft, done };
}
