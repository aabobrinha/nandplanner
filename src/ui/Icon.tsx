// Ícones de traço (grade 24 px, traço 1,75, terminais arredondados — manual da marca).
// Herdam a cor do texto (currentColor).
import { memo } from "react";

const P = {
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3",
  bell: "M6 16V11a6 6 0 0112 0v5l1.5 2h-15L6 16zM10 20.5a2 2 0 004 0",
  alarm: "M12 21a8 8 0 100-16 8 8 0 000 16zM12 9v4l2.5 2M5 3.5L2.5 6M19 3.5L21.5 6",
  clock: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2",
  monitor: "M3 5h18v11H3zM8 20h8M12 16v4",
  volume: "M4 9v6h4l5 4V5L8 9H4zM16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12",
  sun: "M12 16a4 4 0 100-8 4 4 0 000 8zM12 2.5v2M12 19.5v2M4.6 4.6L6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4",
  moon: "M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z",
  settings:
    "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z",
  boards: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z",
  repeat: "M17 3l3 3-3 3M4 11V9a3 3 0 013-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 01-3 3H4",
  pin: "M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0113 0c0 5.4-6.5 11-6.5 11zM12 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z",
  note: "M14 3H6v18h12V7l-4-4zM14 3v4h4M9 12h6M9 16h6",
  pipette: "M14.5 5.5l4 4M17 3.5a2.1 2.1 0 013 3l-2 2-3-3 2-2zM15 8.5L6.5 17 5 19l2-1.5L15.5 9",
  lock: "M6 11h12v10H6zM8.5 11V7.5a3.5 3.5 0 017 0V11",
  unlock: "M6 11h12v10H6zM8.5 11V7.5a3.5 3.5 0 016.8-1.2",
  hand: "M8 13V5.5a1.5 1.5 0 013 0V11M11 10.5V4a1.5 1.5 0 013 0v6.5M14 10.5V5.5a1.5 1.5 0 013 0V13M17 11.5a1.5 1.5 0 013 0V15a6 6 0 01-6 6h-2a6 6 0 01-5.2-3L4.5 14a1.5 1.5 0 012.6-1.5L8 14",
  sticky: "M5 4h14v10l-5 6H5zM14 20v-6h5",
  image: "M4 4h16v16H4zM9 10a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM20 15l-5-5-11 10",
  widgets: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM16.5 13v7M13 16.5h7",
  kanban: "M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  week: "M4 5h16v15H4zM4 9h16M9 9v11M14.5 9v11",
  tree: "M9 3h6v5H9zM12 8v4M5 12h14M5 12v3M19 12v3M2.5 15h5v5h-5zM16.5 15h5v5h-5z",
  vacation: "M12 12v9M4 10a8 8 0 0116 0H4zM12 2v2M8 21h8",
};

export type IconName = keyof typeof P;

export const Icon = memo(function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={"np-ico" + (className ? " " + className : "")}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={P[name]} />
    </svg>
  );
});

/** Símbolo da marca (dois módulos, conexão e terminal) — de static/marca/logos/simbolo-*.svg. */
export function BrandSymbol({ size = 22 }: { size?: number }) {
  return (
    <svg width={size * 1.06} height={size} viewBox="0 0 106 100" aria-hidden className="np-brand-symbol">
      <g transform="translate(3 6.5)">
        <g fill="currentColor">
          <rect x="0" y="0" width="33.5" height="35.5" rx="7.5" />
          <rect x="0" y="51.5" width="33.5" height="35.5" rx="7.5" />
        </g>
        <g fill="none" stroke="currentColor" strokeWidth="6.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M30 16.5 H49 Q53.5 16.5 53.5 21 V66 Q53.5 70.5 49 70.5 H30 M53.5 43.5 H77.5" />
          <circle cx="87" cy="43.5" r="9.5" />
        </g>
      </g>
    </svg>
  );
}
