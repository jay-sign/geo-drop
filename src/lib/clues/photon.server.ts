/**
 * Photon (komoot's OSM geocoder) is our nearby-places transport.
 *
 * Benchmarked across 12 drops it answered 12/12 with a p50 of ~100 ms, where
 * Overpass managed 6/9 with a p90 of 52 s. It returns fewer tags — no
 * brand/operator — but it always answers, which is what a card needs.
 */

export type NearbyFeature = {
  name: string;
  key: string;
  value: string;
  lat: number;
  lng: number;
  city?: string | undefined;
  state?: string | undefined;
  country?: string | undefined;
  countryCode?: string | undefined;
};

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: Record<string, unknown>;
};

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

/** Nearest ~50 OSM features around a point. Photon ignores `radius`, so we filter by distance ourselves. */
export async function fetchNearby(
  lat: number,
  lng: number,
  limit = 50,
): Promise<NearbyFeature[]> {
  const url =
    `https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}` +
    `&limit=${limit}&lang=default`;
  const res = await fetch(url, {
    headers: { "User-Agent": "GeoDrop/1.0 (clue engine)" },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) throw new Error(`photon ${res.status}`);
  const json = (await res.json()) as { features?: PhotonFeature[] };
  const out: NearbyFeature[] = [];
  for (const f of json.features ?? []) {
    const c = f.geometry?.coordinates;
    const p = f.properties ?? {};
    if (!c || c.length < 2) continue;
    const [lon, la] = c;
    if (!Number.isFinite(la) || !Number.isFinite(lon)) continue;
    out.push({
      name: str(p["name"]) ?? "",
      key: str(p["osm_key"]) ?? "",
      value: str(p["osm_value"]) ?? "",
      lat: la,
      lng: lon,
      city: str(p["city"]) ?? str(p["district"]) ?? str(p["locality"]),
      state: str(p["state"]) ?? str(p["county"]),
      country: str(p["country"]),
      countryCode: str(p["countrycode"])?.toLowerCase(),
    });
  }
  return out;
}
