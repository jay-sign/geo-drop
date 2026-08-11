/**
 * Turns raw nearby OSM features into ranked, honestly-labelled clues.
 *
 * The rule the whole card rests on: every clue carries a real distance and
 * bearing from the panorama, and its band states exactly how strong a claim we
 * are making — "you saw this" versus "this was a short drive away".
 */

import brandsData from "./data/brands.json";
import countriesData from "./data/countries.json";
import {
  BAND_WEIGHT,
  bandFor,
  bearingDegrees,
  clockDirection,
  describeDirection,
  detectScript,
  distanceMeters,
  formatDistance,
  latinAccentHint,
  relativeHeading,
} from "./geometry";
import type { NearbyFeature } from "./photon.server";
import type { ClueKind, CountryFact, DossierClue } from "../dossier-types";

const BRANDS = brandsData as Record<string, string[]>;
const COUNTRIES = countriesData as unknown as Record<
  string,
  {
    name?: string | null;
    side?: string | null;
    langs?: string[] | null;
    currency?: string[] | null;
    region?: string | null;
    tld?: string | null;
  }
>;

/** Chains present in this many countries or fewer are worth calling out. */
const MAX_BRAND_SPREAD = 4;

export function lookupBrand(name: string): string[] | null {
  const key = name.trim().toLowerCase();
  if (key.length < 3) return null;
  return BRANDS[key] ?? null;
}

type Classified = { kind: ClueKind; label: string; base: number };

/** What sort of clue an OSM key/value pair represents, and how telling it is. */
function classify(key: string, value: string): Classified | null {
  const kv = `${key}=${value}`;
  if (key === "shop") return { kind: "brand", label: "Shop", base: 0.45 };
  if (kv === "amenity=pharmacy") return { kind: "brand", label: "Pharmacy", base: 0.5 };
  if (kv === "amenity=fuel") return { kind: "brand", label: "Petrol station", base: 0.55 };
  if (kv === "amenity=bank" || kv === "amenity=atm")
    return { kind: "brand", label: "Bank", base: 0.5 };
  if (kv === "amenity=restaurant" || kv === "amenity=cafe" || kv === "amenity=fast_food")
    return { kind: "brand", label: "Food", base: 0.4 };
  if (kv === "amenity=place_of_worship")
    return { kind: "worship", label: "Place of worship", base: 0.6 };
  if (key === "railway" || kv === "highway=bus_stop" || kv === "amenity=bus_station")
    return { kind: "transport", label: "Transport", base: 0.42 };
  if (kv === "amenity=police" || kv === "amenity=townhall" || kv === "office=government")
    return { kind: "civic", label: "Civic building", base: 0.45 };
  if (kv === "amenity=school" || kv === "amenity=university" || kv === "amenity=hospital")
    return { kind: "civic", label: "Institution", base: 0.35 };
  if (key === "natural" || kv === "leisure=park" || key === "waterway")
    return { kind: "nature", label: "Landscape", base: 0.3 };
  if (key === "highway") return { kind: "place", label: "Street", base: 0.3 };
  if (key === "place") return { kind: "place", label: "Place", base: 0.28 };
  if (key === "tourism" || key === "historic")
    return { kind: "place", label: "Landmark", base: 0.5 };
  return null;
}

function countryName(cc: string | null): string | null {
  if (!cc) return null;
  return COUNTRIES[cc]?.name ?? null;
}

function brandDetail(codes: string[], label: string): string {
  const names = codes.map((c) => countryName(c) ?? c.toUpperCase());
  if (names.length === 1) return `This ${label.toLowerCase()} chain only exists in ${names[0]}.`;
  return `This chain only operates in ${names.slice(0, 3).join(", ")}.`;
}

/**
 * Builds the ranked clue list for a drop.
 *
 * `heading` is where the camera was pointing, which is what lets us separate
 * "in frame" from "you'd have had to turn around".
 */
export function assembleClues(
  features: NearbyFeature[],
  origin: { lat: number; lng: number; heading: number },
): DossierClue[] {
  const clues: DossierClue[] = [];
  const seen = new Set<string>();
  let languageDone = false;

  const scored = features
    .map((f) => {
      const distanceM = distanceMeters(origin.lat, origin.lng, f.lat, f.lng);
      const bearing = bearingDegrees(origin.lat, origin.lng, f.lat, f.lng);
      const relative = relativeHeading(bearing, origin.heading);
      return { f, distanceM, bearing, relative, band: bandFor(distanceM, relative) };
    })
    .filter((x) => x.band !== null)
    .sort((a, b) => a.distanceM - b.distanceM);

  for (const item of scored) {
    const { f, distanceM, bearing, relative } = item;
    const band = item.band!;
    if (!f.name) continue;

    const where = `${formatDistance(distanceM)} · ${clockDirection(relative)}`;

    // A named thing in a non-Latin script is the single most readable tell there
    // is, so the first one we meet becomes a language clue in its own right.
    if (!languageDone) {
      const script = detectScript(f.name);
      const accent = script ? null : latinAccentHint(f.name);
      if (script || accent) {
        languageDone = true;
        clues.push({
          kind: "language",
          title: f.name,
          detail: script
            ? `Written in ${script} — read the signs before anything else.`
            : `Those accents point to ${accent}.`,
          band,
          distanceM,
          bearing,
          relative,
          lat: f.lat,
          lng: f.lng,
          power: Math.min(0.97, (script ? 0.92 : 0.62) * BAND_WEIGHT[band] + 0.25),
        });
      }
    }

    const cls = classify(f.key, f.value);
    if (!cls) continue;

    const dedupe = `${f.name.toLowerCase()}|${cls.kind}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);

    const codes = lookupBrand(f.name);
    const isBrand = !!codes && codes.length <= MAX_BRAND_SPREAD;
    const power = isBrand
      ? Math.min(0.99, (1 - (codes!.length - 1) * 0.16) * BAND_WEIGHT[band] + 0.22)
      : cls.base * BAND_WEIGHT[band];

    clues.push({
      kind: isBrand ? "brand" : cls.kind,
      title: f.name,
      detail: isBrand
        ? brandDetail(codes!, cls.label)
        : `${cls.label} ${describeDirection(relative)}.`,
      band,
      distanceM,
      bearing,
      relative,
      lat: f.lat,
      lng: f.lng,
      power,
      ...(isBrand ? { countries: codes! } : {}),
      // `where` is rebuilt in the UI so it can wrap; kept out of `detail`.
    });
    void where;
  }

  return clues.sort((a, b) => b.power - a.power).slice(0, 8);
}

/** General country meta — always labelled as general, never as something you saw. */
export function countryFacts(cc: string | null): CountryFact[] {
  if (!cc) return [];
  const m = COUNTRIES[cc];
  if (!m) return [];
  const facts: CountryFact[] = [];
  if (m.side) facts.push({ label: "Drives on the", value: m.side });
  if (m.langs?.length) facts.push({ label: "Language", value: m.langs.join(", ") });
  if (m.currency?.length) facts.push({ label: "Currency", value: m.currency[0]! });
  if (m.region) facts.push({ label: "Region", value: m.region });
  if (m.tld) facts.push({ label: "Domain", value: m.tld });
  return facts;
}

export { countryName };
