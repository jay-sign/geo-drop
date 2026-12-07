import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/dossier")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleDossierRequest } = await import("@/lib/api-handlers.server");
        return handleDossierRequest(request);
      },
    },
  },
});
