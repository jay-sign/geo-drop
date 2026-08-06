import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const Input = z.object({
  lat: z.number(),
  lng: z.number(),
  countryName: z.string().nullable(),
  countryCode: z.string().nullable(),
  panoId: z.string().nullable().default(null),
});

export const getDossier = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => Input.parse(data))
  .handler(async ({ data }) => {
    const { buildDossier } = await import("./dossier.server");
    return buildDossier(data);
  });
