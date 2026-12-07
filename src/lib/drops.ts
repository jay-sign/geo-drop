import { apiUrl } from "@/lib/api-url";
import { resolveCountry, type Country } from "@/lib/countries";
import { sampleCandidate } from "@/lib/regions";
import type { PanoData } from "@/lib/streetview-types";

export type Drop = {
  pano: PanoData;
  country: Country | null;
  region: string;
};

const RECENT_KEY = "geodrop:recent";
const RECENT_LIMIT = 100;
const RECENT_MIN_KM = 100;
/** How many candidates are probed at once; higher = faster drops, more requests. */
const BATCH = 10;
/** Snap radius in metres — wide enough that rural samples still find a road. */
const SNAP_RADIUS = 50000;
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

async function probe(lat: number, lng: number): Promise<PanoData | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(
      apiUrl(`/api/public/sv/pano?lat=${lat}&lng=${lng}&radius=${SNAP_RADIUS}`),
      {
        signal: ctrl.signal,
      },
    );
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

function usable(pano: PanoData, recent: [number, number][], seen: Set<string>): boolean {
  // A drop must sit on a walkable road, not an isolated indoor/photo-sphere capture.
  if (!pano.links || pano.links.length === 0) return false;
  if (seen.has(pano.panoId)) return false;
  return !recent.some((r) => roughKm(r, [pano.lat, pano.lng]) < RECENT_MIN_KM);
}

/**
 * Produce the next drop by sampling random land points and snapping each to the
 * nearest real Street View panorama. Nothing is hand-picked.
 *
 * Sampling is probabilistic, so a single unlucky batch must never surface as a
 * failure to the player: rounds keep going and the constraints relax as we go.
 */
export async function nextDrop(seen: Set<string> = new Set()): Promise<Drop | null> {
  const recent = readRecent();
  let fallback: { pano: PanoData; region: string } | null = null;

  for (let round = 0; round < 12; round++) {
    const candidates = Array.from({ length: BATCH }, () => sampleCandidate());
    const results = await Promise.all(
      candidates.map(async (c) => ({ region: c.region, pano: await probe(c.lat, c.lng) })),
    );
    for (const r of results) {
      if (r.pano && usable(r.pano, recent, seen)) {
        seen.add(r.pano.panoId);
        rememberRecent(r.pano.lat, r.pano.lng);
        return {
          pano: r.pano,
          country: resolveCountry(r.pano.country, r.pano),
          region: r.region,
        };
      }
    }
    // Keep the best near-miss around so a stubborn run still yields a drop.
    if (!fallback) {
      const any = results.find((r) => r.pano && r.pano.links.length > 0);
      if (any?.pano) fallback = { pano: any.pano, region: any.region };
    }
    if (round >= 3 && fallback) break;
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
