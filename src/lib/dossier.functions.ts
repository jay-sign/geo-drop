import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const Input = z.object({
  lat: z.number(),
  lng: z.number(),
  /** Where the camera was pointing, so clues can be placed relative to the view. */
  heading: z.number().default(0),
  countryName: z.string().nullable(),
  countryCode: z.string().nullable(),
});

export const getDossier = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => Input.parse(data))
  .handler(async ({ data }) => {
    const { buildDossier } = await import("./dossier.server");
    return buildDossier(data);
  });
