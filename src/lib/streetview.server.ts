const GOOGLE_HEADERS = {
  Referer: "https://www.geoguessr.com/",
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36",
};

import type { PanoData, PanoLink } from "./streetview-types";

export type { PanoData, PanoLink };

function parseJsonp(text: string): unknown {
  const open = text.indexOf("(");
  const close = text.lastIndexOf(")");
  return JSON.parse(text.substring(open + 1, close).trim());
}

async function fetchJsonp(url: string): Promise<any> {
  const res = await fetch(url, { headers: GOOGLE_HEADERS });
  if (!res.ok) throw new Error(`Google responded ${res.status}`);
  return parseJsonp(await res.text());
}

function bearingBetween(lat1: number, lng1: number, lat2: number, lng2: number) {
  const toRad = Math.PI / 180;
  const phi1 = lat1 * toRad;
  const phi2 = lat2 * toRad;
  const deltaLng = (lng2 - lng1) * toRad;
  const y = Math.sin(deltaLng) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLng);
  return ((Math.atan2(y, x) / toRad) + 360) % 360;
}

function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number) {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLng = (lng2 - lng1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) ** 2;
  return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(a)));
}

function angleDistance(a: number, b: number) {
  return Math.abs(((a - b + 540) % 360) - 180);
}

/**
 * GetMetadata returns a large search graph, not the small set of arrows shown by
 * Street View. Its orientation tuple describes each destination camera and is not
 * a movement heading. Build the local road graph from coordinates, retaining only
 * the nearest panorama in each direction.
 */
function navigationLinks(
  raw: any[],
  rawNavigation: any[],
  currentPanoId: string,
  currentLat: number,
  currentLng: number,
): PanoLink[] {
  const officialLinks = (rawNavigation ?? [])
    .map((link) => {
      const index = link?.[0];
      const entry = typeof index === "number" ? raw?.[index] : undefined;
      const heading = link?.[1]?.[3];
      return { entry, heading };
    })
    .filter(({ entry, heading }) => entry && typeof heading === "number");
  const source = officialLinks.length
    ? officialLinks
    : (raw ?? []).map((entry) => ({ entry, heading: undefined }));
  const candidates: PanoLink[] = [];
  for (const { entry, heading: officialHeading } of source) {
    const panoId = entry?.[0]?.[1];
    if (typeof panoId !== "string" || panoId === currentPanoId) continue;
    const lat = entry?.[2]?.[0]?.[2];
    const lng = entry?.[2]?.[0]?.[3];
    if (typeof lat !== "number" || typeof lng !== "number") continue;
    const distance = distanceMeters(currentLat, currentLng, lat, lng);
    // Sub-metre entries are alternate captures at effectively the same position.
    if (distance < 1) continue;
    const street = entry?.[3]?.[2]?.[0]?.[0];
    const geographicHeading = bearingBetween(currentLat, currentLng, lat, lng);
    // The coordinates are authoritative for where movement goes. Google's extra
    // heading value can describe capture orientation for some older/UGC imagery,
    // which is useful as a sanity check but must never steer the player sideways.
    const validatedHeading = geographicHeading;
    candidates.push({
      panoId,
      lat,
      lng,
      heading: validatedHeading,
      distanceMeters: distance,
      ...(typeof street === "string" ? { street } : {}),
    });
  }

  candidates.sort((a, b) => a.distanceMeters - b.distanceMeters);
  if (officialLinks.length) {
    const nearest = candidates[0]?.distanceMeters;
    if (nearest === undefined) return [];
    // Official graphs occasionally include teleport-like UGC/trekker links. Keep
    // Google's arrows, but only within a local step envelope around the nearest edge.
    const maximumStep = Math.min(250, Math.max(60, nearest * 3));
    const local = candidates.filter((candidate) => candidate.distanceMeters <= maximumStep);
    return (local.length ? local : candidates.slice(0, 1))
      .filter((candidate, index) =>
        (local.length ? local : candidates).findIndex(
          (other) => other.panoId === candidate.panoId,
        ) === index,
      )
      .sort((a, b) => a.heading - b.heading);
  }
  const nearest = candidates[0]?.distanceMeters;
  if (nearest === undefined) return [];
  // Permit sparse rural/trekker coverage while excluding far panoramas that cause jumps.
  const maximumStep = Math.min(120, Math.max(35, nearest * 3));
  const selected: PanoLink[] = [];
  for (const candidate of candidates) {
    if (candidate.distanceMeters > maximumStep) break;
    if (selected.some((link) => angleDistance(link.heading, candidate.heading) < 22)) continue;
    selected.push(candidate);
    if (selected.length === 8) break;
  }
  return selected.sort((a, b) => a.heading - b.heading);
}

export async function findPanoByCoords(lat: number, lng: number, radius = 50) {
  // Google decommissioned the JSONP GeoPhotoService.SingleImageSearch endpoint.
  // Its MapsJsInternalService replacement accepts the same query as JSON-encoded
  // protobuf and keeps the successful response shape used below. Request only
  // official road imagery (type 2): third-party photo spheres have no road graph
  // and cannot provide the connected drops the game requires.
  const res = await fetch(
    "https://maps.googleapis.com/$rpc/google.internal.maps.mapsjs.v1.MapsJsInternalService/SingleImageSearch",
    {
      method: "POST",
      headers: { ...GOOGLE_HEADERS, "Content-Type": "application/json+protobuf" },
      body: JSON.stringify([
        ["apiv3", null, null, null, "US"],
        [[null, null, lat, lng], radius],
        [
          null,
          ["en", "US"],
          null,
          null,
          null,
          null,
          null,
          null,
          [2],
          null,
          [[[2, true, 2]]],
        ],
        [[1, 2, 3, 4, 6, 8, 12]],
      ]),
    },
  );
  if (!res.ok) throw new Error(`Google responded ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data) || data[0]?.[0] !== 0 || !Array.isArray(data[1])) return null;
  const node = data[1];
  const panoId = node?.[1]?.[1];
  const exactLat = node?.[5]?.[0]?.[1]?.[0]?.[2];
  const exactLng = node?.[5]?.[0]?.[1]?.[0]?.[3];
  if (typeof panoId !== "string" || typeof exactLat !== "number" || typeof exactLng !== "number")
    return null;
  return { panoId, lat: exactLat, lng: exactLng };
}

export async function getPanoMetadata(panoId: string): Promise<PanoData | null> {
  const url =
    `https://maps.googleapis.com/maps/api/js/GeoPhotoService.GetMetadata?pb=` +
    `!1m4!1sapiv3!11m2!1m1!1b0!2m2!1sen!2sUS!3m3!1m2!1e2!2s${encodeURIComponent(panoId)}` +
    `!4m61!1e1!1e2!1e3!1e4!1e5!1e6!1e8!1e12!1e17!2m1!1e1!4m1!1i48!5m1!1e1!5m1!1e2!6m1!1e1!6m1!1e2` +
    `!9m36!1m3!1e2!2b1!3e2!1m3!1e2!2b0!3e3!1m3!1e3!2b1!3e2!1m3!1e3!2b0!3e3!1m3!1e8!2b0!3e3` +
    `!1m3!1e1!2b0!3e3!1m3!1e4!2b0!3e3!1m3!1e10!2b1!3e2!1m3!1e10!2b0!3e3!11m2!3m1!4b1&callback=_cb`;
  const data = await fetchJsonp(url);
  const node = data?.[1]?.[0];
  if (!node) return null;
  const lat = node?.[5]?.[0]?.[1]?.[0]?.[2];
  const lng = node?.[5]?.[0]?.[1]?.[0]?.[3];
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  const country = node?.[5]?.[0]?.[1]?.[4];

  // node[2] holds the image pyramid: [ .., .., [height, width], [ [[h,w]], ... ], [tileW, tileH] ]
  const pyramid = node?.[2];
  const rawLevels = Array.isArray(pyramid?.[3]) ? pyramid[3] : [];
  const zoomSizes: Array<[number, number]> = [];
  for (const level of rawLevels) {
    const h = level?.[0]?.[0];
    const w = level?.[0]?.[1];
    if (typeof h === "number" && typeof w === "number") zoomSizes.push([w, h]);
  }
  if (zoomSizes.length === 0) {
    // Sensible fallback pyramid matching Google's usual sizes.
    for (let z = 0; z < 6; z++) zoomSizes.push([416 * 2 ** z, 208 * 2 ** z]);
  }
  const tileSize = typeof pyramid?.[4]?.[0] === "number" ? pyramid[4][0] : 512;

  // Google's tile sets are not north-aligned: the horizontal centre of the image
  // sits at this compass heading (the JS API exposes it as tiles.centerHeading).
  const rawHeading = node?.[5]?.[0]?.[1]?.[2]?.[0];
  // Without this value the imagery cannot be aligned to geographic headings;
  // guessing would put the visible road and navigation arrows in opposite directions.
  if (typeof rawHeading !== "number" || !Number.isFinite(rawHeading)) return null;
  const centerHeading = ((rawHeading % 360) + 360) % 360;

  // The internal tile endpoint has two layouts. Newer captures often expose a
  // complete 2^z by 2^(z-1) grid, while older captures stop at the unpadded
  // 416*2^z metadata width. Probe the last column at a representative level so
  // the client never crops a full-grid panorama or requests nonexistent columns.
  const probeZoom = Math.min(3, zoomSizes.length - 1);
  const probeX = 2 ** probeZoom - 1;
  const probe = await fetchTile(panoId, probeX, 0, probeZoom);
  const powerOfTwoPyramid = probe.ok;

  return {
    panoId,
    lat,
    lng,
    ...(typeof country === "string" ? { country } : {}),
    tileSize,
    zoomSizes,
    centerHeading,
    powerOfTwoPyramid,
    links: navigationLinks(
      node?.[5]?.[0]?.[3]?.[0],
      node?.[5]?.[0]?.[6],
      panoId,
      lat,
      lng,
    ),
  };
}


const tileCache = new Map<string, ArrayBuffer>();
const TILE_CACHE_LIMIT = 800;

// Google applies client/host blocking unevenly across runtimes. Keep equivalent
// official hosts as fallbacks and remember the one that works for this process.
const TILE_SOURCES = [
  "https://streetviewpixels-pa.googleapis.com/v1/tile",
  "https://cbk0.google.com/cbk?output=tile",
];
let preferredTileSource = 0;

// 1x1 transparent-ish JPEG fallback for the rare tile that 400s.
const BLANK_JPEG = Uint8Array.from(
  atob(
    "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==",
  ),
  (c) => c.charCodeAt(0),
);

export async function fetchTile(panoId: string, x: number, y: number, zoom: number) {
  const key = `${panoId}:${zoom}:${x}:${y}`;
  const cached = tileCache.get(key);
  if (cached) return { body: cached, ok: true };

  const order = TILE_SOURCES.map((_, i) => (i + preferredTileSource) % TILE_SOURCES.length);
  for (const sourceIndex of order) {
    const source = TILE_SOURCES[sourceIndex];
    if (!source) continue;
    const url = `${source}${source.includes("?") ? "&" : "?"}cb_client=maps_sv.tactile&panoid=${encodeURIComponent(
      panoId,
    )}&x=${x}&y=${y}&zoom=${zoom}&nbt=1&fover=2`;
    let res: Response;
    try {
      res = await fetch(url, {
        headers: {
          Origin: "https://www.google.com",
          Referer: "https://www.google.com/",
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:159.0) Gecko/20100101 Firefox/159.0",
        },
      });
    } catch {
      continue;
    }
    if (res.status === 400 || res.status === 404) break;
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("image")) continue;
    const buf = await res.arrayBuffer();
    preferredTileSource = sourceIndex;
    if (tileCache.size >= TILE_CACHE_LIMIT) {
      const oldest = tileCache.keys().next().value;
      if (oldest) tileCache.delete(oldest);
    }
    tileCache.set(key, buf);
    return { body: buf, ok: true };
  }

  return { body: BLANK_JPEG.slice().buffer as ArrayBuffer, ok: false };
}
