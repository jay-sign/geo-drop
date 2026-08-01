type Props = { size?: number; className?: string };

/** Single spinner used everywhere so every loading state looks identical. */
export function Spinner({ size = 20, className = "" }: Props) {
  return (
    <span
      className={`inline-block shrink-0 animate-spin rounded-full border-[1.5px] border-hud-border border-t-primary ${className}`}
      style={{ width: size, height: size }}
      role="status"
      aria-label="Loading"
    />
  );
}

/** Full-area loading surface: quiet backdrop, no text, no pulsing. */
export function LoadingSurface({ size = 22 }: { size?: number }) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-surface-deep">
      <Spinner size={size} />
    </div>
  );
}

/**
 * Map-specific placeholder: a schematic map sheet — tile grid, coastline
 * fragments and a road network — with one slow light sweep. No spinner,
 * no blinking, so the map and the panorama never share a loading language.
 */
export function MapLoadingSurface() {
  return (
    <div
      className="relative h-full w-full overflow-hidden bg-secondary"
      role="status"
      aria-label="Loading map"
    >
      <svg
        viewBox="0 0 240 160"
        className="h-full w-full"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden
      >
        {/* tile grid */}
        <g stroke="currentColor" className="text-foreground/[0.07]" strokeWidth="1">
          {[0, 40, 80, 120, 160, 200, 240].map((x) => (
            <line key={`v${x}`} x1={x} y1="0" x2={x} y2="160" />
          ))}
          {[0, 40, 80, 120, 160].map((y) => (
            <line key={`h${y}`} x1="0" y1={y} x2="240" y2={y} />
          ))}
        </g>

        {/* landmass blocks */}
        <g className="text-foreground/[0.06]" fill="currentColor">
          <path d="M12 96 C36 74 62 82 84 66 C104 52 130 58 142 78 C152 96 132 118 106 124 C74 132 34 122 12 96 Z" />
          <path d="M168 26 C190 18 224 24 236 44 C244 58 226 74 204 72 C180 70 160 50 168 26 Z" />
          <path d="M150 118 C172 106 208 110 226 128 C236 140 214 156 190 152 C168 148 142 134 150 118 Z" />
        </g>

        {/* road network */}
        <g
          fill="none"
          stroke="currentColor"
          className="text-foreground/[0.13]"
          strokeWidth="1.5"
          strokeLinecap="round"
        >
          <path d="M0 108 C44 100 70 116 108 104 C146 92 186 104 240 92" />
          <path d="M56 0 C62 40 48 70 58 104 C66 132 60 148 66 160" />
          <path d="M150 0 C146 36 162 62 152 92 C144 118 156 140 150 160" />
          <path d="M0 46 C40 40 76 52 112 44 C152 35 196 44 240 36" />
        </g>
      </svg>

      {/* single slow sweep */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="map-sweep h-full w-1/3 bg-gradient-to-r from-transparent via-foreground/[0.06] to-transparent" />
      </div>
    </div>
  );
}


