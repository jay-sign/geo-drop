/**
 * Pure geometry and text helpers for clue placement.
 *
 * Nothing here touches the network, so it is safe on both sides of the wire and
 * is what the unit tests exercise.
 */

/** `read` covers tells you read off the scene rather than walk to. */
export type ClueBand = "read" | "frame" | "steps" | "area";

/** Great-circle distance in metres. */
export function distanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371000;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = p2 - p1;
  const dl = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Compass bearing from point 1 to point 2, in degrees clockwise from north. */
export function bearingDegrees(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dl = ((lng2 - lng1) * Math.PI) / 180;
  const y = Math.sin(dl) * Math.cos(p2);
  const x =
    Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
}

/** Signed difference between two headings, in (-180, 180]. */
export function relativeHeading(bearing: number, facing: number): number {
  return ((((bearing - facing) % 360) + 540) % 360) - 180;
}

/**
 * Which promise we can make about a clue.
 *
 * `frame` is only claimed when the object was both close and inside the camera's
 * arc, because that is the one band that asserts the player actually saw it.
 */
export function bandFor(distance: number, relative: number): ClueBand | null {
  if (distance <= 80 && Math.abs(relative) <= 55) return "frame";
  if (distance <= 250) return "steps";
  if (distance <= 1000) return "area";
  return null;
}

export const BAND_WEIGHT: Record<ClueBand, number> = {
  read: 1,
  frame: 1,
  steps: 0.72,
  area: 0.4,
};

export const BAND_LABEL: Record<ClueBand, string> = {
  read: "Tells in the scene",
  frame: "In frame",
  steps: "A few steps away",
  area: "In the area",
};

/** Human phrasing for a relative bearing — how a player would say it. */
export function describeDirection(relative: number): string {
  const a = Math.abs(relative);
  if (a <= 20) return "straight ahead";
  if (a >= 150) return "behind you";
  const side = relative > 0 ? "right" : "left";
  if (a <= 65) return `to your ${side}`;
  return `${side}, over your shoulder`;
}

/** Clock-face direction, the way GeoGuessr players call out positions. */
export function clockDirection(relative: number): string {
  const hours = Math.round((((relative % 360) + 360) % 360) / 30) % 12;
  return `${hours === 0 ? 12 : hours} o'clock`;
}

export function formatDistance(m: number): string {
  if (m < 950) return `${Math.round(m / 5) * 5} m`;
  return `${(m / 1000).toFixed(1)} km`;
}

const SCRIPTS: { name: string; re: RegExp }[] = [
  { name: "Thai", re: /[\u0E00-\u0E7F]/ },
  { name: "Japanese", re: /[\u3040-\u30FF]/ },
  { name: "Korean", re: /[\uAC00-\uD7AF]/ },
  { name: "Chinese", re: /[\u4E00-\u9FFF]/ },
  { name: "Cyrillic", re: /[\u0400-\u04FF]/ },
  { name: "Greek", re: /[\u0370-\u03FF]/ },
  { name: "Arabic", re: /[\u0600-\u06FF]/ },
  { name: "Hebrew", re: /[\u0590-\u05FF]/ },
  { name: "Devanagari", re: /[\u0900-\u097F]/ },
  { name: "Bengali", re: /[\u0980-\u09FF]/ },
  { name: "Tamil", re: /[\u0B80-\u0BFF]/ },
  { name: "Georgian", re: /[\u10A0-\u10FF]/ },
  { name: "Armenian", re: /[\u0530-\u058F]/ },
  { name: "Ethiopic", re: /[\u1200-\u137F]/ },
  { name: "Khmer", re: /[\u1780-\u17FF]/ },
  { name: "Lao", re: /[\u0E80-\u0EFF]/ },
  { name: "Burmese", re: /[\u1000-\u109F]/ },
  { name: "Sinhala", re: /[\u0D80-\u0DFF]/ },
];

/** Names the writing system of a label, or null for plain Latin. */
export function detectScript(text: string): string | null {
  for (const s of SCRIPTS) if (s.re.test(text)) return s.name;
  return null;
}

/** Latin text carrying diacritics that narrow the language down. */
export function latinAccentHint(text: string): string | null {
  if (/[ăâîșț]/i.test(text)) return "Romanian";
  if (/[ąćęłńóśźż]/i.test(text)) return "Polish";
  if (/[ğışçö]/i.test(text) && /[ğış]/i.test(text)) return "Turkish";
  if (/[åäö]/i.test(text)) return "Swedish or Finnish";
  if (/[æøå]/i.test(text)) return "Danish or Norwegian";
  if (/[ěščřžýáíé]/i.test(text)) return "Czech or Slovak";
  if (/[ñ¿¡]/i.test(text)) return "Spanish";
  if (/[ãõç]/i.test(text)) return "Portuguese";
  if (/[ưođăêôơ]/i.test(text)) return "Vietnamese";
  return null;
}
