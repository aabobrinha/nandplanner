# nandplanner

Organizador pessoal de desktop em canvas infinito, no estilo Miro: kanban no centro, planner semanal, calendário, lembretes com alarme e quadros por projeto.

Feito com **Tauri 2 + React + TypeScript**, com dados salvos localmente em SQLite.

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

Os dados ficam em `%APPDATA%/com.nandplanner.app/`.
