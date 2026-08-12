/**
 * Overpass is where the actual GeoGuessr tells live.
 *
 * Photon can tell us a café is 30 m away; only raw OSM tags tell us the speed
 * limit is posted in mph, that the road is numbered "BR-050", or that the shop
 * sign carries a +81 phone number. It is slower and occasionally rate-limits,
 * so it is strictly an enrichment pass: the card must still work without it.
 */

export type OsmObject = {
  tags: Record<string, string>;
  lat: number;
  lng: number;
};

const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

function query(lat: number, lng: number, radius: number) {
  const a = `around:${radius},${lat},${lng}`;
  return `[out:json][timeout:10];
(
  way(${a})["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)$"];
  node(${a})["traffic_sign"];
  node(${a})["barrier"="bollard"];
  nwr(${a})["phone"];
  nwr(${a})["contact:phone"];
  nwr(${a})["website"];
  nwr(${a})["amenity"="place_of_worship"];
  nwr(${a})["addr:housenumber"];
);
out tags center 220;`;
}

type Element = {
  tags?: Record<string, string>;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
};

/** Best-effort tag harvest around a drop. Returns [] rather than throwing. */
export async function fetchOsmTags(
  lat: number,
  lng: number,
  radius = 320,
): Promise<OsmObject[]> {
  const body = new URLSearchParams({ data: query(lat, lng, radius) }).toString();
  for (const endpoint of ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        body,
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "GeoDrop/1.0 (clue engine)",
        },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as { elements?: Element[] };
      const out: OsmObject[] = [];
      for (const el of json.elements ?? []) {
        const la = el.lat ?? el.center?.lat;
        const lo = el.lon ?? el.center?.lon;
        if (!el.tags || !Number.isFinite(la) || !Number.isFinite(lo)) continue;
        out.push({ tags: el.tags, lat: la as number, lng: lo as number });
      }
      if (out.length) return out;
    } catch {
      // Try the mirror, then give up quietly.
    }
  }
  return [];
}
