import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/sv/tile")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { handleTileRequest } = await import("@/lib/api-handlers.server");
        return handleTileRequest(request);
      },
    },
  },
});
