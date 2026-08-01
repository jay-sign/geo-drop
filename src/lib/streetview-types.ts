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
  links: PanoLink[];
};
