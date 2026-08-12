/**
 * The country index behind every clue's honesty claim.
 *
 * A clue is only worth showing if it actually narrows the world down, so every
 * derivation here answers the same question: which countries stay possible once
 * you have seen this? `gain()` turns that count into the 0-1 strength the card
 * ranks and draws bars with, so a phone number starting +81 outranks a bus stop
 * without any hand-tuned per-clue scoring.
 */

import countriesData from "./data/countries.json";

export type CountryMeta = {
  name: string;
  /** "left" or "right" — the first thing an expert reads off a scene. */
  side: "left" | "right";
  langs: string[];
  currency: string[];
  region: string | null;
  tld: string | null;
  /** International dialling prefixes, longest-match first when resolving. */
  idd: string[];
};

export const COUNTRIES = countriesData as unknown as Record<string, CountryMeta>;

/** Countries with Street View-ish relevance; the denominator for information gain. */
const PRIOR = 195;

/** 0-1 discriminating power: how much of the world a clue eliminates. */
export function gain(candidates: number): number {
  if (candidates <= 0) return 0;
  const g = Math.log2(PRIOR / Math.max(1, Math.min(PRIOR, candidates)));
  return Math.max(0, Math.min(1, g / Math.log2(PRIOR)));
}

export function countryName(cc: string | null | undefined): string | null {
  if (!cc) return null;
  return COUNTRIES[cc.toLowerCase()]?.name ?? null;
}

export function nameList(codes: string[], max = 3): string {
  const names = codes.map((c) => countryName(c) ?? c.toUpperCase());
  if (names.length <= max) {
    if (names.length === 1) return names[0]!;
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  }
  return `${names.slice(0, max).join(", ")} and ${names.length - max} more`;
}

const byIndex = <T,>(pick: (m: CountryMeta) => T[]) => {
  const map = new Map<string, string[]>();
  for (const [cc, m] of Object.entries(COUNTRIES)) {
    for (const key of pick(m)) {
      const k = String(key).toLowerCase();
      const list = map.get(k);
      if (list) list.push(cc);
      else map.set(k, [cc]);
    }
  }
  return map;
};

const LANG_INDEX = byIndex((m) => m.langs);
const TLD_INDEX = byIndex((m) => (m.tld ? [m.tld] : []));
const IDD_INDEX = byIndex((m) => m.idd);

export const LEFT_SIDE = Object.entries(COUNTRIES)
  .filter(([, m]) => m.side === "left")
  .map(([cc]) => cc);

export function countriesSpeaking(lang: string): string[] {
  return LANG_INDEX.get(lang.toLowerCase()) ?? [];
}

export function countriesForTld(tld: string): string[] {
  return TLD_INDEX.get(tld.toLowerCase()) ?? [];
}

/** Longest dialling prefix that matches, e.g. "+353" before "+35". */
export function countriesForPhone(raw: string): { code: string; countries: string[] } | null {
  const digits = raw.replace(/[^\d+]/g, "");
  if (!digits.startsWith("+")) return null;
  for (let len = 5; len >= 2; len--) {
    const prefix = digits.slice(0, len);
    const hit = IDD_INDEX.get(prefix.toLowerCase());
    if (hit?.length) return { code: prefix, countries: hit };
  }
  return null;
}

/** Countries whose speed limits are posted in miles per hour. */
export const MPH_COUNTRIES = [
  "us", "gb", "lr", "mm", "ag", "bs", "bz", "dm", "gd", "gy", "jm", "kn", "lc",
  "vc", "ws", "vg", "ky", "fk", "ms", "tc", "pr", "vi", "as", "gu", "mp", "bm",
];

/** Writing systems, and everywhere they are used as an everyday street script. */
export const SCRIPT_COUNTRIES: Record<string, string[]> = {
  Thai: ["th"],
  Japanese: ["jp"],
  Korean: ["kr", "kp"],
  Chinese: ["cn", "tw", "hk", "mo", "sg"],
  Cyrillic: ["ru", "ua", "by", "bg", "rs", "mk", "kz", "kg", "tj", "mn", "me"],
  Greek: ["gr", "cy"],
  Arabic: [
    "sa", "eg", "ae", "ma", "dz", "tn", "ly", "jo", "iq", "ir", "sy", "lb",
    "kw", "qa", "bh", "om", "ye", "sd", "pk", "af",
  ],
  Hebrew: ["il"],
  Devanagari: ["in", "np"],
  Bengali: ["bd", "in"],
  Tamil: ["in", "lk", "sg"],
  Georgian: ["ge"],
  Armenian: ["am"],
  Ethiopic: ["et", "er"],
  Khmer: ["kh"],
  Lao: ["la"],
  Burmese: ["mm"],
  Sinhala: ["lk"],
};

/**
 * Road-numbering schemes, the classic "read the shield" tell.
 *
 * Each entry is deliberately honest about ambiguity: an "A12" is a British-style
 * ref but Jersey and the Isle of Man number the same way, so the list says so
 * rather than pretending it is a single-country lock.
 */
export const REF_SCHEMES: { re: RegExp; countries: string[]; label: string }[] = [
  { re: /^(I|US|SR)[- ]?\d+$/i, countries: ["us"], label: "Interstate / US-route numbering" },
  { re: /^BR-\d{3}$/i, countries: ["br"], label: "BR-### federal numbering" },
  { re: /^(SP|MG|RS|PR|BA|GO|MT|CE|PE)-\d{3}$/i, countries: ["br"], label: "Brazilian state numbering" },
  { re: /^(NH|SH)\s?\d+$/i, countries: ["in"], label: "NH / SH numbering" },
  { re: /^(A|B)\d{1,4}(\(M\))?$/, countries: ["gb", "je", "gg", "im"], label: "A-road / B-road numbering" },
  { re: /^[NRL]\d{1,4}$/, countries: ["ie"], label: "N / R road numbering" },
  { re: /^(DN|DJ|DC)\s?\d+/i, countries: ["ro"], label: "DN / DJ numbering" },
  { re: /^(DK|DW)\s?\d+/i, countries: ["pl"], label: "DK / DW numbering" },
  { re: /^(SS|SP|SR)\s?\d+/i, countries: ["it"], label: "SS / SP numbering" },
  { re: /^(L|K|St)\s?\d{1,4}$/, countries: ["de"], label: "Landesstraße numbering" },
  { re: /^(EN|IC|IP)\s?\d+/i, countries: ["pt"], label: "EN / IC numbering" },
  { re: /^(AP|CV|CM|GC|TF|BI|SE|MA)-\d+/i, countries: ["es"], label: "Spanish regional numbering" },
  { re: /^(O|D)-?\d{3,4}$/i, countries: ["tr"], label: "O / D-road numbering" },
  { re: /^I{1,3}\/\d+$/, countries: ["cz"], label: "Roman-numeral class numbering" },
  { re: /^(Fv|Rv)\s?\d+/i, countries: ["no"], label: "Fylkesvei numbering" },
  { re: /^(RN|RP)\s?\d+/i, countries: ["ar"], label: "RN / RP numbering" },
  { re: /^CH-\d+$/i, countries: ["cl"], label: "CH-route numbering" },
  { re: /^PE-\d+/i, countries: ["pe"], label: "PE-route numbering" },
  { re: /^MEX-?\d+/i, countries: ["mx"], label: "MEX federal numbering" },
  { re: /^QL\.?\s?\d+/i, countries: ["vn"], label: "Quốc lộ numbering" },
  { re: /^SH\s?\d+$/i, countries: ["nz"], label: "State Highway numbering" },
  { re: /^[МАРЕНТ][- ]?\d+$/u, countries: ["ru", "by", "ua", "kz"], label: "Cyrillic route numbering" },
];

export function matchRefScheme(ref: string) {
  const value = ref.trim();
  for (const s of REF_SCHEMES) if (s.re.test(value)) return s;
  return null;
}
