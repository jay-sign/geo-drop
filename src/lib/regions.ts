/**
 * Weighted land boxes used to sample drop candidates. No location in the game is
 * hand-picked: a box is chosen by weight, a random point inside it is snapped to
 * the nearest real Street View panorama, and misses are discarded.
 *
 * `weight` is a rough measure of how much drivable, covered road a box holds, so
 * dense regions come up more often and empty desert/ice rarely does.
 */
export type Region = {
  name: string;
  lat0: number;
  lat1: number;
  lng0: number;
  lng1: number;
  weight: number;
};

export const REGIONS: Region[] = [
  // ---- Europe (dense coverage) ----
  { name: "France", lat0: 43.0, lat1: 50.8, lng0: -3.9, lng1: 7.5, weight: 34 },
  { name: "Iberia", lat0: 36.2, lat1: 43.7, lng0: -9.4, lng1: 3.2, weight: 26 },
  { name: "Italy", lat0: 37.0, lat1: 46.4, lng0: 7.0, lng1: 18.4, weight: 24 },
  { name: "Germany", lat0: 47.4, lat1: 54.8, lng0: 6.1, lng1: 14.9, weight: 26 },
  { name: "Britain & Ireland", lat0: 50.2, lat1: 58.5, lng0: -10.2, lng1: 1.7, weight: 26 },
  { name: "Benelux", lat0: 49.5, lat1: 53.5, lng0: 3.0, lng1: 7.2, weight: 12 },
  { name: "Alps & Austria", lat0: 45.8, lat1: 49.0, lng0: 6.0, lng1: 17.1, weight: 12 },
  { name: "Poland & Czechia", lat0: 48.6, lat1: 54.7, lng0: 12.2, lng1: 24.0, weight: 16 },
  { name: "Balkans", lat0: 39.0, lat1: 48.3, lng0: 13.4, lng1: 29.6, weight: 18 },
  { name: "Nordics", lat0: 55.3, lat1: 65.0, lng0: 5.0, lng1: 25.0, weight: 16 },
  { name: "Northern Scandinavia", lat0: 65.0, lat1: 70.2, lng0: 12.0, lng1: 29.0, weight: 4 },
  { name: "Baltics", lat0: 53.9, lat1: 59.7, lng0: 20.9, lng1: 28.2, weight: 7 },
  { name: "Iceland", lat0: 63.3, lat1: 66.4, lng0: -24.4, lng1: -13.6, weight: 3 },
  { name: "Greece & Aegean", lat0: 34.9, lat1: 41.7, lng0: 19.4, lng1: 28.3, weight: 9 },
  { name: "Türkiye", lat0: 36.1, lat1: 42.0, lng0: 26.1, lng1: 44.5, weight: 14 },
  { name: "Ukraine & Moldova", lat0: 45.2, lat1: 52.3, lng0: 22.2, lng1: 40.1, weight: 6 },
  { name: "Western Russia", lat0: 44.5, lat1: 61.0, lng0: 30.0, lng1: 60.0, weight: 12 },
  { name: "Siberia corridor", lat0: 50.0, lat1: 58.0, lng0: 60.0, lng1: 135.0, weight: 7 },

  // ---- North America ----
  { name: "US Northeast", lat0: 37.0, lat1: 47.4, lng0: -80.6, lng1: -67.0, weight: 24 },
  { name: "US Southeast", lat0: 25.0, lat1: 37.0, lng0: -91.6, lng1: -75.5, weight: 22 },
  { name: "US Midwest", lat0: 36.9, lat1: 49.0, lng0: -104.0, lng1: -80.5, weight: 22 },
  { name: "US South Central", lat0: 25.9, lat1: 37.0, lng0: -106.6, lng1: -91.5, weight: 16 },
  { name: "US Mountain West", lat0: 31.4, lat1: 49.0, lng0: -117.1, lng1: -104.0, weight: 12 },
  { name: "US West Coast", lat0: 32.5, lat1: 49.0, lng0: -124.6, lng1: -117.0, weight: 16 },
  { name: "Alaska", lat0: 55.0, lat1: 67.0, lng0: -165.0, lng1: -132.0, weight: 3 },
  { name: "Hawaii", lat0: 18.9, lat1: 22.3, lng0: -160.3, lng1: -154.8, weight: 2 },
  { name: "Eastern Canada", lat0: 42.0, lat1: 50.5, lng0: -80.5, lng1: -59.0, weight: 14 },
  { name: "Western Canada", lat0: 48.9, lat1: 55.5, lng0: -125.5, lng1: -95.0, weight: 10 },
  { name: "Northern Canada", lat0: 55.5, lat1: 65.0, lng0: -135.0, lng1: -63.0, weight: 2 },
  { name: "Mexico", lat0: 15.0, lat1: 32.5, lng0: -117.0, lng1: -86.8, weight: 20 },
  { name: "Central America", lat0: 7.2, lat1: 18.5, lng0: -92.3, lng1: -77.2, weight: 9 },
  { name: "Caribbean", lat0: 10.0, lat1: 26.5, lng0: -85.0, lng1: -59.5, weight: 6 },

  // ---- South America ----
  { name: "Brazil Southeast", lat0: -25.5, lat1: -14.0, lng0: -53.5, lng1: -39.0, weight: 22 },
  { name: "Brazil South", lat0: -33.8, lat1: -25.0, lng0: -57.6, lng1: -48.0, weight: 12 },
  { name: "Brazil Northeast", lat0: -18.0, lat1: -2.7, lng0: -45.0, lng1: -34.8, weight: 12 },
  { name: "Amazonia", lat0: -10.0, lat1: 2.5, lng0: -70.0, lng1: -48.0, weight: 4 },
  { name: "Argentina", lat0: -41.0, lat1: -22.0, lng0: -69.0, lng1: -57.5, weight: 16 },
  { name: "Patagonia", lat0: -55.0, lat1: -41.0, lng0: -73.5, lng1: -63.0, weight: 5 },
  { name: "Chile", lat0: -41.0, lat1: -18.0, lng0: -73.7, lng1: -69.0, weight: 10 },
  { name: "Andes north", lat0: -18.5, lat1: 1.5, lng0: -81.3, lng1: -63.5, weight: 12 },
  { name: "Colombia & Venezuela", lat0: 1.0, lat1: 11.5, lng0: -77.5, lng1: -61.0, weight: 10 },
  { name: "Uruguay & Paraguay", lat0: -35.0, lat1: -21.0, lng0: -62.0, lng1: -53.2, weight: 7 },

  // ---- Africa ----
  { name: "South Africa", lat0: -34.9, lat1: -22.1, lng0: 16.5, lng1: 32.9, weight: 14 },
  { name: "Botswana & Namibia", lat0: -28.9, lat1: -17.8, lng0: 11.7, lng1: 29.4, weight: 5 },
  { name: "East Africa", lat0: -12.0, lat1: 5.0, lng0: 29.5, lng1: 41.9, weight: 8 },
  { name: "Nile & Egypt", lat0: 22.0, lat1: 31.6, lng0: 25.0, lng1: 34.2, weight: 6 },
  { name: "Maghreb", lat0: 27.7, lat1: 37.3, lng0: -13.0, lng1: 11.6, weight: 8 },
  { name: "West Africa coast", lat0: 4.3, lat1: 14.8, lng0: -17.6, lng1: 3.8, weight: 7 },
  { name: "Nigeria & Cameroon", lat0: 3.8, lat1: 13.5, lng0: 3.0, lng1: 15.0, weight: 5 },
  { name: "Ethiopia & Horn", lat0: 3.5, lat1: 15.0, lng0: 33.0, lng1: 48.0, weight: 3 },
  { name: "Madagascar & islands", lat0: -25.6, lat1: -11.9, lng0: 43.2, lng1: 57.8, weight: 3 },
  { name: "Ghana to Congo", lat0: -13.0, lat1: 5.0, lng0: 9.0, lng1: 30.0, weight: 3 },

  // ---- Asia ----
  { name: "Japan", lat0: 31.0, lat1: 45.5, lng0: 129.5, lng1: 145.8, weight: 26 },
  { name: "South Korea", lat0: 33.2, lat1: 38.5, lng0: 126.0, lng1: 129.6, weight: 12 },
  { name: "Taiwan", lat0: 21.9, lat1: 25.3, lng0: 120.0, lng1: 122.0, weight: 6 },
  { name: "Southeast Asia mainland", lat0: 5.6, lat1: 21.5, lng0: 97.4, lng1: 109.5, weight: 16 },
  { name: "Malaysia & Singapore", lat0: 1.1, lat1: 7.0, lng0: 99.6, lng1: 119.3, weight: 9 },
  { name: "Indonesia", lat0: -10.5, lat1: 5.9, lng0: 95.2, lng1: 141.0, weight: 14 },
  { name: "Philippines", lat0: 5.5, lat1: 18.7, lng0: 119.8, lng1: 126.6, weight: 9 },
  { name: "India north", lat0: 21.0, lat1: 32.6, lng0: 69.5, lng1: 88.5, weight: 18 },
  { name: "India south", lat0: 8.1, lat1: 21.0, lng0: 72.8, lng1: 85.0, weight: 16 },
  { name: "Sri Lanka", lat0: 5.9, lat1: 9.8, lng0: 79.7, lng1: 81.9, weight: 4 },
  { name: "Bangladesh & Nepal", lat0: 21.6, lat1: 30.4, lng0: 80.1, lng1: 92.6, weight: 6 },
  { name: "Israel & Jordan", lat0: 29.5, lat1: 33.3, lng0: 34.3, lng1: 39.3, weight: 6 },
  { name: "Gulf states", lat0: 22.6, lat1: 30.1, lng0: 46.5, lng1: 59.8, weight: 6 },
  { name: "Caucasus", lat0: 38.4, lat1: 43.6, lng0: 40.0, lng1: 50.4, weight: 5 },
  { name: "Central Asia", lat0: 37.0, lat1: 54.0, lng0: 51.0, lng1: 80.0, weight: 6 },
  { name: "Mongolia", lat0: 42.0, lat1: 50.5, lng0: 88.0, lng1: 118.0, weight: 3 },
  { name: "Hong Kong & Macau", lat0: 22.1, lat1: 22.6, lng0: 113.5, lng1: 114.4, weight: 3 },

  // ---- Oceania ----
  { name: "Australia east", lat0: -38.6, lat1: -16.0, lng0: 145.0, lng1: 153.6, weight: 18 },
  { name: "Australia southeast", lat0: -39.2, lat1: -30.0, lng0: 137.0, lng1: 148.0, weight: 10 },
  { name: "Australia west", lat0: -35.2, lat1: -20.0, lng0: 114.0, lng1: 129.0, weight: 7 },
  { name: "Australia outback", lat0: -30.0, lat1: -12.0, lng0: 120.0, lng1: 145.0, weight: 4 },
  { name: "Tasmania", lat0: -43.6, lat1: -40.6, lng0: 144.6, lng1: 148.4, weight: 3 },
  { name: "New Zealand", lat0: -46.8, lat1: -34.4, lng0: 166.5, lng1: 178.5, weight: 12 },
  { name: "Pacific islands", lat0: -22.0, lat1: -8.0, lng0: 158.0, lng1: 180.0, weight: 2 },
];

const TOTAL_WEIGHT = REGIONS.reduce((s, r) => s + r.weight, 0);

/** A uniformly random point inside a weight-selected region. */
export function sampleCandidate(): { lat: number; lng: number; region: string } {
  let t = Math.random() * TOTAL_WEIGHT;
  let region = REGIONS[0]!;
  for (const r of REGIONS) {
    t -= r.weight;
    if (t <= 0) {
      region = r;
      break;
    }
  }
  // Latitude is sampled with an area correction so wide boxes don't over-sample poles.
  const sin0 = Math.sin((region.lat0 * Math.PI) / 180);
  const sin1 = Math.sin((region.lat1 * Math.PI) / 180);
  const lat = (Math.asin(sin0 + Math.random() * (sin1 - sin0)) * 180) / Math.PI;
  const lng = region.lng0 + Math.random() * (region.lng1 - region.lng0);
  return { lat, lng, region: region.name };
}

/**
 * Continent tag per box, matched to the continent field of our country list so
 * scoped play and answer validation agree (e.g. the dataset files Russia under
 * Europe and Türkiye under Asia).
 */
const REGION_CONTINENT: Record<string, string> = {
  France: "Europe",
  Iberia: "Europe",
  Italy: "Europe",
  Germany: "Europe",
  "Britain & Ireland": "Europe",
  Benelux: "Europe",
  "Alps & Austria": "Europe",
  "Poland & Czechia": "Europe",
  Balkans: "Europe",
  Nordics: "Europe",
  "Northern Scandinavia": "Europe",
  Baltics: "Europe",
  Iceland: "Europe",
  "Greece & Aegean": "Europe",
  "Türkiye": "Asia",
  "Ukraine & Moldova": "Europe",
  "Western Russia": "Europe",
  "Siberia corridor": "Europe",
  "US Northeast": "North America",
  "US Southeast": "North America",
  "US Midwest": "North America",
  "US South Central": "North America",
  "US Mountain West": "North America",
  "US West Coast": "North America",
  Alaska: "North America",
  Hawaii: "North America",
  "Eastern Canada": "North America",
  "Western Canada": "North America",
  "Northern Canada": "North America",
  Mexico: "North America",
  "Central America": "North America",
  Caribbean: "North America",
  "Brazil Southeast": "South America",
  "Brazil South": "South America",
  "Brazil Northeast": "South America",
  Amazonia: "South America",
  Argentina: "South America",
  Patagonia: "South America",
  Chile: "South America",
  "Andes north": "South America",
  "Colombia & Venezuela": "South America",
  "Uruguay & Paraguay": "South America",
  "South Africa": "Africa",
  "Botswana & Namibia": "Africa",
  "East Africa": "Africa",
  "Nile & Egypt": "Africa",
  Maghreb: "Africa",
  "West Africa coast": "Africa",
  "Nigeria & Cameroon": "Africa",
  "Ethiopia & Horn": "Africa",
  "Madagascar & islands": "Africa",
  "Ghana to Congo": "Africa",
  Japan: "Asia",
  "South Korea": "Asia",
  Taiwan: "Asia",
  "Southeast Asia mainland": "Asia",
  "Malaysia & Singapore": "Asia",
  Indonesia: "Asia",
  Philippines: "Asia",
  "India north": "Asia",
  "India south": "Asia",
  "Sri Lanka": "Asia",
  "Bangladesh & Nepal": "Asia",
  "Israel & Jordan": "Asia",
  "Gulf states": "Asia",
  Caucasus: "Asia",
  "Central Asia": "Asia",
  Mongolia: "Asia",
  "Hong Kong & Macau": "Asia",
  "Australia east": "Oceania",
  "Australia southeast": "Oceania",
  "Australia west": "Oceania",
  "Australia outback": "Oceania",
  Tasmania: "Oceania",
  "New Zealand": "Oceania",
  "Pacific islands": "Oceania",
};

/** Boxes belonging to one continent; empty means we have no coverage model. */
export function regionsForContinent(continent: string): Region[] {
  return REGIONS.filter((r) => REGION_CONTINENT[r.name] === continent);
}

/** A uniformly random point inside a weight-selected region of the given pool. */
export function sampleFrom(pool: Region[]): { lat: number; lng: number; region: string } {
  const list = pool.length ? pool : REGIONS;
  const total = list.reduce((s, r) => s + r.weight, 0);
  let t = Math.random() * total;
  let region = list[0]!;
  for (const r of list) {
    t -= r.weight;
    if (t <= 0) {
      region = r;
      break;
    }
  }
  const sin0 = Math.sin((region.lat0 * Math.PI) / 180);
  const sin1 = Math.sin((region.lat1 * Math.PI) / 180);
  const lat = (Math.asin(sin0 + Math.random() * (sin1 - sin0)) * 180) / Math.PI;
  const lng = region.lng0 + Math.random() * (region.lng1 - region.lng0);
  return { lat, lng, region: region.name };
}
