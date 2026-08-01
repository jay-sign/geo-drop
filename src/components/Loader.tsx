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
