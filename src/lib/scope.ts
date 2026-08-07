/**
 * Play scope — where in the world drops are allowed to land.
 *
 * A scope narrows three separate things at once: which candidates the sampler
 * generates, how the guessing map is framed and bounded, and how tight the
 * scoring curve is (guessing inside one country should demand city-level
 * precision, not "right continent").
 */

import { CHOICE_COUNTRIES, countryByCode, type Country } from "./countries";

export type Bounds = [[number, number], [number, number]]; // [[south, west], [north, east]]

export type PlayScope =
  | { kind: "world" }
  | { kind: "continent"; continent: string }
  | { kind: "countries"; codes: string[] };

export const WORLD_SCOPE: PlayScope = { kind: "world" };

/** Rough framing boxes for each continent, used before real outlines load. */
export const CONTINENT_BOUNDS: Record<string, Bounds> = {
  Europe: [
    [34.5, -25],
    [71.5, 46],
  ],
  Asia: [
    [-11, 25],
    [73, 150],
  ],
  Africa: [
    [-35.5, -19],
    [38, 52],
  ],
  "North America": [
    [7, -168],
    [72, -52],
  ],
  "South America": [
    [-56, -82],
    [13.5, -34],
  ],
  Oceania: [
    [-48, 110],
    [1, 180],
  ],
};

export const CONTINENTS = Object.keys(CONTINENT_BOUNDS);

/** Countries offered in the picker: only places with real Street View value. */
export const PICKABLE_COUNTRIES: Country[] = [
  ...new Map(CHOICE_COUNTRIES.map((c) => [c.code, c])).values(),
].sort((a, b) => a.name.localeCompare(b.name));

export function scopeKey(scope: PlayScope): string {
  if (scope.kind === "world") return "world";
  if (scope.kind === "continent") return `continent:${scope.continent}`;
  return `countries:${[...scope.codes].sort().join(",")}`;
}

export function scopeCountries(scope: PlayScope): Country[] {
  if (scope.kind === "world") return [];
  if (scope.kind === "continent")
    return CHOICE_COUNTRIES.filter((c) => c.continent === scope.continent);
  return scope.codes.map((c) => countryByCode(c)).filter((c): c is Country => !!c);
}

export function scopeLabel(scope: PlayScope): string {
  if (scope.kind === "world") return "Whole world";
  if (scope.kind === "continent") return scope.continent;
  const names = scopeCountries(scope).map((c) => c.name);
  if (names.length === 0) return "Whole world";
  if (names.length === 1) return names[0]!;
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  return `${names[0]} +${names.length - 1} more`;
}

export function scopeShortLabel(scope: PlayScope): string {
  if (scope.kind === "world") return "World";
  if (scope.kind === "continent") return scope.continent;
  const n = scope.codes.length;
  return n === 1 ? (scopeCountries(scope)[0]?.name ?? "Custom") : `${n} countries`;
}

/** Immediate, approximate framing. Real outlines refine this once loaded. */
export function approximateBounds(scope: PlayScope): Bounds | null {
  if (scope.kind === "world") return null;
  if (scope.kind === "continent") return CONTINENT_BOUNDS[scope.continent] ?? null;
  const list = scopeCountries(scope);
  if (!list.length) return null;
  let s = 90;
  let n = -90;
  let w = 180;
  let e = -180;
  for (const c of list) {
    s = Math.min(s, c.lat - 5);
    n = Math.max(n, c.lat + 5);
    w = Math.min(w, c.lng - 6);
    e = Math.max(e, c.lng + 6);
  }
  return [
    [Math.max(-85, s), Math.max(-180, w)],
    [Math.min(85, n), Math.min(180, e)],
  ];
}

/** Diagonal size of a scope in km — the basis for the scoring curve's tightness. */
export function boundsSpanKm(bounds: Bounds | null): number {
  if (!bounds) return 20000;
  const [[s, w], [n, e]] = bounds;
  const dLat = (n - s) * 111;
  const midLat = ((n + s) / 2) * (Math.PI / 180);
  const dLng = (e - w) * 111 * Math.cos(midLat);
  return Math.max(60, Math.hypot(dLat, dLng));
}

/**
 * How much to compress the distance→score curve. A world game keeps the classic
 * curve; a single-country game shrinks it so only genuinely local pins max out.
 */
export function scopeScale(spanKm: number): number {
  return Math.min(1, Math.max(0.05, spanKm / 16000));
}
