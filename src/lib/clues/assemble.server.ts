/**
 * Turns raw nearby OSM data into ranked, honestly-labelled clues.
 *
 * Two kinds of evidence go in. Things you could have walked to (a chain only
 * found in one country, a temple, a station) come from Photon. The tells an
 * expert actually reads off a scene — which side of the road, mph or km/h, the
 * road-numbering scheme, the dialling code on a shop sign — come from raw OSM
 * tags via Overpass.
 *
 * Ranking is a single rule, not a pile of hand-tuned weights: how many countries
 * stay possible once you have seen this? A "+81" on a signboard leaves one, a
 * bus stop leaves all of them, so the bus stop never makes the card.
 */

import brandsData from "./data/brands.json";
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
import {
  COUNTRIES,
  LEFT_SIDE,
  MPH_COUNTRIES,
  SCRIPT_COUNTRIES,
  countriesForPhone,
  countriesForTld,
  countriesSpeaking,
  countryName,
  gain,
  matchRefScheme,
  nameList,
} from "./meta";
import type { NearbyFeature } from "./photon.server";
import type { OsmObject } from "./overpass.server";
import type { ClueKind, CountryFact, DossierClue } from "../dossier-types";

const BRANDS = brandsData as Record<string, string[]>;

/** Chains present in this many countries or fewer are worth calling out. */
const MAX_BRAND_SPREAD = 4;

/** Below this, a clue is telling you nothing you did not already know. */
const MIN_POWER = 0.12;

export function lookupBrand(name: string): string[] | null {
  const key = name.trim().toLowerCase();
  if (key.length < 3) return null;
  return BRANDS[key] ?? null;
}

/** Latin diacritic hints mapped to the countries they leave standing. */
const ACCENT_COUNTRIES: Record<string, string[]> = {
  Romanian: ["ro", "md"],
  Polish: ["pl"],
  Turkish: ["tr"],
  "Swedish or Finnish": ["se", "fi", "ax"],
  "Danish or Norwegian": ["dk", "no", "fo"],
  "Czech or Slovak": ["cz", "sk"],
  Spanish: ["es", "mx", "ar", "cl", "co", "pe", "uy", "ec", "bo", "py", "cr", "gt", "do"],
  Portuguese: ["pt", "br"],
  Vietnamese: ["vn"],
};

type Classified = { kind: ClueKind; label: string; candidates: number };

/**
 * What sort of clue an OSM key/value pair is, and roughly how many countries it
 * leaves possible on its own. Generic infrastructure sits near the full prior,
 * which is exactly why it sinks to the bottom of the card.
 */
function classify(key: string, value: string): Classified | null {
  const kv = `${key}=${value}`;
  if (key === "shop") return { kind: "brand", label: "Shop", candidates: 150 };
  if (kv === "amenity=pharmacy") return { kind: "brand", label: "Pharmacy", candidates: 150 };
  if (kv === "amenity=fuel") return { kind: "brand", label: "Petrol station", candidates: 150 };
  if (kv === "amenity=bank" || kv === "amenity=atm")
    return { kind: "brand", label: "Bank", candidates: 150 };
  if (kv === "amenity=restaurant" || kv === "amenity=cafe" || kv === "amenity=fast_food")
    return { kind: "brand", label: "Food", candidates: 150 };
  if (kv === "amenity=place_of_worship")
    return { kind: "worship", label: "Place of worship", candidates: 55 };
  if (key === "railway" || kv === "amenity=bus_station" || kv === "highway=bus_stop")
    return { kind: "transport", label: "Transport", candidates: 140 };
  if (kv === "amenity=police" || kv === "amenity=townhall" || kv === "office=government")
    return { kind: "civic", label: "Civic building", candidates: 150 };
  if (kv === "amenity=fire_station" || kv === "amenity=post_office")
    return { kind: "civic", label: "Public service", candidates: 150 };
  if (kv === "amenity=school" || kv === "amenity=university" || kv === "amenity=hospital")
    return { kind: "civic", label: "Institution", candidates: 170 };
  if (kv === "amenity=marketplace") return { kind: "place", label: "Market", candidates: 120 };
  if (key === "natural" || kv === "leisure=park" || key === "waterway")
    return { kind: "nature", label: "Landscape", candidates: 180 };
  if (key === "tourism" || key === "historic")
    return { kind: "place", label: "Landmark", candidates: 120 };
  if (key === "place") return { kind: "place", label: "Place", candidates: 190 };
  return null;
}

/** Photon returns plenty of things nobody could ever have used as a clue. */
function isNoise(f: NearbyFeature): boolean {
  if (!f.name) return true;
  if (f.key === "place" && /^house/.test(f.value)) return true;
  if (f.key === "building" && !/^(temple|church|mosque|cathedral|shrine)$/.test(f.value))
    return true;
  if (f.key === "junction" || f.key === "information" || f.key === "landuse") return true;
  if (f.key === "highway" && f.value !== "bus_stop") return true;
  return false;
}

type Origin = { lat: number; lng: number; heading: number };

function place(o: Origin, lat: number, lng: number) {
  const distanceM = distanceMeters(o.lat, o.lng, lat, lng);
  const bearing = bearingDegrees(o.lat, o.lng, lat, lng);
  const relative = relativeHeading(bearing, o.heading);
  return { distanceM, bearing, relative, band: bandFor(distanceM, relative), lat, lng };
}

/**
 * The tells you read rather than walk to: road markings, numbering, scripts,
 * dialling codes. Each one is still pinned to a real object nearby, so the card
 * can say where it was and the map can show it.
 */
function readClues(osm: OsmObject[], o: Origin, cc: string | null): DossierClue[] {
  const out: DossierClue[] = [];
  const done = new Set<string>();

  const push = (
    kind: ClueKind,
    key: string,
    title: string,
    detail: string,
    countries: string[],
    at: { lat: number; lng: number },
    boost = 1,
  ) => {
    if (done.has(key) || countries.length === 0) return;
    // Kanji-only names read as Chinese, mph tables go stale: if a candidate
    // list excludes where we actually are, drop it *without* burning the slot
    // so a later, better object can still fill it.
    if (cc && !countries.includes(cc)) return;
    done.add(key);
    const p = place(o, at.lat, at.lng);
    out.push({
      kind,
      title,
      detail,
      band: "read",
      distanceM: p.distanceM,
      bearing: p.bearing,
      relative: p.relative,
      lat: p.lat,
      lng: p.lng,
      power: Math.min(0.99, gain(countries.length) * boost),
      narrows: countries.length,
      countries: countries.slice(0, 12),
    });
  };

  // Sorted so the closest evidence wins when several objects say the same thing.
  const sorted = [...osm].sort(
    (a, b) =>
      distanceMeters(o.lat, o.lng, a.lat, a.lng) - distanceMeters(o.lat, o.lng, b.lat, b.lng),
  );

  for (const el of sorted) {
    const t = el.tags;

    const maxspeed = t["maxspeed"];
    if (maxspeed) {
      if (/mph/i.test(maxspeed)) {
        push(
          "meta",
          "speed-unit",
          `Speed limit posted as ${maxspeed}`,
          `Limits in mph, not km/h — that is barely two dozen countries worldwide.`,
          MPH_COUNTRIES,
          el,
        );
      } else if (/^\d+$/.test(maxspeed)) {
        push(
          "meta",
          "speed-unit",
          `Speed limit ${maxspeed} km/h`,
          "Metric limits — rules out the handful of mph countries.",
          Object.keys(COUNTRIES).filter((c) => !MPH_COUNTRIES.includes(c)),
          el,
        );
      }
    }

    const ref = t["ref"] ?? t["nat_ref"];
    if (ref) {
      const scheme = matchRefScheme(ref);
      if (scheme) {
        push(
          "meta",
          "road-ref",
          `Road numbered ${ref}`,
          `${scheme.label} — that shield design belongs to ${nameList(scheme.countries)}.`,
          scheme.countries,
          el,
        );
      }
    }

    const sign = t["traffic_sign"];
    if (sign && /^([a-z]{2}):/i.test(sign)) {
      const code = sign.slice(0, 2).toLowerCase();
      if (COUNTRIES[code]) {
        push(
          "meta",
          "sign-system",
          "Signs follow the national code",
          `Road signs mapped here use the ${countryName(code)} sign system.`,
          [code],
          el,
        );
      }
    }

    const phone = t["phone"] ?? t["contact:phone"];
    if (phone) {
      const hit = countriesForPhone(phone);
      if (hit) {
        push(
          "meta",
          "phone",
          `A phone number starting ${hit.code}`,
          `Dialling code ${hit.code} is ${nameList(hit.countries)} — a sign board would have shown it.`,
          hit.countries,
          el,
        );
      }
    }

    const site = t["website"] ?? t["contact:website"];
    if (site) {
      const tld = site.toLowerCase().match(/https?:\/\/[^/]*?(\.[a-z]{2,3})(?:[:/]|$)/)?.[1];
      if (tld && tld !== ".com" && tld !== ".org" && tld !== ".net") {
        const hit = countriesForTld(tld);
        if (hit.length) {
          push(
            "meta",
            "tld",
            `A ${tld} web address`,
            `Shop signage on a ${tld} domain points at ${nameList(hit)}.`,
            hit,
            el,
          );
        }
      }
    }

    if (t["addr:block_number"]) {
      push(
        "meta",
        "addr-scheme",
        "Addresses numbered by block",
        "Block-based addressing instead of street numbering — an East Asian giveaway.",
        ["jp", "kr"],
        el,
      );
    }

    const religion = t["religion"];
    if (religion && t["amenity"] === "place_of_worship") {
      const spread: Record<string, string[]> = {
        buddhist: ["th", "mm", "kh", "la", "lk", "bt", "jp", "kr", "vn", "mn"],
        shinto: ["jp"],
        hindu: ["in", "np", "lk", "id", "mu", "fj"],
        muslim: [
          "id", "pk", "bd", "eg", "tr", "ir", "ma", "dz", "sa", "my", "sd", "iq",
          "af", "ye", "sy", "tn", "ae", "jo", "kz", "az",
        ],
        sikh: ["in"],
        jewish: ["il"],
      };
      const list = spread[religion.toLowerCase()];
      if (list) {
        push(
          "worship",
          `religion-${religion}`,
          t["name"] || `A ${religion} place of worship`,
          `${religion[0]!.toUpperCase()}${religion.slice(1)} worship narrows this to ${nameList(list)}.`,
          list,
          el,
        );
      }
    }

    // Names in the raw tags are the most reliable script sample we get.
    const name = t["name"];
    if (name) {
      const script = detectScript(name);
      if (script && SCRIPT_COUNTRIES[script]) {
        push(
          "language",
          "script",
          name,
          `Written in ${script} — read the signs before anything else.`,
          SCRIPT_COUNTRIES[script]!,
          el,
        );
      } else if (!script) {
        const accent = latinAccentHint(name);
        if (accent && ACCENT_COUNTRIES[accent]) {
          push(
            "language",
            "script",
            name,
            `Those diacritics read as ${accent}.`,
            ACCENT_COUNTRIES[accent]!,
            el,
          );
        }
      }
    }
  }

  // Driving side is the one tell worth stating even without a tagged exception:
  // it is the first thing a player should have checked, and it halves the world.
  const road = sorted.find((el) => el.tags["highway"]);
  const meta = cc ? COUNTRIES[cc] : null;
  if (meta && road) {
    const side = meta.side;
    const countries =
      side === "left" ? LEFT_SIDE : Object.keys(COUNTRIES).filter((c) => !LEFT_SIDE.includes(c));
    push(
      "meta",
      "driving-side",
      `Traffic drives on the ${side}`,
      side === "left"
        ? "Left-hand traffic — that is only about a third of the world."
        : "Right-hand traffic, which rules out the left-driving third of the world.",
      countries,
      road,
      0.85,
    );
  }

  return out;
}

/** Things you could have walked to and read for yourself. */
function nearbyClues(features: NearbyFeature[], o: Origin, cc: string | null): DossierClue[] {
  const out: DossierClue[] = [];
  const seen = new Set<string>();

  const scored = features
    .filter((f) => !isNoise(f))
    .map((f) => ({ f, ...place(o, f.lat, f.lng) }))
    .filter((x) => x.band !== null)
    .sort((a, b) => a.distanceM - b.distanceM);

  for (const item of scored) {
    const { f, distanceM, bearing, relative } = item;
    const band = item.band!;

    const cls = classify(f.key, f.value);
    if (!cls) continue;

    const dedupe = `${f.name.toLowerCase()}|${cls.kind}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);

    const codes = lookupBrand(f.name);
    // A brand table that disagrees with where we actually are is stale data, not
    // a clue — saying "only in Norway" about a Thai 7-Eleven is worse than silence.
    const isBrand =
      !!codes && codes.length <= MAX_BRAND_SPREAD && (!cc || codes.includes(cc));
    const candidates = isBrand ? codes!.length : cls.candidates;
    const power = gain(candidates) * BAND_WEIGHT[band];
    if (power < MIN_POWER) continue;

    out.push({
      kind: isBrand ? "brand" : cls.kind,
      title: f.name,
      detail: isBrand
        ? `${cls.label} chain that only trades in ${nameList(codes!)}.`
        : `${cls.label} ${describeDirection(relative)}.`,
      band,
      distanceM,
      bearing,
      relative,
      lat: f.lat,
      lng: f.lng,
      power,
      narrows: candidates,
      ...(isBrand ? { countries: codes! } : {}),
    });
  }

  return out;
}

/**
 * Builds the ranked clue list for a drop.
 *
 * `heading` is where the camera was pointing, which is what lets us separate
 * "in frame" from "you'd have had to turn around".
 *
 * Anything whose candidate list excludes the country we are actually in is
 * dropped: a clue that would have pointed you somewhere else is a bug, not a
 * hint, and false confidence is what made the old card feel random.
 */
export function assembleClues(
  features: NearbyFeature[],
  osm: OsmObject[],
  origin: Origin,
  countryCode: string | null,
): DossierClue[] {
  const truthful = (c: DossierClue) =>
    c.power >= MIN_POWER &&
    (!countryCode || !c.countries?.length || c.countries.includes(countryCode));

  const reads = readClues(osm, origin, countryCode)
    .filter(truthful)
    .sort((a, b) => b.power - a.power)
    .slice(0, 5);
  const nearby = nearbyClues(features, origin, countryCode)
    .filter(truthful)
    .sort((a, b) => b.power - a.power)
    .slice(0, 6);

  const titles = new Set(reads.map((c) => c.title.toLowerCase()));
  return [...reads, ...nearby.filter((c) => !titles.has(c.title.toLowerCase()))];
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
  if (m.idd?.length) facts.push({ label: "Dial code", value: m.idd[0]! });
  if (m.region) facts.push({ label: "Region", value: m.region });
  if (m.tld) facts.push({ label: "Domain", value: m.tld });
  return facts;
}

export { countryName, countriesSpeaking, formatDistance, clockDirection };
