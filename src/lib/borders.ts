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
      const match = countryByName(f.properties?.name);
      if (match) return match;
    }
  }
  return nearestCountry({ lat: point.lat, lng });
}
