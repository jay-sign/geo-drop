import { createFileRoute } from "@tanstack/react-router";
import { ClientOnly } from "@tanstack/react-router";
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  ArrowRight,
  Check,
  ChevronUp,
  Flag,
  Globe2,
  MapPin,
  Minimize2,
  Sparkles,
  Trophy,
  X,
} from "lucide-react";
import { LoadingSurface, MapLoadingSurface } from "@/components/Loader";
import { BAND_LABEL, formatDistance, haversineKm, scoreGuess, type GuessScore } from "@/lib/geo";
import {
  buildCountryOptions,
  countrySeparationKm,
  flagUrl,
  nearestCountry,
  type Country,
} from "@/lib/countries";
import { countryAtPoint, type ScopeGeometry } from "@/lib/borders";
import { nextDrop, type DropScope } from "@/lib/drops";
import {
  WORLD_SCOPE,
  questionKind,
  scopeCountries,
  scopeGeometry,
  scopeKey,
  scopeLabel,
  scopeShortLabel,
  type Scope,
} from "@/lib/scope";
import { buildCityQuestion, type Place } from "@/lib/places";
import ScopePicker from "@/components/ScopePicker";
import DossierOverlay, { useDossier } from "@/components/Dossier";
import type { PanoData, PanoLink } from "@/lib/streetview-types";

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
        content:
          "A 360° street-level geography game: explore a random panorama, drop your pin, and score up to 5,000 points per round.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Game,
});

type Phase = "home" | "loading" | "playing" | "round-result" | "summary";
type GameMode = "pin" | "country";
type QuestionKind = "country" | "city";
type RoundResult = {
  mode: GameMode;
  /** Multiple choice asks for the country, or the nearest city on tight boards. */
  question?: QuestionKind;
  cityAnswer?: Place | null;
  pickedCity?: Place | null;
  actual: { lat: number; lng: number };
  panoId?: string;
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
  const request = fetch(`/api/public/sv/pano?${params}`).then(async (res) => {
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

  const [scope, setScope] = useState<Scope>(WORLD_SCOPE);
  const [scopeGeo, setScopeGeo] = useState<ScopeGeometry | null>(null);
  const [question, setQuestion] = useState<QuestionKind>("country");
  const [cityOptions, setCityOptions] = useState<Place[]>([]);
  const cityAnswerRef = useRef<Place | null>(null);

  const [dossierOpen, setDossierOpen] = useState(false);
  const scopeRef = useRef<Scope>(WORLD_SCOPE);
  const dropScopeRef = useRef<DropScope | null>(null);
  const questionRef = useRef<QuestionKind>("country");
  const optionCountRef = useRef(4);
  const modeRef = useRef<GameMode>("pin");
  const navigationRequestRef = useRef(0);
  const seenRef = useRef<Set<string>>(new Set());
  // The next drop is sampled while the player is reading their result, so the
  // hand-off between drops has no visible wait.
  const pendingRef = useRef<{ key: string; promise: ReturnType<typeof nextDrop> } | null>(null);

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
    const key = scopeKey(scopeRef.current);
    const warmed = pendingRef.current?.key === key ? pendingRef.current.promise : null;
    let drop = await (warmed ?? nextDrop(seenRef.current, dropScopeRef.current));
    pendingRef.current = null;
    for (let attempt = 0; !drop && attempt < 2; attempt++) {
      drop = await nextDrop(seenRef.current, dropScopeRef.current);
    }
    if (!drop) {
      setError(
        scopeRef.current.kind === "world"
          ? "Couldn't reach Street View just now. Check your connection and try again."
          : "No Street View drops turned up in that area. Try a wider selection.",
      );
      setPhase("home");
      return;
    }
    setOrigin(drop.country);
    setPano(drop.pano);
    setCityOptions([]);
    cityAnswerRef.current = null;

    if (modeRef.current === "country") {
      const pool = scopeCountries(scopeRef.current);
      let asked: QuestionKind = questionRef.current;
      if (asked === "city") {
        const q = await buildCityQuestion(
          { lat: drop.pano.lat, lng: drop.pano.lng },
          pool.map((c) => c.code),
          optionCountRef.current,
        );
        if (q) {
          setCityOptions(q.options);
          cityAnswerRef.current = q.answer;
        } else {
          // A board with too few known towns falls back to naming the country.
          asked = "country";
        }
      }
      if (asked === "country" && drop.country) {
        setOptions(buildCountryOptions(drop.country, optionCountRef.current, pool));
      }
      setQuestion(asked);
    }
    setPhase("playing");
  }, []);

  const prefetchNext = () => {
    const key = scopeKey(scopeRef.current);
    if (pendingRef.current?.key === key) return;
    pendingRef.current = { key, promise: nextDrop(seenRef.current, dropScopeRef.current) };
  };

  // Warm a drop while the player is still choosing settings, so Play is instant.
  useEffect(() => {
    // Only the world board can be warmed blind; a scoped game warms once its
    // outlines are resolved in startGame.
    if (phase === "home" && !pendingRef.current && scopeRef.current.kind === "world")
      prefetchNext();
  }, [phase]);

  const startGame = async (
    rounds: number,
    nextMode: GameMode,
    count = 4,
    nextScope: Scope = WORLD_SCOPE,
  ) => {
    setPhase("loading");
    setTotalRounds(rounds);
    setMode(nextMode);
    modeRef.current = nextMode;
    setOptionCount(count);
    optionCountRef.current = count;
    setRoundIndex(0);
    setResults([]);
    seenRef.current = new Set();

    setScope(nextScope);
    scopeRef.current = nextScope;
    const geo = await scopeGeometry(nextScope);
    setScopeGeo(geo);
    const list = scopeCountries(nextScope);
    dropScopeRef.current = geo
      ? {
          geometry: geo,
          codes: new Set(list.map((c) => c.code)),
          label: scopeLabel(nextScope),
        }
      : null;
    const asked = questionKind(nextScope);
    questionRef.current = asked;
    setQuestion(asked);
    if (pendingRef.current?.key !== scopeKey(nextScope)) pendingRef.current = null;
    await loadNextRound();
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
      ...(scopeGeo ? { spanKm: scopeGeo.spanKm } : {}),
    });
    setResults((r) => [
      ...r,
      {
        mode: "pin",
        actual,
        panoId: pano.panoId,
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
        question: "country",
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

  const submitCity = (picked: Place) => {
    const answer = cityAnswerRef.current;
    if (!pano || !answer) return;
    const correct = picked.name === answer.name && picked.lat === answer.lat;
    setResults((r) => [
      ...r,
      {
        mode: "country",
        question: "city",
        actual: { lat: pano.lat, lng: pano.lng },
        panoId: pano.panoId,
        cityAnswer: answer,
        pickedCity: picked,
        correct,
        separationKm: haversineKm(picked, answer),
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
          panoId: current.panoId ?? null,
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
        onReplay={() => void startGame(totalRounds, mode, optionCount, scope)}
      />
    );
  }

  return (
    <main
      className="fixed inset-0 overflow-hidden bg-surface-deep"
      style={
        mode === "country" ? ({ "--pano-bottom-inset": "6.5rem" } as CSSProperties) : undefined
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
          className="group pointer-events-auto inline-flex h-10 shrink-0 items-center gap-2 rounded-md border border-hud-border bg-hud/75 pl-2.5 pr-3.5 text-[13px] font-medium tracking-[0.02em] text-hud-foreground/80 shadow-hud backdrop-blur-xl transition-colors hover:border-foreground/20 hover:bg-hud/90 hover:text-hud-foreground sm:h-11 sm:pl-3 sm:pr-4"
          aria-label="Exit game"
        >
          <X className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-hud-foreground" />
          Exit
        </button>

        {scope.kind !== "world" ? (
          <div className="pointer-events-none hidden min-w-0 items-center gap-2 self-center rounded-md border border-hud-border bg-hud/70 px-3 py-2 shadow-hud backdrop-blur-xl sm:flex">
            <Globe2 className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="truncate text-[11px] tracking-[0.02em] text-hud-foreground/85">
              {scopeShortLabel(scope)}
            </span>
          </div>
        ) : null}

        <div className="flex shrink-0 items-stretch gap-px overflow-hidden rounded-md border border-hud-border bg-hud/75 shadow-hud backdrop-blur-xl">
          <div className="px-3 py-1.5 sm:px-4 sm:py-2">
            <div className="text-[9px] uppercase tracking-[0.16em] text-muted-foreground sm:text-[10px]">
              Drop
            </div>
            <div className="mt-1 font-display text-base font-medium tabular-nums leading-none text-hud-foreground sm:mt-1.5 sm:text-lg">
              {String(roundIndex + 1).padStart(2, "0")}
              <span className="text-sm text-muted-foreground">
                /{String(totalRounds).padStart(2, "0")}
              </span>
            </div>
          </div>
          <div className="w-px bg-hud-border" />
          <div className="px-3 py-1.5 text-right sm:px-4 sm:py-2">
            <div className="text-[9px] uppercase tracking-[0.16em] text-muted-foreground sm:text-[10px]">
              {mode === "country" ? "Correct" : "Score"}
            </div>
            <div className="mt-1 font-display text-base font-medium tabular-nums leading-none text-primary sm:mt-1.5 sm:text-lg">
              {mode === "country" ? (
                <>
                  {totalScore}
                  <span className="text-sm text-muted-foreground">/{results.length}</span>
                </>
              ) : (
                totalScore.toLocaleString()
              )}
            </div>
          </div>
        </div>
      </div>

      {phase === "playing" && mode === "country" ? (
        <section className="absolute bottom-3 left-1/2 z-[500] w-[calc(100vw-1.5rem)] max-w-[44rem] sm:bottom-5 -translate-x-1/2 overflow-hidden rounded-md border border-hud-border bg-hud/80 shadow-hud backdrop-blur-xl">
          <button
            type="button"
            onClick={() => setOptionsOpen((v) => !v)}
            aria-expanded={optionsOpen}
            aria-controls="answer-tray"
            className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-[10px] uppercase tracking-[0.22em] text-muted-foreground transition-colors hover:text-hud-foreground ${
              optionsOpen ? "border-b border-hud-border" : ""
            }`}
          >
            <span className="min-w-0 flex-1 truncate">
              {question === "city" ? "Which town are you nearest to?" : "Which country is this?"}
            </span>
            {/* Folded away, a row of flags keeps the answers glanceable so the
                bar still reads as "your options live here". */}
            {!optionsOpen && question === "country" ? (
              <span className="flex shrink-0 items-center -space-x-1.5">
                {options.slice(0, 5).map((c) => {
                  const flag = flagUrl(c.code);
                  return flag ? (
                    <img
                      key={c.code}
                      src={flag}
                      alt=""
                      className="h-3.5 w-5 rounded-[2px] object-cover ring-1 ring-hud-border"
                    />
                  ) : null;
                })}
              </span>
            ) : null}
            <span className="shrink-0 normal-case tracking-normal text-[11px] text-muted-foreground/80">
              {optionsOpen
                ? "Hide"
                : `${(question === "city" ? cityOptions : options).length} options`}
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
                className={`grid grid-cols-2 gap-2 p-3 ${
                  (question === "city" ? cityOptions : options).length % 3 === 0
                    ? "sm:grid-cols-3"
                    : "sm:grid-cols-4"
                }`}
              >
                {question === "city"
                  ? cityOptions.map((c) => (
                      <button
                        key={`${c.name}-${c.lat}`}
                        onClick={() => submitCity(c)}
                        tabIndex={optionsOpen ? 0 : -1}
                        className="group flex h-12 items-center gap-2.5 rounded-md border border-hud-border px-3 text-left text-sm font-medium text-hud-foreground/90 transition-colors hover:border-primary hover:bg-primary hover:text-primary-foreground"
                      >
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-primary transition-colors group-hover:text-primary-foreground" />
                        <span className="min-w-0 truncate">{c.name}</span>
                      </button>
                    ))
                  : null}
                {question === "city"
                  ? null
                  : options.map((c) => {
                      const flag = flagUrl(c.code);
                      return (
                        <button
                          key={c.code}
                          onClick={() => submitCountry(c)}
                          tabIndex={optionsOpen ? 0 : -1}
                          className="group flex h-12 items-center gap-2.5 rounded-md border border-hud-border px-3 text-left text-sm font-medium text-hud-foreground/90 transition-colors hover:border-primary hover:bg-primary hover:text-primary-foreground"
                        >
                          {flag ? (
                            <img
                              src={flag}
                              alt={c.name}
                              loading="lazy"
                              className="h-4 w-6 shrink-0 rounded-[2px] object-cover ring-1 ring-hud-border"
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
            setMapExpanded(true);
            // Only touch/pen pins the map open — a mouse still closes on leave,
            // otherwise the map can sit expanded with the cursor nowhere near it.
            if (e.pointerType !== "mouse") setMapPinned(true);
          }}
          className={`absolute bottom-3 right-3 z-[500] flex flex-col overflow-hidden border border-hud-border bg-hud shadow-hud transition-[width,height,border-radius] duration-300 ease-out sm:bottom-5 sm:right-5 ${
            mapExpanded
              ? "h-[58dvh] w-[calc(100vw-1.5rem)] rounded-md sm:h-[62vh] sm:w-[min(38rem,80vw)]"
              : "h-28 w-28 rounded-full sm:h-32 sm:w-32"
          }`}
        >
          <div className="relative min-h-0 flex-1">
            <ClientOnly fallback={<MapLoadingSurface />}>
              <Suspense fallback={<MapLoadingSurface />}>
                <WorldMap mode="guess" guess={guess} onPick={setGuess} focus={scopeGeo} />
              </Suspense>
            </ClientOnly>
            {!mapExpanded ? (
              <button
                onClick={() => {
                  clearHoverTimer();
                  setMapExpanded(true);
                }}

                className="absolute inset-0 z-[1000] flex items-end justify-center pb-3 text-[9px] uppercase tracking-[0.18em] text-hud-foreground/90 [text-shadow:0_1px_2px_rgba(0,0,0,.6)]"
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
                className="absolute right-2 top-2 z-[1000] rounded-sm border border-hud-border bg-hud/85 p-2 text-muted-foreground shadow-hud backdrop-blur transition-colors hover:border-foreground/20 hover:text-hud-foreground"
                aria-label="Shrink map"
              >
                <Minimize2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div
            className={`shrink-0 overflow-hidden border-hud-border transition-all duration-200 ${
              mapExpanded ? "max-h-24 border-t p-2 opacity-100" : "max-h-0 p-0 opacity-0"
            }`}
          >
            <button
              onClick={() => void submitGuess()}
              disabled={!guess}
              className="h-11 w-full rounded-md bg-primary font-display text-sm font-semibold tracking-[0.03em] text-primary-foreground transition-colors hover:brightness-105 disabled:cursor-not-allowed disabled:bg-transparent disabled:font-medium disabled:text-muted-foreground/80"
            >
              {guess ? "Lock in guess" : "Place a pin on the map"}
            </button>
          </div>
        </section>
      ) : null}

      {phase === "round-result" && current ? (
        <RoundResultOverlay
          result={current}
          focus={scopeGeo}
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
    blurb: "Pin the spot on the world map. The closer you land, the more you score.",
    Icon: MapPin,
  },
  {
    id: "country",
    label: "Multiple choice",
    hint: "Pick the country",
    blurb: "Name the country from a shortlist of flags. Scored simply: how many you get right.",
    Icon: Flag,
  },
];

const LEVELS: { id: string; drops: number; label: string; tag: string; blurb: string }[] = [
  {
    id: "wander",
    drops: 10,
    label: "Wander",
    tag: "Short",
    blurb: "A quick trip around the globe.",
  },
  { id: "voyage", drops: 25, label: "Voyage", tag: "Medium", blurb: "The long way round." },
  {
    id: "odyssey",
    drops: 50,
    label: "Odyssey",
    tag: "Marathon",
    blurb: "Fifty streets. No shortcuts.",
  },
];

function StepLabel({ n, title, value }: { n: string; title: string; value: string }) {
  return (
    <div className="mb-3 flex items-baseline gap-3 border-b border-border pb-2.5">
      <span className="font-display text-[11px] tabular-nums text-primary">{n}</span>
      <span className="text-[11px] uppercase tracking-[0.24em] text-foreground">{title}</span>
      <span className="ml-auto text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
        {value}
      </span>
    </div>
  );
}

function Home({
  error,
  onStart,
}: {
  error: string | null;
  onStart: (rounds: number, mode: GameMode, optionCount: number, scope: Scope) => void;
}) {
  const [level, setLevel] = useState(LEVELS[0]!.id);
  const [mode, setMode] = useState<GameMode>("pin");
  const [optionCount, setOptionCount] = useState(4);
  const [scope, setScope] = useState<Scope>(WORLD_SCOPE);
  const [geometry, setGeometry] = useState<ScopeGeometry | null>(null);

  // Resolve the outlines for the preview map as soon as a board is picked, so
  // the player sees the shape of their game before pressing play.
  useEffect(() => {
    let alive = true;
    if (scope.kind === "world") {
      setGeometry(null);
      return;
    }
    void scopeGeometry(scope).then((g) => {
      if (alive) setGeometry(g);
    });
    return () => {
      alive = false;
    };
  }, [scope]);
  const active = LEVELS.find((l) => l.id === level)!;
  const drops = active.drops;
  const activeMode = MODES.find((m) => m.id === mode)!;

  return (
    <main className="fixed inset-0 flex flex-col overflow-hidden px-4 py-4 sm:px-8 sm:py-6 lg:px-10 lg:py-8">
      <div aria-hidden className="graticule pointer-events-none absolute inset-0 opacity-50" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(70rem 42rem at 12% -10%, var(--surface-raised), transparent 72%)",
          opacity: 0.8,
        }}
      />

      <header className="relative flex shrink-0 items-center gap-2.5 text-muted-foreground">
        <Globe2 className="h-3.5 w-3.5 text-primary" />
        <span className="text-[10px] uppercase tracking-[0.32em] text-foreground">Geo Drop</span>
      </header>

      <div className="relative mx-auto grid min-h-0 w-full max-w-6xl flex-1 content-center items-center gap-5 overflow-y-auto overscroll-contain py-4 lg:grid-cols-2 lg:gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20 lg:py-8">
        <div className="shrink-0">
          <h1 className="text-balance-tight font-display text-[clamp(1.75rem,5.2vw,3.5rem)] font-semibold leading-[1.05]">
            Guess where
            <br className="hidden lg:block" /> in the world
            <br className="hidden lg:block" /> you are.
          </h1>
          <p className="mt-4 hidden max-w-sm text-balance-tight text-sm leading-relaxed text-muted-foreground lg:block">
            You are dropped on a random street. Look around, walk the road, then make the call.
          </p>

          <div className="mt-8 hidden max-w-sm gap-6 border-t border-border pt-5 lg:flex">
            {[
              { k: "Drops", v: String(drops) },
              { k: "Mode", v: activeMode.label },
              { k: "Board", v: scopeShortLabel(scope) },
              mode === "country"
                ? { k: "Scoring", v: `0–${drops} correct` }
                : { k: "Max score", v: (drops * 5000).toLocaleString() },
            ].map((s) => (
              <div key={s.k}>
                <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                  {s.k}
                </p>
                <p className="mt-1 font-display text-base font-medium tabular-nums text-foreground">
                  {s.v}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="flex min-h-0 w-full flex-col">
          <StepLabel n="01" title="How you answer" value={activeMode.hint} />
          <div className="grid grid-cols-2 gap-2.5">
            {MODES.map((m) => {
              const on = mode === m.id;
              const Icon = m.Icon;
              return (
                <button
                  key={m.id}
                  onClick={() => setMode(m.id)}
                  aria-pressed={on}
                  className={`flex h-full flex-col rounded-lg border px-3 py-3 text-left transition-colors sm:px-4 sm:py-4 ${
                    on
                      ? "border-primary/60 bg-secondary"
                      : "border-border bg-surface-raised/30 hover:border-foreground/25"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${on ? "text-primary" : "text-muted-foreground"}`}
                    />
                    <span
                      className={`min-w-0 truncate font-display text-sm font-medium sm:text-base ${
                        on ? "text-foreground" : "text-muted-foreground"
                      }`}
                    >
                      {m.label}
                    </span>
                    {on ? <Check className="ml-auto h-3.5 w-3.5 shrink-0 text-primary" /> : null}
                  </span>
                  <span className="mt-2 hidden text-xs leading-relaxed text-muted-foreground sm:block">
                    {m.blurb}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-5 sm:mt-8">
            <StepLabel n="02" title="Where you're dropped" value={scopeShortLabel(scope)} />
            <ScopePicker scope={scope} onChange={setScope} geometry={geometry} />
          </div>

          {mode === "country" ? (
            <div className="mt-5 sm:mt-8">
              <StepLabel
                n="03"
                title="How many options"
                value={`${optionCount} ${questionKind(scope) === "city" ? "towns" : "countries"}`}
              />
              <div className="grid grid-cols-3 gap-2.5">
                {[4, 6, 8].map((n) => {
                  const on = optionCount === n;
                  return (
                    <button
                      key={n}
                      onClick={() => setOptionCount(n)}
                      aria-pressed={on}
                      className={`flex h-14 flex-col items-center justify-center rounded-lg border transition-colors ${
                        on
                          ? "border-primary/60 bg-secondary"
                          : "border-border bg-surface-raised/30 hover:border-foreground/25"
                      }`}
                    >
                      <span
                        className={`font-display text-lg font-semibold tabular-nums ${
                          on ? "text-foreground" : "text-muted-foreground"
                        }`}
                      >
                        {n}
                      </span>
                      <span className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                        {n === 4 ? "Classic" : n === 6 ? "Tighter" : "Brutal"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="mt-5 sm:mt-8">
            <StepLabel
              n={mode === "country" ? "04" : "03"}
              title="How long you play"
              value={`${drops} drops`}
            />
            <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface-raised/30">
              {LEVELS.map((l) => {
                const on = level === l.id;
                return (
                  <button
                    key={l.id}
                    onClick={() => setLevel(l.id)}
                    aria-pressed={on}
                    className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors sm:gap-4 sm:px-4 sm:py-3.5 ${
                      on ? "bg-secondary" : "hover:bg-secondary/50"
                    }`}
                  >
                    <span
                      className={`flex h-8 w-10 shrink-0 items-center justify-center rounded-md border font-display text-sm font-semibold tabular-nums sm:h-9 sm:w-11 sm:text-base ${
                        on
                          ? "border-primary/60 bg-primary text-primary-foreground"
                          : "border-border text-muted-foreground"
                      }`}
                    >
                      {l.drops}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span
                          className={`font-display text-sm font-medium sm:text-base ${
                            on ? "text-foreground" : "text-muted-foreground"
                          }`}
                        >
                          {l.label}
                        </span>
                        <span className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                          {l.tag}
                        </span>
                      </span>
                      <span className="mt-0.5 hidden truncate text-xs text-muted-foreground sm:block">
                        {l.blurb}
                      </span>
                    </span>
                    {on ? <Check className="h-4 w-4 shrink-0 text-primary" /> : null}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            onClick={() => onStart(drops, mode, optionCount, scope)}
            className="mt-5 flex h-14 w-full shrink-0 items-center justify-between rounded-lg bg-primary px-5 font-display text-lg font-semibold tracking-[0.02em] text-primary-foreground shadow-hud transition hover:brightness-105 active:scale-[0.995] sm:mt-6 sm:h-16 sm:px-6 sm:text-xl"
          >
            <span>Play</span>
            <span className="flex items-center gap-3 text-[10px] font-medium uppercase tracking-[0.2em] opacity-80 sm:text-[11px]">
              <span className="hidden sm:inline">
                {active.label} · {activeMode.label}
              </span>
              <ArrowRight className="h-5 w-5 opacity-100" />
            </span>
          </button>

          {error ? <p className="mt-3 text-xs text-destructive">{error}</p> : null}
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
  focus,
  isLast,
  onNext,
  correctCount,
  answered,
  totalRounds,
  onExplain,
  dossierReady,
}: {
  result: RoundResult;
  focus: ScopeGeometry | null;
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
  const isCity = result.question === "city";
  const answerName = isCity
    ? (result.cityAnswer?.name ?? "Unknown")
    : (result.country?.name ?? "Unknown");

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
      <div className="absolute inset-0 z-[900] flex items-center justify-center overflow-y-auto bg-surface-deep/85 p-3 backdrop-blur-md sm:p-4">
        <div className="my-auto w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-hud">
          {/* Answer hero */}
          <div className="relative px-6 pb-6 pt-7 text-center">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] uppercase tracking-[0.2em] ${
                correct
                  ? "border-primary/40 text-primary"
                  : "border-destructive/40 text-destructive"
              }`}
            >
              {correct ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
              {correct ? "Correct" : "Not this time"}
            </span>

            {actualFlag ? (
              <img
                src={actualFlag}
                alt={answerName}
                className="mx-auto mt-6 h-[4.5rem] w-[6.75rem] rounded-md object-cover shadow-hud ring-1 ring-border"
              />
            ) : (
              <Globe2 className="mx-auto mt-6 h-16 w-16 text-muted-foreground" />
            )}

            <p className="mt-5 font-display text-2xl font-medium leading-tight">{answerName}</p>
            {isCity ? (
              <p className="mt-1.5 text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                Nearest town{result.country ? ` · ${result.country.name}` : ""}
              </p>
            ) : null}
            {isCity && !correct && result.pickedCity ? (
              <p className="mt-3 inline-flex items-center gap-2 text-[12px] text-muted-foreground">
                <MapPin className="h-3 w-3 text-muted-foreground" />
                You picked <span className="text-foreground/80">{result.pickedCity.name}</span>
                {result.separationKm ? (
                  <span>· {formatDistance(result.separationKm)} away</span>
                ) : null}
              </p>
            ) : null}
            {!isCity && !correct && result.pickedCountry ? (
              <p className="mt-2 inline-flex items-center gap-2 text-[12px] text-muted-foreground">
                You picked
                {pickedFlag ? (
                  <img
                    src={pickedFlag}
                    alt=""
                    className="h-3 w-[1.125rem] rounded-[2px] object-cover ring-1 ring-border"
                  />
                ) : null}
                <span className="text-foreground/80">{result.pickedCountry.name}</span>
                {result.separationKm ? (
                  <span>· {formatDistance(result.separationKm)} away</span>
                ) : null}
              </p>
            ) : null}
          </div>

          {/* Context map */}
          <div className="mx-4 h-36 overflow-hidden rounded-lg border border-border sm:h-40">
            <ClientOnly fallback={<MapLoadingSurface />}>
              <Suspense fallback={<MapLoadingSurface />}>
                <WorldMap
                  mode="result"
                  guess={null}
                  actual={result.actual}
                  actualLabel={answerName}
                  actualFlag={actualFlag}
                  focus={focus}
                />
              </Suspense>
            </ClientOnly>
          </div>

          {/* Tally footer */}
          <div className="mt-4 flex items-center justify-between gap-4 border-t border-border px-5 py-4 sm:px-6">
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                Correct so far
              </p>
              <p className="mt-1.5 font-display text-3xl font-medium tabular-nums leading-none">
                {correctCount}
                <span className="ml-1 text-sm font-normal text-muted-foreground">/ {answered}</span>
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {Array.from({ length: Math.min(totalRounds, 12) }).map((_, i) => (
                <span
                  key={i}
                  className={`h-1.5 w-1.5 rounded-full ${
                    i < answered
                      ? i === answered - 1
                        ? correct
                          ? "bg-primary"
                          : "bg-destructive"
                        : "bg-foreground/40"
                      : "bg-foreground/10"
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="px-5 pt-4 sm:px-6">
            <button
              onClick={onExplain}
              className="group flex w-full items-center gap-3 rounded-lg border border-primary/35 bg-primary/[0.06] px-4 py-3.5 text-left transition hover:border-primary/60 hover:bg-primary/[0.1]"
            >
              <Sparkles className="h-4 w-4 shrink-0 text-primary" />
              <span className="min-w-0">
                <span className="block font-display text-sm font-medium text-foreground">
                  What gave it away?
                </span>
                <span className="block text-[11px] text-muted-foreground">
                  {dossierReady ? "Clues from your panorama" : "Reading the panorama…"}
                </span>
              </span>
              <ArrowRight className="ml-auto h-4 w-4 shrink-0 text-primary transition-transform group-hover:translate-x-0.5" />
            </button>
          </div>
          <div className="px-5 pb-5 pt-3 sm:px-6">
            <button
              onClick={onNext}
              className="group flex w-full items-center justify-center gap-2 rounded-md bg-primary py-3.5 font-display text-sm font-semibold text-primary-foreground transition hover:brightness-105"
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
    <div className="absolute inset-0 z-[900] flex items-center justify-center overflow-y-auto bg-surface-deep/85 p-3 backdrop-blur-md sm:p-4">
      <div className="my-auto w-full max-w-2xl overflow-hidden rounded-xl border border-border bg-card shadow-hud">
        {/* Where you actually were */}
        <div className="flex items-center gap-3 px-5 pb-4 pt-5 sm:px-6">
          {actualFlag ? (
            <img
              src={actualFlag}
              alt={answerName}
              className="h-8 w-12 shrink-0 rounded-[3px] object-cover ring-1 ring-border"
            />
          ) : (
            <Globe2 className="h-7 w-7 shrink-0 text-muted-foreground" />
          )}
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
              You were in
            </p>
            <p className="truncate font-display text-xl font-medium leading-tight sm:text-2xl">
              {answerName}
            </p>
          </div>
          <span className="ml-auto hidden shrink-0 text-[11px] tabular-nums text-muted-foreground sm:block">
            {coords}
          </span>
        </div>

        <div className="relative h-56 w-full border-y border-border sm:h-80">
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
                focus={focus}
              />
            </Suspense>
          </ClientOnly>
          <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-3 rounded-md border border-border bg-card/90 px-3 py-2 backdrop-blur-sm">
            <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className="h-2.5 w-1.5 rounded-[2px] bg-[#e8b23a]" /> Your guess
            </span>
            <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className="h-2.5 w-1.5 rounded-[2px] bg-[#2fbf71]" /> You were here
            </span>
          </div>
        </div>

        {/* Readouts */}
        <div className="grid grid-cols-2 divide-x divide-border border-b border-border">
          <div className="px-5 py-4 sm:px-6">
            <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
              Distance off
            </p>
            <p className="mt-1.5 font-display text-2xl font-medium tabular-nums leading-none sm:text-3xl">
              {formatDistance(result.distanceKm ?? 0)}
            </p>
          </div>
          <div className="px-5 py-4 sm:px-6">
            <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">Verdict</p>
            <p className="mt-1.5 font-display text-2xl font-medium leading-none sm:text-3xl">
              {detail ? BAND_LABEL[detail.band] : "Result"}
            </p>
          </div>
        </div>

        <div className="px-5 pt-4 sm:px-6">
          <button
            onClick={onExplain}
            className="group flex w-full items-center gap-3 rounded-lg border border-primary/35 bg-primary/[0.06] px-4 py-3.5 text-left transition hover:border-primary/60 hover:bg-primary/[0.1]"
          >
            <Sparkles className="h-4 w-4 shrink-0 text-primary" />
            <span className="min-w-0">
              <span className="block font-display text-sm font-medium text-foreground">
                What gave it away?
              </span>
              <span className="block text-[11px] text-muted-foreground">
                {dossierReady ? "Clues from your panorama" : "Reading the panorama…"}
              </span>
            </span>
            <ArrowRight className="ml-auto h-4 w-4 shrink-0 text-primary transition-transform group-hover:translate-x-0.5" />
          </button>
        </div>

        {/* Score footer */}
        <div>
          <div className="flex items-end justify-between gap-4 px-5 pb-3 pt-4 sm:px-6">
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                Score this drop
              </p>
              <p className="mt-1.5 font-display text-4xl font-medium tabular-nums leading-none">
                {animatedScore.toLocaleString()}
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">/ 5,000</span>
              </p>
              {explain ? (
                <p className="mt-2 truncate text-[11px] text-muted-foreground">{explain}</p>
              ) : null}
            </div>
            <button
              onClick={onNext}
              className="group flex shrink-0 items-center gap-2 rounded-md bg-primary px-6 py-3 font-display text-sm font-semibold text-primary-foreground transition hover:brightness-105"
            >
              {nextLabel}
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </button>
          </div>
          <ScoreBar score={result.score} />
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
    <main className="fixed inset-0 flex items-center justify-center overflow-y-auto overflow-x-hidden px-5 py-8 sm:px-6 sm:py-12">
      <div aria-hidden className="graticule pointer-events-none absolute inset-0 opacity-50" />
      <div className="relative my-auto w-full max-w-xl">
        <div className="flex items-center justify-between text-muted-foreground">
          <span className="flex items-center gap-2.5">
            <Trophy className="h-3.5 w-3.5 text-primary" />
            <span className="text-[10px] uppercase tracking-[0.28em]">Game complete</span>
          </span>
          <span className="text-[10px] uppercase tracking-[0.22em]">{totalRounds} drops</span>
        </div>

        <div className="mt-6 flex items-end justify-between border-b border-border pb-5">
          <p className="font-display text-6xl font-medium tabular-nums leading-none text-foreground">
            {isCountry ? totalScore : totalScore.toLocaleString()}
          </p>
          <p className="text-[11px] tabular-nums text-muted-foreground">
            {isCountry
              ? `of ${totalRounds} correct`
              : `of ${(totalRounds * 5000).toLocaleString()}`}
          </p>
        </div>

        <ul className="divide-y divide-border border-b border-border">
          {results.map((r, i) => (
            <li key={i} className="py-4">
              <div className="flex items-baseline justify-between gap-3 text-[11px]">
                <span className="min-w-0 truncate uppercase tracking-[0.16em] text-muted-foreground">
                  <span className="tabular-nums text-foreground">
                    {String(i + 1).padStart(2, "0")}
                  </span>{" "}
                  · {r.country?.name ?? "Unknown"}
                </span>
                {r.mode === "country" ? (
                  <span
                    className={`flex shrink-0 items-center gap-1.5 ${
                      r.correct ? "text-primary" : "text-muted-foreground"
                    }`}
                  >
                    {r.correct ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        Correct
                      </>
                    ) : (
                      <>
                        <X className="h-3.5 w-3.5 text-destructive" />
                        {r.pickedCountry?.name ?? "—"}
                      </>
                    )}
                  </span>
                ) : (
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {formatDistance(r.distanceKm ?? 0)} ·{" "}
                    <span className="text-foreground">{r.score.toLocaleString()}</span>
                  </span>
                )}
              </div>
              {r.mode === "country" ? null : (
                <div className="mt-2.5">
                  <ScoreBar score={r.score} />
                </div>
              )}
            </li>
          ))}
        </ul>

        <div className="mt-7 flex gap-2">
          <button
            onClick={onReplay}
            className="flex-1 rounded-sm bg-primary py-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-primary-foreground transition hover:brightness-105"
          >
            Play again
          </button>
          <button
            onClick={onHome}
            className="flex-1 rounded-sm border border-border py-3 text-[11px] font-medium uppercase tracking-[0.18em] text-muted-foreground transition hover:text-foreground"
          >
            Home
          </button>
        </div>
      </div>
    </main>
  );
}
