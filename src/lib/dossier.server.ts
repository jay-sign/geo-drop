/**
 * "What gave it away?" — assembled from open map data, no model involved.
 *
 * We ask Photon what is around the panorama, work out how far and in which
 * direction each thing sits relative to where the camera was pointing, and rank
 * what remains by how much it narrows the world down.
 */

import type { Dossier } from "./dossier-types";
import { assembleClues, countryFacts, countryName } from "./clues/assemble.server";
import { fetchNearby } from "./clues/photon.server";

export type { Dossier };

export async function buildDossier(input: {
  lat: number;
  lng: number;
  heading: number;
  countryName: string | null;
  countryCode: string | null;
}): Promise<Dossier> {
  const cc = input.countryCode ? input.countryCode.toLowerCase() : null;

  let features: Awaited<ReturnType<typeof fetchNearby>> = [];
  try {
    features = await fetchNearby(input.lat, input.lng);
  } catch {
    features = [];
  }

  const nearest = features[0];
  const resolvedCc = cc ?? nearest?.countryCode ?? null;
  const country =
    input.countryName ?? countryName(resolvedCc) ?? nearest?.country ?? null;

  const locality = features.find((f) => f.city)?.city;
  const region = features.find((f) => f.state)?.state;
  const place = locality ?? region ?? country ?? "Somewhere";

  const clues = assembleClues(features, {
    lat: input.lat,
    lng: input.lng,
    heading: input.heading,
  });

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
