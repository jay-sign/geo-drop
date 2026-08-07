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

function ClueRow({ clue, index }: { clue: DossierClue; index: number }) {
  const Icon = ICONS[clue.kind] ?? Landmark;
  return (
    <li
      className="gd-rise flex items-start gap-3 border-b border-border/70 py-3 last:border-b-0"
      style={{ animationDelay: `${60 + index * 45}ms` }}
    >
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-card text-primary">
        <Icon className="h-[15px] w-[15px]" />
      </span>
      <div className="min-w-0">
        <p className="text-[13px] font-medium leading-snug text-foreground sm:text-sm">
          {clue.title}
          <span className="ml-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            {KIND_LABEL[clue.kind]}
          </span>
        </p>
        <p className="mt-0.5 text-[12.5px] leading-snug text-muted-foreground">{clue.detail}</p>
      </div>
    </li>
  );
}

/** Compact meta card: the few things in this photo that give the place away. */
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
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-6"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="gd-pop-in gd-solid gd-border gd-pop-lg flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-[28px] border-2"
      >
        <div className="flex items-center gap-2.5 border-b-2 border-[var(--line)] px-5 py-3.5">
          {flag ? (
            <img
              src={flag}
              alt=""
              className="h-4 w-6 rounded-[4px] border border-[var(--line)] object-cover"
            />
          ) : null}
          <p className="gd-ink min-w-0 truncate text-[13px] font-bold opacity-70">
            {dossier?.region || place}
          </p>
          <button
            onClick={onClose}
            aria-label="Close"
            className="gd-press gd-paper-2 gd-border gd-ink ml-auto flex h-8 w-8 items-center justify-center rounded-xl border-2"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          <p className="gd-sun text-[11px] font-extrabold">
            {dossier?.fromImagery ? "Read off your panorama" : "Metas"}
          </p>

          {loading ? (
            <div className="mt-3 space-y-3">
              <div className="gd-shimmer h-6 w-3/4 rounded-xl bg-[var(--ink)]/10" />
              <div className="gd-shimmer h-12 rounded-2xl bg-[var(--ink)]/10" />
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="gd-shimmer h-9 rounded-xl bg-[var(--ink)]/[0.07]" />
              ))}
            </div>
          ) : failed && !dossier?.clues.length && !dossier?.giveaway ? (
            <p className="gd-ink mt-3 text-sm font-semibold opacity-65">
              No clues could be read for this drop.
            </p>
          ) : (
            <>
              <h2 className="gd-ink mt-2 font-display text-xl font-extrabold leading-tight sm:text-2xl">
                {dossier?.headline ?? place}
              </h2>

              {dossier?.giveaway ? (
                <p className="gd-ink gd-paper-2 mt-3 rounded-2xl border-2 border-[var(--sun)]/45 px-4 py-3 text-[13.5px] font-semibold leading-snug">
                  {dossier.giveaway}
                </p>
              ) : null}

              {dossier?.clues.length ? (
                <ul className="mt-3">
                  {dossier.clues.map((c, i) => (
                    <ClueRow key={`${c.title}-${i}`} clue={c} index={i} />
                  ))}
                </ul>
              ) : null}

              {dossier?.facts?.length ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {dossier.facts.map((f) => (
                    <span
                      key={f.label}
                      className="gd-ink gd-paper-2 gd-border rounded-full border-2 px-3 py-1 text-[11.5px] font-bold opacity-80"
                    >
                      {f.label}: <span className="gd-sun">{f.value}</span>
                    </span>
                  ))}
                </div>
              ) : null}

              <p className="gd-ink mt-3 text-[11px] font-semibold tabular-nums opacity-45">
                {coords}
              </p>
            </>
          )}
        </div>

        <div className="border-t-2 border-[var(--line)] p-3">
          <button
            onClick={onClose}
            className="gd-press gd-on gd-glow h-12 w-full rounded-2xl border-2 font-display text-base font-extrabold"
          >
            Back to result
          </button>
        </div>
      </div>
    </div>
  );
}

