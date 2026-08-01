type Props = { size?: number; className?: string };

/** Single spinner used for small inline loading states. */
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
 * Loading state for the 360° street view: a wide, slowly drifting horizon
 * band that reads as a panorama being stitched together.
 */
export function ViewLoader() {
  return (
    <div
      className="relative h-full w-full overflow-hidden bg-surface-deep"
      role="status"
      aria-label="Loading view"
    >
      <div
        aria-hidden
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(to bottom, var(--surface-raised) 0%, var(--surface-deep) 48%, color-mix(in oklab, var(--surface-deep) 88%, black) 100%)",
        }}
      />
      <div aria-hidden className="absolute inset-x-0 top-1/2 h-px bg-hud-border/70" />
      <div
        aria-hidden
        className="absolute inset-y-0 -left-1/3 w-1/3 animate-[atlas-sweep_2.4s_linear_infinite]"
        style={{
          background:
            "linear-gradient(90deg, transparent, color-mix(in oklab, var(--primary) 22%, transparent), transparent)",
        }}
      />
    </div>
  );
}

/**
 * Loading state for the map: a faint graticule with a rotating radar sweep.
 * Deliberately different from the street-view loader.
 */
export function MapLoader() {
  return (
    <div
      className="relative h-full w-full overflow-hidden bg-surface-raised"
      role="status"
      aria-label="Loading map"
    >
      <div
        aria-hidden
        className="absolute inset-0 opacity-60"
        style={{
          backgroundImage:
            "linear-gradient(to right, var(--hud-border) 1px, transparent 1px), linear-gradient(to bottom, var(--hud-border) 1px, transparent 1px)",
          backgroundSize: "28px 28px",
        }}
      />
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative h-16 w-16 rounded-full border border-hud-border">
          <div
            aria-hidden
            className="absolute inset-0 animate-spin rounded-full"
            style={{
              animationDuration: "2.2s",
              background:
                "conic-gradient(from 0deg, color-mix(in oklab, var(--primary) 30%, transparent), transparent 42%)",
              maskImage: "radial-gradient(circle, transparent 38%, black 40%)",
              WebkitMaskImage: "radial-gradient(circle, transparent 38%, black 40%)",
            }}
          />
          <div className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary" />
        </div>
      </div>
    </div>
  );
}
