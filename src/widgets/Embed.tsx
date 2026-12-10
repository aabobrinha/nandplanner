// Widget de mídia embutida. Por enquanto: vídeo do YouTube como cartão (miniatura → player ao clicar).
// Cria-se colando um link do YouTube no quadro ou pelo menu de widgets (pede o link).
import "./Embed.css";
import { memo, useEffect, useState } from "react";
import { ExternalLink, Play } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useBoard } from "../store/board";
import { youtubeEmbedUrl, youtubeId, youtubeStart, youtubeThumb, youtubeTitle } from "../lib/youtube";
import type { ElementProps } from "../canvas/ElementView";
import type { ElementOf } from "../types";

type EmbedEl = ElementOf<"embed">;

function YoutubeLogo({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={(size * 20) / 28} viewBox="0 0 28 20" aria-hidden>
      <rect width="28" height="20" rx="5" fill="#ff0000" />
      <path d="M11 5.5v9l8-4.5z" fill="#fff" />
    </svg>
  );
}

function LinkForm({ el }: { el: EmbedEl }) {
  const [text, setText] = useState("");
  const id = youtubeId(text);
  const save = () => {
    if (!id) return;
    useBoard.getState().updateData(el.id, { kind: "youtube", src: text.trim() } as never);
  };
  return (
    <div className="np-embed-form" data-interactive>
      <YoutubeLogo size={36} />
      <span>Cole o link de um vídeo do YouTube</span>
      <input
        autoFocus
        value={text}
        placeholder="https://www.youtube.com/watch?v=…"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") save();
        }}
      />
      <button className="np-btn primary" disabled={!id} onClick={save}>
        Adicionar
      </button>
    </div>
  );
}

export const Embed = memo(function Embed({ el }: ElementProps<EmbedEl>) {
  const { src, title } = el.data;
  const id = youtubeId(src);
  const [playing, setPlaying] = useState(false);

  // título vem do oEmbed na primeira vez (fica salvo no elemento)
  useEffect(() => {
    if (!id || title) return;
    let alive = true;
    youtubeTitle(src).then((t) => {
      if (alive && t) useBoard.getState().updateData(el.id, { title: t } as never);
    });
    return () => {
      alive = false;
    };
  }, [id, src, title, el.id]);

  if (!id) return <div className="np-widget np-embed">{<LinkForm el={el} />}</div>;

  return (
    <div className="np-embed np-embed-yt">
      <div className="np-embed-badge">
        <YoutubeLogo size={22} />
      </div>
      <div className="np-embed-media" data-interactive={playing || undefined}>
        {playing ? (
          <iframe
            src={youtubeEmbedUrl(id, youtubeStart(src))}
            title={title ?? "YouTube"}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <>
            <img src={youtubeThumb(id)} alt="" draggable={false} />
            <button className="np-embed-play" data-interactive title="Assistir aqui" onClick={() => setPlaying(true)}>
              <Play size={22} fill="currentColor" />
            </button>
          </>
        )}
        <button className="np-embed-open" data-interactive title="Abrir no navegador" onClick={() => openUrl(src).catch(() => window.open(src, "_blank"))}>
          <ExternalLink size={15} />
        </button>
      </div>
      <div className="np-embed-meta">
        <span className="np-embed-source">
          <YoutubeLogo size={18} /> YouTube
        </span>
        <span className="np-embed-title">{title || "Vídeo do YouTube"}</span>
      </div>
    </div>
  );
});
