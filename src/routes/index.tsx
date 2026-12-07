import { createFileRoute } from "@tanstack/react-router";
import { ClientOnly } from "@tanstack/react-router";
import { Suspense, lazy, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, Check, ChevronUp, Flag, Globe2, MapPin, Minimize2, Sparkles, Trophy, X } from "lucide-react";
import { LoadingSurface, MapLoadingSurface } from "@/components/Loader";
import {
  BAND_LABEL,
  formatDistance,
  scoreGuess,
  type GuessScore,
} from "@/lib/geo";
import {
  buildCountryOptions,
  countrySeparationKm,
  flagUrl,
  nearestCountry,
  type Country,
} from "@/lib/countries";
import { countryAtPoint } from "@/lib/borders";
import { nextDrop } from "@/lib/drops";
import { apiUrl } from "@/lib/api-url";
import DossierOverlay, { useDossier } from "@/components/Dossier";
import type { PanoData, PanoLink } from "@/lib/streetview-types";
import homeBg from "@/assets/home-bg.jpg";


const PanoViewer = lazy(() => import("@/components/PanoViewer"));
const WorldMap = lazy(() => import("@/components/WorldMap"));

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Geo Drop — Guess Where in the World You Are" },
      {
        name: "description",
        content:
          "A 360° street-level geography game: explore a random panorama, drop your pin, and score up to 5,000 points per round.",
      },
      { property: "og:title", content: "Geo Drop — Guess Where in the World You Are" },
      {
        property: "og:description",
        content: "A 360° street-level geography game: explore a random panorama, drop your pin, and score up to 5,000 points per round.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Game,
});

type Phase = "home" | "loading" | "playing" | "round-result" | "summary";
type GameMode = "pin" | "country";
type RoundResult = {
  mode: GameMode;
  actual: { lat: number; lng: number };
  panoId?: string;
  /** Where the camera faced, so clues can be described relative to the view. */
  heading?: number;
  guess?: { lat: number; lng: number };
  distanceKm?: number;
  pickedCountry?: Country | null;
  correct?: boolean;
  separationKm?: number;
  score: number;
  country: Country | null;
  detail?: GuessScore;
};
type LatLng = { lat: number; lng: number };

async function fetchPano(params: string): Promise<PanoData | null> {
  const key = params;
  const cached = panoRequests.get(key);
  if (cached) return cached;
  const request = fetch(apiUrl(`/api/public/sv/pano?${params}`)).then(async (res) => {
    if (!res.ok) return null;
    return (await res.json()) as PanoData;
  });
  panoRequests.set(key, request);
  // Never let a transient failure poison a panorama for the rest of the session.
  void request.then((value) => {
    if (!value) panoRequests.delete(key);
  });
  if (panoRequests.size > 300) {
    const oldest = panoRequests.keys().next().value;
    if (oldest !== undefined) panoRequests.delete(oldest);
  }
  return request;
}

const panoRequests = new Map<string, Promise<PanoData | null>>();

function Game() {
  const [phase, setPhase] = useState<Phase>("home");
  const [totalRounds, setTotalRounds] = useState(5);
  const [roundIndex, setRoundIndex] = useState(0);
  const [pano, setPano] = useState<PanoData | null>(null);
  const [origin, setOrigin] = useState<Country | null>(null);
  const [guess, setGuess] = useState<LatLng | null>(null);
  const [results, setResults] = useState<RoundResult[]>([]);
  const [mapExpanded, setMapExpanded] = useState(false);
  // Hover open/close needs hysteresis: a bare pointerenter/leave pair makes the
  // map flicker when the cursor rides its edge, since shrinking moves the edge
  // away from the cursor which re-triggers the opposite event.
  const [mapPinned, setMapPinned] = useState(false);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mapSectionRef = useRef<HTMLElement | null>(null);
  const clearHoverTimer = () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  };
  const hoverOpen = () => {
    clearHoverTimer();
    hoverTimer.current = setTimeout(() => setMapExpanded(true), 90);
  };
  const hoverClose = () => {
    clearHoverTimer();
    hoverTimer.current = setTimeout(() => setMapExpanded(false), 450);
  };
  // After a tap opens the map, keep Leaflet inert for a moment so the tap's
  // trailing click/touchend can't drop a pin on the just-revealed map.
  const [mapLocked, setMapLocked] = useState(false);
  const lockTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openMap = () => {
    setMapExpanded(true);
    setMapPinned(true);
    setMapLocked(true);
    if (lockTimer.current) clearTimeout(lockTimer.current);
    lockTimer.current = setTimeout(() => setMapLocked(false), 450);
  };
  useEffect(() => () => { if (lockTimer.current) clearTimeout(lockTimer.current); }, []);
  useEffect(() => clearHoverTimer, []);

  // Safety net: pointerleave can be missed (the map resizes out from under the
  // cursor, the window loses focus, a Leaflet layer swallows the event), which
  // leaves the map stuck open. Verify against the real cursor position.
  useEffect(() => {
    if (!mapExpanded || mapPinned) return;
    const check = (e: PointerEvent | MouseEvent) => {
      const el = mapSectionRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const inside =
        e.clientX >= r.left - 8 &&
        e.clientX <= r.right + 8 &&
        e.clientY >= r.top - 8 &&
        e.clientY <= r.bottom + 8;
      if (!inside) hoverClose();
    };
    const onBlur = () => setMapExpanded(false);
    window.addEventListener("pointermove", check);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("pointermove", check);
      window.removeEventListener("blur", onBlur);
    };
  }, [mapExpanded, mapPinned]);

  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<GameMode>("pin");
  const [optionCount, setOptionCount] = useState(4);
  const [options, setOptions] = useState<Country[]>([]);
  // The answer tray can eat a lot of the panorama on small screens, so the
  // player can fold it down to a slim bar and pull it back up at any time.
  const [optionsOpen, setOptionsOpen] = useState(true);
  // The "Move forward" pill and transient notices are centred at the bottom of
  // the panorama — exactly where the country option tray lives. Instead of a
  // hardcoded offset (which overlaps when the tray is tall and floats when it's
  // short), measure the tray's real height and feed it to PanoViewer so the pill
  // always rests a fixed gap above the tray, whatever its state or option count.
  const trayRef = useRef<HTMLElement | null>(null);
  const [panoInsetPx, setPanoInsetPx] = useState(0);
  useEffect(() => {
    if (mode !== "country") {
      setPanoInsetPx(0);
      return;
    }
    const el = trayRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      // Distance from the viewport bottom to the tray's top edge.
      const fromBottom = window.innerHeight - rect.top;
      // The pill sits at `1.5rem + inset`. We want that to equal
      // `fromBottom + 12px` (tray top + a small gap), so inset = fromBottom - 12.
      setPanoInsetPx(Math.max(0, fromBottom - 12));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
    // `phase` is needed so the effect re-runs after the tray mounts (the tray
    // only renders once phase === "playing", which lags behind the mode change).
  }, [mode, optionsOpen, options.length, phase]);

  const [dossierOpen, setDossierOpen] = useState(false);
  const optionCountRef = useRef(4);
  const modeRef = useRef<GameMode>("pin");
  const navigationRequestRef = useRef(0);
  const seenRef = useRef<Set<string>>(new Set());
  // The next drop is sampled while the player is reading their result, so the
  // hand-off between drops has no visible wait.
  const pendingRef = useRef<ReturnType<typeof nextDrop> | null>(null);

  const loadNextRound = useCallback(async () => {
    setPhase("loading");
    setDossierOpen(false);
    setGuess(null);
    setOptionsOpen(true);

    setError(null);
    setMapExpanded(false);
    setMapPinned(false);
    clearHoverTimer();
    // Sampling can come up empty on a bad batch; retry before ever showing the
    // player an error, so one Play click always starts a game.
    let drop = await (pendingRef.current ?? nextDrop(seenRef.current));
    pendingRef.current = null;
    for (let attempt = 0; !drop && attempt < 2; attempt++) {
      drop = await nextDrop(seenRef.current);
    }
    if (!drop) {
      setError("Couldn't reach Street View just now. Check your connection and try again.");
      setPhase("home");
      return;
    }
    setOrigin(drop.country);
    setPano(drop.pano);
    if (modeRef.current === "country" && drop.country) {
      setOptions(buildCountryOptions(drop.country, optionCountRef.current));
    }
    setPhase("playing");
  }, []);

  const prefetchNext = () => {
    if (!pendingRef.current) pendingRef.current = nextDrop(seenRef.current);
  };

  // Warm a drop while the player is still choosing settings, so Play is instant.
  useEffect(() => {
    if (phase === "home" && !pendingRef.current) prefetchNext();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const startGame = (rounds: number, nextMode: GameMode, count = 4) => {
    setTotalRounds(rounds);
    setMode(nextMode);
    modeRef.current = nextMode;
    setOptionCount(count);
    optionCountRef.current = count;
    setRoundIndex(0);
    setResults([]);
    seenRef.current = new Set();
    void loadNextRound();
  };

  const submitGuess = async () => {
    if (!guess || !pano) return;
    const actual = { lat: pano.lat, lng: pano.lng };
    // Real borders, not nearest centroid: a pin in Punjab is India, not Pakistan.
    const guessCountry = (await countryAtPoint(guess)) ?? nearestCountry(guess);
    const detail = scoreGuess({
      guess,
      actual,
      guessCountry,
      actualCountry: origin,
    });
    setResults((r) => [
      ...r,
      {
        mode: "pin",
        actual,
        panoId: pano.panoId,
        heading: pano.centerHeading,
        guess,
        distanceKm: detail.distanceKm,
        score: detail.score,
        country: origin,
        pickedCountry: guessCountry,
        detail,
      },
    ]);
    setPhase("round-result");
    prefetchNext();
  };

  const submitCountry = (picked: Country) => {
    if (!pano) return;
    const correct = !!origin && picked.code === origin.code;
    const separationKm = origin ? countrySeparationKm(picked, origin) : 0;
    setResults((r) => [
      ...r,
      {
        mode: "country",
        actual: { lat: pano.lat, lng: pano.lng },
        panoId: pano.panoId,
        heading: pano.centerHeading,
        pickedCountry: picked,
        correct,
        separationKm,
        // Country mode is scored as a simple tally: 1 per correct answer.
        score: correct ? 1 : 0,
        country: origin,
      },
    ]);
    setPhase("round-result");
    prefetchNext();
  };


  const nextRound = () => {
    if (roundIndex + 1 >= totalRounds) {
      setPhase("summary");
      return;
    }
    setRoundIndex((i) => i + 1);
    void loadNextRound();
  };

  const navigate = async (link: PanoLink) => {
    const requestId = ++navigationRequestRef.current;
    const data = await fetchPano(`panoId=${encodeURIComponent(link.panoId)}`);
    if (!data || requestId !== navigationRequestRef.current) return false;
    setPano(data);
    return true;
  };

  useEffect(() => {
    if (!pano) return;
    for (const link of pano.links) {
      void fetchPano(`panoId=${encodeURIComponent(link.panoId)}`);
    }
  }, [pano]);

  const totalScore = results.reduce((s, r) => s + r.score, 0);
  const current = results[results.length - 1];

  // The evidence report is fetched the moment a guess is locked in, so the
  // player never waits on it when they open the dossier.
  const { dossier, failed: dossierFailed } = useDossier(
    phase === "round-result" && current
      ? {
          lat: current.actual.lat,
          lng: current.actual.lng,
          countryName: current.country?.name ?? null,
          countryCode: current.country?.code ?? null,
          heading: current.heading ?? 0,
        }
      : null,
  );

  if (phase === "loading") {
    return (
      <main className="fixed inset-0 overflow-hidden bg-surface-deep">
        <LoadingSurface />
      </main>
    );
  }

  if (phase === "home") {
    return <Home error={error} onStart={startGame} />;
  }

  if (phase === "summary") {
    return (
      <Summary
        results={results}
        totalRounds={totalRounds}
        totalScore={totalScore}
        onHome={() => setPhase("home")}
        onReplay={() => startGame(totalRounds, mode, optionCount)}
      />
    );
  }

  return (
    <main
      className="fixed inset-0 overflow-hidden bg-surface-deep"
      style={
        mode === "country" && panoInsetPx > 0
          ? ({ "--pano-bottom-inset": `${panoInsetPx}px` } as CSSProperties)
          : undefined
      }
    >
      {pano ? (
        <ClientOnly fallback={<LoadingPane />}>
          <Suspense fallback={<LoadingPane />}>
            <PanoViewer pano={pano} onNavigate={navigate} />
          </Suspense>
        </ClientOnly>
      ) : null}

      <div className="pointer-events-none absolute left-0 right-0 top-0 z-[600] flex items-start justify-between gap-2 p-3 sm:p-5">
        <button
          onClick={() => setPhase("home")}
          className="gd-press gd-paper gd-border gd-pop group pointer-events-auto inline-flex h-11 shrink-0 items-center gap-2 rounded-2xl border-2 pl-3 pr-4 font-display text-[14px] font-extrabold"
          aria-label="Exit game"
        >
          <X className="gd-ink h-4 w-4 opacity-70" />
          <span className="gd-ink">Exit</span>
        </button>

        <div className="gd-paper gd-border gd-pop flex shrink-0 items-stretch overflow-hidden rounded-2xl border-2">
          <div className="px-3.5 py-2">
            <div className="gd-ink text-[10px] font-bold opacity-55">Drop</div>
            <div className="gd-ink mt-0.5 font-display text-lg font-extrabold tabular-nums leading-none">
              {String(roundIndex + 1).padStart(2, "0")}
              <span className="text-sm opacity-50">/{String(totalRounds).padStart(2, "0")}</span>
            </div>
          </div>
          <div className="w-0.5 bg-[var(--line)]" />
          <div className="px-3.5 py-2 text-right">
            <div className="gd-ink text-[10px] font-bold opacity-55">
              {mode === "country" ? "Correct" : "Score"}
            </div>
            <div className="gd-sun mt-0.5 font-display text-lg font-extrabold tabular-nums leading-none">
              {mode === "country" ? (
                <>
                  {totalScore}
                  <span className="gd-ink text-sm opacity-50">/{results.length}</span>
                </>
              ) : (
                totalScore.toLocaleString()
              )}
            </div>
          </div>

        </div>
      </div>







      {phase === "playing" && mode === "country" ? (
        <section
          ref={trayRef}
          className="gd-paper gd-border gd-pop-lg absolute bottom-3 left-1/2 z-[500] w-[calc(100vw-1.5rem)] max-w-[44rem] sm:bottom-5 -translate-x-1/2 overflow-hidden rounded-[24px] border-2">
          <button
            type="button"
            onClick={() => setOptionsOpen((v) => !v)}
            aria-expanded={optionsOpen}
            aria-controls="answer-tray"
            className={`gd-ink flex w-full items-center gap-3 px-4 py-3 text-left font-display text-[14px] font-extrabold ${
              optionsOpen ? "border-b-2 border-[var(--line)]" : ""
            }`}
          >

            <span className="min-w-0 flex-1 truncate">Which country is this?</span>
            {/* Folded away, a row of flags keeps the answers glanceable so the
                bar still reads as "your options live here". */}
            {!optionsOpen ? (
              <span className="flex shrink-0 items-center -space-x-1.5">
                {options.slice(0, 5).map((c) => {
                  const flag = flagUrl(c.code);
                  return flag ? (
                    <img
                      key={c.code}
                      src={flag}
                      alt=""
                      className="h-4 w-6 rounded-[4px] border border-[var(--line)] object-cover"
                    />
                  ) : null;
                })}
              </span>
            ) : null}
            <span className="shrink-0 text-[12px] font-bold opacity-55">
              {optionsOpen ? "Hide" : `${options.length} options`}
            </span>
            <ChevronUp
              className={`h-4 w-4 shrink-0 transition-transform duration-300 ${
                optionsOpen ? "rotate-180" : ""
              }`}
            />
          </button>
          <div
            id="answer-tray"
            className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
              optionsOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
            }`}
          >
            <div className="min-h-0 overflow-hidden">
              <div
                className={`grid grid-cols-2 gap-2.5 p-3 ${
                  options.length % 3 === 0 ? "sm:grid-cols-3" : "sm:grid-cols-4"
                }`}
              >
                {options.map((c) => {
                  const flag = flagUrl(c.code);
                  return (
                    <button
                      key={c.code}
                      onClick={() => submitCountry(c)}
                      tabIndex={optionsOpen ? 0 : -1}
                      className="gd-press gd-paper-2 gd-border gd-pop gd-ink flex h-12 items-center gap-2.5 rounded-2xl border-2 px-3 text-left text-sm font-bold hover:border-[var(--sun)]"
                    >
                      {flag ? (
                        <img
                          src={flag}
                          alt={c.name}
                          loading="lazy"
                          className="h-4 w-6 shrink-0 rounded-[4px] border border-[var(--line)] object-cover"
                        />
                      ) : null}
                      <span className="min-w-0 truncate">{c.name}</span>
                    </button>

                  );
                })}
              </div>
            </div>
          </div>
        </section>

      ) : null}

      {phase === "playing" && mode === "pin" ? (
        <section
          ref={mapSectionRef}
          onPointerEnter={(e) => {
            if (e.pointerType !== "mouse") return;
            hoverOpen();
          }}
          onPointerLeave={(e) => {
            if (e.pointerType !== "mouse" || mapPinned) return;
            hoverClose();
          }}
          onPointerDown={(e) => {
            clearHoverTimer();
            // Touch/pen: expanding on pointerdown makes the follow-up click land
            // on the freshly interactive map and drop a pin. Let the overlay
            // button handle the tap instead.
            if (e.pointerType !== "mouse") return;
            setMapExpanded(true);
          }}
          className={`gd-solid gd-border gd-pop-lg absolute bottom-3 right-3 z-[500] flex flex-col overflow-hidden border-2 transition-[width,height,border-radius] duration-300 ease-out sm:bottom-5 sm:right-5 ${
            mapExpanded
              ? "h-[58dvh] w-[calc(100vw-1.5rem)] rounded-[24px] sm:h-[62vh] sm:w-[min(38rem,80vw)]"
              : "h-28 w-28 rounded-full sm:h-32 sm:w-32"
          }`}
        >

          <div className="relative min-h-0 flex-1">
            <div className={`h-full w-full ${mapExpanded && !mapLocked ? "" : "pointer-events-none"}`}>
              <ClientOnly fallback={<MapLoadingSurface />}>
                <Suspense fallback={<MapLoadingSurface />}>
                  <WorldMap mode="guess" guess={guess} onPick={setGuess} />
                </Suspense>
              </ClientOnly>
            </div>
            {!mapExpanded ? (
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  clearHoverTimer();
                  openMap();
                }}

                className="gd-ink absolute inset-0 z-[1000] flex items-end justify-center pb-3 text-[10px] font-extrabold [text-shadow:0_1px_2px_rgba(0,0,0,.7)]"
                aria-label="Open map"
              >
                Open map
              </button>
            ) : (
              <button
                onClick={() => {
                  clearHoverTimer();
                  setMapPinned(false);
                  setMapExpanded(false);
                }}
                className="gd-press gd-paper gd-border gd-ink gd-pop absolute right-2 top-2 z-[1000] rounded-xl border-2 p-2"
                aria-label="Shrink map"
              >
                <Minimize2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div
            className={`shrink-0 overflow-hidden border-[var(--line)] transition-all duration-200 ${
              mapExpanded ? "max-h-24 border-t-2 p-2.5 opacity-100" : "max-h-0 p-0 opacity-0"
            }`}
          >
            <button
              onClick={() => void submitGuess()}
              disabled={!guess}
              className={`gd-press h-12 w-full rounded-2xl border-2 font-display text-base font-extrabold ${
                guess
                  ? "gd-on gd-glow"
                  : "gd-border gd-ink gd-paper-2 cursor-not-allowed opacity-55"
              }`}
            >
              {guess ? "Lock in guess" : "Place a pin on the map"}
            </button>

          </div>
        </section>
      ) : null}





      {phase === "round-result" && current ? (
        <RoundResultOverlay
          result={current}
          isLast={roundIndex + 1 >= totalRounds}
          onNext={nextRound}
          correctCount={totalScore}
          answered={results.length}
          totalRounds={totalRounds}
          onExplain={() => setDossierOpen(true)}
          dossierReady={!!dossier || dossierFailed}
        />
      ) : null}

      {phase === "round-result" && current && dossierOpen ? (
        <DossierOverlay
          dossier={dossier}
          failed={dossierFailed}
          place={current.country?.name ?? "this place"}
          flag={flagUrl(current.country?.code)}
          coords={`${Math.abs(current.actual.lat).toFixed(3)}\u00b0 ${current.actual.lat >= 0 ? "N" : "S"}, ${Math.abs(current.actual.lng).toFixed(3)}\u00b0 ${current.actual.lng >= 0 ? "E" : "W"}`}
          onClose={() => setDossierOpen(false)}
        />
      ) : null}

    </main>
  );
}

function LoadingPane() {
  return <LoadingSurface />;
}

const MODES: {
  id: GameMode;
  label: string;
  hint: string;
  blurb: string;
  Icon: typeof MapPin;
}[] = [
  {
    id: "pin",
    label: "Map pin",
    hint: "Precision",
    blurb: "Pin the spot. The closer you land, the more you score.",
    Icon: MapPin,
  },
  {
    id: "country",
    label: "Multiple choice",
    hint: "Flags",
    blurb: "Name the country from a shortlist of flags.",
    Icon: Flag,
  },
];

const LEVELS: { id: string; drops: number; label: string; tag: string; blurb: string }[] = [
  { id: "wander", drops: 10, label: "Wander", tag: "Short", blurb: "A quick trip around the globe." },
  { id: "voyage", drops: 25, label: "Voyage", tag: "Medium", blurb: "The long way round." },
  { id: "odyssey", drops: 50, label: "Odyssey", tag: "Marathon", blurb: "Fifty streets. No shortcuts." },
];


function Chunky({
  on,
  onClick,
  children,
  className = "",
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={`gd-press rounded-2xl border-2 px-3 py-2.5 text-left ${
        on
          ? "gd-on gd-glow"
          : "gd-border gd-ink gd-paper-2 gd-pop hover:border-[var(--sun)]"
      } ${className}`}
    >
      {children}
    </button>
  );
}

function Home({
  error,
  onStart,
}: {
  error: string | null;
  onStart: (rounds: number, mode: GameMode, optionCount: number) => void;
}) {
  const [level, setLevel] = useState(LEVELS[0]!.id);
  const [mode, setMode] = useState<GameMode>("pin");
  const [optionCount, setOptionCount] = useState(4);
  const active = LEVELS.find((l) => l.id === level)!;
  const drops = active.drops;

  return (
    <main
      className="gd-home fixed inset-0 flex flex-col overflow-y-auto overscroll-contain"
      style={{ backgroundImage: `url(${homeBg})` }}
    >
      <div className="gd-veil pointer-events-none absolute inset-0" />

      <div className="relative z-10 flex min-h-full flex-1 items-center px-5 py-8 sm:px-12 sm:py-12">
        <div className="w-full max-w-[34rem]">
          <h1 className="gd-ink font-display text-[clamp(2.2rem,6.6vw,3.5rem)] font-extrabold leading-[0.96] tracking-tight">
            Guess where
            <br />
            in the world
            <br />
            <span className="text-[var(--sun)]">you are.</span>
          </h1>

          <div className="gd-paper gd-border gd-pop-lg mt-8 rounded-[26px] border-2 p-5 sm:p-6">
            {/* Section label */}
            <p className="gd-ink mb-3 text-[11px] font-extrabold uppercase tracking-[0.14em] opacity-50">
              How to play
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              {MODES.map((m) => {
                const on = mode === m.id;
                const Icon = m.Icon;
                return (
                  <Chunky key={m.id} on={on} onClick={() => setMode(m.id)}>
                    <span className="flex items-center gap-2">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="font-display text-[15px] font-extrabold">{m.label}</span>
                    </span>
                    <span className="mt-1 block text-[12px] font-medium leading-snug opacity-70">
                      {m.blurb}
                    </span>
                  </Chunky>
                );
              })}
            </div>

            {mode === "country" ? (
              <div className="mt-4 flex flex-wrap items-center gap-2.5">
                <span className="gd-ink text-[12px] font-extrabold opacity-60">Flags per drop</span>
                {[4, 6, 8].map((n) => (
                  <Chunky
                    key={n}
                    on={optionCount === n}
                    onClick={() => setOptionCount(n)}
                    className="!px-3.5 !py-1.5 font-display text-[15px] font-extrabold tabular-nums"
                  >
                    {n}
                  </Chunky>
                ))}
              </div>
            ) : null}

            {/* Section label */}
            <p className="gd-ink mt-5 mb-3 text-[11px] font-extrabold uppercase tracking-[0.14em] opacity-50">
              Trip length
            </p>

            <div className="grid grid-cols-3 gap-3">
              {LEVELS.map((l) => (
                <Chunky
                  key={l.id}
                  on={level === l.id}
                  onClick={() => setLevel(l.id)}
                  className="text-center"
                >
                  <span className="block font-display text-xl font-extrabold leading-none tabular-nums">
                    {l.drops}
                  </span>
                  <span className="mt-1.5 block text-[12px] font-bold opacity-80">{l.label}</span>
                </Chunky>
              ))}
            </div>

            <button
              onClick={() => onStart(drops, mode, optionCount)}
              className="gd-press gd-on gd-glow group mt-6 flex h-14 w-full items-center justify-center gap-3 rounded-2xl border-2 font-display text-lg font-extrabold sm:text-xl"
            >
              Drop me somewhere
              <ArrowRight className="h-5 w-5 transition-transform duration-300 group-hover:translate-x-1" />
            </button>

            {error ? (
              <p className="mt-3 text-center text-xs font-semibold text-destructive">{error}</p>
            ) : null}
          </div>
        </div>
      </div>
    </main>
  );
}







function ScoreBar({ score }: { score: number }) {
  return (
    <div className="h-px w-full bg-border">
      <div
        className="h-px bg-primary transition-all duration-700 ease-out"
        style={{ width: `${(score / 5000) * 100}%` }}
      />
    </div>
  );
}

function useCountUp(target: number, ms = 700) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      setValue(Math.round(target * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}

function RoundResultOverlay({
  result,
  isLast,
  onNext,
  correctCount,
  answered,
  totalRounds,
  onExplain,
  dossierReady,
}: {
  result: RoundResult;
  isLast: boolean;
  onNext: () => void;
  correctCount: number;
  answered: number;
  totalRounds: number;
  onExplain: () => void;
  dossierReady: boolean;
}) {
  const isCountry = result.mode === "country";
  const animatedScore = useCountUp(result.score);
  const pickedFlag = flagUrl(result.pickedCountry?.code);
  const actualFlag = flagUrl(result.country?.code);
  const answerName = result.country?.name ?? "Unknown";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNext]);

  const detail = result.detail;
  const explain = detail
    ? detail.components.floor > detail.components.distance
      ? detail.components.floorReason === "country"
        ? `Distance earned ${detail.components.distance.toLocaleString()} — lifted to the right-country floor`
        : `Distance earned ${detail.components.distance.toLocaleString()} — lifted to the right-continent floor`
      : result.pickedCountry && result.country && result.pickedCountry.code === result.country.code
        ? `Right country, ${formatDistance(result.distanceKm ?? 0)} off`
        : `Distance only — you pinned ${result.pickedCountry?.name ?? "elsewhere"}`
    : null;

  const nextLabel = isLast ? "Final results" : "Next drop";

  if (isCountry) {
    const correct = !!result.correct;
    return (
      <div className="absolute inset-0 z-[900] flex items-center justify-center overflow-y-auto overscroll-contain bg-black/70 p-3 backdrop-blur-md sm:p-4">
        <div className="gd-pop-in gd-solid gd-border gd-pop-lg my-auto w-full max-w-md overflow-hidden rounded-[28px] border-2">
          {/* Big, unmissable verdict */}
          <div
            className={`flex items-center gap-3 border-b-2 border-[#241704] px-5 py-4 ${
              correct ? "gd-on-leaf" : "gd-on-berry"
            }`}
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border-2 border-current/30 bg-black/15">
              {correct ? <Check className="h-6 w-6" /> : <X className="h-6 w-6" />}
            </span>
            <div className="min-w-0">
              <p className="font-display text-2xl font-extrabold leading-none">
                {correct ? "Spot on!" : "Not quite"}
              </p>
              <p className="mt-1 text-[13px] font-semibold opacity-80">
                {correct ? "You nailed the country." : "Better luck on the next drop."}
              </p>
            </div>
            <span className="ml-auto shrink-0 rounded-full border-2 border-current/25 bg-black/15 px-3 py-1 font-display text-base font-extrabold tabular-nums">
              {correctCount}/{answered}
            </span>
          </div>

          {/* Answer hero */}
          <div className="px-6 pb-5 pt-6 text-center">
            {actualFlag ? (
              <img
                src={actualFlag}
                alt={answerName}
                className="gd-pop mx-auto h-[4.5rem] w-[6.75rem] rounded-xl border-2 border-[var(--line)] object-cover"
              />
            ) : (
              <Globe2 className="mx-auto h-16 w-16 text-muted-foreground" />
            )}

            <p className="gd-ink mt-4 font-display text-2xl font-extrabold leading-tight">
              {answerName}
            </p>
            {!correct && result.pickedCountry ? (
              <p className="gd-ink mt-2 inline-flex items-center gap-2 text-[12px] font-semibold opacity-70">
                You picked
                {pickedFlag ? (
                  <img
                    src={pickedFlag}
                    alt=""
                    className="h-3.5 w-[1.3rem] rounded-[3px] border border-[var(--line)] object-cover"
                  />
                ) : null}
                <span>{result.pickedCountry.name}</span>
                {result.separationKm ? (
                  <span>· {formatDistance(result.separationKm)} away</span>
                ) : null}
              </p>
            ) : null}
          </div>

          {/* Context map */}
          <div className="gd-border mx-4 h-36 overflow-hidden rounded-2xl border-2 sm:h-40">
            <ClientOnly fallback={<MapLoadingSurface />}>
              <Suspense fallback={<MapLoadingSurface />}>
                <WorldMap
                  mode="result"
                  guess={null}
                  actual={result.actual}
                  actualLabel={answerName}
                  actualFlag={actualFlag}
                />

              </Suspense>
            </ClientOnly>
          </div>

          {/* Tally dots */}
          <div className="flex items-center justify-center gap-1.5 px-5 pt-4">
            {Array.from({ length: Math.min(totalRounds, 14) }).map((_, i) => (
              <span
                key={i}
                className={`h-2 w-2 rounded-full ${
                  i < answered
                    ? i === answered - 1
                      ? correct
                        ? "bg-[var(--leaf)]"
                        : "bg-[var(--berry)]"
                      : "bg-[var(--ink)]/45"
                    : "bg-[var(--ink)]/12"
                }`}
              />
            ))}
          </div>

          <div className="px-5 pt-4 sm:px-6">
            <button
              onClick={onExplain}
              className="gd-press gd-paper-2 gd-border gd-pop group flex w-full items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left"
            >
              <Sparkles className="h-4 w-4 shrink-0 gd-sun" />
              <span className="min-w-0">
                <span className="gd-ink block font-display text-sm font-extrabold">
                  What gave it away?
                </span>
                <span className="gd-ink block text-[11px] font-semibold opacity-60">
                  {dossierReady ? "Clues from your panorama" : "Reading the panorama…"}
                </span>
              </span>
              <ArrowRight className="gd-sun ml-auto h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5" />
            </button>
          </div>
          <div className="px-5 pb-5 pt-3 sm:px-6">
            <button
              onClick={onNext}
              className="gd-press gd-on gd-glow group flex h-13 w-full items-center justify-center gap-2 rounded-2xl border-2 py-3.5 font-display text-base font-extrabold"
            >
              {nextLabel}
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }


  const coords = `${Math.abs(result.actual.lat).toFixed(3)}° ${result.actual.lat >= 0 ? "N" : "S"}, ${Math.abs(result.actual.lng).toFixed(3)}° ${result.actual.lng >= 0 ? "E" : "W"}`;

  return (
    <div className="absolute inset-0 z-[900] flex items-center justify-center overflow-y-auto overscroll-contain bg-black/70 p-3 backdrop-blur-md sm:p-4">
      <div className="gd-pop-in gd-solid gd-border gd-pop-lg my-auto w-full max-w-2xl overflow-hidden rounded-[28px] border-2">
        {/* Verdict banner */}
        <div className="gd-on flex items-center gap-3 border-b-2 border-[#241704] px-5 py-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border-2 border-current/25 bg-black/10 font-display text-lg font-extrabold">
            <MapPin className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <p className="font-display text-2xl font-extrabold leading-none">
              {detail ? BAND_LABEL[detail.band] : "Result"}
            </p>
            <p className="mt-1 text-[13px] font-bold opacity-80">
              {formatDistance(result.distanceKm ?? 0)} away
            </p>
          </div>
          <span className="ml-auto shrink-0 rounded-full border-2 border-current/25 bg-black/10 px-3.5 py-1.5 font-display text-lg font-extrabold tabular-nums">
            +{animatedScore.toLocaleString()}
          </span>
        </div>

        {/* Where you actually were */}
        <div className="flex items-center gap-3 px-5 py-4 sm:px-6">
          {actualFlag ? (
            <img
              src={actualFlag}
              alt={answerName}
              className="h-9 w-[3.25rem] shrink-0 rounded-lg border-2 border-[var(--line)] object-cover"
            />
          ) : (
            <Globe2 className="h-7 w-7 shrink-0 text-muted-foreground" />
          )}
          <div className="min-w-0">
            <p className="gd-ink text-[11px] font-bold opacity-55">You were in</p>
            <p className="gd-ink truncate font-display text-xl font-extrabold leading-tight sm:text-2xl">
              {answerName}
            </p>
          </div>
          <span className="gd-ink ml-auto hidden shrink-0 text-[11px] font-semibold tabular-nums opacity-50 sm:block">
            {coords}
          </span>
        </div>

        <div className="gd-border relative mx-4 h-56 overflow-hidden rounded-2xl border-2 sm:h-80">
          <ClientOnly fallback={<MapLoadingSurface />}>
            <Suspense fallback={<MapLoadingSurface />}>
              <WorldMap
                mode="result"
                guess={result.guess ?? null}
                actual={result.actual}
                actualLabel={answerName}
                actualFlag={actualFlag}
                guessLabel={result.pickedCountry?.name ?? "Your guess"}
                guessFlag={pickedFlag}
                distanceLabel={formatDistance(result.distanceKm ?? 0)}
              />
            </Suspense>
          </ClientOnly>
          <div className="gd-solid gd-border pointer-events-none absolute bottom-2.5 left-2.5 flex items-center gap-3 rounded-xl border-2 px-3 py-1.5">
            <span className="gd-ink flex items-center gap-1.5 text-[11px] font-bold opacity-80">
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--sun)]" /> Your guess
            </span>
            <span className="gd-ink flex items-center gap-1.5 text-[11px] font-bold opacity-80">
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--leaf)]" /> You were here
            </span>
          </div>
        </div>

        {/* Readouts */}
        <div className="grid grid-cols-2 gap-3 px-4 pt-4 sm:px-5">
          <div className="gd-paper-2 gd-border rounded-2xl border-2 px-4 py-3">
            <p className="gd-ink text-[11px] font-bold opacity-55">Distance off</p>
            <p className="gd-ink mt-1 font-display text-2xl font-extrabold tabular-nums leading-none">
              {formatDistance(result.distanceKm ?? 0)}
            </p>
          </div>
          <div className="gd-paper-2 gd-border rounded-2xl border-2 px-4 py-3">
            <p className="gd-ink text-[11px] font-bold opacity-55">Score this drop</p>
            <p className="gd-sun mt-1 font-display text-2xl font-extrabold tabular-nums leading-none">
              {animatedScore.toLocaleString()}
              <span className="gd-ink ml-1 text-xs font-bold opacity-50">/ 5,000</span>
            </p>
          </div>
        </div>
        {explain ? (
          <p className="gd-ink truncate px-5 pt-2.5 text-[11px] font-semibold opacity-55 sm:px-6">
            {explain}
          </p>
        ) : null}

        <div className="flex flex-col gap-3 p-4 pt-4 sm:flex-row sm:px-5">
          <button
            onClick={onExplain}
            className="gd-press gd-paper-2 gd-border gd-pop group flex flex-1 items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left"
          >
            <Sparkles className="gd-sun h-4 w-4 shrink-0" />
            <span className="min-w-0">
              <span className="gd-ink block font-display text-sm font-extrabold">
                What gave it away?
              </span>
              <span className="gd-ink block text-[11px] font-semibold opacity-60">
                {dossierReady ? "Clues from your panorama" : "Reading the panorama…"}
              </span>
            </span>
          </button>
          <button
            onClick={onNext}
            className="gd-press gd-on gd-glow group flex items-center justify-center gap-2 rounded-2xl border-2 px-6 py-3.5 font-display text-base font-extrabold sm:px-8"
          >
            {nextLabel}
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </button>
        </div>
      </div>
    </div>
  );

}




function Summary({
  results,
  totalRounds,
  totalScore,
  onHome,
  onReplay,
}: {
  results: RoundResult[];
  totalRounds: number;
  totalScore: number;
  onHome: () => void;
  onReplay: () => void;
}) {
  const isCountry = results[0]?.mode === "country";
  return (
    <main
      className="gd-home fixed inset-0 flex items-center justify-center overflow-y-auto overflow-x-hidden overscroll-contain px-4 py-8 sm:px-6 sm:py-12"
      style={{ backgroundImage: `url(${homeBg})` }}
    >
      <div className="gd-veil pointer-events-none absolute inset-0" />
      <div className="gd-pop-in gd-paper gd-border gd-pop-lg relative my-auto w-full max-w-xl rounded-[28px] border-2 p-5 sm:p-6">
        <div className="flex items-center justify-between">
          <span className="gd-ink flex items-center gap-2 font-display text-sm font-extrabold">
            <Trophy className="gd-sun gd-wiggle h-4 w-4" />
            Trip complete
          </span>
          <span className="gd-ink text-[12px] font-bold opacity-55">{totalRounds} drops</span>
        </div>

        <div className="gd-on gd-pop mt-4 flex items-end justify-between rounded-2xl border-2 px-5 py-4">
          <p className="font-display text-5xl font-extrabold tabular-nums leading-none">
            {isCountry ? totalScore : totalScore.toLocaleString()}
          </p>
          <p className="text-[12px] font-bold tabular-nums opacity-70">
            {isCountry
              ? `of ${totalRounds} correct`
              : `of ${(totalRounds * 5000).toLocaleString()}`}
          </p>
        </div>

        <ul className="mt-4 max-h-[38vh] space-y-2 overflow-y-auto overscroll-contain pr-1">
          {results.map((r, i) => (
            <li
              key={i}
              className="gd-paper-2 gd-border flex items-center gap-3 rounded-2xl border-2 px-3.5 py-2.5"
            >
              <span className="gd-ink font-display text-sm font-extrabold tabular-nums opacity-45">
                {String(i + 1).padStart(2, "0")}
              </span>
              {flagUrl(r.country?.code) ? (
                <img
                  src={flagUrl(r.country?.code)!}
                  alt=""
                  className="h-4 w-6 shrink-0 rounded-[4px] border border-[var(--line)] object-cover"
                />
              ) : null}
              <span className="gd-ink min-w-0 flex-1 truncate text-sm font-bold">
                {r.country?.name ?? "Unknown"}
              </span>
              {r.mode === "country" ? (
                <span
                  className={`flex shrink-0 items-center gap-1.5 text-[12px] font-extrabold ${
                    r.correct ? "text-[var(--leaf)]" : "text-[var(--berry)]"
                  }`}
                >
                  {r.correct ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
                  {r.correct ? "Correct" : (r.pickedCountry?.name ?? "—")}
                </span>
              ) : (
                <span className="gd-ink shrink-0 text-[12px] font-bold tabular-nums opacity-60">
                  {formatDistance(r.distanceKm ?? 0)} ·{" "}
                  <span className="gd-sun">{r.score.toLocaleString()}</span>
                </span>
              )}
            </li>
          ))}
        </ul>

        <div className="mt-5 flex gap-2.5">
          <button
            onClick={onReplay}
            className="gd-press gd-on gd-glow flex-1 rounded-2xl border-2 py-3.5 font-display text-base font-extrabold"
          >
            Play again
          </button>
          <button
            onClick={onHome}
            className="gd-press gd-paper-2 gd-border gd-ink gd-pop rounded-2xl border-2 px-6 py-3.5 font-display text-base font-extrabold"
          >
            Home
          </button>
        </div>
      </div>
    </main>
  );
}

