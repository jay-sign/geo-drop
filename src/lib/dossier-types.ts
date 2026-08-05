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
