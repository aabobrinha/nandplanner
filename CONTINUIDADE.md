# nandplanner — continuidade entre Codex e Claude

Última atualização: **12/12/2026** (horário de Brasília).

Este é o registro de continuidade do trabalho. Leia este arquivo, `AGENTS.md` e `CLAUDE.md` antes de continuar. Atualize-o após cada etapa relevante, teste, descoberta ou bloqueio e antes de encerrar a sessão. A documentação registra evidências; um recurso implementado não deve ser tratado como validado em produção sem teste correspondente.

## 1. Pedido do usuário e decisões já tomadas

O usuário quer transformar o nandplanner em um app distribuível e sincronizado, com:

1. Instalador Windows.
2. Atualizações automáticas no Windows.
3. Supabase como banco de dados.
4. Versão Android/APK usando a mesma conta e os mesmos dados do PC.
5. Atualizações do Android.

**Decisão explícita:** o Supabase é o único banco ativo. O usuário preferiu depender de internet a manter um sistema de sincronização entre SQLite e nuvem. Não reintroduza um banco local para uso normal sem discutir essa mudança de escopo.

**Atualização (15/12/2026):** a pedido do usuário, a tela de entrada ganhou "Usar apenas localmente" ("não necessita de conta"). Nesse modo o app usa o SQLite deste computador (`nandplanner.db`, o mesmo banco da versão antiga) e `assets/`, sem login e sem nuvem. Nas Configurações dá para trocar de modo: "Usar apenas localmente" na nuvem, "Entrar em uma conta" no local. **Não há sincronização entre os dois modos.** Continua sem decisão como juntar dados de um modo no outro. Validado: teste Rust `local_mode_roundtrip` e leitura de uma cópia do banco real (3 quadros, 396 elementos, todos os 111 arquivos citados presentes).

O usuário autorizou continuar a implementação e pediu este Markdown detalhado para alternar entre Codex e Claude. Essa autorização inclui o trabalho necessário no código e a configuração do projeto Supabase já aberto no navegador. Não autoriza publicar dados privados, apagar dados pessoais, contratar planos pagos ou guardar senhas no repositório.

## 2. Resumo do estado atual

| Área | Implementação | Verificação feita | O que ainda falta |
|---|---|---|---|
| Supabase como banco único | Implementada | Auth acessível; importação real; leituras e gravações reais confirmadas | Validar duas instalações reais ao mesmo tempo |
| Login/cadastro por e-mail e senha | Implementado | Usuário criou conta, confirmou e entrou no app | Recuperação de senha e preparação do e-mail para distribuição |
| Importação do SQLite antigo | Implementada | Usuário importou seus dados; banco original preservado | Testar uma importação com arquivos reais; o banco migrado não referenciava arquivos |
| Privacidade por conta/RLS | Implementada | Teste transacional de duas contas no Supabase passou | Repetir após mudanças no esquema/políticas |
| Imagens e sons privados | Implementado | Políticas SQL e upload/download real de PNG, com cache reconstruído e SHA-256 idêntico | Reprodução de som e leitura entre instalações independentes |
| Atualização dos dados/Realtime | Implementada | Reconciliação com backend falso passou | Realtime ponta a ponta em duas instalações autenticadas |
| Fila de gravação/erro de rede | Implementada em memória | Falha simulada, reenvio e ordem de gravações passaram | Validar perda e retorno de conexão em sessão real |
| Lembretes Windows | Adaptados ao Supabase | Cálculos Rust e funções SQL de disparo/adiamento passaram | Testar notificação, áudio e bandeja com conta real e conexão interrompida |
| Instalador Windows | NSIS 0.2.0 gerado e instalado por usuário | Instalador código 0; versão 0.2.0; usuário entrou e o quadro carregou em `http://tauri.localhost/`, com estado Salvo | Bandeja/autostart e atualização sobre versão anterior |
| Atualizador Windows | Implementado e canal público 0.2.1 publicado | Manifesto/instalador/assinatura HTTP 200 sem login; SHA-256 e assinaturas criptográficas conferidos | Usuário testar 0.2.0 → 0.2.1 e configurar segredos do CI para builds futuros |
| Android/APK | Pendente | Não houve compilação nem teste Android | Ambiente, dependências, UI, gestos e lembretes nativos |
| Atualizador Android | Pendente | Não testado | Definir distribuição e implementar o fluxo correspondente |

**Etapa atual:** **0.2.1 publicada e marcada Latest**, com a mesma lógica e chave de assinatura, para o usuário testar 0.2.0 → 0.2.1 pelo app. Instalador novo não foi executado nesta máquina; versão instalada confirmada em 0.2.0 antes da publicação. Aguardando resultado do teste pelo usuário. Validação simultânea entre clientes continua pendente.

## 3. O que foi implementado na migração Supabase

### 3.1 Banco e segurança

- Projeto conectado: `vesixvrmhptyutkwojsh`, URL pública `https://vesixvrmhptyutkwojsh.supabase.co`.
- Migração inicial: `supabase/migrations/202612120001_cloud.sql`.
- A migração **já foi executada com sucesso no projeto remoto**. Não a execute novamente indiscriminadamente: ela usa `create table`/`create function`, não é um script de reset. Para alterações posteriores, crie outra migração.
- Tabela `public.np_records`: chave composta `(user_id, collection, id)`, campos `parent`, `data JSONB`, `updated_at` calculado no servidor.
- Coleções: `boards`, `elements`, `tasks`, `tags`, `events`, `reminders`, `sounds`, `settings`.
- JSON mantém os tipos camelCase do frontend e do agendador Rust.
- As datas de domínio continuam locais, sem converter prazo/calendário para UTC. Apenas o metadado `updated_at` é um instante do servidor.
- RLS restringe cada registro à conta `auth.uid()`. O papel anônimo não tem acesso aos registros.
- Bucket `np-assets` é **privado**, com limite de 50 MiB por arquivo e caminho `<user-id>/<nome-do-arquivo>`.
- As políticas de Storage limitam acesso à pasta da própria conta.
- A tabela participa de `supabase_realtime`.

### 3.2 Funções SQL

- `np_touch_record`: atualiza `updated_at` em alterações.
- `np_import_legacy`: importa registros numa transação e recusa conta que já tenha dados; usa trava por usuário.
- `np_claim_reminder`: compara o JSON esperado e registra o disparo atomicamente. Duas instalações não devem registrar a mesma ocorrência; uma edição concorrente do lembrete impede sobrescrita pelo agendador.
- `np_snooze_reminder`: altera apenas o campo de adiamento, sem substituir o lembrete inteiro.
- `np_delete_board_elements`: remove elementos associados ao apagar um quadro.

### 3.3 Backend Rust

- `src-tauri/src/db.rs` agora usa REST autenticado do Supabase via `reqwest`.
- A sessão recebida do frontend é validada em `/auth/v1/user`; o backend não confia em um `user_id` arbitrário enviado pela UI.
- Uso normal não cria nem grava SQLite. `rusqlite` permanece exclusivamente para ler o banco legado com `SQLITE_OPEN_READ_ONLY`.
- Há cache de leitura **somente em RAM**, com validade curta para o agendador. A UI pede leituras novas.
- As listagens são paginadas, para não cortar coleções no limite padrão da API.
- Uploads são enviados ao Storage; arquivos baixados ficam em `cloud-cache/<user-id>/` dentro dos dados do app.
- Downloads e nomes de arquivos têm validação. O protocolo de assets do Tauri foi limitado à pasta de cache.
- Chamadas que fazem rede rodam em `spawn_blocking`, para não travar a thread da janela.
- Novos comandos incluem `cloud_session`, `cloud_invalidate`, `legacy_count` e `legacy_import`.

### 3.4 Frontend e autenticação

- `src/lib/supabase.ts`: cliente oficial, configuração pública e renovação automática da sessão.
- `src/ui/CloudGate.tsx`: entrada, cadastro, orientação de confirmação por e-mail e escolha de importação.
- A conta do app é separada da conta administrativa do painel Supabase.
- A sessão Rust é configurada antes da inicialização dos stores.
- Mudança de conta com estado aberto é bloqueada; sair normalmente aguarda gravações e recarrega o app para limpar o estado anterior.
- Expiração da sessão cobre a interface com a tela de entrada, preservando os componentes e seus rascunhos. O reenvio exige voltar à mesma conta.
- `.env.local` contém a URL e a chave **publishable** do projeto e está ignorado pelo Git. `.env.example` documenta as variáveis.
- Variáveis `VITE_*` são públicas e entram no build. Nunca use `service_role`, `sb_secret_`, senha do banco ou senha pessoal nesses arquivos.

### 3.5 Gravação, reconciliação e saída

- `src/lib/db.ts` conserva a interface de acesso usada pelos componentes e encaminha mutações para `src/store/cloud.ts`.
- A fila de gravação é serial, usa snapshots dos dados e mantém a operação para nova tentativa quando a rede falha.
- Uma falha não é apresentada como uma gravação concluída. A UI exibe erro/pendência e permite tentar novamente.
- `CloudStatus` mostra o estado de conexão; a barra superior considera também as gravações globais, e não apenas o canvas.
- `useData.refresh` relê registros externos; `useBoard.applyRemote` aplica dados remotos sem registrar undo nem reenviar alterações ao servidor.
- A reconciliação protege edição de texto, gestos, elementos ainda não salvos e mudanças locais ocorridas durante a leitura da rede.
- O histórico de undo é limpo quando chegam elementos externos diferentes, para evitar reaplicar versões antigas.
- Há atualização por Realtime, verificação a cada 30 segundos e ao recuperar foco/conexão.
- `flushBoardForExit` salva rascunho, câmera e elementos; `quitApp` espera a fila antes de encerrar. O menu da bandeja solicita esse fluxo ao frontend.

## 4. Dados reais já conferidos

- O banco local tinha **20 registros** antes da importação, sem arquivos referenciados ausentes.
- O usuário criou uma conta, confirmou o e-mail e escolheu importar.
- Após a importação, a consulta remota encontrou **21 registros**: 1 quadro, 6 elementos, 3 lembretes, 1 configuração, 9 tags e 1 tarefa.
- O registro extra e os horários de alteração indicam gravações posteriores à importação, também confirmadas no servidor.
- O app abriu os quadros importados e exibiu **Salvo**.
- Esses números são uma fotografia da verificação, não valores que devam permanecer fixos nem fixtures de teste.
- Não copie credenciais fornecidas em conversas para este documento, scripts, fixtures ou commits. As verificações administrativas anteriores usaram a sessão já aberta do painel, sem precisar da senha pessoal do app.

## 5. Testes executados e limites das evidências

| Teste | Resultado confirmado | Limite |
|---|---|---|
| `npx tsc --noEmit` | Passou | Repetir após novas alterações frontend |
| `npm run build` | Passou | Vite avisa sobre chunk grande e imports dinâmicos que também são estáticos; não bloqueou o build |
| `cargo test --lib` | 10 testes passaram | Cálculo dos lembretes, validação de coleções/nomes, estrutura dos registros e bloqueio sem sessão |
| `cargo build` | Passou; executável abriu | Era build de desenvolvimento, não um instalador release |
| `npm run release:windows` | Build final 0.2.0 passou; NSIS e assinatura gerados em D e publicados | Não comprova atualização instalada N → N+1 |
| Canal público 0.2.0 | Manifesto, instalador e assinatura HTTP 200 sem autenticação; download com SHA-256 correto | App estava fechado nesta verificação; consulta nativa e troca N → N+1 ainda pendentes |
| Instalador 0.2.0 `/S` | Código 0; instalado em `%LOCALAPPDATA%\nandplanner`; executável e registro 0.2.0 | Não foi teste sobre instalação antiga |
| App instalado | Usuário entrou; quadro/tarefas/widgets carregaram em `http://tauri.localhost/`; Configurações mostra 0.2.0 e alterações enviadas | Sessão da origem de desenvolvimento não é transferida automaticamente; não houve dois clientes simultâneos |
| PNG real privado | Upload, remoção controlada apenas do cache e download passaram; SHA-256 idêntico | Mesmo cliente autenticado, não prova segundo aparelho nem áudio |
| `npm run test:smoke` | Após o updater: 67 asserções e 69 etapas; zero falhas e zero erros de console | Usa backend Tauri falso em memória, não comprova Realtime remoto nem instalação real de nova versão |
| `supabase/tests/rls.sql` no projeto remoto | Passou | Usa contas/objetos temporários dentro de transação e `ROLLBACK`; verifica políticas e publicação, não bytes reais de áudio/imagem |
| Requests com chave publicável sem sessão | Auth acessível, registros e arquivo público recusados | Não substitui teste autenticado entre dois clientes |
| Importação e gravações da conta real | Confirmadas no app e por consulta SQL somente leitura | Ainda não houve validação real em dois computadores |

O smoke usa `smoke/run.mjs`, sem biblioteca de automação adicional, com perfil Chromium isolado e CDP. Prefere Brave disponível na máquina e pode usar `SMOKE_BROWSER`. `smoke/run.sh` encaminha para o mesmo script. Perfis temporários são removidos apenas se o caminho pertence à pasta de testes esperada. `smoke/local-data/` está ignorada pelo Git.

Duas asserções antigas precisaram de foco explícito/espera de render antes de `blur`; não foram removidas nem afrouxadas. Passaram na execução posterior.

Houve falta de espaço ao compilar. `cargo clean --package nandplanner` removeu somente artefatos regeneráveis do pacote e liberou espaço. O build seguinte passou com `CARGO_INCREMENTAL=0`. Não limpe dados do app para resolver problemas de build.

## 6. Limitações atuais que devem ser preservadas na comunicação

1. **Não há modo offline durável.** Pendências só existem em RAM. Encerramento forçado, falha do processo ou energia podem perder o que ainda não chegou ao servidor.
2. **Não há mesclagem colaborativa por campo.** Duas edições do mesmo item usam a última gravação recebida. Proteger um gesto da reconciliação visual não equivale a resolver conflitos no servidor.
3. **Os alarmes dependem de conexão.** O disparo só ocorre após registro no Supabase; um cache não transforma isso em agendamento offline.
4. **Uma ocorrência de alarme é reivindicada por um dispositivo.** Não prometer notificação duplicada em todos os dispositivos sem mudar essa decisão técnica.
5. **Supabase gratuito tem cotas e pausa por inatividade.** Acompanhar uso real antes de afirmar que será gratuito para qualquer escala.
6. **O envio padrão de e-mail do Supabase não é uma solução de distribuição ampla.** Revisar SMTP, limites e URLs permitidas antes de liberar cadastro para outras pessoas.
7. **APK e teste de atualização instalada N → N+1 continuam pendentes.** O canal público 0.2.0 foi publicado e os downloads foram conferidos. Isso não comprova a troca de versão pelo instalador automático, nem resolve a investigação de persistência de sessão registrada no diário.

## 7. Próximas etapas e critérios de conclusão

### 7.1 Validar nuvem em duas instalações

- Entrar na mesma conta em dois clientes isolados.
- Criar, editar e excluir tarefa/elemento em A e conferir B; repetir B → A.
- Testar atualização após conexão do Realtime cair e retornar, e após foco voltar.
- Confirmar que um gesto em andamento não é substituído por uma leitura antiga.
- Enviar uma imagem e um som em A; baixar em B, reproduzir áudio e conferir cache por conta.
- Simular perda de rede; o app deve informar pendência e retomar em ordem, sem dizer Salvo antes da confirmação.
- Não alterar/apagar dados pessoais para testar: usar itens identificados como teste e remover apenas os itens criados pelo teste.
- Resultado exigido: evidência de gravação, propagação e leitura em clientes independentes; o smoke isolado não basta.

### 7.2 Instalador Windows

- Concluído: gerar release assinada com `npm run release:windows`. Nesta máquina, usar `CARGO_TARGET_DIR=D:\nandplanner-build` por espaço livre; saída final em `D:\nandplanner-build\release\bundle\nsis\`.
- Conferir nome/ícone, versão, arquitetura, identificador e comportamento do WebView2.
- Concluído: instalação por usuário com NSIS `/S`, sem elevação, código 0 e registro 0.2.0 no HKCU.
- Concluído: abertura sem Vite e login/leitura da conta real. Pendente: bandeja, autostart e áudio no app instalado.
- Instalar uma versão seguinte sobre a anterior e conferir preservação de conta/dados.
- Não habilitar remoção automática dos dados do app na desinstalação sem decisão explícita.
- A assinatura de atualizações do Tauri é diferente de um certificado comercial de assinatura do executável Windows. Registrar qual existe e qual falta.

### 7.3 Atualização automática Windows

- Concluído: plugins oficiais updater/process registrados no desktop e capability restrita à janela principal.
- Concluído: par de assinatura original criado fora do repositório; chave pública configurada e `requireSignedVersion: true`.
- Concluído: endpoint HTTPS GitHub Releases configurado e instalador, assinatura e manifesto 0.2.0 publicados; acesso anônimo validado.
- Conferir acesso ao repositório/artefatos: um endpoint de release privado não pode ser assumido público nem usar token administrativo embutido.
- Concluído: UI em português para verificar atualização, mostrar versão/notas, baixar e pedir reinício.
- Antes de instalar, salvar edição/câmera/canvas e aguardar a fila da nuvem. Uma atualização não pode descartar pendências.
- Configurar publicação reprodutível (por exemplo GitHub Actions/tauri-action) e segredos do CI sem gravar valores nos arquivos do projeto.
- Testar versão N → N+1 de verdade, além de nenhuma atualização, erro de rede e pacote com assinatura inválida.
- Só marcar como operacional após existir release acessível e o teste de atualização instalada passar.

### 7.4 Recuperação de senha

- Escolher fluxo apropriado para desktop e futuramente Android: código de e-mail ou link que devolva o usuário ao app.
- Implementar solicitar recuperação, verificar autorização e definir nova senha, com mensagens de erro em pt-BR.
- Configurar templates/URLs do Supabase conforme o fluxo escolhido.
- Não desabilitar confirmação de e-mail ou enfraquecer Auth para facilitar o teste.
- O usuário informa e define a própria senha; não salvar senhas em documentação ou logs.

### 7.5 Android/APK

- Conferir Android Studio, JDK, SDK, NDK e targets Rust necessários.
- Inicializar o projeto Android Tauri e separar código/dependências desktop (bandeja, autostart, single-instance, janelas) dos alvos mobile.
- Avaliar compatibilidade do áudio e dos diálogos nativos no Android.
- Adaptar painel, toolbar, teclado virtual, alvos de toque, zoom e pan multitoque. Reaproveitar dados/lógica React quando possível, sem prometer que apenas compilar o desktop produz uma boa UI mobile.
- Manter o mesmo projeto Supabase e a mesma conta; testar persistência/renovação de sessão no ciclo de vida mobile.
- Implementar lembretes por APIs Android apropriadas; uma thread Rust verificando a cada cinco segundos não é suficiente com o app suspenso.
- Testar permissões, limites de bateria, áudio/notificações, reabertura e reconexão em aparelho real.
- Gerar e assinar APK, preservar a chave e testar instalação e atualização.

### 7.6 Atualização Android

- Definir com o usuário o canal de distribuição: Google Play ou APK direto.
- Google Play: preparar conta/publicação e permitir atualização pela loja; considerar fluxo in-app quando necessário.
- APK direto: verificar versão, baixar pacote autenticado, validar integridade/origem e abrir instalação com confirmação do sistema.
- Não prometer instalação silenciosa em aparelhos Android comuns.
- O updater desktop do Tauri não atende Android; precisa de integração específica.
- Conferir os requisitos atuais de verificação do desenvolvedor e distribuição aplicáveis ao Brasil.

## 8. Arquivos e comandos para retomar

| Responsabilidade | Arquivos |
|---|---|
| Tipos/datas | `src/types.ts`, `src/lib/dates.ts` |
| Auth e sessão | `src/lib/supabase.ts`, `src/ui/CloudGate.tsx` |
| Banco/frontend | `src/lib/db.ts`, `src/store/cloud.ts`, `src/store/data.ts` |
| Canvas e reconciliação | `src/store/board.ts`, `src/App.tsx` |
| Aviso de nuvem/saída | `src/ui/CloudStatus.tsx`, `src/lib/lifecycle.ts`, `src/ui/SettingsPanel.tsx`, `src/ui/TopBar.tsx` |
| Backend/arquivos | `src-tauri/src/db.rs`, `src-tauri/src/lib.rs` |
| Alarmes | `src-tauri/src/scheduler.rs`, `src-tauri/src/audio.rs` |
| Esquema remoto/testes | `supabase/migrations/`, `supabase/tests/rls.sql` |
| Distribuição/permissões | `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/capabilities/default.json` |
| Teste da interface | `smoke/run.mjs`, `smoke/index.html`, `smoke/smoke.ts` |

```powershell
npx tsc --noEmit
npm run build
# Com Vite em localhost:1420:
npm run test:smoke
# Dentro de src-tauri:
cargo check
cargo test --lib
```

Repositório remoto configurado: `https://github.com/aabobrinha/nandplanner.git`. As alterações desta migração ainda estavam **sem commit** ao criar este documento. Use `git status` antes de trabalhar; não reverta mudanças que não são suas e não presuma que o remoto já contenha o estado local.

## 9. Diário de continuidade

### 12/12/2026 — migração Supabase concluída e confirmada

- Implementação, migração remota e testes listados acima concluídos.
- Usuário fez primeiro login/importação; estado confirmado no servidor e no app.
- Instalador/atualizadores/Android continuavam pendentes.

### 12/12/2026 — continuidade solicitada

- Criado este registro detalhado a pedido do usuário.
- Trabalho realizado em seguida: distribuição Windows implementada, instalador gerado/instalado e conta verificada; evidências nas entradas abaixo. Validação simultânea entre clientes continua pendente.

### 12/12/2026 — distribuição Windows em implementação

- Repositório confirmado público. Já existe a release pública `v0.1.0`, com instalador e executável portable; ela é anterior à migração desta sessão e não tem o manifesto do novo updater.
- Versão local avançada para `0.2.0` em package.json, Cargo.toml e tauri.conf.json.
- Adicionados plugins oficiais updater/process, capability desktop limitada à janela principal e configuração NSIS por usuário em português.
- Criados `src/store/updates.ts` e `src/ui/AppUpdates.tsx`/`.css`: consulta periódica em release, consulta manual, download, progresso e instalação após salvar a nuvem.
- Criado `scripts/windows-release.mjs` com `release:setup` e `release:windows`; `scripts/release-manifest.mjs` gera latest.json apontando para a release da mesma versão.
- `release:setup` foi executado. Chave privada gerada em `C:\Users\igoro\.nandplanner\updater.key`, fora do repositório e do diretório OneDrive do projeto. A chave é local, sem senha adicional; requer backup seguro. Nunca copie seu conteúdo para o diário. A chave pública entrou na configuração do app. Outra máquina precisa restaurar a chave original; o script recusa geração acidental de outra quando já há chave pública.
- Criados `RELEASE_NOTES.md` e `.github/workflows/windows-release.yml`. Workflow cria releases em rascunho; ainda não foi enviado nem executado no GitHub.
- `npm run test:release`: 2 testes passaram. A opção de reinício foi corrigida para `restartAfterInstall`, conforme o SDK instalado. TypeScript e `cargo check` com os plugins passaram. O smoke ampliado passou com 67 asserções e 69 etapas: canal sem publicação, erro de consulta, nenhuma versão nova, versão disponível, falha simulada de download/assinatura, download pronto sem reinício automático, bloqueio por gravação pendente e instalação somente depois de salvar.
- Autenticação atual do GitHub tem permissão de push, mas não admin/maintain no repositório. Não presumir que conseguirá cadastrar os segredos/variáveis do Actions. A publicação ainda não está autorizada explicitamente nem foi feita nesta sessão.
- SDK Android/NDK não encontrados, variáveis Android ausentes. Há JDK 17, mas não houve instalação do ambiente mobile.
- O disco C ficou com cerca de 2 GiB livres após os plugins/checagens; D tem mais de 260 GiB. O build release será feito com `CARGO_TARGET_DIR=D:\nandplanner-build`, sem mover código nem apagar dados. O script de release passou a respeitar `CARGO_TARGET_DIR`; seus artefatos deverão aparecer em `D:\nandplanner-build\release\bundle` se o build passar.
- Uma tentativa de smoke não rodou porque o Vite estava desligado. O servidor foi reiniciado e a execução seguinte passou. O runner agora verifica o servidor antes de abrir o navegador e informa como iniciá-lo.

## 10. Distribuição Windows — operação e pendências desta etapa

### Preparação e geração local

```powershell
# Só na primeira preparação desta máquina, ou para validar a chave restaurada:
npm run release:setup

# Verificação do manifesto:
npm run test:release

# Build assinado. Neste computador, use D por espaço livre:
$env:CARGO_TARGET_DIR = 'D:\nandplanner-build'
$env:TEMP = 'D:\nandplanner-build\tmp'
$env:TMP = 'D:\nandplanner-build\tmp'
npm run release:windows
```

O script exige versões iguais em package.json, Cargo.toml e tauri.conf.json, usa a chave original e gera:

- `release/bundle/nsis/nandplanner_0.2.0_x64-setup.exe` (nome esperado; conferir o arquivo efetivo após o build).
- A assinatura `.exe.sig`, validada pelo updater do Tauri durante o download.
- `release/bundle/latest.json` com versão, notas, assinatura e URL do instalador daquela release.
- `release/bundle/checksums.txt` com SHA-256 para conferência do download manual.

Esses artefatos **não são publicados automaticamente pelo script local**. `npm run tauri build` também gera o instalador, mas as assinaturas requerem `TAURI_SIGNING_PRIVATE_KEY` no ambiente; o script de release configura isso sem imprimir a chave.

O caminho definitivo de saída é determinado por `CARGO_TARGET_DIR`. Não assumir que um instalador antigo na raiz ou em `src-tauri/target` representa o código atual.

### Comportamento do atualizador

- Endpoint: `https://github.com/aabobrinha/nandplanner/releases/latest/download/latest.json`.
- Primeira consulta automática 15 segundos após iniciar uma versão release; novas consultas a cada 6 horas enquanto o processo estiver aberto.
- No desenvolvimento, a consulta automática fica desligada; o smoke usa mocks próprios.
- A verificação manual fica em Configurações → Atualizações do aplicativo.
- A versão disponível aparece com notas e botão de download. Após baixar/verificar, o usuário escolhe instalar e reiniciar.
- Durante a preparação final, o canvas fica inerte e uma camada bloqueia a edição; rascunhos, câmera e fila precisam ser confirmados antes de executar o instalador.
- Se uma gravação falha, o fluxo volta para Pronto com erro e não instala/reinicia. A fila de nuvem continua preservada em RAM.
- O NSIS instala por usuário em português. No Windows, o plugin encerra o processo ao iniciar o instalador e solicita reabertura após terminar.
- A release pública antiga 0.1.0 não tinha esse plugin; usuários dela precisam instalar manualmente a primeira versão com updater. Depois, poderão receber as próximas pelo novo fluxo.

### GitHub Actions

Arquivo preparado: `.github/workflows/windows-release.yml`. Dispara manualmente ou ao enviar tags `v*`; confere a correspondência entre tag e versão e cria **release em rascunho**.

Configuração necessária no repositório, por alguém com permissão suficiente:

| Nome | Tipo | Valor/origem |
|---|---|---|
| `VITE_SUPABASE_URL` | Repository variable | URL pública do projeto configurado |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Repository variable | Chave publicável do mesmo projeto |
| `TAURI_SIGNING_PRIVATE_KEY` | Repository secret | Conteúdo da chave privada original, transferido com segurança; nunca colar em MD/commit |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Secret opcional | Senha adicional da chave, se existir; a chave local inicial foi gerada sem senha adicional |

O CLI autenticado atualmente tem push, mas não admin/maintain. O workflow já consta na branch `igor` e na tag pública v0.2.0; os segredos/variáveis do Actions ainda não foram configurados nesta sessão. A release 0.2.0 foi publicada manualmente com os artefatos do build local, sem depender do CI.

### O que valida uma entrega completa

1. Instalador release gerado e assinatura presente.
2. Instalação testada sem Vite e sem alterar o identificador `com.nandplanner.app` (alterá-lo separaria os dados/sessões existentes).
3. Login e leitura do Supabase testados no aplicativo instalado; não confundir com o processo de desenvolvimento já aberto.
4. Artefatos e manifesto revisados em rascunho antes da publicação pública.
5. Atualização N → N+1 testada de verdade, com a mesma chave, preservando conta e dados.

Fontes técnicas consultadas nesta etapa: [Updater Tauri](https://v2.tauri.app/plugin/updater/), [instalador Windows](https://v2.tauri.app/distribute/windows-installer/), [pipeline GitHub](https://v2.tauri.app/distribute/pipelines/github/). Os tipos do SDK instalado exigem `restartAfterInstall`, não `restart`.

### 12/12/2026 — primeiro instalador release gerado

- Primeiro build release assinado passou em D, com compilação Rust de aproximadamente 9 minutos. NSIS gerou `D:\nandplanner-build\release\bundle\nsis\nandplanner_0.2.0_x64-setup.exe`, aproximadamente 3,95 MiB, e `.sig`. Também foram gerados `latest.json` e `checksums.txt`.
- O comentário autenticado da assinatura contém `version:0.2.0`; configurado `requireSignedVersion: true` para exigir essa vinculação da versão anunciada ao pacote assinado.
- Iniciada uma segunda geração para incorporar o último ajuste de recuperação após falha do instalador e a exigência da versão assinada. Ela foi concluída e instalada; veja a entrada **instalador final instalado e conta verificada** abaixo para o pacote definitivo.
- Smoke atualizado passou com 67 asserções e 69 etapas, incluindo reconsulta/re-download após falha do instalador.
- Conferida a interface nova no processo de desenvolvimento: conta autenticada, alterações enviadas e seção de atualizações. O processo antigo ainda mostra versão nativa 0.1.0, apesar do frontend novo via Vite; isso é esperado até trocar o executável.

### 12/12/2026 — arquivo real no Storage validado

- Criado PNG sintético verde de 64 × 64 pixels, 212 bytes, em `smoke/local-data/cloud-test.png` (pasta ignorada). Importado pela ferramenta Imagem do app autenticado e salvo no Supabase.
- Identificada a cópia de cache por tamanho e SHA-256. Removida somente essa cópia regenerável, com caminho validado dentro de `cloud-cache`, e recarregado o WebView.
- O arquivo reapareceu no cache com SHA-256 idêntico ao original: comprovado envio e download real autenticado. Isso não comprova ainda áudio ou outro dispositivo.
- O elemento de imagem de teste permanece no quadro nesta etapa; não apagar elementos pessoais para limpar testes. O Storage ainda não tem coleta automática de arquivos órfãos, inclusive porque desfazer pode recuperar referências.
- Aplicativo de desenvolvimento encerrado pelo botão **Sair do app**, após indicar Salvo/alterações enviadas, para testar o instalador sem forçar fechamento com pendências.

### 12/12/2026 — instalador final instalado e conta verificada

- Segunda geração release concluída, incluindo recuperação após falha do instalador e `requireSignedVersion: true`. Artefatos finais em `D:\nandplanner-build\release\bundle`.
- Instalador final: `D:\nandplanner-build\release\bundle\nsis\nandplanner_0.2.0_x64-setup.exe`, aproximadamente 3,95 MiB. SHA-256: `145264b4c7fce8b7cd4aa8d7dedaa7a334820b48c80c3cb5611ad8f5c06103de`; confere com `checksums.txt`.
- Executado `/S` sem elevação: código de saída 0. Registro HKCU e executável instalado indicam 0.2.0. Pasta: `C:\Users\igoro\AppData\Local\nandplanner`.
- Aberto o executável instalado, com frontend empacotado em `http://tauri.localhost/`. O usuário fez o login diretamente. Quadro, tarefas, tags e widgets reais carregaram; UI mostrou Salvo.
- Configurações confirmou **Versão 0.2.0** e **Alterações enviadas ao Supabase**. A consulta real de atualização mostra corretamente que o canal ainda está indisponível, pois `latest.json` ainda não foi publicado.
- Encerrado o servidor Vite desta sessão. O app instalado permaneceu em `http://tauri.localhost/`, autenticado e com estado Salvo; não depende do servidor de desenvolvimento. Para retomar desenvolvimento/smoke, iniciar `npm run dev` novamente.
- Checagem final `npx tsc --noEmit`, 2 testes do manifesto e `git diff --check` passaram. O Git avisou apenas sobre normalização LF/CRLF em alguns arquivos.
- Até esta etapa, nenhum commit, push ou publicação pública tinha sido feito. A versão 0.1.0 do GitHub continua sendo a release pública existente.

### 12/12/2026 — registro do estado atual em Git

- Usuário solicitou commit de todo o trabalho atual: migração Supabase, instalador/atualizador Windows 0.2.0, testes e documentação de continuidade.
- Estado registrado no commit que adiciona esta entrada, na branch existente `igor`. Consultar `git log -1` para o identificador; não criar uma release apenas por haver commit.
- `.env.local`, dados/perfis de testes, caches e chave privada de assinatura permanecem fora do Git. Instalador e artefatos de build permanecem em D, fora do repositório.
- Commit local, sem push nem publicação de release. Permanecem válidos os testes e pendências listados acima; não houve alteração adicional da lógica nesta etapa.

#### Próximo passo exato para outro agente

1. Ler este MD, os dois guias do projeto e `git status`; preservar todas as alterações locais.
2. Confirmar as janelas/processos e a sessão atuais antes de controlar a UI; não reutilizar IDs de janelas desta sessão. Na publicação do canal o app estava fechado. Investigar a possível perda de login ao reiniciar, descrita abaixo.
3. Para concluir a nuvem, executar o roteiro de dois clientes independentes e áudio da seção 7.1. Um cliente de desenvolvimento e um instalado carregarem os dados em momentos distintos não comprova Realtime simultâneo.
4. Canal 0.2.0 já publicado. Não sobrescrever seus artefatos nem mover sua tag. Não embutir token GitHub ou chave administrativa Supabase no app. Manter a chave de assinatura original.
5. Criar a próxima versão com a mesma chave e testar atualização instalada N → N+1, preservando sessão/dados e bloqueando instalação enquanto houver gravações pendentes. Configuração do CI permanece separada da publicação manual já concluída.
6. Android depende de SDK/NDK ainda ausentes. Não prometer APK pronto ou atualizador Android baseado no plugin desktop.

### 12/12/2026 — instalador 0.2.0 regenerado com as mudanças de interface

- Pedido do usuário: deixar o app instalado com o código atual e commitar. Incluídos os commits `b99e561` (imagens: cortar, remover fundo branco, borracha; autostart só no app instalado) e `06f22d6` (diálogo de confirmação próprio no lugar do `window.confirm`).
- Versão **mantida em 0.2.0** (sem release publicada, não havia por que avançar a linha de versões). O pacote 0.2.0 em D foi sobrescrito: `D:\nandplanner-build\release\bundle\nsis\nandplanner_0.2.0_x64-setup.exe`, 3,95 MiB, SHA-256 `64cadbc7a19bb98cdae2676147e09bc1000bb9f46bb672dc0a4d7bc8c9fef6e4` (confere com `checksums.txt`). O SHA da entrada anterior deixou de valer para este arquivo.
- Antes de instalar, o app instalado já não estava em execução (encerrado durante o build, não por esta sessão). Instalador `/S`: código 0; `nandplanner.exe` instalado com data do build (20:06); registro HKCU 0.2.0. App reaberto e respondendo.
- **Achado a investigar:** o app reaberto pediu login. A pasta do WebView (`%LOCALAPPDATA%\com.nandplanner.app\EBWebView`) foi preservada, mas `Default\Local Storage\leveldb` não tem gravações desde 09/12, embora o usuário tenha entrado no app instalado hoje. Hipótese: a sessão do Supabase (localStorage) não está sendo persistida em disco no app instalado, e o login se perde a cada reinício. Não confirmado; testar entrar, fechar pelo **Sair do app** e reabrir.
- Teste de fumaça e `tsc` passaram antes do build. Nada publicado; sem push nesta etapa.

### 12/12/2026 — canal público de atualização publicado

- Autorização explícita do usuário: **Publique o canal de atualização**.
- Publicada a release estável [nandplanner 0.2.0](https://github.com/aabobrinha/nandplanner/releases/tag/v0.2.0), marcada Latest. Tag `v0.2.0` aponta para `df8c16c624ac196c8c7466b6801769849baccccb`, já existente no remoto, incluindo as mudanças mais recentes da interface.
- Publicação às **20:39 de Brasília**, com quatro arquivos: instalador NSIS, `.exe.sig`, `latest.json` e `checksums.txt`. Foi preparada em rascunho, conferida e depois publicada; sem executar o workflow nem cadastrar segredos.
- Publicado o pacote regenerado de 20:06, com 4.139.656 bytes e SHA-256 `64cadbc7a19bb98cdae2676147e09bc1000bb9f46bb672dc0a4d7bc8c9fef6e4`. Não confundir com o build anterior de mesmo número, que não chegou a ser publicado.
- Verificados criptograficamente a assinatura Ed25519 do instalador e o comentário autenticado com `version:0.2.0`, usando a chave pública configurada no app. Nenhuma chave privada foi enviada à release.
- Endpoint que o app já consulta: `https://github.com/aabobrinha/nandplanner/releases/latest/download/latest.json`. Verificação com `fetch` sem token/cookies: manifesto HTTP 200, instalador HTTP 200, assinatura HTTP 200, manifesto idêntico ao local, assinatura correspondente e hash do pacote baixado idêntico ao original.
- `npm run test:release`: 2 testes passaram. Não houve alteração do código frontend/Rust nesta publicação.
- O app instalado estava fechado, portanto não foi confirmada uma nova consulta nativa pela UI nesta etapa. A versão instalada 0.2.0 deve indicar nenhuma versão mais nova, e não oferecer reinstalação do mesmo número. O teste completo N → N+1 exige uma próxima versão real.
- A versão pública 0.1.0 não recebe automaticamente 0.2.0 porque não tinha updater. Requer instalação manual inicial.
- A partir desta publicação, **não sobrescrever o pacote 0.2.0 nem mover sua tag**. Incrementar versão em package.json, Cargo.toml, Cargo.lock e tauri.conf.json ao preparar a próxima release; assinar com a chave original.

### 12/12/2026 — preparação de 0.2.1 para teste pelo usuário

- Pedido explícito: publicar uma versão maior para o usuário testar a atualização no próprio app.
- Versão avançada de 0.2.0 para 0.2.1 em package.json/package-lock.json, Cargo.toml/Cargo.lock e tauri.conf.json. Sem alteração funcional, de esquema, de identificador ou de chave de assinatura.
- Notas da release explicam o propósito do teste e a conferência de Versão 0.2.1 após reiniciar.
- `npm run test:release`: 2 testes passaram. Build da interface/TypeScript passou. Build release Rust assinado em D concluído em aproximadamente 4m15s, gerando instalador 0.2.1, assinatura, manifesto e checksums.
- Não executar o novo instalador manualmente nesta máquina: o usuário vai iniciar a atualização pela versão instalada 0.2.0.

### 12/12/2026 — 0.2.1 publicada para teste de atualização

- Release estável [nandplanner 0.2.1](https://github.com/aabobrinha/nandplanner/releases/tag/v0.2.1), marcada Latest, publicada às **20:50 de Brasília**. Tag aponta para `fd1a61f110d85956a1581956e9b5505ede95485c`; commit enviado à branch `igor`.
- Artefatos: `nandplanner_0.2.1_x64-setup.exe`, `.exe.sig`, `latest.json`, `checksums.txt`. Instalador com 4.142.251 bytes e SHA-256 `263b4f3b1018e10b677516e996237feffcd86a89fdc35203c81d83db83e138be`.
- Assinatura do instalador e comentário autenticado `version:0.2.1` verificados com a chave pública original. Identificador, endpoint e configuração de assinatura mantidos; nenhuma dependência ou funcionalidade alterada.
- Consulta anônima ao endpoint Latest retornou manifesto 0.2.1 HTTP 200. Instalador e assinatura HTTP 200; hash dos bytes baixados e assinatura conferem com os originais. Release 0.2.0 permanece preservada.
- Confirmado executável instalado ainda em **0.2.0**; nenhum instalador novo foi iniciado pelo agente. O usuário fará o teste em Configurações → Atualizações do aplicativo → Verificar atualizações → Baixar → Instalar e reiniciar.
- Resultado real da atualização, persistência de sessão e dados após reinício **ainda não confirmado**. Registrar o relato/observação quando o usuário terminar; não marcar N → N+1 como aprovado só porque o canal retorna a versão nova.

### 26/12/2026 — widget "Assets do jogo"

- Novo elemento `assetList`: lista os assets do projeto ligado à pasta para IA (foto, nome, onde aparece), com filtro por tipo (Final, Autoral placeholder, Placeholder) e prioridade por asset.
- O tipo de cada asset pode ser trocado no próprio cartão. A escolha fica em `data.kinds`, vale mais que o `assets.json` e sai no `BOARD.md` ("tipo escolhido pelo usuário").
- Verificado: `tsc`, teste Rust `asset_list_tests`, teste de fumaça completo e uma prévia com os 51 assets reais do jogo em navegador. O app empacotado ainda não foi conferido com o banco do usuário.
- Sem commit, sem mudança de versão e sem release. O instalador (`nandplanner-setup.exe`) não foi regenerado.
