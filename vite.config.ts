import { fileURLToPath } from "node:url";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";
import viteTsConfigPaths from "vite-tsconfig-paths";

const isStatic = process.env["VITE_STATIC"] === "1";

export default defineConfig({
  server: {
    host: "::",
    port: 8080,
  },
  css: {
    transformer: "postcss",
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
      "@tanstack/query-core",
    ],
  },
  plugins: [
    viteTsConfigPaths({ projects: ["./tsconfig.json"] }),
    tanstackStart({
      server: { entry: "server" },
      ...(isStatic
        ? {
            spa: {
              enabled: true,
              prerender: {
                outputPath: "/index",
              },
            },
          }
        : {}),
    }),
    viteReact(),
    ...(isStatic ? [] : [nitro()]),
  ],
});
