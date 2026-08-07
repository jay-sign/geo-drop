/**
 * World country reference: display name, ISO 3166-1 alpha-2 code, continent and
 * centroid. Used for flags, four-choice decoys and country-aware scoring on
 * procedurally sampled drops.
 */
export type Country = {
  name: string;
  code: string;
  continent: string;
  lat: number;
  lng: number;
};

const RAW: [string, string, string, number, number][] = [
  ["Afghanistan","AF","Asia",34.134,66.592],
  ["Albania","AL","Europe",41.142,20.061],
  ["Algeria","DZ","Africa",28.351,2.656],
  ["American Samoa","AS","Oceania",-14.306,-170.701],
  ["Andorra","AD","Europe",42.549,1.58],
  ["Angola","AO","Africa",-12.167,17.652],
  ["Anguilla","AI","North America",18.223,-63.06],
  ["Antigua and Barbuda","AG","North America",17.071,-61.785],
  ["Argentina","AR","South America",-35.697,-64.532],
  ["Armenia","AM","Asia",40.178,45.055],
  ["Aruba","AW","North America",12.516,-69.976],
  ["Australia","AU","Oceania",-25.697,134.023],
  ["Austria","AT","Europe",47.632,13.798],
  ["Azerbaijan","AZ","Asia",40.392,48.635],
  ["Bahamas","BS","North America",24.722,-78.073],
  ["Bahrain","BH","Asia",26.048,50.541],
  ["Bangladesh","BD","Asia",23.674,90.432],
  ["Barbados","BB","North America",13.183,-59.557],
  ["Belarus","BY","Europe",53.468,27.964],
  ["Belgium","BE","Europe",50.618,4.675],
  ["Belize","BZ","North America",17.243,-88.683],
  ["Benin","BJ","Africa",9.503,2.306],
  ["Bermuda","BM","North America",32.315,-64.746],
  ["Bhutan","BT","Asia",27.422,90.467],
  ["Bolivia","BO","South America",-16.731,-64.452],
  ["Bonaire","BQ","North America",12.181,-68.294],
  ["Bosnia and Herzegovina","BA","Europe",44.144,17.835],
  ["Botswana","BW","Africa",-22.237,23.858],
  ["Bouvet Island","BV","North America",-54.423,3.412],
  ["Brazil","BR","South America",-11.525,-54.355],
  ["British Indian Ocean Territory","IO","Africa",-7.324,72.435],
  ["British Virgin Islands","VG","North America",18.422,-64.624],
  ["Brunei Darussalam","BN","Asia",4.543,114.643],
  ["Bulgaria","BG","Europe",42.82,25.252],
  ["Burkina Faso","BF","Africa",12.109,-1.693],
  ["Burundi","BI","Africa",-3.261,29.885],
  ["Cabo Verde","CV","Africa",15.076,-23.634],
  ["Cambodia","KH","Asia",12.699,105.04],
  ["Cameroon","CM","Africa",6.294,12.948],
  ["Canada","CA","North America",57.55,-98.417],
  ["Canarias","ES","Europe",28.298,-16.538],
  ["Cayman Islands","KY","North America",19.311,-81.252],
  ["Central African Republic","CF","Africa",6.331,20.521],
  ["Chad","TD","Africa",15.283,18.427],
  ["Chile","CL","South America",-37.829,-70.769],
  ["China","CN","Asia",38.073,104.691],
  ["Christmas Island","CX","Oceania",-10.446,105.702],
  ["Cocos Islands","CC","Oceania",-12.171,96.837],
  ["Colombia","CO","South America",4.188,-72.645],
  ["Comoros","KM","Africa",-11.659,43.348],
  ["Congo","CG","Africa",-0.729,14.88],
  ["Congo DRC","CD","Africa",-3.339,23.42],
  ["Cook Islands","CK","Oceania",-21.223,-159.788],
  ["Costa Rica","CR","North America",9.863,-84.147],
  ["Croatia","HR","Europe",44.912,16.626],
  ["Cuba","CU","North America",21.476,-79.698],
  ["Curacao","CW","North America",12.2,-68.969],
  ["Cyprus","CY","Asia",35.117,33.375],
  ["Czech Republic","CZ","Europe",49.749,15.383],
  ["Côte d'Ivoire","CI","Africa",7.537,-5.572],
  ["Denmark","DK","Europe",56.001,9.379],
  ["Djibouti","DJ","Africa",11.75,42.613],
  ["Dominica","DM","North America",15.429,-61.36],
  ["Dominican Republic","DO","North America",18.78,-70.435],
  ["Ecuador","EC","South America",-1.564,-78.463],
  ["Egypt","EG","Africa",26.605,30.24],
  ["El Salvador","SV","North America",13.758,-88.859],
  ["Equatorial Guinea","GQ","Africa",1.595,10.425],
  ["Eritrea","ER","Africa",15.006,39.267],
  ["Estonia","EE","Europe",58.648,25.917],
  ["Eswatini","SZ","Africa",-26.563,31.511],
  ["Ethiopia","ET","Africa",8.729,39.915],
  ["Falkland Islands","FK","South America",-51.759,-58.747],
  ["Faroe Islands","FO","Europe",62.131,-6.981],
  ["Fiji","FJ","Oceania",-17.822,177.981],
  ["Finland","FI","Europe",65.016,25.657],
  ["France","FR","Europe",46.642,2.194],
  ["French Guiana","GF","South America",3.857,-53.322],
  ["French Polynesia","PF","Oceania",-17.675,-149.4],
  ["French Southern Territories","TF","Africa",-49.263,69.547],
  ["Gabon","GA","Africa",-0.628,11.839],
  ["Gambia","GM","Africa",13.429,-15.383],
  ["Georgia","GE","Asia",42.18,43.379],
  ["Germany","DE","Europe",51.083,10.426],
  ["Ghana","GH","Africa",7.945,-1.219],
  ["Gibraltar","GI","Europe",36.14,-5.346],
  ["Glorioso Islands","TF","Africa",-11.566,47.291],
  ["Greece","GR","Europe",39.42,23.11],
  ["Greenland","GL","North America",74.168,-42.076],
  ["Grenada","GD","North America",12.113,-61.679],
  ["Guadeloupe","GP","North America",16.244,-61.544],
  ["Guam","GU","Oceania",13.445,144.78],
  ["Guatemala","GT","North America",15.821,-90.312],
  ["Guernsey","GG","Europe",49.459,-2.576],
  ["Guinea","GN","Africa",10.256,-10.987],
  ["Guinea-Bissau","GW","Africa",11.98,-14.98],
  ["Guyana","GY","South America",4.682,-58.914],
  ["Haiti","HT","North America",18.884,-72.893],
  ["Heard Island and McDonald Islands","HM","Oceania",-53.084,73.493],
  ["Honduras","HN","North America",14.74,-86.493],
  ["Hungary","HU","Europe",47.225,19.396],
  ["Iceland","IS","Europe",65.124,-19.057],
  ["India","IN","Asia",23.586,81.173],
  ["Indonesia","ID","Asia",0.156,113.965],
  ["Iran","IR","Asia",32.906,54.237],
  ["Iraq","IQ","Asia",33.105,43.833],
  ["Ireland","IE","Europe",53.305,-8.241],
  ["Isle of Man","IM","Europe",54.229,-4.533],
  ["Israel","IL","Asia",31.514,35.028],
  ["Italy","IT","Europe",42.982,12.764],
  ["Jamaica","JM","North America",18.122,-77.304],
  ["Japan","JP","Asia",36.767,137.469],
  ["Jersey","JE","Europe",49.215,-2.129],
  ["Jordan","JO","Asia",31.387,36.957],
  ["Juan De Nova Island","TF","Africa",-17.064,42.744],
  ["Kazakhstan","KZ","Asia",47.641,66.376],
  ["Kenya","KE","Africa",0.69,37.953],
  ["Kiribati","KI","Oceania",1.868,-157.39],
  ["Kuwait","KW","Asia",29.281,47.563],
  ["Kyrgyzstan","KG","Asia",41.357,74.175],
  ["Laos","LA","Asia",18.117,103.764],
  ["Latvia","LV","Europe",56.814,24.694],
  ["Lebanon","LB","Asia",33.912,35.897],
  ["Lesotho","LS","Africa",-29.602,28.245],
  ["Liberia","LR","Africa",6.52,-9.259],
  ["Libya","LY","Africa",27.203,17.911],
  ["Liechtenstein","LI","Europe",47.146,9.548],
  ["Lithuania","LT","Europe",55.294,23.946],
  ["Luxembourg","LU","Europe",49.775,6.103],
  ["Madagascar","MG","Africa",-19.042,46.685],
  ["Malawi","MW","Africa",-13.129,34.234],
  ["Malaysia","MY","Asia",3.672,114.633],
  ["Maldives","MV","Asia",-0.607,73.101],
  ["Mali","ML","Africa",17.168,-4.346],
  ["Malta","MT","Europe",35.891,14.442],
  ["Marshall Islands","MH","Oceania",7.308,168.72],
  ["Martinique","MQ","North America",14.643,-61.014],
  ["Mauritania","MR","Africa",20.467,-10.495],
  ["Mauritius","MU","Africa",-20.281,57.564],
  ["Mayotte","YT","Africa",-12.824,45.128],
  ["Mexico","MX","North America",23.874,-101.554],
  ["Micronesia","FM","Oceania",6.879,158.229],
  ["Moldova","MD","Europe",47.073,28.391],
  ["Monaco","MC","Europe",43.748,7.413],
  ["Mongolia","MN","Asia",47.086,103.399],
  ["Montenegro","ME","Europe",42.737,19.295],
  ["Montserrat","MS","North America",16.735,-62.187],
  ["Morocco","MA","Africa",28.688,-8.817],
  ["Mozambique","MZ","Africa",-17.525,35.209],
  ["Myanmar","MM","Asia",19.901,97.089],
  ["Namibia","NA","Africa",-21.909,18.165],
  ["Nauru","NR","Oceania",-0.522,166.929],
  ["Nepal","NP","Asia",28.301,84.134],
  ["Netherlands","NL","Europe",52.134,5.554],
  ["New Caledonia","NC","Oceania",-21.33,165.508],
  ["New Zealand","NZ","Oceania",-43.828,170.69],
  ["Nicaragua","NI","North America",12.894,-85.016],
  ["Niger","NE","Africa",17.081,8.869],
  ["Nigeria","NG","Africa",9.61,8.148],
  ["Niue","NU","Oceania",-19.052,-169.869],
  ["Norfolk Island","NF","Oceania",-29.038,167.953],
  ["North Korea","KP","Asia",40.192,127.338],
  ["North Macedonia","MK","Europe",41.594,21.71],
  ["Northern Mariana Islands","MP","Oceania",15.178,145.741],
  ["Norway","NO","Europe",64.978,16.67],
  ["Oman","OM","Asia",20.724,55.841],
  ["Pakistan","PK","Asia",30.116,69.088],
  ["Palau","PW","Oceania",7.535,134.58],
  ["Palestinian Territory","PS","Asia",31.931,35.243],
  ["Panama","PA","North America",8.44,-80.144],
  ["Papua New Guinea","PG","Oceania",-7.157,144.835],
  ["Paraguay","PY","South America",-23.422,-58.389],
  ["Peru","PE","South America",-8.523,-74.114],
  ["Philippines","PH","Asia",15.587,121.822],
  ["Pitcairn","PN","Oceania",-24.366,-128.315],
  ["Poland","PL","Europe",52.068,19.436],
  ["Portugal","PT","Europe",39.675,-7.934],
  ["Puerto Rico","PR","North America",18.216,-66.494],
  ["Qatar","QA","Asia",25.319,51.198],
  ["Romania","RO","Europe",45.825,25.094],
  ["Russian Federation","RU","Europe",59.039,98.67],
  ["Rwanda","RW","Africa",-2.015,29.919],
  ["Réunion","RE","Africa",-21.12,55.544],
  ["Saba","BQ","North America",17.633,-63.237],
  ["Saint Barthelemy","BL","North America",17.906,-62.831],
  ["Saint Eustatius","BQ","North America",17.492,-62.978],
  ["Saint Helena","SH","Africa",-15.963,-5.717],
  ["Saint Kitts and Nevis","KN","North America",17.315,-62.746],
  ["Saint Lucia","LC","North America",13.896,-60.969],
  ["Saint Martin","MF","North America",18.078,-63.067],
  ["Saint Pierre and Miquelon","PM","North America",46.952,-56.325],
  ["Saint Vincent and the Grenadines","VC","North America",13.255,-61.194],
  ["Samoa","WS","Oceania",-13.634,-172.441],
  ["San Marino","SM","Europe",43.943,12.461],
  ["Sao Tome and Principe","ST","Africa",0.227,6.606],
  ["Saudi Arabia","SA","Asia",24.136,44.601],
  ["Senegal","SN","Africa",14.229,-14.611],
  ["Serbia","RS","Europe",44.027,20.857],
  ["Seychelles","SC","Africa",-4.66,55.473],
  ["Sierra Leone","SL","Africa",8.561,-11.787],
  ["Singapore","SG","Asia",1.353,103.81],
  ["Sint Maarten","SX","North America",18.039,-63.069],
  ["Slovakia","SK","Europe",48.698,19.581],
  ["Slovenia","SI","Europe",46.138,14.891],
  ["Solomon Islands","SB","Oceania",-9.613,160.165],
  ["Somalia","SO","Africa",6.525,45.4],
  ["South Africa","ZA","Africa",-28.554,24.753],
  ["South Georgia and South Sandwich Islands","GS","North America",-54.377,-36.775],
  ["South Korea","KR","Asia",36.402,127.762],
  ["South Sudan","SS","Africa",7.658,30.385],
  ["Spain","ES","Europe",40.365,-3.652],
  ["Sri Lanka","LK","Asia",7.697,80.669],
  ["Sudan","SD","Africa",15.671,29.951],
  ["Suriname","SR","South America",4.099,-55.856],
  ["Svalbard","SJ","Europe",78.573,16.036],
  ["Sweden","SE","Europe",62.734,17.062],
  ["Switzerland","CH","Europe",46.737,8.287],
  ["Syria","SY","Asia",35.098,38.512],
  ["Tajikistan","TJ","Asia",38.569,70.942],
  ["Tanzania","TZ","Africa",-6.356,34.818],
  ["Thailand","TH","Asia",13.662,101.087],
  ["Timor-Leste","TL","Asia",-8.81,125.95],
  ["Togo","TG","Africa",8.661,0.899],
  ["Tokelau","TK","Oceania",-9.195,-171.853],
  ["Tonga","TO","Oceania",-21.159,-175.204],
  ["Trinidad and Tobago","TT","North America",10.416,-61.372],
  ["Tunisia","TN","Africa",34.086,9.656],
  ["Turkey","TR","Asia",38.932,35.569],
  ["Turkmenistan","TM","Asia",39.061,58.458],
  ["Turks and Caicos Islands","TC","North America",21.8,-71.741],
  ["Tuvalu","TV","Oceania",-8.515,179.218],
  ["US Virgin Islands","VI","North America",17.738,-64.762],
  ["Uganda","UG","Africa",1.282,32.344],
  ["Ukraine","UA","Europe",48.658,31.274],
  ["United Arab Emirates","AE","Asia",24.183,54.279],
  ["United Kingdom","GB","Europe",53.978,-2.853],
  ["United States","US","North America",38.821,-96.332],
  ["United States Minor Outlying Islands","UM","Oceania",19.302,166.638],
  ["Uruguay","UY","South America",-32.782,-56.019],
  ["Uzbekistan","UZ","Asia",41.488,63.855],
  ["Vanuatu","VU","Oceania",-15.189,166.849],
  ["Vatican City","VA","Europe",41.904,12.451],
  ["Venezuela","VE","South America",7.148,-66.365],
  ["Vietnam","VN","Asia",16.517,105.913],
  ["Wallis and Futuna","WF","Oceania",-14.283,-178.127],
  ["Yemen","YE","Asia",16.001,47.468],
  ["Zambia","ZM","Africa",-13.163,27.755],
  ["Zimbabwe","ZW","Africa",-18.927,29.718],
];

/** Tiny dependencies and uninhabited territories never appear as decoys. */
const NOT_A_CHOICE = new Set([
  "AI",
  "AQ",
  "AS",
  "AX",
  "BL",
  "BV",
  "CC",
  "CK",
  "CX",
  "EH",
  "FK",
  "FO",
  "GL",
  "GS",
  "GU",
  "HM",
  "IO",
  "MF",
  "MP",
  "MS",
  "NF",
  "NU",
  "PM",
  "PN",
  "SH",
  "SJ",
  "TF",
  "TK",
  "UM",
  "VA",
  "VG",
  "WF",
]);

export const COUNTRIES: Country[] = RAW.map(([name, code, continent, lat, lng]) => ({
  name,
  code,
  continent,
  lat,
  lng,
}));

const BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));
const BY_NAME = new Map(COUNTRIES.map((c) => [c.name.toLowerCase(), c]));

/** Countries eligible as multiple-choice decoys. */
export const CHOICE_COUNTRIES = COUNTRIES.filter((c) => !NOT_A_CHOICE.has(c.code));

export function countryByCode(code: string | undefined | null): Country | null {
  if (!code) return null;
  return BY_CODE.get(code.toUpperCase()) ?? null;
}

export function countryByName(name: string | undefined | null): Country | null {
  if (!name) return null;
  return BY_NAME.get(name.trim().toLowerCase()) ?? null;
}

function centroidDistanceKm(a: Country, b: { lat: number; lng: number }): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Best-effort country for a coordinate when no ISO code is available. */
export function nearestCountry(point: { lat: number; lng: number }): Country | null {
  let best: Country | null = null;
  let bestKm = Infinity;
  for (const c of CHOICE_COUNTRIES) {
    const km = centroidDistanceKm(c, point);
    if (km < bestKm) {
      bestKm = km;
      best = c;
    }
  }
  return best;
}

/** Resolve the country of a panorama: trust Google's ISO code, else fall back to geometry. */
export function resolveCountry(
  code: string | undefined | null,
  point: { lat: number; lng: number },
): Country | null {
  return countryByCode(code) ?? nearestCountry(point);
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i]!, a[j]!] = [a[j]!, a[i]!];
  }
  return a;
}

/**
 * Plausible options: the answer plus its nearest neighbours, preferring the
 * same continent so the choice is a real one rather than a giveaway.
 */
export function buildCountryOptions(answer: Country, count = 4, pool?: Country[]): Country[] {
  // Scoped games draw decoys only from the countries in play, so the shortlist
  // is always a real question rather than a giveaway.
  const source = pool && pool.length > 1 ? pool : CHOICE_COUNTRIES;
  const total = Math.max(2, Math.min(12, Math.min(source.length, Math.round(count))));
  const others = source.filter((c) => c.code !== answer.code);
  const ranked = others
    .map((c) => ({
      c,
      km: centroidDistanceKm(c, answer) + (c.continent === answer.continent ? 0 : 9000),
    }))
    .sort((a, b) => a.km - b.km)
    .map((r) => r.c);
  // Sample from a nearby pool so repeated drops in one country vary their decoys.
  const window = Math.max(8, (total - 1) * 2);
  const decoys = shuffle(ranked.slice(0, window)).slice(0, total - 1);
  return shuffle([answer, ...decoys]);
}

/** Great-circle distance between two country centroids, in km. */
export function countrySeparationKm(a: Country, b: Country): number {
  return centroidDistanceKm(a, b);
}

/** Flag image URL (SVG) for an ISO alpha-2 code. */
export function flagUrl(code: string | undefined | null): string | null {
  return code ? `https://flagcdn.com/${code.toLowerCase()}.svg` : null;
}
