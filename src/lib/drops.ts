import { resolveCountry, type Country } from "@/lib/countries";
import { sampleCandidate } from "@/lib/regions";
import { samplePointInScope, pointInScope, type ScopeGeometry } from "@/lib/borders";
import type { PanoData } from "@/lib/streetview-types";

export type Drop = {
  pano: PanoData;
  country: Country | null;
  region: string;
};

const RECENT_KEY = "geodrop:recent";
const RECENT_LIMIT = 100;
/** How many candidates are probed at once; higher = faster drops, more requests. */
const BATCH = 10;
/** Snap radius in metres — wide enough that rural samples still find a road. */
const SNAP_RADIUS = 50000;
/** A single probe must not stall the whole batch. */
const PROBE_TIMEOUT_MS = 9000;

export type DropScope = {
  geometry: ScopeGeometry;
  /** ISO codes the drop is allowed to land in. */
  codes: Set<string>;
  label: string;
};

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

/**
 * Produce the next drop by sampling random land points and snapping each to the
 * nearest real Street View panorama. Nothing is hand-picked.
 *
 * With a scope, points are sampled inside the selected countries' real outlines
 * and any panorama that snapped across a border is rejected — so "only Japan"
 * means only Japan.
 *
 * Sampling is probabilistic, so a single unlucky batch must never surface as a
 * failure to the player: rounds keep going and the constraints relax as we go.
 */
export async function nextDrop(
  seen: Set<string> = new Set(),
  scope: DropScope | null = null,
): Promise<Drop | null> {
  const recent = readRecent();
  // Inside a small country every drop is "near" the last one; scale the
  // no-repeat radius to the playable area instead of a fixed 100 km.
  const minKm = scope ? Math.min(100, Math.max(4, scope.geometry.spanKm / 14)) : 100;
  // A wide snap can hop a border, so scoped play searches tighter and relaxes
  // only if the region turns out to be thinly covered.
  const baseRadius = scope ? Math.min(SNAP_RADIUS, Math.max(8000, scope.geometry.spanKm * 12)) : SNAP_RADIUS;
  let fallback: { pano: PanoData; region: string } | null = null;

  for (let round = 0; round < 14; round++) {
    const radius = scope && round >= 6 ? SNAP_RADIUS : baseRadius;
    const candidates = Array.from({ length: BATCH }, () => {
      if (!scope) return sampleCandidate();
      const p = samplePointInScope(scope.geometry);
      return p ? { lat: p.lat, lng: p.lng, region: scope.label } : sampleCandidate();
    });
    const results = await Promise.all(
      candidates.map(async (c) => ({ region: c.region, pano: await probe(c.lat, c.lng, radius) })),
    );
    for (const r of results) {
      if (!r.pano || !usable(r.pano, recent, seen, minKm)) continue;
      if (scope) {
        const code = (r.pano.country ?? "").toUpperCase();
        const inCodes = code ? scope.codes.has(code) : false;
        const inShape = pointInScope(scope.geometry, r.pano.lat, r.pano.lng);
        // Google's ISO code is authoritative; the 110m outline is the backstop
        // for coastlines it draws too coarsely.
        if (!(inCodes || (!code && inShape))) continue;
      }
      seen.add(r.pano.panoId);
      rememberRecent(r.pano.lat, r.pano.lng);
      return {
        pano: r.pano,
        country: resolveCountry(r.pano.country, r.pano),
        region: r.region,
      };
    }
    // Keep the best near-miss around so a stubborn run still yields a drop.
    if (!fallback) {
      const any = results.find(
        (r) =>
          r.pano &&
          r.pano.links.length > 0 &&
          (!scope || pointInScope(scope.geometry, r.pano.lat, r.pano.lng)),
      );
      if (any?.pano) fallback = { pano: any.pano, region: any.region };
    }
    if (round >= (scope ? 7 : 3) && fallback) break;
  }

  if (fallback) {
    seen.add(fallback.pano.panoId);
    rememberRecent(fallback.pano.lat, fallback.pano.lng);
    return {
      pano: fallback.pano,
      country: resolveCountry(fallback.pano.country, fallback.pano),
      region: fallback.region,
    };
  }
  return null;
}
