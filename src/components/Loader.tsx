type Props = { size?: number; className?: string };

/** Minimal, text-free ring spinner used for every loading state in the app. */
export default function Loader({ size = 20, className = "" }: Props) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={`inline-block shrink-0 animate-spin rounded-full border-[1.5px] border-hud-foreground/15 border-t-primary ${className}`}
      style={{ width: size, height: size }}
    />
  );
}
