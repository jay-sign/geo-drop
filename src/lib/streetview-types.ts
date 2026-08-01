export type PanoLink = {
  panoId: string;
  lat: number;
  lng: number;
  /** Geographic bearing from the current panorama to this panorama. */
  heading: number;
  distanceMeters: number;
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
  /** True-north heading (degrees) of the horizontal centre of the tile set. */
  centerHeading: number;
  links: PanoLink[];
};
