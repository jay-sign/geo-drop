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

/* ------------------------------------------------------------------ *
 * Country shapes: bounding boxes, areas and in-polygon sampling.
 * Used by scoped play so drops land inside the countries you picked and
 * the guessing map can frame exactly that area.
 * ------------------------------------------------------------------ */

export type Shape = {
  code: string;
  name: string;
  polys: Ring[][];
  /** [south, west, north, east] */
  bbox: [number, number, number, number];
  /** Rough km² — used to weight which selected country a drop lands in. */
  area: number;
  features: Feature[];
};

let shapesPromise: Promise<Map<string, Shape>> | null = null;

function ringArea(ring: Ring): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  }
  return Math.abs(a) / 2;
}

/** Country outlines indexed by ISO code, built once per session. */
export async function countryShapes(): Promise<Map<string, Shape>> {
  shapesPromise ??= loadBorders().then((geo) => {
    const map = new Map<string, Shape>();
    for (const f of geo?.features ?? []) {
      const country = toCountry(f.properties?.name);
      const g = f.geometry;
      if (!country || !g) continue;
      const polys: Ring[][] =
        g.type === "Polygon"
          ? [g.coordinates as Ring[]]
          : g.type === "MultiPolygon"
            ? (g.coordinates as Ring[][])
            : [];
      if (!polys.length) continue;
      const existing = map.get(country.code);
      const shape: Shape = existing ?? {
        code: country.code,
        name: country.name,
        polys: [],
        bbox: [90, 180, -90, -180],
        area: 0,
        features: [],
      };
      shape.features.push(f);
      for (const poly of polys) {
        shape.polys.push(poly);
        const outer = poly[0]!;
        let degArea = ringArea(outer);
        for (let i = 1; i < poly.length; i++) degArea -= ringArea(poly[i]!);
        for (const [x, y] of outer) {
          shape.bbox[0] = Math.min(shape.bbox[0], y);
          shape.bbox[1] = Math.min(shape.bbox[1], x);
          shape.bbox[2] = Math.max(shape.bbox[2], y);
          shape.bbox[3] = Math.max(shape.bbox[3], x);
        }
        const midLat = ((shape.bbox[0] + shape.bbox[2]) / 2) * (Math.PI / 180);
        shape.area += Math.max(0, degArea) * 111 * 111 * Math.cos(midLat);
      }
      map.set(country.code, shape);
    }
    return map;
  });
  return shapesPromise;
}

/** Tight framing box around a set of countries, from their real outlines. */
export async function boundsForCountries(
  codes: string[],
): Promise<[[number, number], [number, number]] | null> {
  const shapes = await countryShapes();
  let s = 90;
  let w = 180;
  let n = -90;
  let e = -180;
  let hit = false;
  for (const code of codes) {
    const shape = shapes.get(code);
    if (!shape) continue;
    hit = true;
    s = Math.min(s, shape.bbox[0]);
    w = Math.min(w, shape.bbox[1]);
    n = Math.max(n, shape.bbox[2]);
    e = Math.max(e, shape.bbox[3]);
  }
  if (!hit) return null;
  return [
    [s, w],
    [n, e],
  ];
}

/** GeoJSON of the selected countries, for highlighting them on the map. */
export async function featuresForCountries(codes: string[]): Promise<Collection | null> {
  const shapes = await countryShapes();
  const features = codes.flatMap((c) => shapes.get(c)?.features ?? []);
  return features.length ? { features } : null;
}

/**
 * A random point that genuinely lies inside one of the given countries.
 * Rejection sampling against the real outline: never a bounding-box point in
 * the sea or in a neighbour.
 */
export async function sampleInCountries(
  codes: string[],
): Promise<{ lat: number; lng: number; region: string } | null> {
  const shapes = await countryShapes();
  const pool = codes.map((c) => shapes.get(c)).filter((s): s is Shape => !!s);
  if (!pool.length) return null;
  // Area^0.6 keeps giant countries dominant but not overwhelming in a mixed set.
  const weights = pool.map((s) => Math.pow(Math.max(1, s.area), 0.6));
  const total = weights.reduce((a, b) => a + b, 0);

  for (let attempt = 0; attempt < 400; attempt++) {
    let t = Math.random() * total;
    let idx = 0;
    for (let i = 0; i < pool.length; i++) {
      t -= weights[i]!;
      if (t <= 0) {
        idx = i;
        break;
      }
    }
    const shape = pool[idx]!;
    const [s, w, n, e] = shape.bbox;
    const sin0 = Math.sin((s * Math.PI) / 180);
    const sin1 = Math.sin((n * Math.PI) / 180);
    const lat = (Math.asin(sin0 + Math.random() * (sin1 - sin0)) * 180) / Math.PI;
    const lng = w + Math.random() * (e - w);
    if (shape.polys.some((p) => inPolygon(p, lng, lat)))
      return { lat, lng, region: shape.name };
  }
  return null;
}
