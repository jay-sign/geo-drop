/**
 * Country lookup by actual borders.
 *
 * Centroid-nearest guessing is badly wrong near dense borders (a pin in Punjab,
 * India reads as Pakistan because Pakistan's centroid is closer). We instead run
 * a real point-in-polygon test against the same Natural Earth outlines the map
 * already draws, and only fall back to centroids when a point misses every
 * polygon (small states missing from the 110m set, or a click at sea).
 */

import { countryByName, nearestCountry, type Country } from "./countries";

const BORDERS_URL =
  "https://cdn.jsdelivr.net/gh/johan/world.geo.json@master/countries.geo.json";

type Feature = {
  properties?: { name?: string };
  geometry?: { type: string; coordinates: unknown };
};
type Collection = { features?: Feature[] };

let bordersPromise: Promise<Collection | null> | null = null;

/** Natural Earth 110m country outlines, fetched once and shared per session. */
export function loadBorders(): Promise<Collection | null> {
  bordersPromise ??= fetch(BORDERS_URL)
    .then((r) => (r.ok ? (r.json() as Promise<Collection>) : null))
    .catch(() => null);
  return bordersPromise;
}

type Ring = [number, number][];

/** Ray casting on a single ring in lon/lat space. */
function inRing(ring: Ring, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]![0];
    const yi = ring[i]![1];
    const xj = ring[j]![0];
    const yj = ring[j]![1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A polygon is an outer ring plus holes. */
function inPolygon(poly: Ring[], x: number, y: number): boolean {
  if (!poly.length || !inRing(poly[0]!, x, y)) return false;
  for (let i = 1; i < poly.length; i++) if (inRing(poly[i]!, x, y)) return false;
  return true;
}

function hitsFeature(f: Feature, x: number, y: number): boolean {
  const g = f.geometry;
  if (!g) return false;
  if (g.type === "Polygon") return inPolygon(g.coordinates as Ring[], x, y);
  if (g.type === "MultiPolygon")
    return (g.coordinates as Ring[][]).some((p) => inPolygon(p, x, y));
  return false;
}

/** Natural Earth names that differ from our ISO-style country list. */
const ALIASES: Record<string, string> = {
  "the bahamas": "Bahamas",
  brunei: "Brunei Darussalam",
  "ivory coast": "Côte d'Ivoire",
  "democratic republic of the congo": "Congo DRC",
  "republic of the congo": "Congo",
  "northern cyprus": "Cyprus",
  "guinea bissau": "Guinea-Bissau",
  macedonia: "North Macedonia",
  russia: "Russian Federation",
  "republic of serbia": "Serbia",
  swaziland: "Eswatini",
  "east timor": "Timor-Leste",
  "united republic of tanzania": "Tanzania",
  "united states of america": "United States",
};

function toCountry(name: string | undefined): Country | null {
  if (!name) return null;
  return countryByName(ALIASES[name.toLowerCase()] ?? name);
}

/**
 * Resolve which country a coordinate falls inside. Async because the outline
 * set is fetched lazily; resolves instantly on every call after the first.
 */
export async function countryAtPoint(point: {
  lat: number;
  lng: number;
}): Promise<Country | null> {
  const lng = ((((point.lng + 180) % 360) + 360) % 360) - 180;
  const geo = await loadBorders();
  if (geo?.features) {
    for (const f of geo.features) {
      if (!hitsFeature(f, lng, point.lat)) continue;
      const match = toCountry(f.properties?.name);
      if (match) return match;
    }
  }
  return nearestCountry({ lat: point.lat, lng });
}

/* -------------------------------------------------------------------------- */
/*  Scoped play: real country geometry for sampling, framing and highlighting  */
/* -------------------------------------------------------------------------- */

/** One country's outlines: a list of polygons, each an outer ring plus holes. */
export type CountryShape = { code: string; name: string; polys: Ring[][] };

/** Countries missing from the 110m set get a small box around their centroid. */
function boxShape(c: Country, halfDeg = 0.35): CountryShape {
  const ring: Ring = [
    [c.lng - halfDeg, c.lat - halfDeg],
    [c.lng + halfDeg, c.lat - halfDeg],
    [c.lng + halfDeg, c.lat + halfDeg],
    [c.lng - halfDeg, c.lat + halfDeg],
  ];
  return { code: c.code, name: c.name, polys: [[ring]] };
}

const shapeCache = new Map<string, CountryShape>();

/** Outlines for a set of ISO codes, in the order requested. */
export async function shapesForCountries(countries: Country[]): Promise<CountryShape[]> {
  const geo = await loadBorders();
  if (geo?.features && shapeCache.size === 0) {
    for (const f of geo.features) {
      const match = toCountry(f.properties?.name);
      const g = f.geometry;
      if (!match || !g) continue;
      const polys: Ring[][] =
        g.type === "Polygon"
          ? [g.coordinates as Ring[]]
          : g.type === "MultiPolygon"
            ? (g.coordinates as Ring[][])
            : [];
      if (!polys.length) continue;
      const existing = shapeCache.get(match.code);
      // A few ISO codes appear as several features (mainland + territories).
      if (existing) existing.polys.push(...polys);
      else shapeCache.set(match.code, { code: match.code, name: match.name, polys });
    }
  }
  return countries.map((c) => shapeCache.get(c.code) ?? boxShape(c));
}

/** Signed-area magnitude of a ring, weighted for latitude, as a sampling weight. */
function ringWeight(ring: Ring): number {
  let a = 0;
  let latSum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
    latSum += ring[i]![1];
  }
  const meanLat = ring.length ? latSum / ring.length : 0;
  return Math.abs(a / 2) * Math.max(0.15, Math.cos((meanLat * Math.PI) / 180));
}

function ringBox(ring: Ring): [number, number, number, number] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of ring) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

export type ScopeGeometry = {
  shapes: CountryShape[];
  /** Polygon picker, pre-weighted by area so big countries dominate fairly. */
  picks: { poly: Ring[]; box: [number, number, number, number]; weight: number }[];
  totalWeight: number;
  /** Longitude frame centre, so antimeridian scopes (Oceania, Russia) stay whole. */
  ref: number;
  bounds: [[number, number], [number, number]];
  spanKm: number;
};

/** Shift a longitude into the half-open window centred on `ref`. */
export function nearLng(lng: number, ref: number): number {
  let v = lng;
  while (v - ref > 180) v -= 360;
  while (ref - v > 180) v += 360;
  return v;
}

export function buildScopeGeometry(shapes: CountryShape[], centroids: Country[]): ScopeGeometry {
  // Frame the scope around its own countries so Fiji or Russia don't smear the
  // whole planet into the bounding box.
  const ref = centroids.length
    ? (() => {
        const base = centroids[0]!.lng;
        const mean =
          centroids.reduce((s, c) => s + nearLng(c.lng, base), 0) / centroids.length;
        return mean;
      })()
    : 0;

  const picks: ScopeGeometry["picks"] = [];
  let lat0 = Infinity;
  let lat1 = -Infinity;
  let lng0 = Infinity;
  let lng1 = -Infinity;

  for (const s of shapes) {
    for (const poly of s.polys) {
      const outer = poly[0];
      if (!outer?.length) continue;
      const shifted: Ring = outer.map(([x, y]) => [nearLng(x, ref), y]);
      const box = ringBox(shifted);
      const weight = ringWeight(shifted);
      // Skip specks: a 110m outline of a rock adds noise, not playable roads.
      if (weight < 0.0004) continue;
      picks.push({ poly, box, weight });
      if (box[1] < lat0) lat0 = box[1];
      if (box[3] > lat1) lat1 = box[3];
      if (box[0] < lng0) lng0 = box[0];
      if (box[2] > lng1) lng1 = box[2];
    }
  }

  if (!picks.length) {
    lat0 = -60;
    lat1 = 75;
    lng0 = -180;
    lng1 = 180;
  }

  const totalWeight = picks.reduce((s, p) => s + p.weight, 0) || 1;
  const midLat = (lat0 + lat1) / 2;
  const spanKm = Math.hypot(
    (lat1 - lat0) * 111,
    (lng1 - lng0) * 111 * Math.cos((midLat * Math.PI) / 180),
  );

  return {
    shapes,
    picks,
    totalWeight,
    ref,
    bounds: [
      [lat0, lng0],
      [lat1, lng1],
    ],
    spanKm,
  };
}

/** A uniformly random point inside the scope, or null if rejection kept missing. */
export function samplePointInScope(geo: ScopeGeometry): { lat: number; lng: number } | null {
  for (let attempt = 0; attempt < 400; attempt++) {
    let t = Math.random() * geo.totalWeight;
    let chosen = geo.picks[0];
    for (const p of geo.picks) {
      t -= p.weight;
      if (t <= 0) {
        chosen = p;
        break;
      }
    }
    if (!chosen) return null;
    const [x0, y0, x1, y1] = chosen.box;
    const lng = x0 + Math.random() * (x1 - x0);
    const lat = y0 + Math.random() * (y1 - y0);
    // Test against the unshifted ring so holes and the ±180 seam behave.
    const raw = ((((lng + 180) % 360) + 360) % 360) - 180;
    if (inPolygon(chosen.poly, raw, lat)) return { lat, lng: raw };
  }
  return null;
}

/** Point-in-scope test used to reject panoramas that snapped across a border. */
export function pointInScope(geo: ScopeGeometry, lat: number, lng: number): boolean {
  const raw = ((((lng + 180) % 360) + 360) % 360) - 180;
  return geo.picks.some((p) => inPolygon(p.poly, raw, lat));
}
