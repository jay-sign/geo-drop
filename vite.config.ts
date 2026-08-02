// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
//
// This project uses the classic Tailwind v3 setup (tailwind.config.ts + postcss.config.js),
// so we strip the bundled Tailwind v4 Vite plugin and switch the CSS transformer back to
// PostCSS. Everything else from the shared config is kept untouched.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import type { ConfigEnv, UserConfig } from "vite";

const baseConfig = defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: {
    // Tailwind v3 runs through PostCSS; lightningcss would bypass postcss.config.js.
    css: { transformer: "postcss" },
  },
});

export default async (env: ConfigEnv): Promise<UserConfig> => {
  const config = (await (baseConfig as (e: ConfigEnv) => UserConfig | Promise<UserConfig>)(
    env,
  )) as UserConfig;

  const plugins = (config.plugins ?? []) as Array<{ name?: string } | null | undefined>;
  config.plugins = plugins.flat(Infinity as number).filter((plugin) => {
    const name = (plugin as { name?: string } | null | undefined)?.name;
    return !(typeof name === "string" && name.startsWith("@tailwindcss/vite"));
  }) as NonNullable<UserConfig["plugins"]>;


  return config;
};
