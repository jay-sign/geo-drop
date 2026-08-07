/**
 * City reference data for tight-scope rounds.
 *
 * When every drop lands in one country, "which country is this?" is not a
 * question. The round instead asks which city the player is nearest to, using a
 * trimmed GeoNames set (top ~70 places per country, population 15k+) that is
 * fetched once, on demand, and only when a tight scope is actually played.
 */

export type Place = { name: string; code: string; lat: number; lng: number; pop: number };

type Raw = Record<string, [string, number, number, number][]>;

let citiesPromise: Promise<Raw | null> | null = null;

export function loadCities(): Promise<Raw | null> {
  citiesPromise ??= fetch("/data/cities.json")
    .then((r) => (r.ok ? (r.json() as Promise<Raw>) : null))
    .catch(() => null);
  return citiesPromise;
}

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = (a.lat - b.lat) * 111;
  const dLng = (a.lng - b.lng) * 111 * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  return Math.hypot(dLat, dLng);
}

export async function citiesFor(codes: string[]): Promise<Place[]> {
  const raw = await loadCities();
  if (!raw) return [];
  const out: Place[] = [];
  for (const code of codes) {
    for (const [name, lat, lng, pop] of raw[code] ?? []) {
      out.push({ name, code, lat, lng, pop });
    }
  }
  return out;
}

export type CityQuestion = { answer: Place; options: Place[]; distanceKm: number };

/**
 * The nearest city to a drop, plus plausible decoys.
 *
 * Decoys are drawn from a ring around the answer: far enough that the choice is
 * unambiguous, near enough that it is a real decision. Big, well-known places
 * are preferred so a player has a fighting chance of recognising the answer.
 */
export async function buildCityQuestion(
  point: { lat: number; lng: number },
  codes: string[],
  count: number,
): Promise<CityQuestion | null> {
  const pool = await citiesFor(codes);
  if (pool.length < 3) return null;

  const ranked = pool
    .map((p) => ({ p, d: km(point, p) }))
    .sort((a, b) => a.d - b.d);
  const answer = ranked[0]!;

  // A decoy must be clearly a different place, and shouldn't be a village
  // nobody could name — weight the shortlist toward recognisable towns.
  const MIN_SEPARATION = Math.max(30, answer.d * 0.8);
  const candidates = ranked
    .slice(1)
    .filter((r) => km(answer.p, r.p) > MIN_SEPARATION)
    .sort((a, b) => km(answer.p, a.p) - km(answer.p, b.p));

  const need = Math.max(1, count - 1);
  const shortlist = candidates.slice(0, Math.max(need * 4, 12));
  // Bias the pick toward larger places without making it deterministic.
  const weighted = shortlist
    .map((r) => ({ r, k: Math.random() / Math.log10(Math.max(20000, r.p.pop)) }))
    .sort((a, b) => a.k - b.k)
    .map((w) => w.r);

  const decoys = weighted.slice(0, need).map((r) => r.p);
  if (decoys.length < need) return null;

  const options = [answer.p, ...decoys];
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [options[i]!, options[j]!] = [options[j]!, options[i]!];
  }
  return { answer: answer.p, options, distanceKm: answer.d };
}
