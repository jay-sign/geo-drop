export type PanoLink = {
  panoId: string;
  lat: number;
  lng: number;
  heading: number;
  street?: string;
};

export type PanoData = {
  panoId: string;
  lat: number;
  lng: number;
  country?: string;
  /** Tile pixel size, e.g. 512. */
  tileSize: number;
  /** Image size [width, height] for each available zoom level, index = zoom. */
  zoomSizes: Array<[number, number]>;
  links: PanoLink[];
};
