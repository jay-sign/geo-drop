import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/sv/tile")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { fetchTile } = await import("@/lib/streetview.server");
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
          zoom < 1 ||
          zoom > 5 ||
          x < 0 ||
          y < 0 ||
          x >= 2 ** zoom ||
          y >= 2 ** (zoom - 1)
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
      },
    },
  },
});
