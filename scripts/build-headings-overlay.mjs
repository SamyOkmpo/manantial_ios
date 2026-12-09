#!/usr/bin/env node
// Genera public/bibles/headings-es.json: un mapa de títulos de sección
// (libro → capítulo → { versículo: título }) extraído de la PDT, para
// SUPERPONERLO a las versiones locales en español que no traen títulos propios
// (VBL, RVG, RV1909). Los títulos van anclados a la referencia, no al texto de
// una traducción, así que se pueden reutilizar en cualquier versión.
//
// Fuente y licencia: los títulos son de "Palabra de Dios para ti" (Biblia
// Latinoamericana Textual) © Asociación Bíblica Latinoamericana, bajo
// Creative Commons Attribution 4.0 (CC BY 4.0). El lector muestra ese crédito
// cuando pinta estos títulos sobre otra versión (ver HEADINGS_OVERLAY_CREDIT
// en src/lib/paragraphs.ts).
//
// Ejecutar tras regenerar la PDT:  node scripts/build-headings-overlay.mjs

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC_DIR = join(ROOT, "public", "bibles", "pdt");
const OUT_FILE = join(ROOT, "public", "bibles", "headings-es.json");

const map = {};
let total = 0;

for (const file of readdirSync(SRC_DIR).sort()) {
  if (!file.endsWith(".json")) continue;
  const slug = file.slice(0, -5);
  const data = JSON.parse(readFileSync(join(SRC_DIR, file), "utf8"));
  const bookMap = {};
  for (const ch of data.chapters) {
    if (ch.headings && Object.keys(ch.headings).length) {
      bookMap[ch.c] = ch.headings;
      total += Object.keys(ch.headings).length;
    }
  }
  if (Object.keys(bookMap).length) map[slug] = bookMap;
}

writeFileSync(OUT_FILE, JSON.stringify(map));
const kb = (JSON.stringify(map).length / 1024).toFixed(1);
console.log(
  `headings-es.json generado: ${Object.keys(map).length} libros, ${total} títulos, ${kb} KB`,
);
