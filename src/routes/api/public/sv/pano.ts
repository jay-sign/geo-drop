import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/sv/pano")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { findPanoByCoords, getPanoMetadata } = await import("@/lib/streetview.server");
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
      },
    },
  },
});
