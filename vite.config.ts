import { createHash } from "node:crypto";
import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { nitro } from "nitro/vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import path from "path";

const isCapacitor = process.env.CAPACITOR_BUILD === "1";

export default defineConfig({
  plugins: [
    tanstackStart({
      // Entry paths are resolved relative to the src directory. "./src/server.ts"
      // silently failed to resolve (src/src/server.ts), so the custom server entry
      // — and with it /api/manifest and /api/icon — was dropped from the build.
      ...(isCapacitor
        ? {
            spa: {
              enabled: true,
              prerender: {
                outputPath: "/index.html",
              },
            },
          }
        : {
            server: { entry: "./server.ts" },
          }),
      serverFns: {
        // Default production IDs are opaque SHA-256 hashes, which makes the
        // /_serverFn/<id> URLs impossible to target from the service worker.
        // Prefix with the function name (plus a short hash for uniqueness) so
        // generate-sw.mjs can runtime-cache fetchApiChapter responses.
        generateFunctionId: ({ filename, functionName }) =>
          `${functionName}-${createHash("sha256")
            .update(`${filename}--${functionName}`)
            .digest("hex")
            .slice(0, 8)}`,
      },
    }),
    ...(!isCapacitor
      ? [
          nitro({
            preset: "vercel",
            // vercel.json headers are ignored on Build Output API deployments, so
            // response headers must be declared here (they end up in
            // .vercel/output/config.json).
            routeRules: {
              "/sw.js": {
                headers: {
                  "cache-control": "no-cache, no-store, must-revalidate",
                  "content-type": "application/javascript; charset=utf-8",
                },
              },
              "/sw-push.js": {
                headers: {
                  "cache-control": "no-cache, no-store, must-revalidate",
                  "content-type": "application/javascript; charset=utf-8",
                },
              },
              "/manifest.json": {
                headers: {
                  "cache-control": "no-cache",
                  "content-type": "application/manifest+json; charset=utf-8",
                },
              },
            },
          }),
        ]
      : []),
    react(),
    tailwindcss(),
    tsConfigPaths(),
    // The service worker is generated post-build by scripts/generate-sw.mjs:
    // client assets land in .vercel/output/static (not the Vite outDir), so
    // vite-plugin-pwa would always precache an empty file list from dist/.
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
