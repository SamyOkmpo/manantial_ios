import { fetchWithTimeout } from "@/lib/network";
import { resolveBibleAssetUrl } from "@/lib/native";
import indexJson from "@/data/bibles/index.json";

export type BookMeta = {
  order: number;
  name: string;
  abbr: string;
  slug: string;
  testament: "ot" | "nt";
  chapters: number;
};
export type Verse = { v: number; t: string };
/**
 * Block kind that STARTS at a verse in reading (book-like) layout:
 * "p" opens a prose paragraph, "q1"/"q2" are poetic lines (q2 indents deeper).
 * Verses without an entry continue the block that is already open.
 */
export type ParaStyle = "p" | "q1" | "q2";
/**
 * Nota al pie de un versículo (solo versiones de API.Bible). `i` es el índice
 * de carácter dentro del texto del versículo donde va el marcador (al final de
 * la palabra anotada, como en la Biblia impresa); `t` es el texto de la nota.
 */
export type Footnote = { i: number; t: string };
/** Estilo de carácter conservado de API.Bible: palabras de Jesús ("wj"),
 *  palabras añadidas por los traductores ("add", cursiva en NBLA) y nombre
 *  divino ("nd", SEÑOR en versalitas). */
export type VerseMarkKind = "wj" | "add" | "nd";
/** Tramo [inicio, fin) del texto del versículo con un estilo de carácter. */
export type VerseMark = [start: number, end: number, kind: VerseMarkKind];
/** Salto a mitad de versículo: en el offset `i` empieza una línea/párrafo
 *  nuevo con estilo `s` (las líneas q1/q2 de un versículo poético). */
export type VerseBreak = { i: number; s: ParaStyle };
/** Rótulo a mitad de versículo (quién habla en Cantares, título de sección
 *  que cae dentro de un versículo): va en su propio renglón en el offset `i`,
 *  sin formar parte del texto (que se copia/comparte/lee en voz alta). */
export type VerseLabel = { i: number; t: string };
/** headings: verse number → heading text that appears before that verse */
export type Chapter = {
  c: number;
  verses: Verse[];
  headings?: Record<number, string>;
  /** verse number → block that starts at that verse (see ParaStyle) */
  paras?: Record<number, ParaStyle>;
  /** verse number → notas al pie de ese versículo (API.Bible con notas). */
  footnotes?: Record<number, Footnote[]>;
  /** Solo API.Bible (las versiones locales no traen esta estructura):
   *  verso → estilos de carácter, saltos de línea internos y rótulos. */
  marks?: Record<number, VerseMark[]>;
  breaks?: Record<number, VerseBreak[]>;
  labels?: Record<number, VerseLabel[]>;
  /** Versículos precedidos de una línea en blanco (cambio de estrofa). */
  stanzas?: number[];
  /** Solo API.Bible: token FUMS v3 de la respuesta que generó este contenido.
   *  El cliente lo reporta a fums.api.bible cada vez que MUESTRA el capítulo
   *  (obligatorio en apps web por los términos de API.Bible; ver src/lib/fums.ts). */
  fums?: string;
  /** Solo API.Bible: el aviso de copyright completo de la editorial (la línea corta es `copyright` de la
   *  versión). Se muestra al tocar el crédito del pie del capítulo. */
  copyrightFull?: string;
  /** Versión del parser que generó este contenido (para invalidar caché de
   *  API.Bible cuando el parseo cambia). Ausente = entrada previa a esto. */
  parserV?: number;
};
export type BookData = { name: string; abbr: string; chapters: Chapter[] };

export const BOOKS: BookMeta[] = indexJson as BookMeta[];
export const BOOKS_BY_SLUG: Record<string, BookMeta> = Object.fromEntries(
  BOOKS.map((b) => [b.slug, b]),
);

// Maps app book order (1-based) → API.Bible USFM book abbreviation. Vive aquí
// (y no en apibible-server) porque también lo necesita el cliente, p. ej. el
// panel admin para traducir "SNG.2" a "Cantares 2".
export const API_BIBLE_BOOK_IDS = [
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

/**
 * "SNG.2" → "Cnt 2" (abreviatura del libro; el id USFM tal cual si no se
 * reconoce). Para las etiquetas del panel admin — abreviado para que quepa
 * junto a la versión sin truncarse; el id crudo sigue viviendo en los logs.
 */
export function usfmChapterLabel(usfmChapterId: string): string {
  const [abbr, chapter] = usfmChapterId.split(".");
  const order = API_BIBLE_BOOK_IDS.indexOf(abbr) + 1;
  const book = order > 0 ? BOOKS.find((b) => b.order === order) : undefined;
  if (!book) return usfmChapterId;
  return chapter ? `${book.abbr} ${chapter}` : book.abbr;
}

// ─────────────────────────────────────────────────────────────────────────────
// Multilingual architecture
// ─────────────────────────────────────────────────────────────────────────────
// Languages we plan to support. Each version declares its language so the UI
// can group/filter and apply correct typography + text direction.

export type LanguageId = "es" | "en" | "he" | "el";

export type LanguageMeta = {
  id: LanguageId;
  label: string; // localized label shown in UI (Spanish copy)
  nativeLabel: string; // language's own name
  dir: "ltr" | "rtl";
  script?: "latin" | "hebrew" | "greek";
  flag?: string; // emoji used as a lightweight visual hint
};

export const LANGUAGES: LanguageMeta[] = [
  { id: "es", label: "Español", nativeLabel: "Español", dir: "ltr", script: "latin", flag: "🇪🇸" },
  { id: "en", label: "Inglés", nativeLabel: "English", dir: "ltr", script: "latin", flag: "🇬🇧" },
  { id: "he", label: "Hebreo", nativeLabel: "עברית", dir: "rtl", script: "hebrew", flag: "🇮🇱" },
  { id: "el", label: "Griego", nativeLabel: "Ἑλληνικά", dir: "ltr", script: "greek", flag: "🇬🇷" },
];

export const LANGUAGES_BY_ID: Record<LanguageId, LanguageMeta> = Object.fromEntries(
  LANGUAGES.map((l) => [l.id, l]),
) as Record<LanguageId, LanguageMeta>;

export const LS_LANGUAGE = "manantial.language";
export const DEFAULT_LANGUAGE: LanguageId = "es";

// ─────────────────────────────────────────────────────────────────────────────
// Versions
// ─────────────────────────────────────────────────────────────────────────────
// Bible data lives in /public/bibles/ and is served as plain static files.
// Each version declares its own `dataDir` relative to /public/bibles/.

export type BibleVersionId =
  // Español (dominio público)
  | "vbl"
  | "rvg"
  | "rv1909"
  // Español (licenciadas / libres — datos vía API.Bible)
  | "ntv"
  | "nvi"
  | "nbla"
  | "pdt"
  | "simple-es"
  // English
  | "kjv"
  | "asv"
  | "web"
  | "ylt"
  | "darby"
  // Hebrew / Greek
  | "wlc"
  | "tr";

export type VersionTag =
  | "clásica"
  | "histórica"
  | "moderna"
  | "literal"
  | "católica"
  | "crítica"
  | "original";

export type VersionMeta = {
  id: BibleVersionId;
  label: string;
  short: string;
  sub: string;
  tag: VersionTag;
  year: string;
  language: LanguageId;
  /** Optional flag for RTL (Hebrew). Derived from language when omitted. */
  rtl?: boolean;
  /** Folder under /public/bibles/ (served at /bibles/) that holds per-book JSON. */
  dataDir: string;
  /** Future-only: set to true when the version is declared but data is not yet bundled. */
  upcoming?: boolean;
  /** Which part of the Bible this version covers. Omit (= "full") for 66-book Bibles. */
  canon?: "ot" | "nt" | "full";
  /** If set, chapter data comes from API.Bible (server function) instead of static JSON. */
  apiSource?: "apibible";
  /** API.Bible internal Bible ID (e.g. "592420522e16049f-01" for RVR1960). */
  apiBibleId?: string;
  /**
   * Copyright notice shown alongside the text. API.Bible's terms require it
   * for licensed versions, so every apiSource version must set it.
   */
  copyright?: string;
};

export const VERSIONS: VersionMeta[] = [
  // ── Español (datos ya incluidos) ────────────────────────────────────────
  {
    id: "vbl",
    language: "es",
    label: "Versión Biblia Libre",
    short: "VBL",
    sub: "Moderna · Español claro y libre.",
    tag: "moderna",
    year: "2018",
    // Datos importados del USFX de eBible.org/spavbl con scripts/import-usfx.mjs
    // (incluye sus ~4470 notas al pie y estructura de párrafos). Sigue el texto
    // crítico, así que omite versículos como Mt 17:21 o Jn 5:4.
    dataDir: "vbl",
    copyright:
      "Versión Biblia Libre (Free Bible Version) © Free Bible Ministry. Licencia Creative Commons Attribution-ShareAlike 4.0 (CC BY-SA 4.0).",
  },
  {
    id: "rvg",
    language: "es",
    label: "Reina-Valera Gomez 2010",
    short: "RVG 2010",
    sub: "Literal · Revisión textual contemporánea.",
    tag: "literal",
    year: "2010",
    dataDir: "rvg",
    // CC BY-NC-ND 4.0: se puede mostrar gratis y sin cambiar el texto, siempre con este crédito
    // (ebible.org/sparvg). Si Manantial llegara a cobrar algo, hay que pedir permiso al autor.
    copyright:
      "Reina-Valera Gómez 2010 © Dr. Humberto Gómez Caballero. Licencia Creative Commons Atribución-NoComercial-SinDerivadas 4.0 (CC BY-NC-ND 4.0). Fuente: eBible.org.",
  },
  {
    id: "rv1909",
    language: "es",
    label: "Reina-Valera 1909",
    short: "RV 1909",
    sub: "Clásica · La voz tradicional del español bíblico.",
    tag: "clásica",
    year: "1909",
    dataDir: "rv1909",
  },

  // ── Español (licenciadas — datos vía API.Bible) ─────────────────────────
  {
    id: "ntv",
    language: "es",
    label: "Nueva Traducción Viviente",
    short: "NTV",
    sub: "Moderna · Tyndale House Publishers.",
    tag: "moderna",
    year: "2010",
    dataDir: "",
    apiSource: "apibible",
    apiBibleId: "826f63861180e056-01",
    copyright:
      "Nueva Traducción Viviente, © Tyndale House Foundation, 2010. Todos los derechos reservados.",
  },
  // La LBLA se retiró: la licencia de la API key se cambió por el Biblica
  // Global Bible Bundle, que trae la NVI (edición 2022) en su lugar.
  {
    id: "nvi",
    language: "es",
    label: "Nueva Versión Internacional",
    short: "NVI",
    sub: "Moderna · Biblica, edición 2022.",
    tag: "moderna",
    year: "2022",
    dataDir: "",
    apiSource: "apibible",
    apiBibleId: "01c25b8715dbb632-01",
    copyright:
      "Santa Biblia, Nueva Versión Internacional® NVI® © 1999, 2015, 2022 por Biblica, Inc. Usada con permiso. Todos los derechos reservados en todo el mundo.",
  },
  {
    id: "nbla",
    language: "es",
    label: "Nueva Biblia de las Américas",
    short: "NBLA",
    sub: "Literal actualizada · The Lockman Foundation.",
    tag: "literal",
    year: "2005",
    dataDir: "",
    apiSource: "apibible",
    apiBibleId: "ce11b813f9a27e20-01",
    copyright: "Nueva Biblia de las Américas™ © 2005 The Lockman Foundation. Usada con permiso.",
  },
  {
    id: "pdt",
    language: "es",
    label: "Palabra de Dios para Ti",
    short: "PDT",
    sub: "Moderna · Distribución libre.",
    tag: "moderna",
    year: "2020",
    // Datos locales (CC BY 4.0) importados del USFX de eBible.org/spapddpt con
    // scripts/import-usfx.mjs — trae títulos de sección y notas al pie. Antes se
    // servía de API.Bible (gastaba cuota); NO es la copyrightada "Palabra de
    // Dios para Todos" de Bible League, sino la Biblia Latinoamericana Textual.
    dataDir: "pdt",
    copyright:
      "Palabra de Dios para ti (Biblia Latinoamericana Textual) © 2020 Asociación Bíblica Latinoamericana. Licencia Creative Commons Attribution 4.0 (CC BY 4.0).",
  },
  {
    id: "simple-es",
    language: "es",
    label: "Santa Biblia en Español",
    short: "Simple",
    sub: "Lectura fácil · Simple Spanish.",
    tag: "moderna",
    year: "2018",
    // Datos locales (CC BY 4.0) importados del USFX de eBible.org/spabes con
    // scripts/import-usfx.mjs. Antes se servía de API.Bible (gastaba cuota).
    dataDir: "simple-es",
    copyright:
      "La Biblia en Español Sencillo © AudioBiblia.org / Irma Flores. Licencia Creative Commons Attribution 4.0 (CC BY 4.0).",
  },
  // "Free Bible Version NT" (fbv-nt) se eliminó: es la misma traducción que la
  // VBL ya empaquetada como JSON estático (CC BY-SA 4.0, ebible.org/spavbl),
  // así que consumía cuota de API.Bible sin aportar nada.

  // ── English (datos incluidos) ───────────────────────────────────────────
  {
    id: "kjv",
    language: "en",
    label: "King James Version",
    short: "KJV",
    sub: "Classic · 1611 Authorized Version.",
    tag: "clásica",
    year: "1611",
    dataDir: "en/kjv",
  },
  {
    id: "asv",
    language: "en",
    label: "American Standard Version",
    short: "ASV",
    sub: "Literal · Conservative revision of the KJV.",
    tag: "literal",
    year: "1901",
    dataDir: "en/asv",
  },
  {
    id: "web",
    language: "en",
    label: "World English Bible",
    short: "WEB",
    sub: "Modern · Public domain modern English.",
    tag: "moderna",
    year: "2000",
    dataDir: "en/web",
  },
  {
    id: "ylt",
    language: "en",
    label: "Young's Literal Translation",
    short: "YLT",
    sub: "Literal · Strict word-for-word rendering.",
    tag: "literal",
    year: "1862",
    dataDir: "en/ylt",
  },
  {
    id: "darby",
    language: "en",
    label: "Darby Bible",
    short: "Darby",
    sub: "Literal · J.N. Darby translation.",
    tag: "literal",
    year: "1890",
    dataDir: "en/darby",
  },

  // ── Hebreo / Griego ──────────────────────────────────────────────────────
  {
    id: "wlc",
    language: "he",
    rtl: true,
    label: "Westminster Leningrad Codex",
    short: "WLC",
    sub: "Original · Texto masorético hebreo.",
    tag: "original",
    year: "1008",
    dataDir: "he/wlc",
    canon: "ot",
  },
  {
    id: "tr",
    language: "el",
    label: "Textus Receptus",
    short: "TR",
    sub: "Original · Griego del Nuevo Testamento.",
    tag: "original",
    year: "1550",
    dataDir: "el/tr",
    canon: "nt",
  },
];

export const VERSION_IDS = VERSIONS.map((v) => v.id) as BibleVersionId[];
export const AVAILABLE_VERSIONS = VERSIONS.filter((v) => !v.upcoming);
export const AVAILABLE_VERSION_IDS = AVAILABLE_VERSIONS.map((v) => v.id);
export const DEFAULT_VERSION: BibleVersionId = "vbl";

/** Returns the subset of BOOKS that a version covers based on its canon field. */
export function booksForVersion(versionId: BibleVersionId): BookMeta[] {
  const v = getVersion(versionId);
  const canon = v?.canon;
  if (!canon || canon === "full") return BOOKS;
  return BOOKS.filter((b) => b.testament === canon);
}

/** True if the given book slug exists in this version's canon. */
export function bookInVersionCanon(versionId: BibleVersionId, slug: string): boolean {
  return booksForVersion(versionId).some((b) => b.slug === slug);
}

export function defaultVersionFor(lang: LanguageId): BibleVersionId {
  const first = AVAILABLE_VERSIONS.find((v) => v.language === lang);
  return first?.id ?? DEFAULT_VERSION;
}
export function getVersion(id: BibleVersionId): VersionMeta | undefined {
  return VERSIONS.find((v) => v.id === id);
}
export function getVersionDir(id: BibleVersionId): "ltr" | "rtl" {
  const v = getVersion(id);
  if (!v) return "ltr";
  if (v.rtl) return "rtl";
  return LANGUAGES_BY_ID[v.language]?.dir ?? "ltr";
}

// Bible JSON data lives in /public/bibles/ and is loaded via fetch() so that
// Vite does not create module chunks for each file (avoids build overhead).
const cache = new Map<string, BookData>();
const BOOK_TIMEOUT_MS = 15_000;

export async function loadBook(version: BibleVersionId, slug: string): Promise<BookData> {
  const key = `${version}:${slug}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const meta = getVersion(version);
  if (!bookInVersionCanon(version, slug)) {
    throw new Error(`canon:${meta?.canon ?? "full"}:${slug}`);
  }
  // Las versiones de API.Bible (NBLA, NVI, NTV…) tienen dataDir vacío: NO hay
  // JSON local para ellas. Sin este guard se pedía `/bibles//<libro>.json`, que
  // devuelve 404 (y ensuciaba los logs) antes de tirar el mismo error.
  const dir = meta?.dataDir;
  if (!dir) throw new Error(`Versión sin datos locales: ${version}`);
  // Con tiempo límite: con cobertura intermitente la petición podía quedarse
  // colgada y el lector cargando sin fin. Si el libro está guardado, el service
  // worker lo sirve al instante (también sin conexión).
  const res = await fetchWithTimeout(
    resolveBibleAssetUrl(`/bibles/${dir}/${slug}.json`),
    undefined,
    BOOK_TIMEOUT_MS,
  );
  if (!res.ok) throw new Error(`Libro no encontrado: ${slug}`);
  const data = (await res.json()) as BookData;
  cache.set(key, data);
  return data;
}

export async function loadChapter(
  version: BibleVersionId,
  slug: string,
  chapter: number,
): Promise<Chapter | null> {
  const book = await loadBook(version, slug);
  return book.chapters.find((c) => c.c === chapter) ?? null;
}

export async function loadVerseByRef(
  version: BibleVersionId,
  slug: string,
  chapter: number,
  verse: number,
): Promise<Verse | null> {
  const ch = await loadChapter(version, slug, chapter);
  return ch?.verses.find((v) => v.v === verse) ?? null;
}

export function refLabel(slug: string, chapter: number, verse?: number, verseEnd?: number) {
  const b = BOOKS_BY_SLUG[slug];
  if (!b) return "";
  if (!verse) return `${b.name} ${chapter}`;
  if (verseEnd && verseEnd > verse) return `${b.name} ${chapter}:${verse}-${verseEnd}`;
  return `${b.name} ${chapter}:${verse}`;
}

const normRef = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Interpreta una referencia escrita a mano y devuelve su destino, o null si el
 * texto no parece una referencia (entonces se trata como búsqueda normal).
 * Admite formatos como "Juan 3:16", "1 Co 13", "salmo 23", "gn 1.5" — el
 * separador de versículo puede ser `:`, `.` o `,`, el número de libro puede ir
 * pegado o con espacio, y el nombre puede ser abreviatura, slug o un prefijo del
 * nombre completo (p. ej. "salmo" → Salmos). Sin número de capítulo devuelve
 * null: una sola palabra ("Dios") es búsqueda de texto, no una referencia.
 */
export function parseReference(
  input: string,
): { slug: string; chapter: number; verse?: number } | null {
  const m = input.trim().match(/^(.+?)\s*(\d{1,3})(?:\s*[:.,]\s*(\d{1,3}))?\.?$/);
  if (!m) return null;
  const [, bookRaw, chStr, vStr] = m;
  const nb = normRef(bookRaw).replace(/\./g, "").replace(/\s+/g, "");
  if (!nb) return null;

  // Prioridad: coincidencia exacta de abreviatura, slug o nombre; solo si no hay
  // ninguna se cae a un prefijo del nombre (mín. 3 letras, primero en canon).
  let match: BookMeta | undefined = BOOKS.find((b) => {
    const name = normRef(b.name).replace(/\s+/g, "");
    const abbr = normRef(b.abbr).replace(/\s+/g, "");
    const slug = b.slug.replace(/-/g, "");
    return nb === abbr || nb === slug || nb === name;
  });
  if (!match && nb.length >= 3) {
    match = BOOKS.find((b) => normRef(b.name).replace(/\s+/g, "").startsWith(nb));
  }
  if (!match) return null;

  const chapter = parseInt(chStr, 10);
  if (!chapter || chapter < 1 || chapter > match.chapters) return null;
  const verse = vStr ? parseInt(vStr, 10) : undefined;
  if (verse !== undefined && verse < 1) return null;
  return { slug: match.slug, chapter, verse };
}
