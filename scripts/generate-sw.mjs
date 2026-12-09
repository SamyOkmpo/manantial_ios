/**
 * Generates the service worker directly into .vercel/output/static/ after the
 * full build. The Nitro Vercel preset writes client assets there (not to the
 * Vite outDir), so generating the SW as a Vite plugin step would glob an empty
 * directory and precache nothing.
 *
 * Antes se usaba Workbox generateSW (config declarativa, sin control sobre las
 * navegaciones ni cascarón offline). Ahora el SW se escribe a mano en
 * src/sw.js (navegaciones NetworkFirst + setCatchHandler → offline.html). Como
 * el injectManifest de workbox-build NO empaqueta ("This method will not
 * compile or bundle your swSrc"), aquí se hace en dos pasos:
 *   1. getManifest(): calcula el manifiesto de precache (el app shell).
 *   2. esbuild: empaqueta src/sw.js (resuelve los imports de workbox-*) en un
 *      worker clásico, inyectando el manifiesto en self.__WB_MANIFEST vía define.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { getManifest } from "workbox-build";
import { build } from "esbuild";

const staticDir = ".vercel/output/static";

if (!existsSync(staticDir)) {
  console.error(`[generate-sw] ${staticDir} not found — run "vite build" first.`);
  process.exit(1);
}

// Remove workbox runtime files from previous builds (ya no se usan: esbuild
// empaqueta todo el runtime de Workbox inline en sw.js).
for (const file of readdirSync(staticDir)) {
  if (/^workbox-[a-f0-9]+\.js(\.map)?$/.test(file)) {
    rmSync(join(staticDir, file));
  }
}

// 1) Manifiesto de precache del app shell. offline.html entra aquí (es .html) y
// por eso puede servirse como cascarón sin conexión. Las Biblias (150 MB+) NO:
// se cachean en runtime bajo demanda (ver runtimeCaching en src/sw.js).
const { count, size, manifestEntries, warnings } = await getManifest({
  globDirectory: staticDir,
  globPatterns: ["**/*.{js,css,html,ico,png,svg,webp,woff,woff2,ttf}"],
  // verse-bg/: los fondos de la tarjeta del versículo son uno por tema (~1,1 MB
  // en total) y cada usuario ve solo el suyo. Precachearlos todos se descargaba
  // entero en la instalación y en CADA deploy; ahora van por caché de runtime
  // (ruta "verse-bg" en src/sw.js): se guarda el que se ve.
  globIgnores: [
    "sw.js",
    "sw.js.map",
    "sw-push.js",
    "workbox-*.js",
    "workbox-*.js.map",
    "verse-bg/**",
  ],
  // Los nombres de asset de Vite ya llevan hash de contenido.
  dontCacheBustURLsMatching: /^\/?assets\//,
});
for (const warning of warnings) console.warn(`[generate-sw] ${warning}`);

// Identificador del build (cambia si cambia cualquier archivo del precache): la
// caché de páginas HTML va por build, porque cada HTML apunta a los JS/CSS con
// hash de SU build y esos se borran del precache al activarse el SW siguiente.
const buildId = createHash("sha256")
  .update(manifestEntries.map((e) => `${e.url}@${e.revision ?? ""}`).join("|"))
  .digest("hex")
  .slice(0, 12);

// 2) Empaquetar el SW inyectando el manifiesto en self.__WB_MANIFEST.
await build({
  entryPoints: ["src/sw.js"],
  outfile: join(staticDir, "sw.js"),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2020",
  minify: true,
  define: {
    "self.__WB_MANIFEST": JSON.stringify(manifestEntries),
    "self.__BUILD_ID": JSON.stringify(buildId),
  },
});

console.log(
  `[generate-sw] Precached ${count} files (${(size / 1024 / 1024).toFixed(2)} MB) → ${staticDir}/sw.js`,
);
