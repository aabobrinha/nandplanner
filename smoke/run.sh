#!/bin/sh
# Teste de fumaça: com `npx vite --port 1420` rodando, abre o app (backend Tauri falso, em memória)
# no Edge headless, exercita elementos/widgets/painéis/filtro e imprime o resultado.
EDGE="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
OUT="${TEMP:-.}/np-smoke.html"
"$EDGE" --headless=new --disable-gpu --window-size=1600,1000 --virtual-time-budget=120000 --dump-dom "http://localhost:1420/smoke/index.html" 2>/dev/null > "$OUT"
PYTHONIOENCODING=utf-8 python -c "import sys,re,html;d=open(sys.argv[1],encoding='utf8').read();m=re.search(r'<pre id=\"smoke-out\">(.*?)</pre>',d,re.S);print(html.unescape(m.group(1)) if m else 'sem resultado')" "$OUT"
