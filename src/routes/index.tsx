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

      <header className="pointer-events-none absolute left-1/2 top-4 flex -translate-x-1/2 items-center gap-3">
        <div className="rounded-full border border-hud-border bg-hud/70 px-4 py-2 text-sm backdrop-blur-md">
          <span className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            Round
          </span>{" "}
          <span className="font-display font-semibold text-hud-foreground">
            {roundIndex + 1}/{totalRounds}
          </span>
        </div>
        <div className="rounded-full border border-hud-border bg-hud/70 px-4 py-2 text-sm backdrop-blur-md">
          <span className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            Score
          </span>{" "}
          <span className="font-display font-semibold text-primary">
            {totalScore.toLocaleString()}
          </span>
        </div>
      </header>

      {phase === "playing" ? (
        <section
          onMouseEnter={() => setMapExpanded(true)}
          onMouseLeave={() => setMapExpanded(false)}
          className={`group absolute bottom-5 right-5 z-[500] flex flex-col overflow-hidden border border-hud-border/80 bg-hud shadow-[0_18px_45px_-12px_rgba(0,0,0,0.75)] ring-1 ring-white/10 transition-[width,height,border-radius,opacity,box-shadow] duration-300 ease-out ${
            mapExpanded
              ? "h-[62vh] w-[min(40rem,80vw)] rounded-2xl opacity-100"
              : "h-36 w-36 rounded-full opacity-95 hover:shadow-glow"
          }`}
        >
          <div className="relative min-h-0 flex-1">
            <ClientOnly fallback={<LoadingPane label="Loading map" />}>
              <Suspense fallback={<LoadingPane label="Loading map" />}>
                <WorldMap mode="guess" guess={guess} onPick={setGuess} />
              </Suspense>
            </ClientOnly>
            <div
              aria-hidden
              className={`pointer-events-none absolute inset-0 z-[900] transition-opacity duration-300 ${
                mapExpanded
                  ? "opacity-0"
                  : "opacity-100 [background:radial-gradient(circle_at_center,transparent_52%,rgba(6,10,18,0.55)_100%)]"
              }`}
            />
            <button
              onClick={() => setMapExpanded((v) => !v)}
              className={`absolute right-2 top-2 z-[1000] rounded-md border border-hud-border bg-hud/85 p-1.5 text-hud-foreground backdrop-blur transition hover:bg-surface-raised ${
                mapExpanded ? "opacity-100" : "opacity-0"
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
              className="w-full rounded-lg bg-primary py-2.5 font-display text-sm font-bold text-primary-foreground shadow-glow transition disabled:cursor-not-allowed disabled:bg-secondary disabled:text-muted-foreground disabled:shadow-none"
            >
              Lock in guess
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

function LoadingPane({ label }: { label: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-surface-deep text-sm text-muted-foreground">
      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      {label}…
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
        className="pointer-events-none absolute inset-0 opacity-70"
        style={{
          background:
            "radial-gradient(70rem 40rem at 50% -10%, var(--surface-raised), transparent 70%)",
        }}
      />
      <div className="relative w-full max-w-2xl text-center">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-hud-border bg-hud shadow-hud">
          <Globe2 className="h-8 w-8 text-primary" />
        </div>
        <h1 className="text-balance-tight text-5xl font-extrabold sm:text-6xl">Atlas Drop</h1>
        <p className="mx-auto mt-4 max-w-md text-balance-tight text-muted-foreground">
          You&apos;re dropped on a random street somewhere on Earth. Look around, walk down the
          road, then drop a pin where you think you are.
        </p>

        {loading ? (
          <div className="mt-12 flex flex-col items-center gap-3">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
            <p className="text-sm text-muted-foreground">
              {roundLabel ? `${roundLabel} — finding a street…` : "Finding a street…"}
            </p>
          </div>
        ) : (
          <>
            <p className="mt-12 text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
              Choose your game length
            </p>
            <div className="mt-4 grid grid-cols-3 gap-3">
              {[3, 5, 10].map((n) => (
                <button
                  key={n}
                  onClick={() => onStart(n)}
                  className="group rounded-xl border border-border bg-card px-4 py-6 transition hover:-translate-y-0.5 hover:border-primary hover:shadow-glow"
                >
                  <div className="font-display text-3xl font-bold text-foreground group-hover:text-primary">
                    {n}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    rounds · {(n * 5000).toLocaleString()} max
                  </div>
                </button>
              ))}
            </div>
            {error ? <p className="mt-6 text-sm text-destructive">{error}</p> : null}
            <p className="mt-10 text-xs text-muted-foreground">
              Scoring: 5,000 × e^(−distance / 1492.7 km) per round
            </p>
          </>
        )}
      </div>
    </main>
  );
}

function ScoreBar({ score }: { score: number }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
      <div
        className="h-full rounded-full bg-primary transition-all duration-700"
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
    <div className="absolute inset-0 z-[900] flex items-center justify-center bg-surface-deep/85 p-4 backdrop-blur-sm">
      <div className="w-full max-w-3xl overflow-hidden rounded-2xl border border-border bg-card shadow-hud">
        <div className="h-72 w-full sm:h-80">
          <ClientOnly fallback={<LoadingPane label="Loading map" />}>
            <Suspense fallback={<LoadingPane label="Loading map" />}>
              <WorldMap mode="result" guess={result.guess} actual={result.actual} />
            </Suspense>
          </ClientOnly>
        </div>
        <div className="p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
                You were in {result.country}
              </p>
              <p className="mt-1 font-display text-3xl font-bold">
                {result.score.toLocaleString()}{" "}
                <span className="text-base font-medium text-muted-foreground">/ 5,000 pts</span>
              </p>
            </div>
            <p className="text-sm text-muted-foreground">
              <MapPin className="mr-1 inline h-4 w-4 text-accent" />
              {formatDistance(result.distanceKm)} away
            </p>
          </div>
          <div className="mt-4">
            <ScoreBar score={result.score} />
          </div>
          <button
            onClick={onNext}
            className="mt-6 w-full rounded-lg bg-primary py-3 font-display font-bold text-primary-foreground shadow-glow transition hover:brightness-105"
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
      <div className="w-full max-w-xl rounded-2xl border border-border bg-card p-8 shadow-hud">
        <div className="text-center">
          <Trophy className="mx-auto h-9 w-9 text-primary" />
          <h1 className="mt-3 text-3xl font-bold">Game complete</h1>
          <p className="mt-2 font-display text-5xl font-extrabold text-primary">
            {totalScore.toLocaleString()}
          </p>
          <p className="text-sm text-muted-foreground">
            of {(totalRounds * 5000).toLocaleString()} possible points
          </p>
        </div>

        <ul className="mt-8 space-y-4">
          {results.map((r, i) => (
            <li key={i}>
              <div className="mb-1.5 flex items-baseline justify-between text-sm">
                <span className="font-medium">
                  Round {i + 1} · <span className="text-muted-foreground">{r.country}</span>
                </span>
                <span className="text-muted-foreground">
                  {formatDistance(r.distanceKm)} ·{" "}
                  <span className="font-semibold text-foreground">
                    {r.score.toLocaleString()}
                  </span>
                </span>
              </div>
              <ScoreBar score={r.score} />
            </li>
          ))}
        </ul>

        <div className="mt-8 flex gap-3">
          <button
            onClick={onReplay}
            className="flex-1 rounded-lg bg-primary py-3 font-display font-bold text-primary-foreground shadow-glow transition hover:brightness-105"
          >
            Play again
          </button>
          <button
            onClick={onHome}
            className="flex-1 rounded-lg border border-border bg-secondary py-3 font-display font-bold text-secondary-foreground transition hover:bg-muted"
          >
            Home
          </button>
        </div>
      </div>
    </main>
  );
}
