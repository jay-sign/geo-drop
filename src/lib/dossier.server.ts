/**
 * "Why here" dossier — GeoGuessr-style *metas*.
 *
 * Real GeoGuessr players don't read essays: they read a handful of hard tells
 * off the actual photo (bollard shape, plate colour, pole type, script). So we
 * do the same — we send the model the player's own panorama tiles and ask for
 * a few very short, image-grounded observations rather than country trivia.
 */

import type { Dossier, DossierClue } from "./dossier-types";
import { fetchTile, getPanoMetadata } from "./streetview.server";

export type { Dossier, DossierClue };

type Place = {
  locality?: string | undefined;
  region?: string | undefined;
  country?: string | undefined;
};

async function reverseGeocode(lat: number, lng: number): Promise<Place> {
  try {
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`,
      { signal: AbortSignal.timeout(6000) },
    );
    if (!res.ok) return {};
    const j = (await res.json()) as {
      city?: string;
      locality?: string;
      principalSubdivision?: string;
      countryName?: string;
    };
    return {
      locality: j.city || j.locality || undefined,
      region: j.principalSubdivision || undefined,
      country: j.countryName || undefined,
    };
  } catch {
    return {};
  }
}

const KINDS = [
  "road",
  "sign",
  "vehicle",
  "nature",
  "architecture",
  "utility",
  "culture",
  "climate",
] as const;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    const s = text.indexOf("{");
    const e = text.lastIndexOf("}");
    if (s >= 0 && e > s) {
      try {
        return JSON.parse(text.slice(s, e + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

/**
 * Grab the actual imagery the player looked at: the four horizon-facing tiles
 * of the zoom-2 pyramid (roughly N/E/S/W), which is where every readable meta
 * lives. Small enough to send inline, sharp enough to read a number plate.
 */
async function panoramaViews(panoId: string): Promise<string[]> {
  try {
    const meta = await getPanoMetadata(panoId);
    if (!meta) return [];
    const zoom = Math.min(2, meta.zoomSizes.length - 1);
    if (zoom < 0) return [];
    const size = meta.zoomSizes[zoom];
    if (!size) return [];
    const cols = meta.powerOfTwoPyramid
      ? 2 ** zoom
      : Math.max(1, Math.ceil(size[0] / meta.tileSize));
    const rows = Math.max(1, Math.ceil(size[1] / meta.tileSize));
    // The horizon sits at half the pyramid height; that's the row worth reading.
    const y = Math.min(rows - 1, Math.floor(size[1] / 2 / meta.tileSize));
    const wanted = Array.from({ length: Math.min(cols, 4) }, (_, i) =>
      Math.round((i * cols) / Math.min(cols, 4)),
    );
    const tiles = await Promise.all(
      wanted.map((x) => fetchTile(panoId, x, y, zoom).catch(() => null)),
    );
    return tiles
      .filter((t): t is { body: ArrayBuffer; ok: boolean } => !!t && t.ok)
      .map((t) => `data:image/jpeg;base64,${toBase64(t.body)}`);
  } catch {
    return [];
  }
}

export async function buildDossier(input: {
  lat: number;
  lng: number;
  countryName: string | null;
  countryCode: string | null;
  panoId: string | null;
}): Promise<Dossier> {
  const [place, images] = await Promise.all([
    reverseGeocode(input.lat, input.lng),
    input.panoId ? panoramaViews(input.panoId) : Promise.resolve([]),
  ]);
  const country = place.country || input.countryName || "an unknown country";
  const where = [place.locality, place.region, country].filter(Boolean).join(", ");

  const key = process.env["LOVABLE_API_KEY"];
  const fallback: Dossier = {
    place: place.locality || place.region || country,
    region: where,
    headline: country,
    summary: "",
    giveaway: "",
    clues: [],
    facts: [],
  };
  if (!key) return fallback;

  const prompt = `You are a top-tier GeoGuessr player calling out the metas for a round.

${images.length ? `The attached photos are the ACTUAL Street View panorama the player saw (views around the horizon). Base every clue on what is VISIBLE in those photos — name the object you can see. Never invent a detail that is not in the images.` : `No imagery is available; keep clues to hard, region-specific metas.`}

Ground truth: ${where}${input.countryCode ? ` (ISO ${input.countryCode})` : ""}, at ${input.lat.toFixed(4)}, ${input.lng.toFixed(4)}.

Write like a player talking, not an encyclopedia. Extremely short. No filler, no "this suggests", no restating the country name in every line.

Return ONLY strict JSON:
{
  "headline": "max 6 words, the call, e.g. 'Bollards and red soil: Kenya'",
  "giveaway": "max 18 words: the single decisive thing visible here",
  "clues": [
    { "kind": "road|sign|vehicle|nature|architecture|utility|culture|climate",
      "title": "2-4 words naming the object seen",
      "detail": "max 14 words: what it looks like and what it narrows it to" }
  ],
  "facts": [ { "label": "1-2 words", "value": "1-3 words" } ]
}
Exactly 5 clues of different kinds, all tied to something in the photos. Exactly 4 facts (driving side, script/language, plate style, region).`;

  const content: unknown[] = [{ type: "text", text: prompt }];
  for (const url of images) content.push({ type: "image_url", image_url: { url } });

  try {
    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Lovable-API-Key": key },
      body: JSON.stringify({
        model: "google/gemini-3.6-flash",
        messages: [{ role: "user", content }],
        response_format: { type: "json_object" },
      }),
      signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) throw new Error(`gateway ${res.status}`);
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const parsed = parseJson(json.choices?.[0]?.message?.content ?? "") as
      | Partial<Dossier>
      | null;
    if (!parsed) return fallback;

    const clues = Array.isArray(parsed.clues)
      ? parsed.clues
          .filter((c) => c && typeof c.title === "string" && typeof c.detail === "string")
          .slice(0, 6)
          .map((c) => ({
            kind: (KINDS as readonly string[]).includes(String(c.kind))
              ? (c.kind as DossierClue["kind"])
              : "culture",
            title: String(c.title),
            detail: String(c.detail),
          }))
      : [];
    const facts = Array.isArray(parsed.facts)
      ? parsed.facts
          .filter((f) => f && typeof f.label === "string" && typeof f.value === "string")
          .slice(0, 4)
          .map((f) => ({ label: String(f.label), value: String(f.value) }))
      : [];

    return {
      place: place.locality || place.region || country,
      region: where,
      headline: String(parsed.headline || fallback.headline).slice(0, 80),
      summary: "",
      giveaway: String(parsed.giveaway || ""),
      clues,
      facts,
      fromImagery: images.length > 0,
    };
  } catch {
    return fallback;
  }
}
