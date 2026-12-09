# nandplanner — kit de marca

Versão 1.1 / proposta. Extraia o ZIP na raiz do projeto. Abra `static/marca/manual.html` no navegador (funciona offline).

- `manual.pdf`: manual original, 12 páginas.
- `logos/`: assinatura horizontal, símbolo e wordmark em SVG e PNG transparente; grafite, branco, verde, cinza e preto. Preto e wordmark isolado são extensões técnicas. Use o branco sobre fundos escuros.
- `icones/`: ícones planos de aplicativo, favicon ICO, versões quadradas e maskable para PWA. O favicon de 16 px deve ser validado no navegador.
- `renders/`: render promocional gerado anteriormente; não usar como arquivo mestre do ícone.
- `tokens/`: cores, tipografia, espaçamentos e raios; CSS e JSON.
- `referencias/`: marca-mãe original e derivação raster transparente (não é vetor oficial).

## Integração web

```html
<link rel="icon" href="/static/marca/icones/favicon.ico">
<link rel="apple-touch-icon" href="/static/marca/icones/app-grafite-180.png">
<link rel="stylesheet" href="/static/marca/tokens/marca.css">
<img src="/static/marca/logos/logo-grafite.svg" alt="nandplanner">
```

As fontes Arimo e Cousine são indicadas por nome; arquivos de fonte não acompanham o kit. Configure-as separadamente se necessário. A identidade é proposta para aprovação, não um padrão oficial já validado.

## Revisão 1.1
Símbolo redesenhado com módulos arredondados, conexão curva e terminal circular. PNGs rasterizados diretamente dos SVGs com antialiasing. O render promocional original é a referência visual; use os SVGs para implementação.
