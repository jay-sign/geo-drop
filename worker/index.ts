import {
  handleDossierRequest,
  handlePanoRequest,
  handleTileRequest,
} from "../src/lib/api-handlers.server";

const ALLOWED_ORIGINS = new Set([
  "https://geo-drop.web.app",
  "https://geo-drop.firebaseapp.com",
]);

function allowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  if (ALLOWED_ORIGINS.has(origin)) return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return null;
}

function withCors(response: Response, origin: string | null): Response {
  const allowed = allowedOrigin(origin);
  if (!allowed) return response;
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", allowed);
  headers.append("vary", "Origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request): Promise<Response> {
    const origin = request.headers.get("origin");
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      const allowed = allowedOrigin(origin);
      const headers = new Headers({
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "content-type",
        "access-control-max-age": "86400",
        vary: "Origin",
      });
      if (allowed) headers.set("access-control-allow-origin", allowed);
      return new Response(null, { status: 204, headers });
    }

    try {
      let response: Response;
      if (url.pathname === "/" || url.pathname === "/health") {
        response = Response.json({ ok: true, service: "geo-drop-api" });
      } else if (url.pathname === "/api/public/sv/pano" && request.method === "GET") {
        response = await handlePanoRequest(request);
      } else if (url.pathname === "/api/public/sv/tile" && request.method === "GET") {
        response = await handleTileRequest(request);
      } else if (url.pathname === "/api/public/dossier") {
        response = await handleDossierRequest(request);
      } else {
        response = Response.json({ error: "not found" }, { status: 404 });
      }
      return withCors(response, origin);
    } catch (error) {
      console.error(
        JSON.stringify({
          message: "worker request failed",
          path: url.pathname,
          method: request.method,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return withCors(Response.json({ error: "internal server error" }, { status: 500 }), origin);
    }
  },
} satisfies ExportedHandler<Env>;
