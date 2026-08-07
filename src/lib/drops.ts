import { resolveCountry, type Country } from "@/lib/countries";
import { regionsForContinent, sampleFrom, REGIONS } from "@/lib/regions";
import { sampleInCountries } from "@/lib/borders";
import { scopeCountries, type PlayScope } from "@/lib/scope";
import type { PanoData } from "@/lib/streetview-types";

export type Drop = {
  pano: PanoData;
  country: Country | null;
  region: string;
};

const RECENT_KEY = "geodrop:recent";
const RECENT_LIMIT = 100;
/** How far apart two drops must be to feel like different places. */
const RECENT_MIN_KM = 100;
/** Inside a single small country, a 100 km rule would reject almost everything. */
const SCOPED_RECENT_MIN_KM = 12;
/** How many candidates are probed at once; higher = faster drops, more requests. */
const BATCH = 10;
/** Snap radius in metres — wide enough that rural samples still find a road. */
const SNAP_RADIUS = 50000;
/** Scoped play snaps tighter so a drop can't hop the border into a neighbour. */
const SCOPED_SNAP_RADIUS = 20000;
/** A single probe must not stall the whole batch. */
const PROBE_TIMEOUT_MS = 9000;

function readRecent(): [number, number][] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    const parsed = raw ? (JSON.parse(raw) as [number, number][]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function rememberRecent(lat: number, lng: number) {
  if (typeof window === "undefined") return;
  try {
    const next = [[lat, lng] as [number, number], ...readRecent()].slice(0, RECENT_LIMIT);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable — repeats are merely possible, not fatal */
  }
}

function roughKm(a: [number, number], b: [number, number]): number {
  const dLat = (a[0] - b[0]) * 111;
  const dLng = (a[1] - b[1]) * 111 * Math.cos((a[0] * Math.PI) / 180);
  return Math.hypot(dLat, dLng);
}

async function probe(lat: number, lng: number, radius: number): Promise<PanoData | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(`/api/public/sv/pano?lat=${lat}&lng=${lng}&radius=${radius}`, {
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as PanoData & { error?: string };
    if (!data || data.error || !data.panoId) return null;
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function usable(
  pano: PanoData,
  recent: [number, number][],
  seen: Set<string>,
  minKm: number,
): boolean {
  // A drop must sit on a walkable road, not an isolated indoor/photo-sphere capture.
  if (!pano.links || pano.links.length === 0) return false;
  if (seen.has(pano.panoId)) return false;
  return !recent.some((r) => roughKm(r, [pano.lat, pano.lng]) < minKm);
}

/** Does this panorama actually belong to the area the player chose to play in? */
function inScope(scope: PlayScope | null | undefined, country: Country | null): boolean {
  if (!scope || scope.kind === "world") return true;
  if (!country) return false;
  if (scope.kind === "continent") return country.continent === scope.continent;
  return scope.codes.includes(country.code);
}

async function sampleFor(
  scope: PlayScope | null | undefined,
): Promise<{ lat: number; lng: number; region: string } | null> {
  if (!scope || scope.kind === "world") return sampleFrom(REGIONS);
  if (scope.kind === "continent") {
    const pool = regionsForContinent(scope.continent);
    if (pool.length) return sampleFrom(pool);
    // No coverage model for this continent — fall back to its country outlines.
    return sampleInCountries(scopeCountries(scope).map((c) => c.code));
  }
  return sampleInCountries(scope.codes);
}

/**
 * Produce the next drop by sampling random land points inside the chosen play
 * scope and snapping each to the nearest real Street View panorama. Nothing is
 * hand-picked.
 *
 * Sampling is probabilistic, so a single unlucky batch must never surface as a
 * failure to the player: rounds keep going and the constraints relax as we go.
 */
export async function nextDrop(
  seen: Set<string> = new Set(),
  scope: PlayScope | null = null,
): Promise<Drop | null> {
  const scoped = !!scope && scope.kind !== "world";
  const recent = readRecent();
  const minKm = scoped ? SCOPED_RECENT_MIN_KM : RECENT_MIN_KM;
  const radius = scoped ? SCOPED_SNAP_RADIUS : SNAP_RADIUS;
  const rounds = scoped ? 20 : 12;
  let fallback: Drop | null = null;

  for (let round = 0; round < rounds; round++) {
    const candidates = (
      await Promise.all(Array.from({ length: BATCH }, () => sampleFor(scope)))
    ).filter((c): c is { lat: number; lng: number; region: string } => !!c);
    if (!candidates.length) break;

    const results = await Promise.all(
      candidates.map(async (c) => ({
        region: c.region,
        pano: await probe(c.lat, c.lng, radius),
      })),
    );

    for (const r of results) {
      if (!r.pano) continue;
      const country = resolveCountry(r.pano.country, r.pano);
      // A scoped game must never drop you outside the area you chose.
      if (!inScope(scope, country)) continue;
      const drop: Drop = { pano: r.pano, country, region: r.region };
      if (usable(r.pano, recent, seen, minKm)) {
        seen.add(r.pano.panoId);
        rememberRecent(r.pano.lat, r.pano.lng);
        return drop;
      }
      // Keep the best in-scope near-miss so a stubborn run still yields a drop.
      if (!fallback && r.pano.links.length > 0 && !seen.has(r.pano.panoId)) fallback = drop;
    }
    if (round >= (scoped ? 6 : 3) && fallback) break;
  }

  if (fallback) {
    seen.add(fallback.pano.panoId);
    rememberRecent(fallback.pano.lat, fallback.pano.lng);
    return fallback;
  }
  return null;
}
