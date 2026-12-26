// Texto com formatação em trechos (negrito, itálico, sublinhado, riscado, cor) para textos, post-its e formas.
// O elemento guarda `text` (texto puro: busca, lembretes, exportação) e, quando há formatação, `html`
// num subconjunto pequeno e seguro: <b> <i> <u> <s> <br> <span style="color:…">.
// Um <br> no fim do HTML não cria linha (como no navegador); por isso texto terminado em "\n" ganha um <br> extra.

const COLOR_RE = /^(#[0-9a-f]{3,8}|rgba?\([\d.,\s%]+\)|hsla?\([\d.,\s%deg]+\)|[a-z]+)$/i;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Texto puro → HTML equivalente (sem formatação). */
export function textToHtml(text: string): string {
  const h = esc(text).replace(/\n/g, "<br>");
  return text.endsWith("\n") ? h + "<br>" : h;
}

const BLOCK = new Set(["DIV", "P", "LI"]);

function parse(html: string): Node {
  const t = document.createElement("template");
  t.innerHTML = html;
  return t.content;
}

/** Limpa o HTML vindo do editor (ou do banco) para o subconjunto permitido. */
export function sanitizeHtml(html: string): string {
  let out = "";
  const walk = (node: Node) => {
    node.childNodes.forEach((n) => {
      if (n.nodeType === Node.TEXT_NODE) {
        out += esc(n.textContent ?? "");
        return;
      }
      if (n.nodeType !== Node.ELEMENT_NODE) return;
      const el = n as HTMLElement;
      const tag = el.tagName;
      if (tag === "BR") {
        out += "<br>";
        return;
      }
      if (BLOCK.has(tag) && out && !out.endsWith("<br>")) out += "<br>";
      const wrap: string[] = [];
      if (tag === "B" || tag === "STRONG") wrap.push("b");
      if (tag === "I" || tag === "EM") wrap.push("i");
      if (tag === "U") wrap.push("u");
      if (tag === "S" || tag === "STRIKE" || tag === "DEL") wrap.push("s");
      let color = tag === "FONT" ? el.getAttribute("color") ?? "" : "";
      const st = el.style;
      if (st) {
        if (st.color) color = st.color;
        const fw = st.fontWeight;
        if (fw === "bold" || fw === "bolder" || Number(fw) >= 600) wrap.push("b");
        if (st.fontStyle === "italic") wrap.push("i");
        const deco = `${st.textDecorationLine} ${st.textDecoration}`;
        if (deco.includes("underline")) wrap.push("u");
        if (deco.includes("line-through")) wrap.push("s");
      }
      const tags = [...new Set(wrap)];
      const open = tags.map((t) => `<${t}>`).join("") + (color && COLOR_RE.test(color.trim()) ? `<span style="color:${esc(color.trim())}">` : "");
      const close = (color && COLOR_RE.test(color.trim()) ? "</span>" : "") + [...tags].reverse().map((t) => `</${t}>`).join("");
      out += open;
      walk(el);
      out += close;
    });
  };
  walk(parse(html));
  // remove marcações vazias (<b></b> etc.)
  let prev = "";
  while (prev !== out) {
    prev = out;
    out = out.replace(/<(b|i|u|s)><\/\1>/g, "").replace(/<span style="[^"]*"><\/span>/g, "");
  }
  return out;
}

/** HTML (já limpo ou não) → texto puro. */
export function htmlToText(html: string): string {
  let out = "";
  const walk = (node: Node) => {
    node.childNodes.forEach((n) => {
      if (n.nodeType === Node.TEXT_NODE) out += n.textContent ?? "";
      else if (n.nodeType === Node.ELEMENT_NODE) {
        const el = n as HTMLElement;
        if (el.tagName === "BR") out += "\n";
        else {
          if (BLOCK.has(el.tagName) && out && !out.endsWith("\n")) out += "\n";
          walk(el);
        }
      }
    });
  };
  walk(parse(html));
  // o último <br> não cria linha
  return /<br\s*\/?>\s*$/i.test(html) && out.endsWith("\n") ? out.slice(0, -1) : out;
}

export const hasFormatting = (clean: string) => /<(b|i|u|s|span)\b/.test(clean);

/** HTML para exibir/editar um elemento com texto. */
export function elementHtml(d: { text: string; html?: string | null }): string {
  return d.html ? sanitizeHtml(d.html) : textToHtml(d.text);
}

/** O que gravar no elemento a partir do HTML do editor. */
export function richPatch(html: string): { text: string; html: string | null } {
  const clean = sanitizeHtml(html);
  return { text: htmlToText(clean), html: hasFormatting(clean) ? clean : null };
}

/** Forma canônica para comparar o salvo com o rascunho (evita gravar sem mudança). */
export const richKey = (d: { text: string; html?: string | null }) => JSON.stringify([d.text, d.html ?? null]);
