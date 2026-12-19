# nandplanner — continuidade entre Codex e Claude

Última atualização: **14/12/2026** (horário de Brasília).

Este é o registro de continuidade do trabalho. Leia este arquivo, `AGENTS.md` e `CLAUDE.md` antes de continuar. Atualize-o após cada etapa relevante, teste, descoberta ou bloqueio e antes de encerrar a sessão. A documentação registra evidências; um recurso implementado não deve ser tratado como validado em produção sem teste correspondente.

## 1. Pedido do usuário e decisões já tomadas

O usuário quer transformar o nandplanner em um app distribuível e sincronizado, com:

1. Instalador Windows.
2. Atualizações automáticas no Windows.
3. Supabase como banco de dados.
4. Versão Android/APK usando a mesma conta e os mesmos dados do PC.
5. Atualizações do Android.

**Decisão explícita:** o Supabase é o único banco ativo. O usuário preferiu depender de internet a manter um sistema de sincronização entre SQLite e nuvem. Não reintroduza um banco local para uso normal sem discutir essa mudança de escopo.

O usuário autorizou continuar a implementação e pediu este Markdown detalhado para alternar entre Codex e Claude. Essa autorização inclui o trabalho necessário no código e a configuração do projeto Supabase já aberto no navegador. Não autoriza publicar dados privados, apagar dados pessoais, contratar planos pagos ou guardar senhas no repositório.

## 2. Resumo do estado atual

| Área | Implementação | Verificação feita | O que ainda falta |
|---|---|---|---|
| Supabase como banco único | Implementada | Auth acessível; importação real; leituras e gravações reais confirmadas | Validar duas instalações reais ao mesmo tempo (adiado pelo usuário até existir o APK) |
| Login/cadastro por e-mail e senha | Implementado | Usuário criou conta, confirmou e entrou no app | Recuperação de senha e preparação do e-mail para distribuição |
| Importação do SQLite antigo | Implementada | Usuário importou seus dados; banco original preservado | Testar uma importação com arquivos reais; o banco migrado não referenciava arquivos |
| Privacidade por conta/RLS | Implementada | Teste transacional de duas contas no Supabase passou | Repetir após mudanças no esquema/políticas |
| Imagens e sons privados | Implementado | Políticas SQL e upload/download real de PNG, com cache reconstruído e SHA-256 idêntico | Reprodução de som e leitura entre instalações independentes |
| Atualização dos dados/Realtime | Implementada | Reconciliação com backend falso passou | Realtime ponta a ponta em duas instalações autenticadas (adiado até o APK) |
| Fila de gravação/erro de rede | Implementada em memória | Falha simulada, reenvio e ordem de gravações passaram | Validar perda e retorno de conexão em sessão real |
| Lembretes Windows | Adaptados ao Supabase | Cálculos Rust e funções SQL de disparo/adiamento passaram | Testar notificação, áudio e bandeja com conta real e conexão interrompida |
| Instalador Windows | NSIS por usuário; instalado 0.2.0 e atualizado para 0.2.1 | Instalador código 0; usuário entrou e o quadro carregou em `http://tauri.localhost/`; atualização sobre a versão anterior manteve login e dados | Bandeja/autostart; `DisplayVersion` do registro ficou em 0.2.0 após a atualização |
| Atualizador Windows | Implementado; canal público com 0.2.1 Latest | Canal conferido sem login; **usuário atualizou 0.2.0 → 0.2.1 pelo app**, reiniciou sem perder login nem dados; executável instalado reporta 0.2.1 | Segredos do CI para builds futuros; casos de erro (rede, assinatura inválida) não testados de ponta a ponta |
| Android/APK | APK arm64, tela inicial com widgets e Meu dia, arraste por toque e agenda nativa | Usuário instalou o APK anterior. O smoke a 390 px passou com toque do Chromium, navegação e ponte de fixação simulada. Os nove testes Kotlin passaram. A assinatura do APK da revisão confere com o anterior. | Instalar a revisão e testar o arraste, o recebimento e a fixação em aparelho real |
| Atualizador Android | Canal público com APK 0.2.2 como Latest no GitHub Releases | Consulta anônima à mesma API do app retornou 0.2.2. O APK baixado do canal tem assinatura original e SHA-256 igual ao pacote local. | Testar a instalação 0.2.1 → 0.2.2 pelo app no celular |

**Etapa atual:** validar no aparelho a atualização para Android 0.2.2 pelo app, o botão Voltar, o arraste e a agenda com tela bloqueada. A 0.2.2 está no [canal público](https://github.com/aabobrinha/nandplanner/releases/tag/v0.2.2). O canal Windows oferece o instalador assinado 0.2.1 e o aplicativo recebeu essa versão a partir da 0.2.0 no teste anterior do usuário.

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
3. **Os alarmes manuais do agendador Rust dependem de conexão.** O disparo ocorre após registro no Supabase. Os avisos padrão da agenda Android são locais e usam os dados da última sincronização no aparelho.
4. **Uma ocorrência de alarme do agendador Rust é reivindicada por um dispositivo.** A agenda Android agenda os avisos padrão por aparelho.
5. **Supabase gratuito tem cotas e pausa por inatividade.** Acompanhar uso real antes de afirmar que será gratuito para qualquer escala.
6. **O envio padrão de e-mail do Supabase não é uma solução de distribuição ampla.** Revisar SMTP, limites e URLs permitidas antes de liberar cadastro para outras pessoas.
7. **A revisão da agenda ainda precisa de validação no Android real.** Avisos padrão usam `AlarmManager`. Lembretes manuais continuam no agendador Rust e dependem do processo vivo. O app oferece acesso às permissões Android. A partir do Android 14, o sistema pode permitir dispensar uma notificação contínua com o aparelho desbloqueado. [Documentação Android](https://developer.android.com/about/versions/14/behavior-changes-all#non-dismissable-notifications)

## 7. Próximas etapas e critérios de conclusão

### 7.1 Validar nuvem em duas instalações

- **Adiado por decisão do usuário (12/12/2026):** fazer este roteiro quando houver o APK, usando PC + celular.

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
- Concluído: atualização 0.2.0 → 0.2.1 sobre a versão instalada, com conta e dados preservados (teste do usuário).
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
- Concluído: N → N+1 real (0.2.0 → 0.2.1). Pendente de ponta a ponta: nenhuma atualização, erro de rede e pacote com assinatura inválida (hoje só no smoke).
- Concluído: release acessível e atualização instalada aprovada; canal considerado operacional.

### 7.4 Recuperação de senha

- Escolher fluxo apropriado para desktop e futuramente Android: código de e-mail ou link que devolva o usuário ao app.
- Implementar solicitar recuperação, verificar autorização e definir nova senha, com mensagens de erro em pt-BR.
- Configurar templates/URLs do Supabase conforme o fluxo escolhido.
- Não desabilitar confirmação de e-mail ou enfraquecer Auth para facilitar o teste.
- O usuário informa e define a própria senha; não salvar senhas em documentação ou logs.

### 7.5 Android/APK

- Concluído: SDK em `D:\Android\Sdk` (platform 37, build-tools 37, NDK 30.0.16248370; o Gradle baixou platform/build-tools 36 sozinho), Gradle em `D:\Android\gradle`, JDK 17 da Microsoft, alvo `aarch64-linux-android`. Variáveis de usuário `ANDROID_HOME`, `NDK_HOME`, `GRADLE_USER_HOME` gravadas; `scripts/android.mjs` também as define. Android Studio não é necessário.
- Concluído: `src-tauri/gen/android` gerado e versionado. Saídas do Gradle vão para `D:\nandplanner-build\android-gradle` (`NP_ANDROID_BUILD_DIR`); só a `.so` copiada (8,7 MB, ignorada pelo Git) e caches pequenos ficam no OneDrive.
- Concluído: bandeja, autostart, single-instance, rodio e janela de alarme atrás de `#[cfg(desktop)]`; capability `updater.json` só nos desktops. Diálogos (`plugin-dialog`) e notificação compilam no Android.
- Concluído: um dedo no vazio move o quadro, dois dedos fazem pinça; barra de cima em duas linhas e painéis na largura da tela abaixo de 600 px; `MainActivity` aplica as margens das barras do sistema e do teclado; permissão de notificação pedida ao abrir. Pendente: conferir no aparelho alvos de toque, edição de texto com teclado virtual e menus de contexto (toque longo).
- Adaptar o que o aparelho mostrar. Reaproveitar dados/lógica React quando possível, sem prometer que apenas compilar o desktop produz uma boa UI mobile.
- Manter o mesmo projeto Supabase e a mesma conta; testar persistência/renovação de sessão no ciclo de vida mobile.
- Concluído: avisos padrão de tarefas e reuniões agendados por `AlarmManager`, com fixação por aparelho. Validar a entrega e a contagem regressiva com o app fechado e a tela bloqueada.
- Testar permissões, limites de bateria, áudio/notificações, reabertura e reconexão em aparelho real.
- Gerar e assinar APK, preservar a chave e testar instalação e atualização. Assinatura: `npm run android:key` (o usuário digita a senha; o agente não manuseia senhas) grava `~/.nandplanner/android-release.jks` e `android-keystore.properties`, fora do Git e do OneDrive. **Nunca gerar outra chave depois do primeiro APK instalado**: o Android recusa atualizar com chave diferente.

### 7.6 Atualização Android

- Decisão do usuário (12/12/2026): **APK direto, sem Google Play**.
- Implementado (`store/updates.ts`): no Android o app consulta `releases/latest` do GitHub, procura um asset `.apk`, compara a versão e abre o download no navegador; o Android pede confirmação para instalar. Origem/integridade: o sistema só aceita a atualização se a assinatura for da mesma chave do app instalado.
- Para publicar: anexar `nandplanner_<versão>.apk` (de `D:\nandplanner-build\android`) à mesma release do GitHub que recebe o instalador Windows. Release sem `.apk` = celular não vê atualização.
- Não prometer instalação silenciosa em aparelhos Android comuns.
- O updater desktop do Tauri não atende Android; precisa de integração específica.
- Verificação de desenvolvedor do Google (consultado em 12/12/2026): vale no Brasil desde 30/09/2026 para apps vindos das lojas participantes; APK baixado direto ainda não é checado, e ADB/"fluxo avançado" continuam instalando apps não registrados. O Google anunciou extensão global em 2027: revisar antes de cada distribuição ampla.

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
| Android | `scripts/android.mjs`, `src-tauri/gen/android/`, `src/lib/platform.ts` |

```powershell
npx tsc --noEmit
npm run build
# Com Vite em localhost:1420:
npm run test:smoke
# Dentro de src-tauri:
cargo check
cargo test --lib
# Android (chave uma vez, pelo usuário; depois o APK assinado em D:\nandplanner-build\android):
npm run android:key
npm run android:build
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
2. Confirmar as janelas/processos e a sessão atuais antes de controlar a UI; não reutilizar IDs de janelas desta sessão. A suspeita de perda de login ao reiniciar foi descartada (ver diário de 12/12, atualização 0.2.1 testada).
3. O roteiro de dois clientes da seção 7.1 fica para quando existir o APK (decisão do usuário). Um cliente de desenvolvimento e um instalado carregarem os dados em momentos distintos não comprova Realtime simultâneo.
4. Canal 0.2.0 já publicado. Não sobrescrever seus artefatos nem mover sua tag. Não embutir token GitHub ou chave administrativa Supabase no app. Manter a chave de assinatura original.
5. Atualização N → N+1 aprovada com 0.2.0 → 0.2.1. Próximas versões: avançar o número em package.json, package-lock.json, Cargo.toml, Cargo.lock e tauri.conf.json e assinar com a mesma chave. Configuração do CI permanece separada da publicação manual.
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

### 12/12/2026 — atualização 0.2.0 → 0.2.1 aprovada pelo usuário

- Relato do usuário: atualizou pelo app (Configurações → Atualizações do aplicativo), **funcionou**, e ao reiniciar **não perdeu o login**.
- Evidência local: `%LOCALAPPDATA%\nandplanner\nandplanner.exe` reporta FileVersion/ProductVersion **0.2.1**; processo reaberto às 20:51 pelo instalador. `Local Storage\leveldb` do WebView recebeu gravação às 20:07, depois do login: a suspeita registrada na entrada "instalador 0.2.0 regenerado" (sessão não persistida) **foi descartada**.
- Observação menor: a chave HKCU `Uninstall\nandplanner` continua com `DisplayVersion` 0.2.0, embora o modelo NSIS do Tauri grave `DisplayVersion` em toda instalação e o `uninstall.exe` tenha sido regravado às 20:51:31. Efeito visível: "Apps instalados" do Windows mostra 0.2.0. Não afeta o updater (que compara com a versão do app). Conferir de novo na próxima atualização.
- Decisão do usuário: o teste em dois aparelhos (seção 7.1) fica para quando existir o APK.
- Nenhum código alterado nesta etapa; só documentação.

### 12/12/2026 — APK Android: ambiente e primeiro build

- Pedido do usuário: gerar o APK e instalar o necessário; distribuição por APK direto, sem Google Play.
- Implementado (sem commit): ambiente no D (ver 7.5), projeto `gen/android`, separação desktop/mobile no Rust, `scripts/android.mjs` (`android:key`, `android:build`), assinatura lida de `~/.nandplanner/android-keystore.properties`, atualização por APK (7.6), toque/pinça, layout estreito, margens do sistema e permissão de notificação.
- Validado: `tsc` sem erros; smoke completo sem falhas e 0 erros de console, com passos novos de toque e de comparação de versões; `aapt2` confirma pacote `com.nandplanner.app` 0.2.1, versionCode 2001, `arm64-v8a`, permissão `POST_NOTIFICATIONS`.
- **Não validado:** APK assinado, instalação, login, sincronização e lembretes em aparelho real. Nenhum celular conectado por ADB.
- Bloqueio: a chave de assinatura depende do usuário digitar a senha em `npm run android:key`. Depois, `npm run android:build` gera `D:\nandplanner-build\android\nandplanner_0.2.1.apk`.
- Resolvido no mesmo dia: o usuário criou a chave e rodou o build. `~/.nandplanner/android-release.jks` existe; `apksigner verify` aprovou o APK (esquema v2, certificado `CN=nandplanner`, SHA-256 `48a56e26…b7c6`). Esse certificado identifica a linha de atualização: APKs futuros precisam ter o mesmo. APK sem assinatura antigo apagado.
- Próximo passo exato: o usuário instala o APK no celular e faz o roteiro 7.1 (PC + celular).

### 12/12/2026 — primeiro retorno do celular: ícone e arrasto

- Relato do usuário: APK 0.2.1 instalado no celular; ícone era o padrão do Tauri e "arrastar itens tá bugado". Detalhe pedido: o item **pula ou atrasa**, em post-its/textos/formas, tarefas, widgets e imagens.
- Ícone: `tauri android init` não copiou `src-tauri/icons/android`, que também estava errado (camada da frente = quadrado escuro inteiro sobre fundo branco; a máscara do launcher cortaria o desenho). Refeito a partir de `icons/icon.png`: camada da frente com o ícone a 66% em fundo transparente e fundo `#252927`; prévias com máscara redonda/arredondada/quadrada conferidas. Copiado para `gen/android/.../res` e `icons/android`. **`app-icon.svg` está desatualizado** (desenho antigo de post-its); não rodar `tauri icon` com ele.
- Arrasto, medido no navegador com toque simulado (custo por passo, PC):
  - Itens do quadro: 6,8 ms → 1,8 ms. Causas: a barra flutuante media o próprio tamanho a cada passo (layout forçado) e agora some durante mover/redimensionar; o encaixe nas guias fazia o item tremer até 6 px em volta do dedo e foi desligado no toque (mouse mantém).
  - Tarefas: todas as colunas de dia de todo planner redesenhavam ao começar/terminar o arrasto (agora só a que tem o item); a fantasma usava a largura do cartão na tela, que com o quadro afastado chegava a 4–13 px (título letra a letra, 40–66 ms no primeiro passo). Largura mínima 140 px → ~24 ms no primeiro passo e 1,5–3 ms nos seguintes.
- Validado: `tsc`, smoke completo sem falhas e 0 erros de console, com passo novo de arrastar post-it no toque. **Não validado no aparelho**; aguardando o usuário instalar o APK novo.
- APK regenerado (23:25, ainda 0.2.1/versionCode 2001, instala por cima): `apksigner` confere o mesmo certificado `48a56e26…b7c6`; ícone adaptativo no pacote com fundo `#252927`.
- A hipótese de que o toque iniciado em um cartão dentro de uma lista rolável cancela o arrasto foi tratada na etapa abaixo.

### 14/12/2026 — arraste, tela inicial e agenda Android

- Implementado: `touch-action: none` nos cartões arrastáveis em listas dos widgets. A lista continua rolável fora dos cartões. Após login o Android abre a tela inicial com os widgets do quadro aberto, o acesso ao quadro e o Meu dia. O Meu dia inclui uma entrada por tarefa com prazo ou planejamento no dia, além de reuniões e compromissos, respeitando recorrências, cancelamentos e pausas.
- Implementado: agenda nativa Android com `AlarmManager`, reagendamento após reinício, atualização do app e mudança de relógio ou fuso. Tarefas sem hora disparam às 06:00, 10:00, 14:00, 18:00 e 22:00 no dia. Prazo com hora dispara 5 h, 3 h e 1 h antes. Reunião com hora dispara 2 h e 30 min antes. Um planejamento em data diferente do prazo tem seus próprios avisos. Compromissos de dia inteiro podem ser fixados.
- Implementado: fixar e desafixar no app ou na própria notificação. A fixação é local ao aparelho, suspende os avisos padrão do item e mostra a contagem em minutos quando houver horário. O Android controla as permissões, a entrega sob economia de bateria e a possibilidade de dispensar notificações contínuas. A agenda em segundo plano usa os dados da última sincronização no celular. Sair da conta limpa o agendamento local. O Supabase segue como banco ativo.
- Validado: TypeScript, `cargo check` Windows, 75 verificações desktop e seis mobile no smoke com zero erros de console e nove casos em `:app:testUniversalDebugUnitTest`. O APK final foi conferido por `apksigner` com o mesmo certificado do APK anterior. O manifesto confirma `com.nandplanner.app` 0.2.1, versionCode 2001, `arm64-v8a` e permissões de notificação, alarmes exatos e reinício. Nenhum celular conectado via ADB.
- Próximo passo exato: no aparelho, instalar `D:\nandplanner-build\android\mobile\nandplanner_0.2.1.apk` sobre 0.2.1, testar arraste no board, abrir o Meu dia, conceder notificações e alarmes exatos e validar com tela bloqueada a entrega, a contagem em minutos e o ciclo de fixar/desafixar.

### 14/12/2026 — botão Voltar no Android

- Relato do usuário: o botão Voltar do aparelho saía do app ao navegar pelas telas. A atividade do Tauri usava a ação padrão do Android porque a navegação interna vive no Zustand.
- Implementado: `MainActivity` consulta a interface pelo evento cancelável `nandplanner:android-back`. A interface fecha primeiro o diálogo, painel, menu ou edição em curso. Depois retorna pelo quadro pai ou à tela de origem, inclusive ao widget que abriu outro quadro. No início sem sobreposição, a ação fica com o Android.
- Validado: `npx tsc --noEmit`, 75 verificações desktop e nove mobile no smoke, incluindo painel e diálogo, Meu dia, quadros pai/filho, portal e retorno padrão no início. APK arm64 0.2.1/versionCode 2001 compilado e com assinatura igual à revisão anterior. Nenhum aparelho conectado via ADB.
- Próximo passo exato: instalar `D:\nandplanner-build\android\mobile-voltar\nandplanner_0.2.1.apk` sobre o APK anterior e experimentar o botão e o gesto Voltar em Meu dia, em um widget, em um quadro filho e na tela inicial.

### 14/12/2026 — preparação do canal Android 0.2.2

- O usuário autorizou commit e publicação para atualizar pelo próprio app. A versão 0.2.2 inclui a interface mobile, a agenda Android, o arraste e o botão Voltar.
- O Android consulta a última release pelo GitHub e compara a tag com a versão nativa. O Windows usa `latest.json` no mesmo endereço Latest. A release Android reaproveita o manifesto publicado e assinado do Windows 0.2.1, com URL apontando para o instalador original.
- Validados para a publicação: o SHA-256 do manifesto Windows baixado confere com a release 0.2.1. Os dois testes do manifesto e o smoke desktop e mobile passaram na versão 0.2.2. O workflow remoto de Windows continua sem os segredos de assinatura e as variáveis de configuração, por isso o commit desta release Android usa `[skip ci]`. [GitHub Actions](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/skip-workflow-runs)
- Próximo passo exato: compilar o APK 0.2.2, confirmar versão, versionCode e certificado, testar o manifesto e publicar a release com APK e `latest.json`.

### 14/12/2026 — Android 0.2.2 publicada

- Commit `a613be5` enviado à branch `igor`. A tag anotada `v0.2.2` aponta para o mesmo commit. [Release Android 0.2.2](https://github.com/aabobrinha/nandplanner/releases/tag/v0.2.2)
- APK arm64 de `com.nandplanner.app`, versão 0.2.2, versionCode 2002 e 10.916.015 bytes. `apksigner` verificou o mesmo certificado do APK 0.2.1. SHA-256 `fec3d5eab87cd1a2d18ccf7958bd10526031f082bef6ee2ceb4cac5b88559b30`.
- Validado publicamente: `/releases/latest` retorna 0.2.2 e identifica o APK; o download sem autenticação devolveu os mesmos bytes. O `latest.json` consultado pelo Windows devolveu a versão 0.2.1, com SHA-256 idêntico ao manifesto anterior. O NSIS para o qual aponta também foi baixado com SHA-256 conferido.
- Próximo passo exato: no celular em 0.2.1, abrir Configurações → Atualizações do aplicativo → Verificar atualizações → Baixar atualização e concluir a instalação pelo Android. Confirmar a sessão e abrir Meu dia. Com permissões concedidas, escolher um horário H daqui a poucos minutos, criar tarefa para H + 1 h e reunião para H + 30 min, fixar pelo app uma segunda reunião no mesmo horário e bloquear a tela. Em H, procurar os dois avisos padrão e a reunião contínua com contagem em minutos. Testar Fixar e Desafixar pela notificação. A entrega no aparelho, a atualização instalada e a contagem sob bloqueio seguem pendentes.

### 14/12/2026 — aviso de reunião só chegava ao reabrir no Samsung

- Relato confirmado pelo usuário: aviso padrão de 30 minutos antes de uma reunião só chegou ao reabrir o nandplanner em um Samsung. O código anterior recuperava avisos vencidos ao abrir. A causa no aparelho depende da permissão de alarmes exatos e das regras de bateria da One UI. [Samsung](https://developer.samsung.com/mobile/app-management.html)
- Implementado: avisos com permissão exata usam `setAlarmClock` com `PendingIntent` de receiver declarado no manifesto, que o Android pode executar com o processo encerrado. A agenda grava as mudanças antes de armar o alarme e sincroniza sem esperar o debounce. O receiver consulta o horário gravado e rearma uma entrega antecipada. Com permissão exata desativada, o sistema pode atrasar o agendamento aproximado. [Android](https://developer.android.com/develop/background-work/services/alarms)
- Implementado: atalho oficial da Samsung para Apps nunca suspensos, com acesso aos detalhes do app nos outros aparelhos. O teste de um minuto usa o mesmo agendamento nativo. Só o receiver publica o aviso de teste, de modo que reabrir o app não simula uma entrega bem-sucedida.
- Validado: TypeScript, smoke desktop/mobile e nove testes Kotlin. O APK `D:\nandplanner-build\android\segundo-plano\nandplanner_0.2.2.apk` é arm64, versionCode 2002 e foi conferido com o mesmo certificado da release pública 0.2.2.
- Validado no emulador Android 15 com dados sintéticos: o AlarmManager registrou ambos os horários. A tarefa foi retirada dos recentes, o processo estava encerrado antes dos disparos e a tela permaneceu em repouso. O Android postou o aviso de 30 minutos da reunião e o aviso de teste sem abrir a atividade. O emulador chegou ao estado `INACTIVE` no teste de bateria, sem entrar em Doze profundo.
- Próximo passo exato: instalar o APK de teste sobre 0.2.2 no Samsung, conferir permissões de notificação e alarmes exatos, adicionar o app aos Apps nunca suspensos se estiver suspenso e executar Configurações → Notificações da agenda → Testar aviso em 1 minuto. Retirar dos recentes e manter a tela bloqueada até a entrega. A validação na One UI segue pendente.
