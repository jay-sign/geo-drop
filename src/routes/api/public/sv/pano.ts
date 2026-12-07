import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/sv/pano")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { handlePanoRequest } = await import("@/lib/api-handlers.server");
        return handlePanoRequest(request);
      },
    },
  },
});
