#!/usr/bin/env node
// Convierte una Biblia en formato USFX (eBible.org) al JSON interno de la app
// (mismo esquema que produce extractContent para las versiones de API.Bible:
// verses + headings + paras + footnotes), de modo que el lector las pinte
// igual — con títulos de sección, párrafos/poesía y notas al pie.
//
// Uso:  node scripts/import-usfx.mjs <entrada.usfx.xml> <public/bibles/DIR>
//
// Fuentes libres (CC BY 4.0) — ver ebible.org/<id>/copyright.htm:
//   spa-pddpt  "Palabra de Dios para ti" (Biblia Latinoamericana Textual)
//   spa-bes    "La Biblia en Español Sencillo"
//
// El USFX trae marcado extra (Strong's <w s>, nombre divino <nd>, palabras de
// Jesús <wj>, referencias cruzadas <x>, etc.). Aquí solo interesa el TEXTO y la
// estructura de lectura, así que los elementos inline se "desenvuelven" (se
// conserva su texto) y las referencias cruzadas se descartan.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

// ── Sentinelas de nota al pie: IDÉNTICOS a src/lib/apibible-parse.ts ──────────
const FN_OPEN = "";
const FN_CLOSE = "";
const FN_SENTINEL_RE = new RegExp(`${FN_OPEN}(\\d+)${FN_CLOSE}`, "g");

// Orden canónico USFM (66 libros) — coincide con API_BIBLE_BOOK_IDS en bible.ts.
const USFM_ORDER = [
  "GEN",
  "EXO",
  "LEV",
  "NUM",
  "DEU",
  "JOS",
  "JDG",
  "RUT",
  "1SA",
  "2SA",
  "1KI",
  "2KI",
  "1CH",
  "2CH",
  "EZR",
  "NEH",
  "EST",
  "JOB",
  "PSA",
  "PRO",
  "ECC",
  "SNG",
  "ISA",
  "JER",
  "LAM",
  "EZK",
  "DAN",
  "HOS",
  "JOL",
  "AMO",
  "OBA",
  "JON",
  "MIC",
  "NAM",
  "HAB",
  "ZEP",
  "HAG",
  "ZEC",
  "MAL",
  "MAT",
  "MRK",
  "LUK",
  "JHN",
  "ACT",
  "ROM",
  "1CO",
  "2CO",
  "GAL",
  "EPH",
  "PHP",
  "COL",
  "1TH",
  "2TH",
  "1TI",
  "2TI",
  "TIT",
  "PHM",
  "HEB",
  "JAS",
  "1PE",
  "2PE",
  "1JN",
  "2JN",
  "3JN",
  "JUD",
  "REV",
];

// index.json → nombre/abreviatura/slug de cada libro por orden (fuente de verdad
// de la app; así estas versiones muestran los mismos nombres que las demás).
const BOOKS = JSON.parse(readFileSync(resolve(ROOT, "src/data/bibles/index.json"), "utf8"));
const bookByUsfm = new Map();
for (const b of BOOKS) {
  const usfm = USFM_ORDER[b.order - 1];
  if (usfm) bookByUsfm.set(usfm, b);
}

// Elementos cuyo CONTENIDO se descarta por completo (metadatos y refs cruzadas).
const DROP = new Set([
  "x",
  "r",
  "sr",
  "rem",
  "fig",
  "toc",
  "h",
  "id",
  "ide",
  "sts",
  "rq",
  "ndx",
  "cl",
  "cp",
]);
// Elementos que son ENCABEZADO de sección (su texto va a `headings`).
const HEADING = new Set(["s", "ms", "d", "qa", "sp"]);

// Estilo de párrafo → ParaStyle del lector ("p" | "q1" | "q2"), o null si no es
// un párrafo de cuerpo (títulos mayores mt*, etc. no abren bloque de versículo).
function paraStyle(style) {
  if (!style) return null;
  const s = style.toLowerCase();
  if (s === "q" || s === "q1") return "q1";
  if (s === "q2" || s === "q3" || s === "q4") return "q2";
  if (
    s === "p" ||
    s === "m" ||
    s === "mi" ||
    s === "nb" ||
    s === "pc" ||
    s === "pm" ||
    s === "pmo" ||
    s === "pmc" ||
    s === "pmr" ||
    s === "cls" ||
    s === "pr" ||
    s.startsWith("pi") ||
    s.startsWith("ph") ||
    s.startsWith("li")
  ) {
    return "p";
  }
  return null;
}

function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function tidyText(raw) {
  let t = raw.replace(/\s+/g, " ").trim();
  // Quita el espacio antes de puntuación de cierre y después de apertura, por si
  // algún salto de línea del USFX quedó pegado a un signo.
  t = t.replace(/ ([,;:.!?»)\]])/g, "$1").replace(/([¿¡«([]) /g, "$1");
  return t;
}

function extractFootnotes(text, noteTexts) {
  if (!text.includes(FN_OPEN)) return { text, fns: [] };
  const fns = [];
  let clean = "";
  let last = 0;
  let m;
  FN_SENTINEL_RE.lastIndex = 0;
  while ((m = FN_SENTINEL_RE.exec(text))) {
    clean += text.slice(last, m.index);
    const t = noteTexts[Number(m[1])];
    if (t) fns.push({ i: clean.length, t });
    last = m.index + m[0].length;
  }
  clean += text.slice(last);
  return { text: clean, fns };
}

// ── Tokenizador XML ligero: emite {open|close|selfclose, name, attrs} y texto ──
function* tokenize(xml) {
  const tagRe = /<([^>]+)>/g;
  let last = 0;
  let m;
  while ((m = tagRe.exec(xml))) {
    if (m.index > last) {
      const txt = xml.slice(last, m.index);
      if (txt) yield { type: "text", value: decodeEntities(txt) };
    }
    last = tagRe.lastIndex;
    let body = m[1];
    if (body[0] === "?" || body[0] === "!") continue; // declaración / comentario
    let type = "open";
    if (body[0] === "/") {
      type = "close";
      body = body.slice(1);
    } else if (body.endsWith("/")) {
      type = "selfclose";
      body = body.slice(0, -1);
    }
    const nameMatch = /^\s*([\w:.-]+)/.exec(body);
    if (!nameMatch) continue;
    const name = nameMatch[1].toLowerCase();
    const attrs = {};
    if (type !== "close") {
      const attrRe = /([\w:.-]+)\s*=\s*"([^"]*)"/g;
      let a;
      while ((a = attrRe.exec(body))) attrs[a[1].toLowerCase()] = a[2];
    }
    yield { type, name, attrs };
  }
  if (last < xml.length) {
    const txt = xml.slice(last);
    if (txt) yield { type: "text", value: decodeEntities(txt) };
  }
}

function importUsfx(xml) {
  const books = []; // { slug, data }
  let cur = null; // libro app en curso { book, chapters, curChapter }
  let curChapter = null;
  let currentVerse = null;
  let buf = [];
  let noteTexts = [];
  let pendingHeading = null;
  let pendingPara = null;
  // profundidades para enrutar el texto
  let dropDepth = 0;
  let noteDepth = 0;
  let headingDepth = 0;
  let frDepth = 0;
  let headingBuf = [];
  let curNote = [];
  let curNoteIdx = -1;

  function flush() {
    if (currentVerse === null || !curChapter) {
      buf = [];
      noteTexts = [];
      return;
    }
    let text = tidyText(buf.join(""));
    const { text: clean, fns } = extractFootnotes(text, noteTexts);
    text = clean;
    if (text) {
      if (pendingHeading !== null) {
        curChapter.headings[currentVerse] = pendingHeading;
        pendingHeading = null;
      }
      if (fns.length > 0) curChapter.footnotes[currentVerse] = fns;
      curChapter.verses.push({ v: currentVerse, t: text });
    }
    buf = [];
    noteTexts = [];
  }

  function finishChapter() {
    flush();
    if (curChapter && cur) {
      const c = { c: curChapter.c, verses: curChapter.verses };
      if (Object.keys(curChapter.headings).length) c.headings = curChapter.headings;
      if (Object.keys(curChapter.paras).length) c.paras = curChapter.paras;
      if (Object.keys(curChapter.footnotes).length) c.footnotes = curChapter.footnotes;
      cur.chapters.push(c);
    }
    curChapter = null;
    currentVerse = null;
    pendingHeading = null;
    pendingPara = null;
  }

  function finishBook() {
    finishChapter();
    if (cur) {
      const meta = bookByUsfm.get(cur.usfm);
      if (meta) {
        books.push({
          slug: meta.slug,
          data: { name: meta.name, abbr: meta.abbr, chapters: cur.chapters },
        });
      }
    }
    cur = null;
  }

  for (const tok of tokenize(xml)) {
    if (tok.type === "text") {
      if (dropDepth > 0) continue;
      if (frDepth > 0) continue;
      if (noteDepth > 0) curNote.push(tok.value);
      else if (headingDepth > 0) headingBuf.push(tok.value);
      else if (currentVerse !== null) buf.push(tok.value);
      continue;
    }

    const { type, name, attrs } = tok;

    if (type === "open" || type === "selfclose") {
      if (name === "book") {
        finishBook();
        cur = { usfm: (attrs.id || "").toUpperCase(), chapters: [] };
        continue;
      }
      if (name === "c") {
        finishChapter();
        curChapter = {
          c: parseInt(attrs.id, 10),
          verses: [],
          headings: {},
          paras: {},
          footnotes: {},
        };
        continue;
      }
      if (name === "v") {
        // id puede ser "1" o un rango "1-2": tomamos el primer número.
        const num = parseInt(String(attrs.id || "").split(/[-–]/)[0], 10);
        flush();
        currentVerse = Number.isFinite(num) ? num : null;
        if (currentVerse !== null && curChapter && pendingPara !== null) {
          curChapter.paras[currentVerse] = pendingPara;
          pendingPara = null;
        }
        continue;
      }
      if (name === "ve") continue; // fin de versículo: marcador, sin efecto
      if (DROP.has(name)) {
        if (type === "open") dropDepth++;
        continue;
      }
      if (name === "fr") {
        if (type === "open") frDepth++;
        continue;
      }
      if (name === "f" || name === "fe") {
        // Nota al pie: sentinela en el texto + cuerpo aparte (sin la <fr>).
        if (type === "open") {
          if (dropDepth === 0 && currentVerse !== null && noteDepth === 0) {
            curNoteIdx = noteTexts.length;
            noteTexts.push("");
            buf.push(`${FN_OPEN}${curNoteIdx}${FN_CLOSE}`);
            curNote = [];
          }
          noteDepth++;
        }
        continue;
      }
      if (HEADING.has(name)) {
        if (type === "open") {
          if (headingDepth === 0) {
            flush();
            headingBuf = [];
          }
          headingDepth++;
        }
        continue;
      }
      if (name === "p") {
        const st = paraStyle(attrs.style || attrs.sfm);
        if (st !== null) pendingPara = st;
        continue;
      }
      if (name === "q") {
        // Poesía escrita como elemento <q level="1"> en algunos USFX.
        const lvl = attrs.level || attrs.style || "1";
        pendingPara = String(lvl).includes("2") || String(lvl).includes("3") ? "q2" : "q1";
        continue;
      }
      // Cualquier otro elemento inline (w, nd, wj, add, tl, bk, sc, qs…): se
      // desenvuelve, su texto fluye por el enrutado normal.
      continue;
    }

    if (type === "close") {
      if (name === "book") {
        finishBook();
        continue;
      }
      if (DROP.has(name)) {
        if (dropDepth > 0) dropDepth--;
        continue;
      }
      if (name === "fr") {
        if (frDepth > 0) frDepth--;
        continue;
      }
      if (name === "f" || name === "fe") {
        if (noteDepth > 0) {
          noteDepth--;
          if (noteDepth === 0 && curNoteIdx >= 0) {
            noteTexts[curNoteIdx] = tidyText(curNote.join(""));
            curNoteIdx = -1;
          }
        }
        continue;
      }
      if (HEADING.has(name)) {
        if (headingDepth > 0) {
          headingDepth--;
          if (headingDepth === 0) {
            const txt = tidyText(headingBuf.join(""));
            if (txt) pendingHeading = pendingHeading ? `${pendingHeading}\n${txt}` : txt;
          }
        }
        continue;
      }
      // otros cierres: sin efecto
    }
  }
  finishBook();
  return books;
}

// ── main ──────────────────────────────────────────────────────────────────────
const [, , inPath, outDir] = process.argv;
if (!inPath || !outDir) {
  console.error("Uso: node scripts/import-usfx.mjs <entrada.usfx.xml> <public/bibles/DIR>");
  process.exit(1);
}

const xml = readFileSync(resolve(process.cwd(), inPath), "utf8");
const books = importUsfx(xml);
const absOut = resolve(ROOT, outDir);
mkdirSync(absOut, { recursive: true });

let totalVerses = 0;
let totalHeadings = 0;
let totalFootnotes = 0;
for (const { slug, data } of books) {
  writeFileSync(resolve(absOut, `${slug}.json`), JSON.stringify(data));
  for (const c of data.chapters) {
    totalVerses += c.verses.length;
    totalHeadings += c.headings ? Object.keys(c.headings).length : 0;
    totalFootnotes += c.footnotes
      ? Object.values(c.footnotes).reduce((n, a) => n + a.length, 0)
      : 0;
  }
}

console.log(
  `${outDir}: ${books.length} libros, ${totalVerses} versículos, ` +
    `${totalHeadings} títulos, ${totalFootnotes} notas al pie`,
);
if (books.length !== 66) console.warn(`⚠️  Se esperaban 66 libros, se generaron ${books.length}`);
