# nandplanner

Organizador pessoal de desktop em canvas infinito, no estilo Miro: kanban no centro, planner semanal, calendário, lembretes com alarme e quadros por projeto.

Feito com **Tauri 2 + React + TypeScript**, com dados privados por conta no **Supabase**. O uso normal exige internet.

## Continuidade do desenvolvimento

O estado detalhado, as decisões, os testes e os próximos passos estão em [CONTINUIDADE.md](CONTINUIDADE.md). Codex e Claude devem atualizar esse registro durante o trabalho.

## Funcionalidades

- **Canvas livre:** post-its, texto, formas, imagens (colar, arrastar ou escolher arquivo), caneta, borracha parcial, frames e setas que grudam nos itens.
- **Kanban no canvas:** Fazer (Hoje e Backlog), Fazendo e Feito, com tags (ICAD, NAND, UPB, PESSOAL…) e filtros por tag, prazo e semana de entrega.
- **Planner semanal e calendário mensal:** arraste tarefas entre eles, o kanban e o quadro.
- **Eventos que se repetem:** reuniões diárias, em dias úteis, semanais ou mensais, com lembrete X minutos antes de cada ocorrência.
- **Lembretes e alarmes:** notificação do Windows, tela cheia e som (você importa seus próprios sons). Lembretes de tarefa podem ser relativos ao prazo (ex.: 1 dia antes). Funcionam com o app minimizado na bandeja.
- **Quadros por projeto:** cada quadro abre a partir de um cartão no quadro principal.
- Desfazer e refazer, atalhos de teclado, guias de alinhamento e tema claro e escuro.

## Rodando

Pré-requisitos: [Node.js](https://nodejs.org), [Rust](https://rustup.rs) e, no Windows, o Visual Studio Build Tools com a carga "Desenvolvimento para desktop com C++".

```bash
npm install
npm run tauri dev     # desenvolvimento
npm run tauri build   # instalador
```

## Supabase

1. Crie um projeto Supabase e execute `supabase/migrations/202612120001_cloud.sql` no SQL Editor, uma única vez. A migração cria a tabela de registros JSON, políticas por usuário, funções de importação/alarmes, o bucket privado `np-assets` e a publicação Realtime.
2. Copie `.env.example` para `.env.local` e preencha a URL do projeto e sua chave **publishable**. Nunca coloque uma chave `service_role`, `sb_secret_` ou uma senha do banco no aplicativo. `.env.local` é ignorado pelo Git; as variáveis `VITE_*` são públicas e vão para o build.
3. Mantenha o provedor de e-mail habilitado em Authentication. Crie sua conta na tela inicial do app, confirme seu e-mail e entre com a senha escolhida. A conta do aplicativo é separada da conta do painel Supabase. O envio padrão do Supabase tem limites; para distribuir a outras pessoas, configure SMTP próprio e os endereços de confirmação permitidos.
4. Reinicie `npm run tauri dev` após mudar o `.env.local`. Entre com a mesma conta nas demais instalações.

Quadros, elementos, tarefas, tags, eventos, lembretes, sons e configurações ficam no Supabase. As imagens, miniaturas e sons são enviados para o Storage privado, na pasta do usuário. Nenhum banco SQLite é criado ou atualizado no uso normal. `%APPDATA%/com.nandplanner.app/cloud-cache/<usuário>/` contém somente cópias baixáveis dos arquivos; a sessão Auth é mantida pelo SDK no armazenamento da WebView.

Ao entrar em uma conta vazia, o app oferece importar o antigo `%APPDATA%/com.nandplanner.app/nandplanner.db` e os arquivos referenciados em `assets/`. A leitura é somente leitura, a importação dos registros é transacional e o banco original é preservado. Arquivos ausentes interrompem a importação com uma mensagem. Um erro de rede pode deixar arquivos já enviados no bucket; repetir o envio é seguro. Uma conta que já possui registros não é sobrescrita pelo importador.

As gravações são confirmadas pelo servidor e falhas aparecem na interface. Há uma fila **somente em memória** para novas tentativas; mantenha o app aberto enquanto houver pendências. Ela não oferece modo offline nem recuperação após encerramento forçado. Sair pela bandeja ou pelas configurações aguarda o envio das alterações.

Realtime avisa sobre mudanças e o app relê os dados, com reconciliação periódica a cada 30 segundos e ao recuperar foco/conexão. Uma edição/gesto em andamento é preservado durante essa leitura. Edições simultâneas do mesmo item usam a última gravação recebida pelo servidor; não há colaboração simultânea de texto nem mesclagem por campo. O histórico de desfazer do canvas é limpo quando chegam alterações externas para não reaplicar versões antigas.

Os lembretes continuam sendo calculados pelo processo Rust, inclusive na bandeja, usando os dados da conta autenticada. Um disparo só é emitido após seu registro atômico no Supabase; assim, duas instalações não disparam a mesma ocorrência. Sem conexão, os alarmes ficam suspensos até o servidor voltar. O APK e o agendamento nativo Android não fazem parte desta migração.

## Distribuição Windows

A versão atual de distribuição é **0.2.1**. `npm run release:setup` prepara a assinatura fora do repositório; `npm run release:windows` gera o instalador NSIS, a assinatura, `latest.json` e o SHA-256. É preciso preservar a chave privada original para atualizar instalações existentes.

A [release estável 0.2.1](https://github.com/aabobrinha/nandplanner/releases/tag/v0.2.1) e o [manifesto público de atualização](https://github.com/aabobrinha/nandplanner/releases/latest/download/latest.json) estão publicados. Quem usa 0.1.0 precisa instalar a versão atual manualmente uma vez, pois a versão antiga não tinha updater. A versão 0.2.0 já pode detectar 0.2.1 pelo aplicativo. Novas releases devem ter versão maior e usar a mesma chave de assinatura; não sobrescreva um pacote já publicado. O teste real de atualização 0.2.0 → 0.2.1 pelo usuário ainda está pendente.

O atualizador consulta o canal público de releases, permite baixar sem interromper o trabalho e só instala depois de salvar as alterações na nuvem. O workflow `.github/workflows/windows-release.yml` prepara releases em rascunho, com variáveis públicas Supabase e a chave de assinatura guardada em GitHub Secrets. A configuração, os testes reais ainda pendentes e os caminhos dos artefatos estão detalhados em [CONTINUIDADE.md](CONTINUIDADE.md#10-distribuição-windows--operação-e-pendências-desta-etapa).

## Verificação de desenvolvimento

```powershell
npx tsc --noEmit
npm run build
cd src-tauri
cargo test --lib
```

Com o Vite na porta 1420, `npm run test:smoke` (ou `bash smoke/run.sh`) executa o teste da interface com backend falso, incluindo falha/reenvio de gravações, atualização remota e proteção de gestos. O teste não envia dados pessoais ao Supabase.

O teste transacional `supabase/tests/rls.sql` pode ser executado no SQL Editor do projeto. Ele verifica isolamento de contas/arquivos, bloqueio de importação em conta preenchida, disparo atômico e presença da publicação Realtime. Usuários e registros de teste são revertidos com `ROLLBACK`.
