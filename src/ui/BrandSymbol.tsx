// Símbolo da marca (dois módulos, conexão e terminal) — de static/marca/logos/simbolo-*.svg.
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
