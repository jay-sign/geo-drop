/**
 * "Why here" dossier: after a guess is locked in, we explain what actually
 * gives this location away — the road furniture, script, plates, vegetation and
 * cultural tells a good player would have read off the panorama.
 *
 * Two steps: a best-effort reverse geocode for real place names, then a single
 * Lovable AI call that turns coordinates + place into readable field evidence.
 */

export type DossierClue = {
  kind:
    | "road"
    | "sign"
    | "vehicle"
    | "nature"
    | "architecture"
    | "utility"
    | "culture"
    | "climate";
  title: string;
  detail: string;
};

export type Dossier = {
  place: string;
  region: string;
  headline: string;
  summary: string;
  giveaway: string;
  clues: DossierClue[];
  facts: { label: string; value: string }[];
};

type Place = { locality?: string | undefined; region?: string | undefined; country?: string | undefined };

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

export async function buildDossier(input: {
  lat: number;
  lng: number;
  countryName: string | null;
  countryCode: string | null;
}): Promise<Dossier> {
  const place = await reverseGeocode(input.lat, input.lng);
  const country = place.country || input.countryName || "an unknown country";
  const where = [place.locality, place.region, country].filter(Boolean).join(", ");

  const key = process.env["LOVABLE_API_KEY"];
  const fallback: Dossier = {
    place: place.locality || place.region || country,
    region: where,
    headline: `You were in ${country}`,
    summary: `This drop sits at ${input.lat.toFixed(3)}, ${input.lng.toFixed(3)} — ${where}.`,
    giveaway: "",
    clues: [],
    facts: [],
  };
  if (!key) return fallback;

  const prompt = `You are a world-class GeoGuessr coach writing a short field dossier for a location a player just guessed.

Location: latitude ${input.lat.toFixed(5)}, longitude ${input.lng.toFixed(5)}
Place: ${where}${input.countryCode ? ` (ISO ${input.countryCode})` : ""}

Write the evidence that identifies this exact place from a street-level 360° photo. Be concrete and specific to this country/region — never generic. Prefer tells a player can literally see: driving side, road line colours and markings, bollard and guardrail styles, licence-plate colour/format, common car models and their origin, utility pole material and shape, road-sign shapes/fonts/language and script, house numbering, roof and wall materials, vegetation and soil colour, terrain, climate cues, sun position for hemisphere, and regional culture markers. Where a tell narrows it further than the country (a state, province or a specific stretch of road), say so.

Return ONLY strict JSON in this shape:
{
  "headline": "under 60 chars, punchy, e.g. 'Red soil and left-hand traffic: Kenya'",
  "summary": "2-3 sentences, warm and confident, explaining how the region reads at a glance",
  "giveaway": "one sentence: the single most decisive tell here",
  "clues": [
    { "kind": "road|sign|vehicle|nature|architecture|utility|culture|climate", "title": "3-5 words", "detail": "1-2 sentences, specific" }
  ],
  "facts": [ { "label": "2-3 words e.g. 'Drives on'", "value": "short, e.g. 'Left'" } ]
}
Give exactly 6 clues spanning different kinds, and 4 facts (include driving side, language/script, plate style, and one regional fact).`;

  try {
    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Lovable-API-Key": key },
      body: JSON.stringify({
        model: "google/gemini-3.6-flash",
        messages: [{ role: "user", content: prompt }],
        response_format: { type: "json_object" },
      }),
      signal: AbortSignal.timeout(60000),
    });
    if (res.status === 429) throw new Error("rate-limited");
    if (res.status === 402) throw new Error("credits");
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
          .slice(0, 8)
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
          .slice(0, 6)
          .map((f) => ({ label: String(f.label), value: String(f.value) }))
      : [];

    return {
      place: place.locality || place.region || country,
      region: where,
      headline: String(parsed.headline || fallback.headline).slice(0, 120),
      summary: String(parsed.summary || fallback.summary),
      giveaway: String(parsed.giveaway || ""),
      clues,
      facts,
    };
  } catch {
    return fallback;
  }
}
