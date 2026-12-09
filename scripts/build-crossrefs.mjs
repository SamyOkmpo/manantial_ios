#!/usr/bin/env node
// Genera public/bibles/xref/<slug>.json: las referencias cruzadas por
// versículo (libro → capítulo → versículo → lista de pasajes relacionados).
// Alimenta el icono al final del versículo y el sheet de "Referencias" en el
// lector. Es data ESTÁTICA e independiente de la versión (son coordenadas
// libro/capítulo/versículo), así que un solo dataset sirve para todas las
// versiones y para todos los idiomas.
//
// Fuente: dataset de referencias cruzadas de OpenBible.info
//   https://www.openbible.info/labs/cross-references/  (licencia CC BY)
// Se usa el CSV "expandido" de shandran/openbible, que trae los números de
// libro (1-66) ya calculados, así el mapeo a nuestros `slug` es directo por
// `order` sin tocar abreviaturas:
//   https://raw.githubusercontent.com/shandran/openbible/master/cross_references_expanded.csv
//
// La atribución CC BY a OpenBible.info es OBLIGATORIA y se muestra en el UI
// (ver VerseRefsSheet). No borrar esa nota.
//
// Uso:
//   node scripts/build-crossrefs.mjs [ruta-al-csv]
// Si no se pasa la ruta y no existe ./cross_references_expanded.csv, el script
// intenta descargarlo (requiere red; en algunos entornos con proxy estricto
// habrá que bajarlo a mano y pasar la ruta).
//
// El resultado (public/bibles/xref/*.json) se COMMITEA al repo. Vercel no
// ejecuta este script: es una generación puntual, como build-paragraphs.mjs.

import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const INDEX_FILE = join(ROOT, "src", "data", "bibles", "index.json");
const OUT_DIR = join(ROOT, "public", "bibles", "xref");
const CSV_URL =
  "https://raw.githubusercontent.com/shandran/openbible/master/cross_references_expanded.csv";

// Nos quedamos con las referencias con al menos 1 voto (se descartan las de
// voto ≤ 0: contradichas por la comunidad). El umbral REAL para MOSTRAR el
// icono vive en runtime (CROSSREF_ICON_MIN_SCORE en src/lib/crossrefs.ts), así
// que afinar cuántos versículos marcan icono NO requiere regenerar esta data.
const MIN_VOTES = 1;
// Tope de referencias guardadas por versículo (ordenadas por votos desc). Un
// puñado de versículos famosos tienen 100+ refs; 20 es de sobra para el sheet.
const MAX_REFS_PER_VERSE = 20;

// ── Cargar el índice de libros (order 1-66 → slug) ───────────────────────────
const books = JSON.parse(readFileSync(INDEX_FILE, "utf-8"));
/** order (1-66) → slug */
const slugByOrder = new Map(books.map((b) => [b.order, b.slug]));

// ── Localizar / descargar el CSV ─────────────────────────────────────────────
async function loadCsv() {
  const argPath = process.argv[2];
  const localDefault = join(process.cwd(), "cross_references_expanded.csv");
  const path = argPath ?? (existsSync(localDefault) ? localDefault : null);
  if (path) {
    if (!existsSync(path)) {
      console.error(`No existe el CSV: ${path}`);
      process.exit(1);
    }
    console.log(`Leyendo CSV local: ${path}`);
    return readFileSync(path, "utf-8");
  }
  console.log(`Descargando dataset de OpenBible…\n  ${CSV_URL}`);
  const res = await fetch(CSV_URL);
  if (!res.ok) {
    console.error(
      `No se pudo descargar (HTTP ${res.status}). Baja el CSV a mano y pásalo:\n` +
        `  node scripts/build-crossrefs.mjs /ruta/cross_references_expanded.csv`,
    );
    process.exit(1);
  }
  return res.text();
}

// Columnas del CSV expandido (índice 0-based):
//   2  Votes
//   4  From Chapter
//   5  From Verse number
//   9  To Verse start Chapter
//  10  To Verse start number
//  12  To Verse end Chapter
//  13  To Verse end number
//  14  From Book number (1-66)
//  15  To Verse start Book number (1-66)
//  16  To Verse end Book number (1-66)
const COL = {
  votes: 2,
  fromChapter: 4,
  fromVerse: 5,
  toStartChapter: 9,
  toStartVerse: 10,
  toEndChapter: 12,
  toEndVerse: 13,
  fromBook: 14,
  toStartBook: 15,
  toEndBook: 16,
};

function num(s) {
  const n = parseInt(s, 10);
  return Number.isFinite(n) ? n : 0;
}

async function main() {
  const csv = await loadCsv();
  const lines = csv.split("\n");

  // from-book → { [chapter]: { [verse]: CrossRef[] } }
  // CrossRef = { b: slug, c, v, ve?, score }
  const byBook = new Map();
  let kept = 0;
  let skippedUnknownBook = 0;
  let skippedLowVotes = 0;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    // Los campos son tokens simples (Gen.1.1, números, "Old"/"New"): no hay
    // comas internas, así que un split directo es seguro para este dataset.
    const f = line.split(",");
    if (f.length < 17) continue;

    const votes = num(f[COL.votes]);
    if (votes < MIN_VOTES) {
      skippedLowVotes++;
      continue;
    }

    const fromBookOrder = num(f[COL.fromBook]);
    const toBookOrder = num(f[COL.toStartBook]);
    const fromSlug = slugByOrder.get(fromBookOrder);
    const toSlug = slugByOrder.get(toBookOrder);
    if (!fromSlug || !toSlug) {
      skippedUnknownBook++;
      continue;
    }

    const fromChapter = num(f[COL.fromChapter]);
    const fromVerse = num(f[COL.fromVerse]);
    const toChapter = num(f[COL.toStartChapter]);
    const toVerse = num(f[COL.toStartVerse]);
    if (!fromChapter || !fromVerse || !toChapter || !toVerse) continue;

    const ref = { b: toSlug, c: toChapter, v: toVerse, score: votes };

    // Rango destino: solo lo guardamos como rango cuando termina en el MISMO
    // libro y capítulo (el caso común, p. ej. "Rom 12:1-2"). Los rangos que
    // cruzan capítulo o libro se colapsan al versículo inicial — el sheet los
    // muestra como referencia puntual, y al abrir se lee desde ese versículo.
    const toEndBookOrder = num(f[COL.toEndBook]);
    const toEndChapter = num(f[COL.toEndChapter]);
    const toEndVerse = num(f[COL.toEndVerse]);
    if (
      toEndVerse &&
      toEndBookOrder === toBookOrder &&
      toEndChapter === toChapter &&
      toEndVerse > toVerse
    ) {
      ref.ve = toEndVerse;
    }

    let chapters = byBook.get(fromSlug);
    if (!chapters) {
      chapters = new Map();
      byBook.set(fromSlug, chapters);
    }
    let verses = chapters.get(fromChapter);
    if (!verses) {
      verses = new Map();
      chapters.set(fromChapter, verses);
    }
    let list = verses.get(fromVerse);
    if (!list) {
      list = [];
      verses.set(fromVerse, list);
    }
    list.push(ref);
    kept++;
  }

  // ── Ordenar, recortar y escribir un archivo por libro ──────────────────────
  mkdirSync(OUT_DIR, { recursive: true });
  let filesWritten = 0;
  let totalRefsOut = 0;

  for (const b of books) {
    const chapters = byBook.get(b.slug);
    if (!chapters) continue; // ningún libro debería quedar vacío, pero por si acaso

    const out = {};
    for (const [chapter, verses] of chapters) {
      const chapterOut = {};
      for (const [verse, list] of verses) {
        list.sort((a, b) => b.score - a.score);
        const trimmed = list.slice(0, MAX_REFS_PER_VERSE);
        chapterOut[verse] = trimmed;
        totalRefsOut += trimmed.length;
      }
      out[chapter] = chapterOut;
    }

    writeFileSync(join(OUT_DIR, `${b.slug}.json`), JSON.stringify(out));
    filesWritten++;
  }

  console.log(
    `\nListo:\n` +
      `  refs leídas y aceptadas: ${kept}\n` +
      `  refs escritas (tras tope ${MAX_REFS_PER_VERSE}/versículo): ${totalRefsOut}\n` +
      `  descartadas por votos < ${MIN_VOTES}: ${skippedLowVotes}\n` +
      `  descartadas por libro desconocido: ${skippedUnknownBook}\n` +
      `  archivos: ${filesWritten} en ${OUT_DIR}`,
  );
}

main();
