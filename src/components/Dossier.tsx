import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  Building2,
  ChevronDown,
  Church,
  Compass,
  Languages,
  Leaf,
  MapPin,
  ShoppingBag,
  TramFront,
  X,
} from "lucide-react";
import type { ClueKind, Dossier, DossierClue } from "@/lib/dossier-types";
import { apiUrl } from "@/lib/api-url";
import { BAND_LABEL, clockDirection, formatDistance } from "@/lib/clues/geometry";

const ClueMap = lazy(() => import("@/components/ClueMap"));

const ICONS: Record<ClueKind, typeof MapPin> = {
  brand: ShoppingBag,
  language: Languages,
  place: MapPin,
  transport: TramFront,
  worship: Church,
  civic: Building2,
  nature: Leaf,
  meta: Compass,
};

const cache = new Map<string, Promise<Dossier>>();

type DossierInput = {
  lat: number;
  lng: number;
  heading: number;
  countryName: string | null;
  countryCode: string | null;
};

/** Fetches (and memoises) the clue dossier for a drop. */
export function useDossier(input: DossierInput | null) {
  const [data, setData] = useState<Dossier | null>(null);
  const [failed, setFailed] = useState(false);
  const key = input ? `${input.lat.toFixed(5)},${input.lng.toFixed(5)}` : null;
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
      request = fetch(apiUrl("/api/public/dossier"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      }).then(async (res) => {
        if (!res.ok) throw new Error(`dossier ${res.status}`);
        return (await res.json()) as Dossier;
      });
      cache.set(key, request);
      void request.catch(() => cache.delete(key));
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

function StrengthBar({ power }: { power: number }) {
  const filled = Math.max(1, Math.round(power * 4));
  return (
    <span className="flex shrink-0 items-center gap-[3px]" aria-label={`Strength ${filled} of 4`}>
      {[0, 1, 2, 3].map((i) => (
        <span
          key={i}
          className="h-3 w-[3px] rounded-full"
          style={{
            background: i < filled ? "var(--sun)" : "var(--ink)",
            opacity: i < filled ? 1 : 0.18,
          }}
        />
      ))}
    </span>
  );
}

function ClueRow({
  clue,
  index,
  active,
  onSelect,
  onLook,
}: {
  clue: DossierClue;
  index: number;
  active: boolean;
  onSelect: () => void;
  onLook: (() => void) | undefined;
}) {
  const Icon = ICONS[clue.kind] ?? MapPin;
  return (
    <li
      onMouseEnter={onSelect}
      onFocus={onSelect}
      className={`gd-rise gd-border mt-2 flex items-start gap-3 rounded-2xl border-2 p-3 transition-colors ${
        active ? "gd-paper" : "gd-paper-2"
      }`}
      style={{ animationDelay: `${50 + index * 40}ms` }}
    >
      <span className="gd-sun gd-border mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border-2 text-[11px] font-extrabold">
        {index + 1}
      </span>
      <div className="min-w-0 flex-1">
        <p className="gd-ink flex items-center gap-1.5 text-[13px] font-extrabold leading-snug sm:text-sm">
          <Icon className="h-3.5 w-3.5 shrink-0 opacity-60" />
          <span className="truncate">{clue.title}</span>
        </p>
        <p className="gd-ink mt-0.5 text-[12.5px] font-medium leading-snug opacity-65">
          {clue.detail}
        </p>
        <p className="gd-ink mt-1 flex flex-wrap items-center gap-x-2 text-[11px] font-bold tabular-nums opacity-45">
          <span>
            {formatDistance(clue.distanceM)} · {clockDirection(clue.relative)}
          </span>
          {clue.narrows && clue.narrows < 90 ? (
            <span>
              narrows to {clue.narrows} {clue.narrows === 1 ? "country" : "countries"}
            </span>
          ) : null}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <StrengthBar power={clue.power} />
        {onLook ? (
          <button
            onClick={onLook}
            className="gd-press gd-paper-2 gd-border gd-ink rounded-lg border-2 px-2 py-0.5 text-[10.5px] font-extrabold"
          >
            Look
          </button>
        ) : null}
      </div>
    </li>
  );
}

/** The answer card: what was findable from where you stood, and where to look. */
export default function DossierOverlay({
  dossier,
  failed,
  place,
  flag,
  coords,
  onClose,
  onLook,
}: {
  dossier: Dossier | null;
  failed: boolean;
  place: string;
  flag: string | null;
  coords: string;
  onClose: () => void;
  onLook?: ((heading: number) => void) | undefined;
}) {
  const [active, setActive] = useState<number | null>(0);
  const [showFacts, setShowFacts] = useState(false);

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
  const clues = dossier?.clues ?? [];

  const groups = useMemo(() => {
    const order: DossierClue["band"][] = ["read", "frame", "steps", "area"];
    return order
      .map((band) => ({
        band,
        items: clues
          .map((c, i) => ({ c, i }))
          .filter((x) => x.c.band === band),
      }))
      .filter((g) => g.items.length > 0);
  }, [clues]);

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
          {loading ? (
            <div className="space-y-3">
              <div className="gd-shimmer h-40 rounded-2xl bg-[var(--ink)]/10" />
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="gd-shimmer h-14 rounded-2xl bg-[var(--ink)]/[0.07]" />
              ))}
            </div>
          ) : (
            <>
              {dossier ? (
                <Suspense
                  fallback={<div className="gd-shimmer h-40 rounded-2xl bg-[var(--ink)]/10 sm:h-48" />}
                >
                  <ClueMap
                    lat={dossier.lat}
                    lng={dossier.lng}
                    heading={dossier.heading}
                    clues={clues}
                    activeIndex={active}
                    onSelect={setActive}
                  />
                </Suspense>
              ) : null}

              {clues.length === 0 ? (
                <p className="gd-ink mt-4 text-sm font-semibold opacity-65">
                  Nothing mapped near this drop — it was a genuinely hard one. The
                  country notes below are all there is to go on.
                </p>
              ) : (
                groups.map((g) => (
                  <div key={g.band} className="mt-4">
                    <p className="gd-sun text-[11px] font-extrabold uppercase tracking-wide">
                      {BAND_LABEL[g.band]}
                    </p>
                    <ul>
                      {g.items.map(({ c, i }) => (
                        <ClueRow
                          key={`${c.title}-${i}`}
                          clue={c}
                          index={i}
                          active={active === i}
                          onSelect={() => setActive(i)}
                          onLook={onLook ? () => onLook(c.bearing) : undefined}
                        />
                      ))}
                    </ul>
                  </div>
                ))
              )}

              {dossier?.facts.length ? (
                <div className="mt-4">
                  <button
                    onClick={() => setShowFacts((v) => !v)}
                    className="gd-ink flex w-full items-center gap-2 text-[11px] font-extrabold uppercase tracking-wide opacity-60"
                  >
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${showFacts ? "rotate-180" : ""}`}
                    />
                    Worth knowing about {dossier.countryName ?? "this country"}
                  </button>
                  {showFacts ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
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
                </div>
              ) : null}

              <p className="gd-ink mt-4 text-[10.5px] font-semibold tabular-nums opacity-40">
                {coords} · clues from OpenStreetMap contributors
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
