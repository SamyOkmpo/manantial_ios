// Mapa canónico de párrafos para las versiones LOCALES (JSON plano sin
// estructura). Las versiones de API.Bible traen `paras` en el propio capítulo
// y no pasan por aquí. El archivo lo genera scripts/build-paragraphs.mjs —
// ver ese script para fuentes y advertencias.
import { fetchWithTimeout } from "@/lib/network";
import { resolveBibleAssetUrl } from "@/lib/native";
import type { Verse, ParaStyle } from "@/lib/bible";

/** libro (slug) → capítulo → versículos donde empieza un párrafo */
export type ParagraphMap = Record<string, Record<string, number[]>>;

/** Bloque de composición del modo Lectura: párrafo o línea poética con su
 *  encabezado de sección (si empieza aquí) y sus versículos. */
export type ReaderBlock = { heading: string | null; style: ParaStyle; verses: Verse[] };

/** Padding (em) del bloque de Lectura de cada estilo: debe coincidir con el
 *  `paddingInlineStart` con que el lector y la lectura paralela componen los
 *  bloques poéticos (q1 1.1em, q2 2.2em, con sangría francesa de -1.1em). */
export function blockIndentEm(style: ParaStyle | undefined): number {
  return style === "q2" ? 2.2 : style === "q1" ? 1.1 : 0;
}

/**
 * Compone los versículos en bloques de lectura (párrafos + poesía), la MISMA
 * estructura que usa el lector. Fuente de la estructura, por prioridad:
 * `chapterParas` (versiones API.Bible, con párrafos/poesía reales del USFM),
 * composición poética verso-a-línea (libros poéticos en versiones locales), o
 * el mapa canónico estático. Sin ningún dato, un único párrafo corrido.
 */
export function composeReaderBlocks(args: {
  verses: Verse[];
  headings?: Record<number, string>;
  chapterParas?: Record<number, ParaStyle>;
  book: string;
  chapter: number;
  paraMap: ParagraphMap | undefined;
}): ReaderBlock[] {
  const { verses, headings, chapterParas, book, chapter, paraMap } = args;
  if (verses.length === 0) return [];
  const isPoeticLocal = !chapterParas && POETIC_BOOKS.has(book);
  const localStarts =
    !chapterParas && !isPoeticLocal ? new Set(paraMap?.[book]?.[String(chapter)] ?? []) : null;
  const blocks: ReaderBlock[] = [];
  for (const v of verses) {
    const heading = headings?.[v.v] ?? null;
    const start: ParaStyle | null = chapterParas
      ? (chapterParas[v.v] ?? null)
      : isPoeticLocal
        ? "q1"
        : localStarts?.has(v.v)
          ? "p"
          : null;
    if (heading != null || start != null || blocks.length === 0) {
      blocks.push({ heading, style: start ?? "p", verses: [v] });
    } else {
      blocks[blocks.length - 1].verses.push(v);
    }
  }
  return blocks;
}

/**
 * Libros que el modo Lectura compone como poesía (una línea por versículo,
 * con sangría francesa) cuando la versión no trae estructura propia.
 * Debe coincidir con POETIC_BOOKS en scripts/build-paragraphs.mjs.
 */
export const POETIC_BOOKS = new Set(["job", "salmos", "proverbios", "cantares", "lamentaciones"]);

let cache: Promise<ParagraphMap> | null = null;
// Con tiempo límite: con mala señal la petición colgada quedaba guardada como
// promesa eterna y el lector salía sin párrafos ni títulos toda la sesión.

/** Fetches the paragraph map once and caches it for the session. */
export function loadParagraphMap(): Promise<ParagraphMap> {
  if (!cache) {
    cache = fetchWithTimeout(
      resolveBibleAssetUrl("/bibles/paragraphs.json"),
      undefined,
      20_000,
    ).then((res) => {
      if (!res.ok) throw new Error(`paragraphs.json: ${res.status}`);
      return res.json() as Promise<ParagraphMap>;
    });
    // Un fallo (sin red) no debe envenenar la caché: reintenta al próximo uso.
    cache.catch(() => {
      cache = null;
    });
  }
  return cache;
}

// ── Overlay de títulos de sección (versiones locales en español) ───────────────
// Las versiones locales VBL/RVG/RV1909 no traen títulos propios. Como los
// títulos van anclados a la REFERENCIA (no al texto de una traducción), se les
// superponen los de la PDT. libro → capítulo → { versículo: título }.
export type HeadingsOverlay = Record<string, Record<string, Record<number, string>>>;

// Crédito CC BY 4.0 que el lector muestra cuando pinta estos títulos sobre otra
// versión (los títulos son de la PDT). Ver scripts/build-headings-overlay.mjs.
export const HEADINGS_OVERLAY_CREDIT =
  "Títulos de sección: Palabra de Dios para ti © Asociación Bíblica Latinoamericana (CC BY 4.0).";

let headingsCache: Promise<HeadingsOverlay> | null = null;

/** Fetches the section-heading overlay once and caches it for the session. */
export function loadHeadingsOverlay(): Promise<HeadingsOverlay> {
  if (!headingsCache) {
    headingsCache = fetchWithTimeout(
      resolveBibleAssetUrl("/bibles/headings-es.json"),
      undefined,
      20_000,
    ).then((res) => {
      if (!res.ok) throw new Error(`headings-es.json: ${res.status}`);
      return res.json() as Promise<HeadingsOverlay>;
    });
    headingsCache.catch(() => {
      headingsCache = null;
    });
  }
  return headingsCache;
}
