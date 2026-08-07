export const EARTH_RADIUS_KM = 6371;

export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const MAX_DROP_SCORE = 5000;

/**
 * Distance-to-score anchors. Interpolated logarithmically between points, which
 * gives a steep, meaningful curve for street- and city-level precision and a
 * gentle tail so a guess on the right side of the planet still earns something.
 */
const CURVE: [km: number, score: number][] = [
  [0.15, 5000],
  [1, 4900],
  [10, 4600],
  [50, 4200],
  [200, 3600],
  [800, 2600],
  [2000, 1600],
  [5000, 700],
  [10000, 200],
  [20000, 0],
];

/** Score floors for getting the geography right even when the pin is loose. */
const SAME_COUNTRY_FLOOR = 3000;
const SAME_CONTINENT_FLOOR = 1200;

export function distanceScore(distanceKm: number): number {
  if (distanceKm <= CURVE[0]![0]) return MAX_DROP_SCORE;
  for (let i = 1; i < CURVE.length; i++) {
    const [d1, s1] = CURVE[i]!;
    if (distanceKm <= d1) {
      const [d0, s0] = CURVE[i - 1]!;
      const t = (Math.log(distanceKm) - Math.log(d0)) / (Math.log(d1) - Math.log(d0));
      return Math.round(s0 + (s1 - s0) * t);
    }
  }
  return 0;
}

export type ScoreBand =
  | "pinpoint"
  | "street"
  | "city"
  | "country"
  | "continent"
  | "far";

export const BAND_LABEL: Record<ScoreBand, string> = {
  pinpoint: "Pinpoint",
  street: "Same street",
  city: "Right city",
  country: "Right country",
  continent: "Right continent",
  far: "Way off",
};

export type GuessScore = {
  score: number;
  distanceKm: number;
  band: ScoreBand;
  /** Individual components, so the result screen can explain the number. */
  components: {
    distance: number;
    floor: number;
    floorReason: "country" | "continent" | null;
  };
};

type CountryLike = { code: string; continent: string } | null | undefined;

/** Evaluate a pin guess: distance curve, lifted by geographic credit floors. */
export function scoreGuess(input: {
  guess: { lat: number; lng: number };
  actual: { lat: number; lng: number };
  guessCountry?: CountryLike;
  actualCountry?: CountryLike;
}): GuessScore {
  const distanceKm = haversineKm(input.guess, input.actual);
  const distance = distanceScore(distanceKm);

  const sameCountry =
    !!input.guessCountry && !!input.actualCountry && input.guessCountry.code === input.actualCountry.code;
  const sameContinent =
    !!input.guessCountry &&
    !!input.actualCountry &&
    input.guessCountry.continent === input.actualCountry.continent;

  const floor = sameCountry ? SAME_COUNTRY_FLOOR : sameContinent ? SAME_CONTINENT_FLOOR : 0;
  const floorReason = sameCountry ? "country" : sameContinent ? "continent" : null;
  const score = Math.max(distance, floor);

  const band: ScoreBand =
    distanceKm <= 0.15
      ? "pinpoint"
      : distanceKm <= 1
        ? "street"
        : distanceKm <= 25
          ? "city"
          : sameCountry
            ? "country"
            : sameContinent
              ? "continent"
              : "far";

  return { score, distanceKm, band, components: { distance, floor, floorReason } };
}

/**
 * Four-choice mode: a correct pick is full marks, a near miss earns partial
 * credit scaled by how far the picked country actually is from the answer.
 */
export function scoreCountryPick(separationKm: number, correct: boolean): number {
  if (correct) return MAX_DROP_SCORE;
  return Math.round(Math.max(0, 1800 * Math.exp(-separationKm / 1200) - 100));
}

export function formatDistance(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 100) return `${km.toFixed(1)} km`;
  return `${Math.round(km).toLocaleString()} km`;
}
