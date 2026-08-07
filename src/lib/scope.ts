/**
 * Play scope: which slice of the planet a game draws its drops from.
 *
 * A scope drives four things at once — where drops are sampled, how the map is
 * framed and masked, how the pin is scored (a 300 km miss inside Portugal is a
 * disaster; across the world it is nothing), and what the multiple-choice
 * question can sensibly ask.
 */

import { CHOICE_COUNTRIES, countryByCode, type Country } from "@/lib/countries";
import {
  buildScopeGeometry,
  shapesForCountries,
  type ScopeGeometry,
} from "@/lib/borders";

export type Scope =
  | { kind: "world" }
  | { kind: "continent"; id: string }
  | { kind: "countries"; codes: string[] };

export const WORLD_SCOPE: Scope = { kind: "world" };

export const CONTINENTS = [
  "Europe",
  "Asia",
  "Africa",
  "North America",
  "South America",
  "Oceania",
] as const;

/**
 * Countries with enough Street View coverage to be worth offering as a scope.
 * Sampling a country with no imagery would spin forever, so the picker only
 * lists places a drop can actually land.
 */
export const COVERED_CODES = new Set(
  ("AD AE AL AR AT AU BD BE BG BO BR BT BW CA CH CL CO CR CW CZ DE DK DO EC EE EG ES FI FR GB GH GR GT HK HR HU ID IE IL IN IS IT JO JP KE KG KH KR LA LK LT LU LV MC MD ME MK MN MO MT MX MY NG NL NO NZ PE PH PL PT RO RS RU SE SG SI SK SM SN SZ TH TN TR TW UA UG US UY VN ZA")
    .split(" ")
    .filter(Boolean),
);

/** Every country the scope picker can offer, alphabetical. */
export const SCOPE_COUNTRIES: Country[] = CHOICE_COUNTRIES.filter((c) =>
  COVERED_CODES.has(c.code),
).sort((a, b) => a.name.localeCompare(b.name));

export function scopeCountries(scope: Scope): Country[] {
  if (scope.kind === "world") return [];
  if (scope.kind === "continent")
    return SCOPE_COUNTRIES.filter((c) => c.continent === scope.id);
  return scope.codes
    .map((code) => countryByCode(code))
    .filter((c): c is Country => !!c);
}

export function scopeKey(scope: Scope): string {
  if (scope.kind === "world") return "world";
  if (scope.kind === "continent") return `continent:${scope.id}`;
  return `countries:${[...scope.codes].sort().join(",")}`;
}

export function scopeLabel(scope: Scope): string {
  if (scope.kind === "world") return "The whole world";
  if (scope.kind === "continent") return scope.id;
  const list = scopeCountries(scope);
  if (!list.length) return "The whole world";
  if (list.length === 1) return list[0]!.name;
  if (list.length === 2) return `${list[0]!.name} & ${list[1]!.name}`;
  return `${list[0]!.name} +${list.length - 1} more`;
}

export function scopeShortLabel(scope: Scope): string {
  if (scope.kind === "world") return "World";
  if (scope.kind === "continent") return scope.id;
  const list = scopeCountries(scope);
  if (list.length === 1) return list[0]!.name;
  return `${list.length} countries`;
}

/**
 * What the multiple-choice round should ask. Naming the country is pointless
 * once every drop shares one, so tight scopes switch to naming the nearest city.
 */
export type QuestionKind = "country" | "city";

export function questionKind(scope: Scope): QuestionKind {
  const list = scopeCountries(scope);
  return list.length > 0 && list.length <= 2 ? "city" : "country";
}

const geometryCache = new Map<string, Promise<ScopeGeometry | null>>();

/** Outlines, bounds and a sampler for a scope; null for the whole world. */
export function scopeGeometry(scope: Scope): Promise<ScopeGeometry | null> {
  if (scope.kind === "world") return Promise.resolve(null);
  const key = scopeKey(scope);
  const cached = geometryCache.get(key);
  if (cached) return cached;
  const list = scopeCountries(scope);
  const promise = list.length
    ? shapesForCountries(list)
        .then((shapes) => buildScopeGeometry(shapes, list))
        .catch(() => null)
    : Promise.resolve(null);
  geometryCache.set(key, promise);
  return promise;
}

/** Diagonal of the playable area, used to rescale the pin-mode score curve. */
export const WORLD_SPAN_KM = 20000;
