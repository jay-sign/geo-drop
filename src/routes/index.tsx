import { createFileRoute } from "@tanstack/react-router";
import { ClientOnly } from "@tanstack/react-router";
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { Globe2, Loader2, MapPin, Maximize2, Minimize2, Trophy } from "lucide-react";
import { formatDistance, haversineKm, scoreForDistance } from "@/lib/geo";
import { pickRandomLocations, type GameLocation } from "@/lib/locations";
import type { PanoData, PanoLink } from "@/lib/streetview-types";

const PanoViewer = lazy(() => import("@/components/PanoViewer"));
const WorldMap = lazy(() => import("@/components/WorldMap"));

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Atlas Drop — Guess Where in the World You Are" },
      {
        name: "description",
        content:
          "A 360° street-level geography game: explore a random panorama, drop your pin, and score up to 5,000 points per round.",
      },
      { property: "og:title", content: "Atlas Drop — Street View Geography Game" },
      {
        property: "og:description",
        content: "Explore a random street in 360°, guess the location, and beat your best score.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Game,
});

type Phase = "home" | "loading" | "playing" | "round-result" | "summary";
type RoundResult = {
  actual: { lat: number; lng: number };
  guess: { lat: number; lng: number };
  distanceKm: number;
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
  const queueRef = useRef<GameLocation[]>([]);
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
        setPhase("playing");
        return;
      }
    }
    setError("Couldn't find a Street View location. Try starting a new game.");
    setPhase("home");
  }, []);

  const startGame = (rounds: number) => {
    setTotalRounds(rounds);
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
        actual,
        guess,
        distanceKm,
        score: scoreForDistance(distanceKm),
        country: origin?.country ?? pano.country ?? "Unknown",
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

  if (phase === "home" || phase === "loading") {
    return (
      <Home
        loading={phase === "loading"}
        error={error}
        onStart={startGame}
        roundLabel={phase === "loading" ? `Round ${roundIndex + 1} of ${totalRounds}` : null}
      />
    );
  }

  if (phase === "summary") {
    return (
      <Summary
        results={results}
        totalRounds={totalRounds}
        totalScore={totalScore}
        onHome={() => setPhase("home")}
        onReplay={() => startGame(totalRounds)}
      />
    );
  }

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-surface-deep">
      {pano ? (
        <ClientOnly fallback={<LoadingPane label="Preparing panorama" />}>
          <Suspense fallback={<LoadingPane label="Preparing panorama" />}>
            <PanoViewer pano={pano} onNavigate={navigate} />
          </Suspense>
        </ClientOnly>
      ) : null}

      <header className="pointer-events-none absolute left-1/2 top-5 flex -translate-x-1/2 items-stretch gap-px overflow-hidden rounded-full border border-hud-border bg-hud/55 backdrop-blur-xl">
        <div className="px-4 py-1.5 text-center">
          <div className="text-[9px] uppercase tracking-[0.22em] text-muted-foreground">Round</div>
          <div className="font-display text-sm font-medium tabular-nums text-hud-foreground">
            {roundIndex + 1}
            <span className="text-muted-foreground">/{totalRounds}</span>
          </div>
        </div>
        <div className="w-px bg-hud-border" />
        <div className="px-4 py-1.5 text-center">
          <div className="text-[9px] uppercase tracking-[0.22em] text-muted-foreground">Score</div>
          <div className="font-display text-sm font-medium tabular-nums text-primary">
            {totalScore.toLocaleString()}
          </div>
        </div>
      </header>


      {phase === "playing" ? (
        <section
          onMouseEnter={() => setMapExpanded(true)}
          onMouseLeave={() => setMapExpanded(false)}
          className={`absolute bottom-5 right-5 z-[500] flex flex-col overflow-hidden border border-hud-border bg-hud shadow-hud transition-[width,height,border-radius] duration-300 ease-out ${
            mapExpanded
              ? "h-[62vh] w-[min(38rem,80vw)] rounded-xl"
              : "h-36 w-36 rounded-full"
          }`}
        >
          <div className="relative min-h-0 flex-1">
            <ClientOnly fallback={<LoadingPane label="Loading map" />}>
              <Suspense fallback={<LoadingPane label="Loading map" />}>
                <WorldMap mode="guess" guess={guess} onPick={setGuess} />
              </Suspense>
            </ClientOnly>
            <button
              onClick={() => setMapExpanded((v) => !v)}
              className={`absolute right-2 top-2 z-[1000] rounded-md border border-hud-border bg-hud/80 p-1.5 text-hud-foreground backdrop-blur transition hover:bg-surface-raised ${
                mapExpanded ? "opacity-100" : "pointer-events-none opacity-0"
              }`}
              aria-label={mapExpanded ? "Shrink map" : "Expand map"}
            >
              {mapExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          </div>
          <div
            className={`shrink-0 overflow-hidden transition-all duration-200 ${
              mapExpanded ? "max-h-20 p-2 opacity-100" : "max-h-0 p-0 opacity-0"
            }`}
          >
            <button
              onClick={submitGuess}
              disabled={!guess}
              className="w-full rounded-lg bg-primary py-2.5 font-display text-sm font-semibold tracking-tight text-primary-foreground transition hover:brightness-105 disabled:cursor-not-allowed disabled:bg-secondary disabled:text-muted-foreground"
            >
              {guess ? "Lock in guess" : "Click the map to place a pin"}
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
  return (
    <div className="relative h-full w-full overflow-hidden bg-surface-deep">
      <div
        aria-hidden
        className="absolute inset-0 animate-pulse"
        style={{
          background:
            "linear-gradient(120deg, var(--surface-deep), var(--surface-raised), var(--surface-deep))",
        }}
      />
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="h-6 w-6 animate-spin rounded-full border-2 border-hud-border border-t-primary" />
      </div>
    </div>
  );
}

function Home({
  loading,
  error,
  onStart,
  roundLabel,
}: {
  loading: boolean;
  error: string | null;
  onStart: (rounds: number) => void;
  roundLabel: string | null;
}) {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-6 py-16">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(60rem 32rem at 50% -20%, var(--surface-raised), transparent 72%)",
          opacity: 0.55,
        }}
      />
      <div className="relative w-full max-w-lg">
        <div className="flex items-center gap-2.5 text-muted-foreground">
          <Globe2 className="h-4 w-4 text-primary" />
          <span className="text-[10px] uppercase tracking-[0.32em]">Atlas Drop</span>
        </div>

        <h1 className="mt-6 text-balance-tight text-4xl font-semibold leading-[1.05] sm:text-5xl">
          Guess where in
          <br />
          the world you are.
        </h1>
        <p className="mt-4 max-w-sm text-balance-tight text-sm leading-relaxed text-muted-foreground">
          Dropped on a random street on Earth. Look around, walk the road, drop a pin.
        </p>

        {loading ? (
          <div className="mt-14 flex items-center gap-3 border-t border-border pt-6">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            <p className="text-sm text-muted-foreground">
              {roundLabel ? `${roundLabel} — finding a street…` : "Finding a street…"}
            </p>
          </div>
        ) : (
          <>
            <div className="mt-14 border-t border-border pt-5">
              <p className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground">
                Game length
              </p>
              <div className="mt-4 grid grid-cols-3 gap-2">
                {[3, 5, 10].map((n) => (
                  <button
                    key={n}
                    onClick={() => onStart(n)}
                    className="group rounded-lg border border-border bg-card/60 px-4 py-5 text-left transition hover:border-primary/60 hover:bg-card"
                  >
                    <div className="font-display text-2xl font-medium tabular-nums text-foreground transition group-hover:text-primary">
                      {n}
                    </div>
                    <div className="mt-1 text-[11px] text-muted-foreground">
                      rounds · {(n * 5000).toLocaleString()} pts
                    </div>
                  </button>
                ))}
              </div>
            </div>
            {error ? <p className="mt-5 text-sm text-destructive">{error}</p> : null}
            <p className="mt-8 text-[11px] leading-relaxed text-muted-foreground/70">
              Scoring · 5,000 × e^(−distance / 1492.7 km) per round
            </p>
          </>
        )}
      </div>
    </main>
  );
}


function ScoreBar({ score }: { score: number }) {
  return (
    <div className="h-[3px] w-full overflow-hidden rounded-full bg-secondary">
      <div
        className="h-full rounded-full bg-primary transition-all duration-700 ease-out"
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
  return (
    <div className="absolute inset-0 z-[900] flex items-center justify-center bg-surface-deep/80 p-4 backdrop-blur-md">
      <div className="w-full max-w-2xl overflow-hidden rounded-xl border border-border bg-card shadow-hud">
        <div className="h-64 w-full sm:h-72">
          <ClientOnly fallback={<LoadingPane label="Loading map" />}>
            <Suspense fallback={<LoadingPane label="Loading map" />}>
              <WorldMap mode="result" guess={result.guess} actual={result.actual} />
            </Suspense>
          </ClientOnly>
        </div>
        <div className="border-t border-border p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground">
                {result.country}
              </p>
              <p className="mt-1.5 font-display text-3xl font-medium tabular-nums">
                {result.score.toLocaleString()}
                <span className="ml-1.5 text-sm font-normal text-muted-foreground">/ 5,000</span>
              </p>
            </div>
            <p className="flex items-center gap-1.5 text-sm tabular-nums text-muted-foreground">
              <MapPin className="h-3.5 w-3.5 text-accent" />
              {formatDistance(result.distanceKm)} away
            </p>
          </div>
          <div className="mt-5">
            <ScoreBar score={result.score} />
          </div>
          <button
            onClick={onNext}
            className="mt-6 w-full rounded-lg bg-primary py-3 font-display text-sm font-semibold tracking-tight text-primary-foreground transition hover:brightness-105"
          >
            {isLast ? "See final results" : "Next round"}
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
  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-12">
      <div className="w-full max-w-lg rounded-xl border border-border bg-card p-8 shadow-soft">
        <div className="flex items-center gap-2.5 text-muted-foreground">
          <Trophy className="h-4 w-4 text-primary" />
          <span className="text-[10px] uppercase tracking-[0.28em]">Game complete</span>
        </div>
        <p className="mt-5 font-display text-5xl font-medium tabular-nums text-foreground">
          {totalScore.toLocaleString()}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          of {(totalRounds * 5000).toLocaleString()} possible points
        </p>

        <ul className="mt-8 divide-y divide-border border-y border-border">
          {results.map((r, i) => (
            <li key={i} className="py-3.5">
              <div className="mb-2 flex items-baseline justify-between text-xs">
                <span className="text-muted-foreground">
                  <span className="tabular-nums text-foreground">
                    {String(i + 1).padStart(2, "0")}
                  </span>{" "}
                  · {r.country}
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {formatDistance(r.distanceKm)} ·{" "}
                  <span className="text-foreground">{r.score.toLocaleString()}</span>
                </span>
              </div>
              <ScoreBar score={r.score} />
            </li>
          ))}
        </ul>

        <div className="mt-8 flex gap-2">
          <button
            onClick={onReplay}
            className="flex-1 rounded-lg bg-primary py-2.5 font-display text-sm font-semibold tracking-tight text-primary-foreground transition hover:brightness-105"
          >
            Play again
          </button>
          <button
            onClick={onHome}
            className="flex-1 rounded-lg border border-border bg-transparent py-2.5 font-display text-sm font-medium text-foreground transition hover:bg-secondary"
          >
            Home
          </button>
        </div>
      </div>
    </main>
  );

}
