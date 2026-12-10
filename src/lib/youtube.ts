// Links do YouTube: id do vídeo, início, miniatura e título (oEmbed).

/** Id do vídeo de qualquer formato comum de link (watch, youtu.be, shorts, embed, live). */
export function youtubeId(url: string): string | null {
  const m =
    /(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|embed\/|live\/|v\/)|youtu\.be\/|youtube-nocookie\.com\/embed\/)([\w-]{11})/i.exec(url.trim());
  return m ? m[1] : null;
}

/** Início em segundos (?t=90, ?t=1m30s, &start=90). */
export function youtubeStart(url: string): number {
  const m = /[?&#](?:t|start)=([\dhms]+)/i.exec(url);
  if (!m) return 0;
  const v = m[1];
  if (/^\d+$/.test(v)) return Number(v);
  const part = (u: string) => Number(new RegExp(`(\\d+)${u}`).exec(v)?.[1] ?? 0);
  return part("h") * 3600 + part("m") * 60 + part("s");
}

export const youtubeThumb = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

export function youtubeEmbedUrl(id: string, start = 0) {
  const p = new URLSearchParams({ autoplay: "1", rel: "0", modestbranding: "1", playsinline: "1" });
  if (start) p.set("start", String(start));
  return `https://www.youtube-nocookie.com/embed/${id}?${p}`;
}

/** Título do vídeo pelo oEmbed do YouTube (null se não der: sem internet, vídeo privado...). */
export async function youtubeTitle(url: string): Promise<string | null> {
  try {
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`);
    if (!r.ok) return null;
    const j = (await r.json()) as { title?: string };
    return j.title ?? null;
  } catch {
    return null;
  }
}

/** Tamanho padrão do cartão de vídeo no quadro. */
export const YT_CARD = { w: 400, h: 340 };
