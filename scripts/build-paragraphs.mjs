#!/usr/bin/env node
// Genera public/bibles/paragraphs.json: el mapa canónico de inicios de
// párrafo (libro → capítulo → versículos donde empieza un párrafo) que usa el
// "modo Lectura" con las versiones LOCALES (JSON plano sin estructura:
// VBL, RVG, RV1909, KJV, …). Las versiones de API.Bible traen su propia
// estructura USFM y no usan este mapa.
//
// Fuentes:
//   1. Las marcas de párrafo "¶" de la RV1865 (public/bibles/rv1865/*.json).
//      La RV1865 nunca fue una versión leíble: solo se conservaba por estas
//      marcas. Sus datos YA NO se incluyen en el repo (ocupaban espacio y se
//      desplegaban sin que ninguna versión los usara); paragraphs.json ya está
//      generado y commiteado, así que la app funciona igual. Para REGENERARLO
//      hay que restaurar esa carpeta desde el historial de git (el commit
//      anterior a su borrado) o reimportar la RV1865, y volver a ejecutar.
//   2. Donde un libro no tiene "¶" (13 libros cortos) o un tramo marcado
//      supera MAX_RUN versículos, se insertan cortes sintéticos que reparten
//      el tramo en trozos de ~TARGET versículos, para que ningún párrafo se
//      convierta en un muro de texto. Los versículos son unidades de oración
//      completas, así que un corte sintético nunca parte una frase.
//
// Los libros poéticos (POETIC_BOOKS en src/lib/paragraphs.ts) se omiten: el
// lector los compone verso a verso (una línea por versículo).
//
// Ejecutar tras cambiar la lógica:  node scripts/build-paragraphs.mjs

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC_DIR = join(ROOT, "public", "bibles", "rv1865");
const OUT_FILE = join(ROOT, "public", "bibles", "paragraphs.json");

if (!existsSync(SRC_DIR)) {
  console.error(
    `Fuente ausente: ${SRC_DIR}\n` +
      "Los datos de la RV1865 (marcas de párrafo ¶) ya no se incluyen en el repo.\n" +
      "paragraphs.json ya está generado; solo necesitas esto para REGENERARLO.\n" +
      "Restaura la carpeta desde el historial de git (commit anterior a su borrado)\n" +
      "y vuelve a ejecutar este script.",
  );
  process.exit(1);
}

// Debe coincidir con POETIC_BOOKS en src/lib/paragraphs.ts
const POETIC_BOOKS = new Set(["job", "salmos", "proverbios", "cantares", "lamentaciones"]);

// Un tramo sin marcas más largo que MAX_RUN se parte en trozos de ~TARGET.
const TARGET = 4;
const MAX_RUN = 6;

/** Reparte un tramo [start, start+len) en trozos de tamaño casi igual. */
function splitRun(start, len) {
  if (len <= MAX_RUN) return [start];
  const chunks = Math.round(len / TARGET) || 1;
  const size = len / chunks;
  const starts = [];
  for (let i = 0; i < chunks; i++) starts.push(start + Math.round(i * size));
  // Math.round puede duplicar un inicio en tramos muy cortos; dedup por si acaso.
  return [...new Set(starts)];
}

const map = {};

for (const file of readdirSync(SRC_DIR).sort()) {
  if (!file.endsWith(".json")) continue;
  const slug = file.slice(0, -5);
  if (POETIC_BOOKS.has(slug)) continue;

  const data = JSON.parse(readFileSync(join(SRC_DIR, file), "utf8"));
  const bookMap = {};

  for (const ch of data.chapters) {
    const verseNums = ch.verses.map((v) => v.v);
    if (verseNums.length === 0) continue;
    const last = verseNums[verseNums.length - 1];

    // Anclas reales: versículos cuyo texto trae "¶" (siempre inicia párrafo;
    // las 16 marcas a mitad de versículo de toda la Biblia se redondean al
    // inicio de ese mismo versículo). El primer versículo siempre abre párrafo.
    const anchors = new Set([verseNums[0]]);
    for (const v of ch.verses) if (v.t.includes("¶")) anchors.add(v.v);

    const sorted = [...anchors].sort((a, b) => a - b);
    const starts = [];
    for (let i = 0; i < sorted.length; i++) {
      const from = sorted[i];
      const to = i + 1 < sorted.length ? sorted[i + 1] : last + 1;
      starts.push(...splitRun(from, to - from));
    }
    bookMap[ch.c] = starts;
  }

  map[slug] = bookMap;
}

writeFileSync(OUT_FILE, JSON.stringify(map));
const kb = (JSON.stringify(map).length / 1024).toFixed(1);
console.log(`paragraphs.json generado: ${Object.keys(map).length} libros, ${kb} KB`);
