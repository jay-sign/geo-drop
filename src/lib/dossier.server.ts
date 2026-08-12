/**
 * "What gave it away?" — assembled from open map data, no model involved.
 *
 * Photon answers "what is around here" in ~100 ms and always answers. Overpass
 * carries the tags that hold the real tells (mph limits, road refs, dialling
 * codes) but is slower and sometimes rate-limits, so both run in parallel and
 * the card degrades gracefully to whichever came back.
 */

import type { Dossier } from "./dossier-types";
import { assembleClues, countryFacts, countryName } from "./clues/assemble.server";
import { fetchNearby } from "./clues/photon.server";
import { fetchOsmTags } from "./clues/overpass.server";

export type { Dossier };

export async function buildDossier(input: {
  lat: number;
  lng: number;
  heading: number;
  countryName: string | null;
  countryCode: string | null;
}): Promise<Dossier> {
  const cc = input.countryCode ? input.countryCode.toLowerCase() : null;

  const [features, tags] = await Promise.all([
    fetchNearby(input.lat, input.lng).catch(() => []),
    fetchOsmTags(input.lat, input.lng).catch(() => []),
  ]);

  // When Overpass is slow or rate-limited we still want the script and
  // driving-side reads, so Photon's named features stand in as thin tag sets.
  const osm = tags.length
    ? tags
    : features
        .filter((f) => f.name)
        .map((f) => ({
          tags: { name: f.name, [f.key]: f.value },
          lat: f.lat,
          lng: f.lng,
        }));


  const nearest = features[0];
  const resolvedCc = cc ?? nearest?.countryCode ?? null;
  const country =
    input.countryName ?? countryName(resolvedCc) ?? nearest?.country ?? null;

  const locality = features.find((f) => f.city)?.city;
  const region = features.find((f) => f.state)?.state;
  const place = locality ?? region ?? country ?? "Somewhere";

  const clues = assembleClues(
    features,
    osm,
    { lat: input.lat, lng: input.lng, heading: input.heading },
    resolvedCc,
  );

  return {
    place,
    region: [locality, region, country].filter(Boolean).join(", ") || place,
    countryCode: resolvedCc,
    countryName: country,
    heading: input.heading,
    lat: input.lat,
    lng: input.lng,
    clues,
    facts: countryFacts(resolvedCc),
  };
}
