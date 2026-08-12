import type { ClueBand } from "./clues/geometry";

export type ClueKind =
  | "brand"
  | "language"
  | "place"
  | "transport"
  | "worship"
  | "civic"
  | "nature"
  | "meta";

export type DossierClue = {
  kind: ClueKind;
  /** What the thing is called, as it appears on the ground. */
  title: string;
  /** One short line: what it is and what it narrows down. */
  detail: string;
  band: ClueBand;
  distanceM: number;
  /** Compass bearing from the panorama to the clue. */
  bearing: number;
  /** Bearing relative to where the camera was pointing, in (-180, 180]. */
  relative: number;
  lat: number;
  lng: number;
  /** 0-1 discriminating power, drives ordering and the strength bar. */
  power: number;
  /** How many countries stay possible once you have seen this. */
  narrows?: number;
  /** ISO-2 codes this clue points at, when it is country-specific. */
  countries?: string[];
};

export type CountryFact = { label: string; value: string };

export type Dossier = {
  place: string;
  region: string;
  countryCode: string | null;
  countryName: string | null;
  /** Where the camera was pointing, so the card can draw the view cone. */
  heading: number;
  lat: number;
  lng: number;
  clues: DossierClue[];
  /** General country meta, clearly separated from the findable clues. */
  facts: CountryFact[];
};
