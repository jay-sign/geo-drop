export type GameLocation = {
  lat: number;
  lng: number;
  country: string;
  continent: string;
};

/** Curated worldwide coordinates with reliable Street View coverage. */
export const LOCATIONS: GameLocation[] = [
  { lat: 48.858844, lng: 2.294351, country: "France", continent: "Europe" },
  { lat: 48.873792, lng: 2.295028, country: "France", continent: "Europe" },
  { lat: 43.296482, lng: 5.36978, country: "France", continent: "Europe" },
  { lat: 45.764043, lng: 4.835659, country: "France", continent: "Europe" },
  { lat: 51.500729, lng: -0.124625, country: "United Kingdom", continent: "Europe" },
  { lat: 53.480759, lng: -2.242631, country: "United Kingdom", continent: "Europe" },
  { lat: 55.953251, lng: -3.188267, country: "United Kingdom", continent: "Europe" },
  { lat: 53.349805, lng: -6.26031, country: "Ireland", continent: "Europe" },
  { lat: 52.370216, lng: 4.895168, country: "Netherlands", continent: "Europe" },
  { lat: 51.92442, lng: 4.477733, country: "Netherlands", continent: "Europe" },
  { lat: 50.85034, lng: 4.35171, country: "Belgium", continent: "Europe" },
  { lat: 52.520008, lng: 13.404954, country: "Germany", continent: "Europe" },
  { lat: 48.135125, lng: 11.581981, country: "Germany", continent: "Europe" },
  { lat: 50.110924, lng: 8.682127, country: "Germany", continent: "Europe" },
  { lat: 47.376887, lng: 8.541694, country: "Switzerland", continent: "Europe" },
  { lat: 46.204391, lng: 6.143158, country: "Switzerland", continent: "Europe" },
  { lat: 48.208174, lng: 16.373819, country: "Austria", continent: "Europe" },
  { lat: 41.902783, lng: 12.496366, country: "Italy", continent: "Europe" },
  { lat: 45.464204, lng: 9.189982, country: "Italy", continent: "Europe" },
  { lat: 43.769562, lng: 11.255814, country: "Italy", continent: "Europe" },
  { lat: 40.851775, lng: 14.268124, country: "Italy", continent: "Europe" },
  { lat: 40.416775, lng: -3.70379, country: "Spain", continent: "Europe" },
  { lat: 41.385064, lng: 2.173404, country: "Spain", continent: "Europe" },
  { lat: 37.389092, lng: -5.984459, country: "Spain", continent: "Europe" },
  { lat: 38.722252, lng: -9.139337, country: "Portugal", continent: "Europe" },
  { lat: 41.157944, lng: -8.629105, country: "Portugal", continent: "Europe" },
  { lat: 37.98381, lng: 23.727539, country: "Greece", continent: "Europe" },
  { lat: 59.329323, lng: 18.068581, country: "Sweden", continent: "Europe" },
  { lat: 59.913869, lng: 10.752245, country: "Norway", continent: "Europe" },
  { lat: 60.391263, lng: 5.322054, country: "Norway", continent: "Europe" },
  { lat: 55.676098, lng: 12.568337, country: "Denmark", continent: "Europe" },
  { lat: 60.169856, lng: 24.938379, country: "Finland", continent: "Europe" },
  { lat: 64.146582, lng: -21.942635, country: "Iceland", continent: "Europe" },
  { lat: 52.229676, lng: 21.012229, country: "Poland", continent: "Europe" },
  { lat: 50.075539, lng: 14.4378, country: "Czechia", continent: "Europe" },
  { lat: 47.497912, lng: 19.040235, country: "Hungary", continent: "Europe" },
  { lat: 44.426767, lng: 26.102538, country: "Romania", continent: "Europe" },
  { lat: 45.815399, lng: 15.966568, country: "Croatia", continent: "Europe" },
  { lat: 46.056946, lng: 14.505751, country: "Slovenia", continent: "Europe" },
  { lat: 54.687157, lng: 25.279652, country: "Lithuania", continent: "Europe" },
  { lat: 56.949649, lng: 24.105186, country: "Latvia", continent: "Europe" },
  { lat: 59.436962, lng: 24.753574, country: "Estonia", continent: "Europe" },
  { lat: 41.008238, lng: 28.978359, country: "Türkiye", continent: "Europe" },
  { lat: 40.748817, lng: -73.985428, country: "USA", continent: "North America" },
  { lat: 37.77493, lng: -122.419416, country: "USA", continent: "North America" },
  { lat: 34.052235, lng: -118.243683, country: "USA", continent: "North America" },
  { lat: 41.878113, lng: -87.629799, country: "USA", continent: "North America" },
  { lat: 29.760427, lng: -95.369804, country: "USA", continent: "North America" },
  { lat: 25.76168, lng: -80.19179, country: "USA", continent: "North America" },
  { lat: 47.606209, lng: -122.332069, country: "USA", continent: "North America" },
  { lat: 39.739236, lng: -104.990251, country: "USA", continent: "North America" },
  { lat: 36.169941, lng: -115.13983, country: "USA", continent: "North America" },
  { lat: 30.267153, lng: -97.743061, country: "USA", continent: "North America" },
  { lat: 42.360083, lng: -71.05888, country: "USA", continent: "North America" },
  { lat: 38.907192, lng: -77.036871, country: "USA", continent: "North America" },
  { lat: 21.306944, lng: -157.858337, country: "USA", continent: "North America" },
  { lat: 61.217381, lng: -149.863129, country: "USA", continent: "North America" },
  { lat: 44.427963, lng: -110.588455, country: "USA", continent: "North America" },
  { lat: 43.653226, lng: -79.383184, country: "Canada", continent: "North America" },
  { lat: 45.501689, lng: -73.567256, country: "Canada", continent: "North America" },
  { lat: 49.282729, lng: -123.120738, country: "Canada", continent: "North America" },
  { lat: 51.044733, lng: -114.071883, country: "Canada", continent: "North America" },
  { lat: 46.813878, lng: -71.207981, country: "Canada", continent: "North America" },
  { lat: 19.432608, lng: -99.133209, country: "Mexico", continent: "North America" },
  { lat: 20.967778, lng: -89.62417, country: "Mexico", continent: "North America" },
  { lat: 20.659699, lng: -103.349609, country: "Mexico", continent: "North America" },
  { lat: 9.928069, lng: -84.090725, country: "Costa Rica", continent: "North America" },
  { lat: 8.98333, lng: -79.516670, country: "Panama", continent: "North America" },
  { lat: 23.11333, lng: -82.366348, country: "Cuba", continent: "North America" },
  { lat: -23.55052, lng: -46.633308, country: "Brazil", continent: "South America" },
  { lat: -22.906847, lng: -43.172896, country: "Brazil", continent: "South America" },
  { lat: -15.794229, lng: -47.882166, country: "Brazil", continent: "South America" },
  { lat: -30.034647, lng: -51.217658, country: "Brazil", continent: "South America" },
  { lat: -34.603684, lng: -58.381559, country: "Argentina", continent: "South America" },
  { lat: -32.889458, lng: -68.845839, country: "Argentina", continent: "South America" },
  { lat: -33.44889, lng: -70.669265, country: "Chile", continent: "South America" },
  { lat: -53.163833, lng: -70.917068, country: "Chile", continent: "South America" },
  { lat: -12.046374, lng: -77.042793, country: "Peru", continent: "South America" },
  { lat: -13.53195, lng: -71.967463, country: "Peru", continent: "South America" },
  { lat: 4.710989, lng: -74.072092, country: "Colombia", continent: "South America" },
  { lat: 6.244203, lng: -75.581212, country: "Colombia", continent: "South America" },
  { lat: -0.180653, lng: -78.467838, country: "Ecuador", continent: "South America" },
  { lat: -34.901112, lng: -56.164531, country: "Uruguay", continent: "South America" },
  { lat: -16.489689, lng: -68.119293, country: "Bolivia", continent: "South America" },
  { lat: 35.676193, lng: 139.650311, country: "Japan", continent: "Asia" },
  { lat: 34.693738, lng: 135.502165, country: "Japan", continent: "Asia" },
  { lat: 35.011636, lng: 135.768029, country: "Japan", continent: "Asia" },
  { lat: 43.06207, lng: 141.354376, country: "Japan", continent: "Asia" },
  { lat: 37.566535, lng: 126.977969, country: "South Korea", continent: "Asia" },
  { lat: 35.179554, lng: 129.075642, country: "South Korea", continent: "Asia" },
  { lat: 25.032969, lng: 121.565418, country: "Taiwan", continent: "Asia" },
  { lat: 1.352083, lng: 103.819836, country: "Singapore", continent: "Asia" },
  { lat: 13.756331, lng: 100.501765, country: "Thailand", continent: "Asia" },
  { lat: 18.788343, lng: 98.98531, country: "Thailand", continent: "Asia" },
  { lat: 3.139003, lng: 101.686855, country: "Malaysia", continent: "Asia" },
  { lat: -6.208763, lng: 106.845599, country: "Indonesia", continent: "Asia" },
  { lat: -8.409518, lng: 115.188919, country: "Indonesia", continent: "Asia" },
  { lat: 14.599512, lng: 120.98422, country: "Philippines", continent: "Asia" },
  { lat: 28.613939, lng: 77.209021, country: "India", continent: "Asia" },
  { lat: 19.075984, lng: 72.877656, country: "India", continent: "Asia" },
  { lat: 12.971599, lng: 77.594563, country: "India", continent: "Asia" },
  { lat: 27.175015, lng: 78.042155, country: "India", continent: "Asia" },
  { lat: 6.927079, lng: 79.861244, country: "Sri Lanka", continent: "Asia" },
  { lat: 27.717245, lng: 85.323961, country: "Nepal", continent: "Asia" },
  { lat: 25.204849, lng: 55.270783, country: "UAE", continent: "Asia" },
  { lat: 31.768319, lng: 35.21371, country: "Israel", continent: "Asia" },
  { lat: 32.085299, lng: 34.781768, country: "Israel", continent: "Asia" },
  { lat: 41.716667, lng: 44.783333, country: "Georgia", continent: "Asia" },
  { lat: 43.238949, lng: 76.889709, country: "Kazakhstan", continent: "Asia" },
  { lat: 55.755826, lng: 37.6173, country: "Russia", continent: "Europe" },
  { lat: 59.934281, lng: 30.335099, country: "Russia", continent: "Europe" },
  { lat: 22.396428, lng: 114.109497, country: "Hong Kong", continent: "Asia" },
  { lat: -33.868821, lng: 151.209296, country: "Australia", continent: "Oceania" },
  { lat: -37.813628, lng: 144.963058, country: "Australia", continent: "Oceania" },
  { lat: -27.469771, lng: 153.025124, country: "Australia", continent: "Oceania" },
  { lat: -31.950527, lng: 115.860457, country: "Australia", continent: "Oceania" },
  { lat: -34.928499, lng: 138.600746, country: "Australia", continent: "Oceania" },
  { lat: -42.882138, lng: 147.327195, country: "Australia", continent: "Oceania" },
  { lat: -36.848461, lng: 174.763336, country: "New Zealand", continent: "Oceania" },
  { lat: -45.031162, lng: 168.662644, country: "New Zealand", continent: "Oceania" },
  { lat: -41.28646, lng: 174.776236, country: "New Zealand", continent: "Oceania" },
  { lat: -33.924869, lng: 18.424055, country: "South Africa", continent: "Africa" },
  { lat: -26.204103, lng: 28.047305, country: "South Africa", continent: "Africa" },
  { lat: -29.858681, lng: 31.021839, country: "South Africa", continent: "Africa" },
  { lat: -1.292066, lng: 36.821946, country: "Kenya", continent: "Africa" },
  { lat: -6.792354, lng: 39.208328, country: "Tanzania", continent: "Africa" },
  { lat: 30.044420, lng: 31.235712, country: "Egypt", continent: "Africa" },
  { lat: 31.205753, lng: 29.924526, country: "Egypt", continent: "Africa" },
  { lat: 33.589886, lng: -7.603869, country: "Morocco", continent: "Africa" },
  { lat: 31.629472, lng: -7.981084, country: "Morocco", continent: "Africa" },
  { lat: 14.716677, lng: -17.467686, country: "Senegal", continent: "Africa" },
  { lat: -22.559722, lng: 17.083611, country: "Namibia", continent: "Africa" },
  { lat: -20.164423, lng: 57.504723, country: "Mauritius", continent: "Africa" },
  { lat: 5.603717, lng: -0.186964, country: "Ghana", continent: "Africa" },
  { lat: 6.524379, lng: 3.379206, country: "Nigeria", continent: "Africa" },
];

export function pickRandomLocations(count: number): GameLocation[] {
  const pool = [...LOCATIONS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i]!, pool[j]!] = [pool[j]!, pool[i]!];
  }
  return pool.slice(0, count);
}

const ALL_COUNTRIES = Array.from(
  new Map(LOCATIONS.map((l) => [l.country, l.continent])).entries(),
).map(([country, continent]) => ({ country, continent }));

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i]!, a[j]!] = [a[j]!, a[i]!];
  }
  return a;
}

/** Four country options for the multiple-choice mode: the answer plus 3 plausible decoys. */
export function buildCountryOptions(correct: string, continent?: string): string[] {
  const others = ALL_COUNTRIES.filter((c) => c.country !== correct);
  const near = shuffle(others.filter((c) => c.continent === continent)).map((c) => c.country);
  const far = shuffle(others.filter((c) => c.continent !== continent)).map((c) => c.country);
  const decoys = [...near, ...far].slice(0, 3);
  return shuffle([correct, ...decoys]);
}

/** ISO 3166-1 alpha-2 codes for the countries used in this game. */
const COUNTRY_CODES: Record<string, string> = {
  Argentina: "AR", Australia: "AU", Austria: "AT", Belgium: "BE", Bolivia: "BO",
  Brazil: "BR", Canada: "CA", Chile: "CL", Colombia: "CO", "Costa Rica": "CR",
  Croatia: "HR", Cuba: "CU", Czechia: "CZ", Denmark: "DK", Ecuador: "EC",
  Egypt: "EG", Estonia: "EE", Finland: "FI", France: "FR", Georgia: "GE",
  Germany: "DE", Ghana: "GH", Greece: "GR", "Hong Kong": "HK", Hungary: "HU",
  Iceland: "IS", India: "IN", Indonesia: "ID", Ireland: "IE", Israel: "IL",
  Italy: "IT", Japan: "JP", Kazakhstan: "KZ", Kenya: "KE", Latvia: "LV",
  Lithuania: "LT", Malaysia: "MY", Mauritius: "MU", Mexico: "MX", Morocco: "MA",
  Namibia: "NA", Nepal: "NP", Netherlands: "NL", "New Zealand": "NZ", Nigeria: "NG",
  Norway: "NO", Panama: "PA", Peru: "PE", Philippines: "PH", Poland: "PL",
  Portugal: "PT", Romania: "RO", Russia: "RU", Senegal: "SN", Singapore: "SG",
  Slovenia: "SI", "South Africa": "ZA", "South Korea": "KR", Spain: "ES",
  "Sri Lanka": "LK", Sweden: "SE", Switzerland: "CH", Taiwan: "TW", Tanzania: "TZ",
  Thailand: "TH", "Türkiye": "TR", UAE: "AE", USA: "US", "United Kingdom": "GB",
  Uruguay: "UY",
};

export function countryCode(country: string): string | null {
  return COUNTRY_CODES[country] ?? null;
}

/** Flag image URL (SVG) for a country name, or null when unknown. */
export function countryFlagUrl(country: string): string | null {
  const code = countryCode(country);
  return code ? `https://flagcdn.com/${code.toLowerCase()}.svg` : null;
}
