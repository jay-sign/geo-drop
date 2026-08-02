import { createFileRoute } from "@tanstack/react-router";
import { ClientOnly } from "@tanstack/react-router";
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Flag, Globe2, MapPin, Maximize2, Minimize2, Trophy, X } from "lucide-react";
import { LoadingSurface, MapLoadingSurface } from "@/components/Loader";
import { formatDistance, haversineKm, scoreForDistance } from "@/lib/geo";
import {
  buildCountryOptions,
  countryFlagUrl,
  pickRandomLocations,
  type GameLocation,
} from "@/lib/locations";
import type { PanoData, PanoLink } from "@/lib/streetview-types";
import cozyMap from "@/assets/cozy-world-map.jpg";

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
  guess?: { lat: number; lng: number };
  distanceKm?: number;
  pickedCountry?: string;
  correct?: boolean;
  score: number;
  country: string;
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
  return request;
}

const panoRequests = new Map<string, Promise<PanoData | null>>();

function Game() {
  const [phase, setPhase] = useState<Phase>("home");
  const [totalRounds, setTotalRounds] = useState(5);
  const [roundIndex, setRoundIndex] = useState(0);
  const [pano, setPano] = useState<PanoData | null>(null);
  const [origin, setOrigin] = useState<GameLocation | null>(null);
  const [guess, setGuess] = useState<LatLng | null>(null);
  const [results, setResults] = useState<RoundResult[]>([]);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<GameMode>("pin");
  const [options, setOptions] = useState<string[]>([]);
  const queueRef = useRef<GameLocation[]>([]);
  const modeRef = useRef<GameMode>("pin");
  const navigationRequestRef = useRef(0);

  const loadNextRound = useCallback(async () => {
    setPhase("loading");
    setGuess(null);
    setError(null);
    setMapExpanded(false);
    for (let attempt = 0; attempt < 8; attempt++) {
      const loc = queueRef.current.shift();
      if (!loc) break;
      const data = await fetchPano(`lat=${loc.lat}&lng=${loc.lng}&radius=500`);
      if (data) {
        setOrigin(loc);
        setPano(data);
        if (modeRef.current === "country") {
          setOptions(buildCountryOptions(loc.country, loc.continent));
        }
        setPhase("playing");
        return;
      }
    }
    setError("Couldn't find a Street View location. Try starting a new game.");
    setPhase("home");
  }, []);

  const startGame = (rounds: number, nextMode: GameMode) => {
    setTotalRounds(rounds);
    setMode(nextMode);
    modeRef.current = nextMode;
    setRoundIndex(0);
    setResults([]);
    queueRef.current = pickRandomLocations(rounds + 10);
    void loadNextRound();
  };

  const submitGuess = () => {
    if (!guess || !pano) return;
    const actual = { lat: pano.lat, lng: pano.lng };
    const distanceKm = haversineKm(guess, actual);
    setResults((r) => [
      ...r,
      {
        mode: "pin",
        actual,
        guess,
        distanceKm,
        score: scoreForDistance(distanceKm),
        country: origin?.country ?? pano.country ?? "Unknown",
      },
    ]);
    setPhase("round-result");
  };

  const submitCountry = (picked: string) => {
    if (!pano) return;
    const country = origin?.country ?? pano.country ?? "Unknown";
    const correct = picked === country;
    setResults((r) => [
      ...r,
      {
        mode: "country",
        actual: { lat: pano.lat, lng: pano.lng },
        pickedCountry: picked,
        correct,
        score: correct ? 5000 : 0,
        country,
      },
    ]);
    setPhase("round-result");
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

  if (phase === "loading") {
    return (
      <main className="h-screen w-screen bg-surface-deep">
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
        onReplay={() => startGame(totalRounds, mode)}
      />
    );
  }

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-surface-deep">
      {pano ? (
        <ClientOnly fallback={<LoadingPane />}>
          <Suspense fallback={<LoadingPane />}>
            <PanoViewer pano={pano} onNavigate={navigate} />
          </Suspense>
        </ClientOnly>
      ) : null}

      <div className="pointer-events-none absolute left-0 right-0 top-0 z-[600] flex items-start justify-between p-4 sm:p-5">
        <button
          onClick={() => setPhase("home")}
          className="group pointer-events-auto inline-flex h-11 items-center gap-2.5 rounded-md border border-hud-border bg-hud/75 pl-3 pr-4 text-[13px] font-medium tracking-[0.02em] text-hud-foreground/80 shadow-hud backdrop-blur-xl transition-colors hover:border-foreground/20 hover:bg-hud/90 hover:text-hud-foreground"
          aria-label="Exit game"
        >
          <X className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-hud-foreground" />
          Exit
        </button>

        <div className="flex items-stretch gap-px overflow-hidden rounded-md border border-hud-border bg-hud/75 shadow-hud backdrop-blur-xl">
          <div className="px-4 py-2">
            <div className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Drop</div>
            <div className="mt-1.5 font-display text-lg font-medium tabular-nums leading-none text-hud-foreground">
              {String(roundIndex + 1).padStart(2, "0")}
              <span className="text-sm text-muted-foreground">
                /{String(totalRounds).padStart(2, "0")}
              </span>
            </div>
          </div>
          <div className="w-px bg-hud-border" />
          <div className="px-4 py-2 text-right">
            <div className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
              Score
            </div>
            <div className="mt-1.5 font-display text-lg font-medium tabular-nums leading-none text-primary">
              {totalScore.toLocaleString()}
            </div>
          </div>
        </div>
      </div>






      {phase === "playing" && mode === "country" ? (
        <section className="absolute bottom-5 left-1/2 z-[500] w-[min(44rem,92vw)] -translate-x-1/2 overflow-hidden rounded-md border border-hud-border bg-hud/80 shadow-hud backdrop-blur-xl">
          <div className="border-b border-hud-border px-4 py-2.5 text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
            Which country is this?
          </div>
          <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-4">
            {options.map((c) => {
              const flag = countryFlagUrl(c);
              return (
                <button
                  key={c}
                  onClick={() => submitCountry(c)}
                  className="group flex h-12 items-center gap-2.5 rounded-md border border-hud-border px-3 text-left text-sm font-medium text-hud-foreground/90 transition-colors hover:border-primary hover:bg-primary hover:text-primary-foreground"
                >
                  {flag ? (
                    <img
                      src={flag}
                      alt=""
                      loading="lazy"
                      className="h-4 w-6 shrink-0 rounded-[2px] object-cover ring-1 ring-hud-border"
                    />
                  ) : null}
                  <span className="min-w-0 truncate">{c}</span>
                </button>
              );
            })}
          </div>

        </section>
      ) : null}

      {phase === "playing" && mode === "pin" ? (
        <section
          onMouseEnter={() => setMapExpanded(true)}
          onMouseLeave={() => setMapExpanded(false)}
          className={`absolute bottom-5 right-5 z-[500] flex flex-col overflow-hidden border border-hud-border bg-hud shadow-hud transition-[width,height,border-radius] duration-300 ease-out ${
            mapExpanded ? "h-[62vh] w-[min(38rem,80vw)] rounded-md" : "h-32 w-32 rounded-full"
          }`}
        >
          <div className="relative min-h-0 flex-1">
            <ClientOnly fallback={<MapLoadingSurface />}>
              <Suspense fallback={<MapLoadingSurface />}>
                <WorldMap mode="guess" guess={guess} onPick={setGuess} />
              </Suspense>
            </ClientOnly>
            <button
              onClick={() => setMapExpanded((v) => !v)}
              className={`absolute right-2 top-2 z-[1000] rounded-sm border border-hud-border bg-hud/85 p-1.5 text-muted-foreground shadow-hud backdrop-blur transition-colors hover:border-foreground/20 hover:text-hud-foreground ${
                mapExpanded ? "opacity-100" : "pointer-events-none opacity-0"
              }`}
              aria-label={mapExpanded ? "Shrink map" : "Expand map"}
            >
              {mapExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
          </div>
          <div
            className={`shrink-0 overflow-hidden border-hud-border transition-all duration-200 ${
              mapExpanded ? "max-h-24 border-t p-2 opacity-100" : "max-h-0 p-0 opacity-0"
            }`}
          >
            <button
              onClick={submitGuess}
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
          isLast={roundIndex + 1 >= totalRounds}
          onNext={nextRound}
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
    label: "Four countries",
    hint: "Multiple choice",
    blurb: "Name the country from four flags. All or nothing, 5,000 a drop.",
    Icon: Flag,
  },
];

const LEVELS: { id: string; drops: number; label: string; tag: string; blurb: string }[] = [
  { id: "wander", drops: 10, label: "Wander", tag: "Short", blurb: "A quick trip around the globe." },
  { id: "voyage", drops: 25, label: "Voyage", tag: "Medium", blurb: "The long way round." },
  { id: "odyssey", drops: 50, label: "Odyssey", tag: "Marathon", blurb: "Fifty streets. No shortcuts." },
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
  onStart: (rounds: number, mode: GameMode) => void;
}) {
  const [level, setLevel] = useState(LEVELS[0]!.id);
  const [mode, setMode] = useState<GameMode>("pin");
  const active = LEVELS.find((l) => l.id === level)!;
  const drops = active.drops;
  const activeMode = MODES.find((m) => m.id === mode)!;

  return (
    <main className="relative min-h-screen overflow-hidden">
      <img
        src={cozyMap}
        alt="Illustrated cartoon world map with landmarks and animals"
        width={1920}
        height={1088}
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(90rem 60rem at 50% 12%, color-mix(in oklab, var(--background) 55%, transparent), color-mix(in oklab, var(--background) 92%, transparent) 72%)",
        }}
      />
      <div aria-hidden className="paper-grain pointer-events-none absolute inset-0 opacity-40" />

      <div className="relative mx-auto flex min-h-screen w-full max-w-5xl flex-col px-5 py-7 sm:px-8">
        <header className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-soft">
            <Globe2 className="h-5 w-5" />
          </span>
          <span className="font-display text-lg font-bold tracking-tight text-foreground">
            Geo Drop
          </span>
        </header>

        <div className="flex flex-1 flex-col items-center justify-center py-8">
          <div className="w-full max-w-3xl rounded-[2rem] border-2 border-border bg-card/85 p-6 shadow-glow backdrop-blur-sm sm:p-9">
            <div className="text-center">
              <span className="inline-flex items-center gap-2 rounded-full bg-secondary px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-secondary-foreground">
                <MapPin className="h-3.5 w-3.5 text-primary" />
                Street-level guessing game
              </span>
              <h1 className="text-balance-tight mt-4 font-display text-[clamp(2.2rem,5.4vw,3.4rem)] font-bold leading-[1.02] text-foreground">
                Guess where in the
                <br className="hidden sm:block" /> world you are.
              </h1>
              <p className="mx-auto mt-3 max-w-md text-balance-tight text-sm leading-relaxed text-muted-foreground">
                You land on a random street somewhere on Earth. Look around, walk a little,
                then make your call.
              </p>
            </div>

            <div className="mt-8 grid gap-3 sm:grid-cols-2">
              {MODES.map((m) => {
                const on = mode === m.id;
                const Icon = m.Icon;
                return (
                  <button
                    key={m.id}
                    onClick={() => setMode(m.id)}
                    aria-pressed={on}
                    className={`flex h-full flex-col rounded-2xl border-2 px-4 py-4 text-left transition ${
                      on
                        ? "border-primary bg-primary/10 shadow-soft"
                        : "border-border bg-surface-raised/70 hover:-translate-y-0.5 hover:border-primary/50"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span
                        className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                          on ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
                        }`}
                      >
                        <Icon className="h-4.5 w-4.5" />
                      </span>
                      <span className="font-display text-base font-bold text-foreground">
                        {m.label}
                      </span>
                      {on ? <Check className="ml-auto h-4 w-4 text-primary" /> : null}
                    </span>
                    <span className="mt-2 block text-xs leading-relaxed text-muted-foreground">
                      {m.blurb}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {LEVELS.map((l) => {
                const on = level === l.id;
                return (
                  <button
                    key={l.id}
                    onClick={() => setLevel(l.id)}
                    aria-pressed={on}
                    className={`rounded-2xl border-2 px-4 py-4 text-center transition ${
                      on
                        ? "border-accent bg-accent/12 shadow-soft"
                        : "border-border bg-surface-raised/70 hover:-translate-y-0.5 hover:border-accent/50"
                    }`}
                  >
                    <span
                      className={`block font-display text-3xl font-bold tabular-nums leading-none ${
                        on ? "text-accent" : "text-foreground"
                      }`}
                    >
                      {l.drops}
                    </span>
                    <span className="mt-1.5 block font-display text-sm font-semibold text-foreground">
                      {l.label}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">{l.tag}</span>
                  </button>
                );
              })}
            </div>

            <button
              onClick={() => onStart(drops, mode)}
              className="mt-6 flex h-16 w-full items-center justify-center gap-3 rounded-2xl bg-primary px-6 font-display text-2xl font-bold text-primary-foreground shadow-glow transition hover:brightness-105 active:scale-[0.99]"
            >
              Play
              <ArrowRight className="h-6 w-6" />
            </button>

            <p className="mt-3 text-center text-xs text-muted-foreground">
              {drops} drops · {activeMode.label} · up to {(drops * 5000).toLocaleString()} points
            </p>

            {error ? (
              <p className="mt-3 text-center text-xs text-destructive">{error}</p>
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

function RoundResultOverlay({
  result,
  isLast,
  onNext,
}: {
  result: RoundResult;
  isLast: boolean;
  onNext: () => void;
}) {
  const isCountry = result.mode === "country";
  return (
    <div className="absolute inset-0 z-[900] flex items-center justify-center bg-surface-deep/85 p-4 backdrop-blur-md">
      <div className="w-full max-w-2xl overflow-hidden rounded-md border border-border bg-card shadow-hud">
        <div className="h-64 w-full sm:h-80">
          <ClientOnly fallback={<MapLoadingSurface />}>
            <Suspense fallback={<MapLoadingSurface />}>
              <WorldMap mode="result" guess={result.guess ?? null} actual={result.actual} />
            </Suspense>
          </ClientOnly>
        </div>
        <div className="border-t border-border">
          <div className="grid grid-cols-2 divide-x divide-border">
            <div className="p-5 sm:p-6">
              <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                Score this drop
              </p>
              <p className="mt-2 font-display text-3xl font-medium tabular-nums leading-none">
                {result.score.toLocaleString()}
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">/ 5,000</span>
              </p>
            </div>
            <div className="p-5 sm:p-6">
              <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                {isCountry ? "Your pick" : "Distance off"}
              </p>
              <p
                className={`mt-2 flex items-baseline gap-2 font-display leading-none ${
                  isCountry
                    ? `text-2xl font-medium ${result.correct ? "text-primary" : "text-destructive"}`
                    : "text-3xl font-medium tabular-nums"
                }`}
              >
                {isCountry && countryFlagUrl(result.pickedCountry ?? "") ? (
                  <img
                    src={countryFlagUrl(result.pickedCountry ?? "")!}
                    alt=""
                    className="h-4 w-6 shrink-0 rounded-[2px] object-cover ring-1 ring-border"
                  />
                ) : null}
                {isCountry
                  ? result.pickedCountry
                  : formatDistance(result.distanceKm ?? 0)}
              </p>
            </div>
          </div>
          <ScoreBar score={result.score} />
          <div className="flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
            <p className="flex items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
              {countryFlagUrl(result.country) ? (
                <img
                  src={countryFlagUrl(result.country)!}
                  alt=""
                  className="h-3.5 w-5 rounded-[2px] object-cover ring-1 ring-border"
                />
              ) : (
                <MapPin className="h-3.5 w-3.5 text-accent" />
              )}
              {result.country}
            </p>

            <button
              onClick={onNext}
              className="rounded-sm bg-primary px-6 py-2.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-primary-foreground transition hover:brightness-105"
            >
              {isLast ? "Final results" : "Next drop"}
            </button>
          </div>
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
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-6 py-12">
      <div aria-hidden className="graticule pointer-events-none absolute inset-0 opacity-50" />
      <div className="relative w-full max-w-xl">
        <div className="flex items-center justify-between text-muted-foreground">
          <span className="flex items-center gap-2.5">
            <Trophy className="h-3.5 w-3.5 text-primary" />
            <span className="text-[10px] uppercase tracking-[0.28em]">Game complete</span>
          </span>
          <span className="text-[10px] uppercase tracking-[0.22em]">
            {totalRounds} drops
          </span>
        </div>

        <div className="mt-6 flex items-end justify-between border-b border-border pb-5">
          <p className="font-display text-6xl font-medium tabular-nums leading-none text-foreground">
            {totalScore.toLocaleString()}
          </p>
          <p className="text-[11px] tabular-nums text-muted-foreground">
            of {(totalRounds * 5000).toLocaleString()}
          </p>
        </div>

        <ul className="divide-y divide-border border-b border-border">
          {results.map((r, i) => (
            <li key={i} className="py-4">
              <div className="mb-2.5 flex items-baseline justify-between text-[11px]">
                <span className="uppercase tracking-[0.16em] text-muted-foreground">
                  <span className="tabular-nums text-foreground">
                    {String(i + 1).padStart(2, "0")}
                  </span>{" "}
                  · {r.country}
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {r.mode === "country"
                    ? r.correct
                      ? "Correct"
                      : `Picked ${r.pickedCountry}`
                    : formatDistance(r.distanceKm ?? 0)}{" "}
                  · <span className="text-foreground">{r.score.toLocaleString()}</span>
                </span>
              </div>
              <ScoreBar score={r.score} />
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
