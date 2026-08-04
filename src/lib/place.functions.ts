import { createServerFn } from "@tanstack/react-start";
import { reverseGeocodePlace } from "./place.server";
import type { PlaceName } from "./place.server";

export type { PlaceName };

export const lookupPlace = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => {
    const d = data as { lat?: unknown; lng?: unknown };
    if (typeof d?.lat !== "number" || typeof d?.lng !== "number") throw new Error("bad input");
    return { lat: d.lat, lng: d.lng };
  })
  .handler(async ({ data }) => reverseGeocodePlace(data.lat, data.lng));
