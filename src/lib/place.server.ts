/**
 * Reverse geocoding via OpenStreetMap Nominatim. Used only to name the answer
 * and the player's pin on the result screen (a couple of lookups per round),
 * with an in-memory cache keyed to a coarse grid to stay well inside the
 * public usage policy.
 */

export type PlaceName = {
  /** Human readable, most specific first: "Kyoto, Kansai, Japan". */
  label: string;
  city?: string;
  region?: string;
  country?: string;
  countryCode?: string;
};

const cache = new Map<string, PlaceName | null>();
const MAX_CACHE = 500;

function key(lat: number, lng: number) {
  return `${lat.toFixed(2)},${lng.toFixed(2)}`;
}

export async function reverseGeocodePlace(lat: number, lng: number): Promise<PlaceName | null> {
  const k = key(lat, lng);
  if (cache.has(k)) return cache.get(k) ?? null;

  let result: PlaceName | null = null;
  try {
    const url =
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&accept-language=en` +
      `&lat=${lat}&lon=${lng}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "GeoDrop/1.0 (geography guessing game)",
        Accept: "application/json",
      },
    });
    if (res.ok) {
      const data = (await res.json()) as {
        address?: Record<string, string>;
        name?: string;
      };
      const a = data.address ?? {};
      const city =
        a["city"] ?? a["town"] ?? a["village"] ?? a["municipality"] ?? a["suburb"] ?? a["county"];
      const region = a["state"] ?? a["province"] ?? a["region"];
      const country = a["country"];
      const parts = [city, region && region !== city ? region : undefined, country].filter(
        Boolean,
      ) as string[];
      if (parts.length) {
        result = {
          label: parts.join(", "),
          ...(city ? { city } : {}),
          ...(region ? { region } : {}),
          ...(country ? { country } : {}),
          ...(a["country_code"] ? { countryCode: a["country_code"].toLowerCase() } : {}),
        };
      }
    }
  } catch {
    result = null;
  }

  if (cache.size > MAX_CACHE) cache.clear();
  cache.set(k, result);
  return result;
}
