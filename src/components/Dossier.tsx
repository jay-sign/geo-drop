import { useEffect, useRef, useState } from "react";
import {
  Building2,
  CarFront,
  CloudSun,
  Landmark,
  Leaf,
  Milestone,
  Signpost,
  Utensils,
  X,
  Zap,
} from "lucide-react";
import type { Dossier, DossierClue } from "@/lib/dossier-types";
import { getDossier } from "@/lib/dossier.functions";

const ICONS: Record<DossierClue["kind"], typeof Signpost> = {
  road: Milestone,
  sign: Signpost,
  vehicle: CarFront,
  nature: Leaf,
  architecture: Building2,
  utility: Zap,
  culture: Utensils,
  climate: CloudSun,
};

const KIND_LABEL: Record<DossierClue["kind"], string> = {
  road: "Road",
  sign: "Signage",
  vehicle: "Traffic",
  nature: "Landscape",
  architecture: "Building",
  utility: "Infrastructure",
  culture: "Culture",
  climate: "Climate",
};

const cache = new Map<string, Promise<Dossier>>();

/** Fetches (and memoises) the evidence dossier for a drop. */
export function useDossier(input: {
  lat: number;
  lng: number;
  countryName: string | null;
  countryCode: string | null;
  panoId: string | null;
} | null) {
  const [data, setData] = useState<Dossier | null>(null);
  const [failed, setFailed] = useState(false);
  const key = input ? `${input.panoId ?? ""}:${input.lat.toFixed(5)},${input.lng.toFixed(5)}` : null;
  const lastKey = useRef<string | null>(null);

  useEffect(() => {
    if (!input || !key) return;
    if (lastKey.current !== key) {
      lastKey.current = key;
      setData(null);
      setFailed(false);
    }
    let alive = true;
    let request = cache.get(key);
    if (!request) {
      request = getDossier({ data: input }) as Promise<Dossier>;
      cache.set(key, request);
      void request.catch(() => cache.delete(key!));
      if (cache.size > 60) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
    }
    request.then(
      (d) => alive && setData(d),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { dossier: data, failed };
}

function ClueCard({ clue, index }: { clue: DossierClue; index: number }) {
  const Icon = ICONS[clue.kind] ?? Landmark;
  return (
    <article
      className="gd-rise group relative flex gap-4 rounded-xl border border-border bg-surface-raised/40 p-4 transition-colors hover:border-primary/45 sm:p-5"
      style={{ animationDelay: `${80 + index * 55}ms` }}
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-primary transition-colors group-hover:border-primary/50">
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0">
        <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
          {KIND_LABEL[clue.kind]}
        </p>
        <h3 className="mt-1 font-display text-base font-medium leading-snug text-foreground sm:text-lg">
          {clue.title}
        </h3>
        <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground sm:text-sm">
          {clue.detail}
        </p>
      </div>
    </article>
  );
}

function SkeletonLine({ w }: { w: string }) {
  return <span className="block h-3 rounded-full bg-foreground/10" style={{ width: w }} />;
}

/** Full-screen evidence report: why this place could only be this place. */
export default function DossierOverlay({
  dossier,
  failed,
  place,
  flag,
  coords,
  onClose,
}: {
  dossier: Dossier | null;
  failed: boolean;
  place: string;
  flag: string | null;
  coords: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const loading = !dossier && !failed;

  return (
    <div className="fixed inset-0 z-[1200] overflow-y-auto overscroll-contain bg-surface-deep">
      <div aria-hidden className="graticule pointer-events-none fixed inset-0 opacity-40" />
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            "radial-gradient(75rem 45rem at 8% -12%, var(--surface-raised), transparent 70%)",
          opacity: 0.85,
        }}
      />

      <div className="relative mx-auto w-full max-w-5xl px-4 pb-28 pt-4 sm:px-8 sm:pt-6">
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2.5 text-[10px] uppercase tracking-[0.3em] text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" />
            Field dossier
          </span>
          <button
            onClick={onClose}
            className="inline-flex h-10 items-center gap-2 rounded-md border border-border px-3.5 text-[13px] text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground"
          >
            <X className="h-4 w-4" />
            Close
          </button>
        </div>

        <header className="mt-8 border-b border-border pb-8 sm:mt-12">
          <div className="flex items-center gap-3">
            {flag ? (
              <img
                src={flag}
                alt=""
                className="h-7 w-[2.6rem] rounded-[3px] object-cover ring-1 ring-border"
              />
            ) : null}
            <p className="min-w-0 truncate text-sm text-muted-foreground">
              {dossier?.region || place}
            </p>
            <span className="ml-auto hidden shrink-0 text-[11px] tabular-nums text-muted-foreground sm:block">
              {coords}
            </span>
          </div>

          {loading ? (
            <div className="mt-6 space-y-4">
              <div className="gd-shimmer h-10 w-4/5 rounded-lg bg-foreground/10 sm:h-14" />
              <div className="gd-shimmer h-10 w-2/5 rounded-lg bg-foreground/10 sm:h-14" />
              <div className="mt-6 space-y-2.5">
                <SkeletonLine w="92%" />
                <SkeletonLine w="80%" />
              </div>
              <p className="pt-2 text-[11px] uppercase tracking-[0.22em] text-muted-foreground">
                Reading the evidence…
              </p>
            </div>
          ) : (
            <>
              <h1 className="gd-rise mt-6 text-balance-tight font-display text-[clamp(1.9rem,6vw,3.6rem)] font-semibold leading-[1.04]">
                {dossier?.headline ?? `You were in ${place}`}
              </h1>
              {dossier?.summary ? (
                <p
                  className="gd-rise mt-5 max-w-2xl text-balance-tight text-[15px] leading-relaxed text-muted-foreground sm:text-base"
                  style={{ animationDelay: "60ms" }}
                >
                  {dossier.summary}
                </p>
              ) : null}
            </>
          )}
        </header>

        {dossier?.giveaway ? (
          <section
            className="gd-rise mt-8 rounded-xl border border-primary/35 bg-primary/[0.06] p-5 sm:p-7"
            style={{ animationDelay: "100ms" }}
          >
            <p className="text-[10px] uppercase tracking-[0.24em] text-primary">
              The dead giveaway
            </p>
            <p className="mt-3 font-display text-lg leading-snug text-foreground sm:text-2xl">
              {dossier.giveaway}
            </p>
          </section>
        ) : null}

        {dossier?.facts?.length ? (
          <section className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-4">
            {dossier.facts.map((f) => (
              <div key={f.label} className="bg-card px-4 py-4 sm:px-5">
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                  {f.label}
                </p>
                <p className="mt-1.5 font-display text-base font-medium leading-tight text-foreground sm:text-lg">
                  {f.value}
                </p>
              </div>
            ))}
          </section>
        ) : null}

        {loading ? (
          <div className="mt-10 grid gap-3 sm:grid-cols-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="gd-shimmer h-28 rounded-xl border border-border bg-surface-raised/40"
              />
            ))}
          </div>
        ) : dossier?.clues.length ? (
          <>
            <p className="mt-12 border-b border-border pb-3 text-[10px] uppercase tracking-[0.24em] text-muted-foreground">
              What gave it away
            </p>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {dossier.clues.map((c, i) => (
                <ClueCard key={`${c.title}-${i}`} clue={c} index={i} />
              ))}
            </div>
          </>
        ) : failed ? (
          <p className="mt-10 text-sm text-muted-foreground">
            The evidence report couldn&apos;t be built for this drop. Try the next one.
          </p>
        ) : null}
      </div>

      <div className="pointer-events-none sticky bottom-0 z-10 flex justify-center bg-gradient-to-t from-surface-deep via-surface-deep/90 to-transparent px-4 pb-5 pt-10">
        <button
          onClick={onClose}
          className="pointer-events-auto h-12 rounded-md bg-primary px-8 font-display text-sm font-semibold tracking-[0.03em] text-primary-foreground shadow-hud transition hover:brightness-105"
        >
          Back to result
        </button>
      </div>
    </div>
  );
}
