import { createFileRoute } from "@tanstack/react-router";

type Place = {
  place: string | null;
  region: string | null;
  country: string | null;
  code: string | null;
};

const cache = new Map<string, Place>();

export const Route = createFileRoute("/api/public/geo/place")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const lat = Number(url.searchParams.get("lat"));
        const lng = Number(url.searchParams.get("lng"));
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          return Response.json({ error: "lat/lng required" }, { status: 400 });
        }
        const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
        const hit = cache.get(key);
        if (hit) return Response.json(hit);

        try {
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&accept-language=en&lat=${lat}&lon=${lng}`,
            { headers: { "User-Agent": "GeoDrop/1.0 (geography game)" } },
          );
          if (!res.ok) return Response.json({ error: "lookup_failed" }, { status: 502 });
          const data = (await res.json()) as {
            address?: Record<string, string>;
          };
          const a = data.address ?? {};
          const place =
            a["city"] ??
            a["town"] ??
            a["village"] ??
            a["municipality"] ??
            a["suburb"] ??
            a["county"] ??
            a["state_district"] ??
            null;
          const region = a["state"] ?? a["region"] ?? a["territory"] ?? a["province"] ?? null;
          const out: Place = {
            place,
            region: region && region !== place ? region : null,
            country: a["country"] ?? null,
            code: a["country_code"] ? a["country_code"].toUpperCase() : null,
          };
          cache.set(key, out);
          if (cache.size > 500) {
            const oldest = cache.keys().next().value;
            if (oldest !== undefined) cache.delete(oldest);
          }
          return Response.json(out, {
            headers: { "cache-control": "public, max-age=86400" },
          });
        } catch (e) {
          return Response.json({ error: (e as Error).message }, { status: 502 });
        }
      },
    },
  },
});
