import { Fragment, useEffect } from "react";
import { X } from "lucide-react";
import { useUi } from "../store/ui";
import { SHORTCUTS } from "./shortcuts";
import "./HelpPanel.css";

/**
 * Quebra o texto de uma tecla em partes: " / " separa alternativas e "+"
 * separa combinações. Partes que começam com minúscula (ex.: "arrastar" em
 * "Espaço+arrastar") são texto corrido, não tecla.
 */
function KeyChips({ keys }: { keys: string }) {
  const alternatives = keys.split(" / ");
  return (
    <span className="np-help-keys">
      {alternatives.map((alt, i) => (
        <Fragment key={i}>
          {i > 0 && <span className="np-help-sep">ou</span>}
          {alt.split("+").map((part, j) => (
            <Fragment key={j}>
              {j > 0 && "+"}
              {/^[a-zà-ú]/.test(part) ? (
                <span className="np-help-text">{part}</span>
              ) : (
                <kbd>{part}</kbd>
              )}
            </Fragment>
          ))}
        </Fragment>
      ))}
    </span>
  );
}

export function HelpPanel() {
  const panel = useUi((s) => s.panel);
  const open = panel === "help";

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") useUi.getState().setPanel(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;

  const close = () => useUi.getState().setPanel(null);

  return (
    <div
      className="np-modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="np-modal np-help" role="dialog" aria-modal="true" aria-labelledby="np-help-title">
        <div className="np-panel-header">
          <span id="np-help-title">Atalhos de teclado</span>
          <button className="np-icon-btn" onClick={close} aria-label="Fechar" title="Fechar (Esc)">
            <X size={18} />
          </button>
        </div>
        <div className="np-panel-body np-help-body">
          <div className="np-help-grid">
            {SHORTCUTS.map((s) => (
              <div className="np-help-row" key={s.keys + s.label}>
                <KeyChips keys={s.keys} />
                <span className="np-help-label">{s.label}</span>
              </div>
            ))}
          </div>

          <h3 className="np-help-h">Dicas</h3>
          <ul className="np-help-tips">
            <li>Dê duplo clique no vazio do quadro para criar um post-it.</li>
            <li>
              Arraste as bolinhas azuis de um item para criar setas; clique nelas para criar um item ligado. Ao soltar a ponta, perto do meio de um lado ela gruda naquele lado; no resto do item ela segue a borda. Segure Ctrl para prender num ponto exato e Alt para deixar a ponta solta.
            </li>
            <li>Arraste cartões do kanban para o quadro, para o planner ou para o calendário.</li>
            <li>No planner semanal, arraste tarefas e eventos dentro do dia para mudar a ordem.</li>
            <li>
              Planner: "Nota" cria uma ideia/anotação no dia (não vira tarefa; aparece também no calendário). No rodapé, ligue ao "Gastos do mês"
              para ver quanto sobra em cada dia.
            </li>
            <li>Botão direito num item abre as ações dele (abrir, lembrete, virar tarefa, travar, ordem...); no vazio, cria um post-it ali.</li>
            <li>
              Imagens: botão direito → tags (ex.: um projeto). A barra de baixo filtra por tag; "Aproximar" junta as imagens da tag na tela, sem mexer no
              quadro. Ctrl+C numa imagem copia a imagem de verdade (cola em outros apps).
            </li>
            <li>
              Texto: um clique cria um texto que cresce com o que você digita; arrastar cria um com largura fixa. As laterais mudam a largura (quebra
              linha), cima/baixo deixam a caixa mais alta (nunca menor que o texto), os cantos mudam o tamanho da fonte. O tamanho também pode ser digitado na barra. Texto vazio some.
            </li>
            <li>Cole um link do YouTube no quadro para criar um cartão de vídeo.</li>
            <li>Tabela: Tab e Enter andam entre células; Enter na última linha cria outra. Clique com o botão direito numa célula para inserir ou excluir aquela linha/coluna (o que vai sumir fica em vermelho).</li>
            <li>Fechar a janela deixa o app na bandeja; os alarmes continuam funcionando.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
