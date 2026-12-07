import { buildDossier } from "./dossier.server";
import { fetchTile, findPanoByCoords, getPanoMetadata } from "./streetview.server";

export async function handlePanoRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const panoId = url.searchParams.get("panoId");
  try {
    let id = panoId;
    if (!id) {
      const lat = Number(url.searchParams.get("lat"));
      const lng = Number(url.searchParams.get("lng"));
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return Response.json({ error: "lat/lng required" }, { status: 400 });
      }
      const radius = Number(url.searchParams.get("radius")) || 50;
      const found = await findPanoByCoords(lat, lng, Math.min(radius, 100000));
      if (!found) return Response.json({ error: "no_coverage" }, { status: 404 });
      id = found.panoId;
    }
    const meta = await getPanoMetadata(id);
    if (!meta) return Response.json({ error: "no_metadata" }, { status: 404 });
    return Response.json(meta, {
      headers: { "cache-control": "public, max-age=86400" },
    });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}

export async function handleTileRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const panoId = url.searchParams.get("panoId") ?? "";
  const x = Number(url.searchParams.get("x"));
  const y = Number(url.searchParams.get("y"));
  const zoom = Number(url.searchParams.get("zoom"));
  if (
    !/^[\w-]{10,64}$/.test(panoId) ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    !Number.isInteger(zoom) ||
    zoom < 0 ||
    zoom > 5 ||
    x < 0 ||
    y < 0 ||
    x > 63 ||
    y > 31
  ) {
    return new Response("bad request", { status: 400 });
  }
  const { body, ok } = await fetchTile(panoId, x, y, zoom);
  return new Response(body, {
    status: ok ? 200 : 404,
    headers: {
      "content-type": "image/jpeg",
      "cache-control": ok ? "public, max-age=604800, immutable" : "no-store",
    },
  });
}

export async function handleDossierRequest(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return Response.json({ error: "method not allowed" }, { status: 405 });
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ error: "invalid json" }, { status: 400 });
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return Response.json({ error: "invalid payload" }, { status: 400 });
  }
  const body = raw as Record<string, unknown>;
  const lat = Number(body["lat"]);
  const lng = Number(body["lng"]);
  const headingRaw = body["heading"] === undefined ? 0 : Number(body["heading"]);
  const countryName =
    body["countryName"] === null || typeof body["countryName"] === "string"
      ? (body["countryName"] as string | null)
      : null;
  const countryCode =
    body["countryCode"] === null || typeof body["countryCode"] === "string"
      ? (body["countryCode"] as string | null)
      : null;

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180 ||
    !Number.isFinite(headingRaw)
  ) {
    return Response.json({ error: "valid lat/lng required" }, { status: 400 });
  }

  const dossier = await buildDossier({
    lat,
    lng,
    heading: headingRaw,
    countryName,
    countryCode,
  });
  return Response.json(dossier, {
    headers: { "cache-control": "public, max-age=3600" },
  });
}
