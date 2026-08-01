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
 * Map-specific placeholder: a still graticule sketch instead of a spinner,
 * so the map and the panorama never share the same loading language.
 */
export function MapLoadingSurface() {
  return (
    <div
      className="flex h-full w-full items-center justify-center bg-secondary"
      role="status"
      aria-label="Loading map"
    >
      <svg
        viewBox="0 0 100 100"
        className="h-full w-full text-muted-foreground/35"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden
      >
        <g fill="none" stroke="currentColor" strokeWidth="0.5">
          <circle cx="50" cy="50" r="30" />
          <circle cx="50" cy="50" r="30" transform="scale(0.42 1) translate(69 0)" />
          <circle cx="50" cy="50" r="30" transform="scale(0.78 1) translate(14 0)" />
          <line x1="20" y1="50" x2="80" y2="50" />
          <path d="M23 35 H77" />
          <path d="M23 65 H77" />
        </g>
      </svg>
    </div>
  );
}

