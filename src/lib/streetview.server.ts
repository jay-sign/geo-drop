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

function dedupeLinks(raw: any[], currentPanoId: string): PanoLink[] {
  const buckets = new Map<number, PanoLink>();
  for (const entry of raw ?? []) {
    const panoId = entry?.[0]?.[1];
    if (typeof panoId !== "string" || panoId === currentPanoId) continue;
    const lat = entry?.[2]?.[0]?.[2];
    const lng = entry?.[2]?.[0]?.[3];
    const heading = entry?.[2]?.[2]?.[0];
    if (typeof lat !== "number" || typeof lng !== "number" || typeof heading !== "number")
      continue;
    const normalized = ((heading % 360) + 360) % 360;
    const sector = Math.round(normalized / 30) % 12;
    if (buckets.has(sector)) continue;
    const street = entry?.[3]?.[2]?.[0]?.[0];
    buckets.set(sector, {
      panoId,
      lat,
      lng,
      heading: normalized,
      ...(typeof street === "string" ? { street } : {}),
    });
  }
  return [...buckets.values()].sort((a, b) => a.heading - b.heading);
}

export async function findPanoByCoords(lat: number, lng: number, radius = 50) {
  const url =
    `https://maps.googleapis.com/maps/api/js/GeoPhotoService.SingleImageSearch?pb=` +
    `!1m5!1sapiv3!5sUS!11m2!1m1!1b0!2m4!1m2!3d${lat}!4d${lng}!2d${radius}` +
    `!3m20!1m1!3b1!2m2!1sen!2sUS!9m1!1e2!11m12!1m3!1e2!2b1!3e2!1m3!1e3!2b1!3e2!1m3!1e10!2b1!3e2` +
    `!4m6!1e1!1e2!1e3!1e4!1e8!1e6&callback=_cb`;
  const data = await fetchJsonp(url);
  if (!Array.isArray(data) || data.length < 2 || data[1] === undefined) return null;
  const panoId = data[1]?.[1]?.[1];
  const exactLat = data[1]?.[5]?.[0]?.[1]?.[0]?.[2];
  const exactLng = data[1]?.[5]?.[0]?.[1]?.[0]?.[3];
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
  const centerHeading =
    typeof rawHeading === "number" ? ((rawHeading % 360) + 360) % 360 : 180;

  return {
    panoId,
    lat,
    lng,
    ...(typeof country === "string" ? { country } : {}),
    tileSize,
    zoomSizes,
    centerHeading,
    links: dedupeLinks(node?.[5]?.[0]?.[3]?.[0], panoId),
  };
}


const tileCache = new Map<string, ArrayBuffer>();
const TILE_CACHE_LIMIT = 800;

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

  const url = `https://streetviewpixels-pa.googleapis.com/v1/tile?cb_client=apiv3&panoid=${encodeURIComponent(
    panoId,
  )}&output=tile&x=${x}&y=${y}&zoom=${zoom}&nbt=1&fover=2`;
  const res = await fetch(url, { headers: GOOGLE_HEADERS });
  if (!res.ok || !(res.headers.get("content-type") ?? "").includes("image")) {
    return { body: BLANK_JPEG.slice().buffer as ArrayBuffer, ok: false };
  }
  const buf = await res.arrayBuffer();
  if (tileCache.size >= TILE_CACHE_LIMIT) {
    const oldest = tileCache.keys().next().value;
    if (oldest) tileCache.delete(oldest);
  }
  tileCache.set(key, buf);
  return { body: buf, ok: true };
}
