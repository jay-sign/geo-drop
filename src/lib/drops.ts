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
  try {
    const res = await fetch(`/api/public/sv/pano?lat=${lat}&lng=${lng}&radius=${SNAP_RADIUS}`);
    if (!res.ok) return null;
    const data = (await res.json()) as PanoData & { error?: string };
    if (!data || data.error || !data.panoId) return null;
    return data;
  } catch {
    return null;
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
 */
export async function nextDrop(seen: Set<string> = new Set()): Promise<Drop | null> {
  const recent = readRecent();
  for (let round = 0; round < 6; round++) {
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
    // Last resort on a stubborn run: accept any panorama, ignoring the recency rule.
    if (round >= 4) {
      const any = results.find((r) => r.pano && r.pano.links.length > 0);
      if (any?.pano) {
        rememberRecent(any.pano.lat, any.pano.lng);
        return {
          pano: any.pano,
          country: resolveCountry(any.pano.country, any.pano),
          region: any.region,
        };
      }
    }
  }
  return null;
}
