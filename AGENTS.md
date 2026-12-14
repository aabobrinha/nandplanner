# nandplanner — guia do código

App de desktop (Tauri 2 + React 19 + TS + Vite) estilo Miro para organização pessoal. Interface em **português (pt-BR)**. Plano e fases: `../PLANO.md`.

> **Par com `CLAUDE.md`:** ao consultar este arquivo, leia também o `CLAUDE.md` (o mesmo guia para o Claude) e siga o que estiver lá. Ao mudar uma regra aqui, faça a mesma mudança lá.

## Modelos e delegação

Priorize o equilíbrio entre qualidade e consumo de tokens. Utilize o GPT-6.2 Sol (High) como modelo principal, delegando tarefas simples e repetitivas ao GPT-6 Luna (Low), correções pontuais e testes ao GPT-6.1 Terra (Medium) e problemas de alta complexidade ou decisões arquiteturais ao GPT-6.3 Astra (High). Utilize subagentes de maneira estratégica, apenas quando houver benefício real, fornecendo somente o contexto necessário, evitando processamento redundante e revisando as entregas delegadas antes de integrá-las.

## Continuidade entre agentes
- Leia `CONTINUIDADE.md` antes de continuar trabalho de Supabase, distribuição, atualizações ou mobile.
- Mantenha esse arquivo atualizado após cada etapa relevante, teste ou bloqueio e antes de encerrar a sessão. Registre implementação separadamente de validação real e indique o próximo passo exato.
- Nunca inclua senhas, tokens, chaves privadas ou dados pessoais de teste no documento. Preserve a decisão de Supabase como único banco ativo.

## Comandos
- `npx tsc --noEmit` — checagem de tipos (rode sempre ao terminar uma alteração no frontend)
- `cd src-tauri && cargo check` — checagem do Rust (Rust em `~/.cargo/bin`)
- `npm run tauri dev` — roda o app
- Teste de fumaça (pegue loops/erros de render antes de gerar build): `npx vite --port 1420` em segundo plano + `sh smoke/run.sh`. Monta o app inteiro em Chromium headless com perfil isolado com backend Tauri falso (`smoke/index.html`) e exercita elementos, widgets, painéis, menu de contexto e filtro de imagens (`smoke/smoke.ts`). Ao criar feature nova, acrescente um passo lá.

## Arquitetura
- **Rust (`src-tauri/src`)**: `db.rs` (Supabase REST autenticado; SQLite somente para importação legada em leitura), `scheduler.rs` (agendador de lembretes, roda a cada 5 s, dispara notificação/janela de alarme/som), `audio.rs` (som via rodio numa thread), `lib.rs` (comandos, bandeja, autostart, fechar = esconder).
- **Tipos**: `src/types.ts` (fonte da verdade; Rust lê os mesmos campos JSON em camelCase). Datas são texto local: `"YYYY-MM-DD"` e `"YYYY-MM-DDTHH:MM"` — use `src/lib/dates.ts`.
- **Stores (zustand)**:
  - `store/data.ts` — `useData`: quadros, tarefas, tags, eventos, lembretes, sons, configurações. Cada ação envia ao Supabase pela fila em memória de `store/cloud.ts`.
  - `store/board.ts` — `useBoard`: elementos do quadro aberto, câmera, seleção, ferramenta, undo/redo, autosave. **Toda mudança em elementos passa por `mutate/add/update/updateData/remove`** (registra histórico e salva). Para gestos contínuos use `begin()` … `commit()` (um passo de desfazer).
  - `store/ui.ts` — `useUi`: navegação entre quadros (`openBoard`, `trail`), painel aberto (`panel`), `taskPanelId`, `reminderDialog`, `eventDialog`, `showToast`.
- **Canvas (`src/canvas`)**: `Canvas.tsx` (ponteiro, ferramentas, overlay de seleção), `ElementView.tsx` (registro de renderizadores), `ArrowLayer.tsx`, `geometry.ts`, `ops.ts` (operações: copiar/colar, zoom, imagens, agrupar...), `dnd.ts` (arrastar tarefas entre kanban/planner/calendário/canvas), `snap.ts` (guias), `eraser.ts`.
- **Widgets (`src/widgets`)**: componentes de elementos especiais registrados em `widgets/index.ts` com `registerElement(type, Comp)`. Recebem `ElementProps` (`el`, `selected`, `editing`, `zoom`).
- **UI (`src/ui`)**: barras, painéis e diálogos montados em `App.tsx`.

## Convenções importantes
- Dentro de um elemento do canvas, qualquer controle clicável (botão, input, lista) precisa de **`data-interactive`** — senão o canvas trata o clique como seleção/arrasto. Listas roláveis dentro de widgets usam **`data-scroll`** (a roda do mouse rola a lista em vez de dar zoom).
- Inputs devem chamar `e.stopPropagation()` no `onKeyDown` para não disparar atalhos do canvas (os atalhos já ignoram eventos vindos de INPUT/TEXTAREA/SELECT, mas é bom manter).
- Alvos de soltura de tarefas: `data-drop-status`, `data-drop-day` (planner), `data-drop-due` (calendário). Comece um arrasto de tarefa com `beginTaskDrag(e, taskId, { onClick })`.
- CSS: variáveis de tema em `src/styles.css` (`--panel`, `--panel-2`, `--border`, `--text`, `--text-2`, `--accent`, `--accent-soft`, `--danger`, `--shadow`, `--radius`, `--widget-bg`). Classes compartilhadas: `.np-panel`, `.np-panel-header`, `.np-panel-body`, `.np-modal-backdrop`, `.np-modal`, `.np-field`, `.np-row`, `.np-btn` (`.primary`, `.danger`), `.np-icon-btn`, `.np-toggle`, `.np-widget`, `.np-widget-header`, `.np-widget-title`. **Estilos novos de um componente vão num arquivo `.css` próprio ao lado dele**, importado pelo componente (não edite `styles.css` em paralelo com outros).
- Dialogs/painéis: elementos fora do canvas não precisam de `data-interactive`, mas devem ficar acima dele (z-index ≥ 30).
- Backend: comandos em `lib.rs` — `db_list/db_put/db_delete`, `asset_save` (bytes crus + header `x-ext`), `asset_import(path)`, `sound_preview(file)`, `sound_stop`, `alarms_active`, `alarm_dismiss(reminderId)`, `alarm_dismiss_all`, `alarm_snooze(reminderId, minutes)`, `alarm_test(...)`, `reminders_next`, `focus_main(payload)`, `quit_app`. Eventos emitidos: `alarms-changed` (lista de `ActiveAlarm`), `data-changed` ("reminders"), `focus-target`.
- Seletores do zustand (`useData((s) => ...)` etc.) devem devolver valores já guardados no estado. **Nunca** `s.x ?? []`, `.filter()`, `.map()` ou `{...}` dentro do seletor: cria um valor novo a cada leitura e o React entra em loop infinito (erro #185, quadro trava). Leia o valor cru e aplique o padrão/derivação fora (ex.: `const NO_TAGS = []` no módulo). Exceção: derivar dentro de `useShallow(...)` (zustand/react/shallow), que compara item a item.
- Sem dependências novas sem necessidade real.

## Armazenamento na nuvem
- Supabase é o único banco ativo; não reintroduza gravações locais em SQLite. `db.rs` mantém apenas cache temporário em RAM e cópias de arquivos em `cloud-cache/<user>/`.
- A URL e a chave publicável vêm de `.env.local`; nunca use `service_role`/`sb_secret_` no app. RLS por `auth.uid()` é obrigatória em registros e Storage.
- `CloudGate` autentica e configura a sessão Rust antes de inicializar os stores. A importação legada exige conta vazia e preserva o banco original.
- Gravações passam por `lib/db.ts` e `store/cloud.ts`. Pendências não podem ser tratadas como salvas; sair deve aguardar `flushBoardForExit` e `waitForCloudWrites`.
- Atualizações externas usam `useData.refresh`/`useBoard.applyRemote`, sem criar histórico ou reenviar os registros e sem sobrescrever um gesto em andamento.

## Distribuição Windows
- Leia e atualize `CONTINUIDADE.md` ao trabalhar em releases. O build assinado usa `npm run release:windows`; teste do manifesto: `npm run test:release`.
- Preserve a chave privada original fora do Git e do OneDrive. `release:setup` não deve gerar outra chave para uma linha de atualização já instalada.
- Updater: `store/updates.ts`, `ui/AppUpdates.tsx`. Não instalar antes de salvar rascunhos/câmera e aguardar a fila de nuvem; mantenha a UI bloqueada durante a preparação final.
- Workflow preparado cria rascunhos. Gerar um instalador não prova atualização N → N+1 nem autoriza tratar uma release não publicada como operacional.


## Distribuição Android (APK direto, sem Google Play)
- `npm run android:build` gera o APK assinado em `D:\nandplanner-build\android` (SDK/NDK/Gradle no D; ver `scripts/android.mjs`). A chave é criada uma vez pelo usuário com `npm run android:key` e fica em `~/.nandplanner`, fora do Git e do OneDrive; nunca gere outra (o celular recusa atualizar com chave diferente).
- Código só de desktop fica atrás de `#[cfg(desktop)]` (Rust) ou `isAndroid` (`src/lib/platform.ts`). No Android a atualização procura um `.apk` na última release do GitHub e abre o download no navegador.
