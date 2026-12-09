// ── Lectura paralela ───────────────────────────────────────────────────────
// Estado (persistido en localStorage, mismo patrón tolerante a modo privado que
// `reading-tabs.ts` y el sheet de comparar) para leer varias versiones del mismo
// capítulo a la vez: qué versiones están activas, en qué modo (columnas o
// intercalado), con qué tamaño de fuente y si se incluyen otros idiomas.
//
// Los COLORES por versión se comparten con "Comparar versiones"
// (`manantial.versionColors`): si el usuario ya le puso un color a la NBLA allí,
// aquí sale igual.
import { BOOKS_BY_SLUG, booksForVersion, getVersion, type BibleVersionId } from "@/lib/bible";

export type ParallelMode = "columns" | "interlinear";

/** Máximo de columnas abiertas en Lectura paralela (también el tope de
 *  pestañas que se pueden abrir juntas desde el conmutador). */
export const MAX_PARALLEL_COLUMNS = 6;

const LS_VERSIONS = "manantial.parallelVersions";
const LS_MODE = "manantial.parallelMode";
const LS_FONT = "manantial.parallelFontSize";
const LS_CROSSLANG = "manantial.parallelCrossLang";
const LS_VERSION_COLORS = "manantial.versionColors"; // compartido con Comparar
const LS_REMEMBER = "manantial.parallelRemember";
const LS_SESSION = "manantial.parallelSession";

export const PARALLEL_FONT_MIN = 14;
export const PARALLEL_FONT_MAX = 26;
export const PARALLEL_FONT_DEFAULT = 18;

// Paleta estable de reserva (para tags desconocidos): se reparte por el id.
const PALETTE = [
  "#0e9488", // teal
  "#c07a2b", // ámbar
  "#7b6cc4", // lavanda
  "#3f82b3", // azul
  "#c05a6b", // carmín
  "#4b9e5f", // verde
  "#b0568f", // magenta
];

// Color POR DEFECTO según el TIPO de versión: todas las literales comparten
// color, todas las modernas otro, etc. El usuario puede cambiarlo por versión
// (userColors), y esa elección manda sobre este por-defecto.
const TAG_COLORS: Record<string, string> = {
  literal: "#0e9488", // teal
  moderna: "#3f82b3", // azul
  clásica: "#c07a2b", // ámbar
  católica: "#7b6cc4", // lavanda
  histórica: "#c05a6b", // carmín
  crítica: "#4b9e5f", // verde
  original: "#b0568f", // magenta
};

export function versionColor(id: string, userColors: Record<string, string>): string {
  const own = userColors[id];
  if (own) return own;
  const tag = getVersion(id as BibleVersionId)?.tag;
  if (tag && TAG_COLORS[tag]) return TAG_COLORS[tag];
  // Reserva: color estable por id si el tag no está mapeado.
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw !== null ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeJSON(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* modo privado / cuota — la app sigue en memoria */
  }
}

export function loadParallelVersions(): BibleVersionId[] | null {
  const v = readJSON<BibleVersionId[] | null>(LS_VERSIONS, null);
  return Array.isArray(v) ? v : null;
}
export function saveParallelVersions(ids: BibleVersionId[]) {
  writeJSON(LS_VERSIONS, ids);
}

export function loadParallelMode(): ParallelMode {
  const m = readJSON<string>(LS_MODE, "columns");
  return m === "interlinear" ? "interlinear" : "columns";
}
export function saveParallelMode(mode: ParallelMode) {
  writeJSON(LS_MODE, mode);
}

export function loadParallelFont(): number {
  const n = readJSON<number>(LS_FONT, PARALLEL_FONT_DEFAULT);
  if (typeof n !== "number" || Number.isNaN(n)) return PARALLEL_FONT_DEFAULT;
  return Math.min(PARALLEL_FONT_MAX, Math.max(PARALLEL_FONT_MIN, n));
}
export function saveParallelFont(size: number) {
  writeJSON(LS_FONT, size);
}

export function loadParallelCrossLang(): boolean {
  return readJSON<boolean>(LS_CROSSLANG, false) === true;
}
export function saveParallelCrossLang(on: boolean) {
  writeJSON(LS_CROSSLANG, on);
}

// "Recordar dónde iba cada columna" (apagado por defecto). Encendido, la sesión
// (columnas, dónde va cada una, el Intercalado y la columna visible) se guarda
// en el dispositivo y se recupera SIEMPRE al abrir, desde cualquier capítulo y
// aunque se cierre la app. Apagado, solo se recupera en memoria al volver a
// abrir desde el mismo sitio del lector (ver `lastSession` en ParallelReader).
export function loadParallelRemember(): boolean {
  return readJSON<boolean>(LS_REMEMBER, false) === true;
}
export function saveParallelRemember(on: boolean) {
  writeJSON(LS_REMEMBER, on);
  if (!on) {
    try {
      localStorage.removeItem(LS_SESSION);
    } catch {
      /* modo privado */
    }
  }
}

export type ParallelLoc = { book: string; chapter: number };
export type ParallelColumn = { key: string; id: BibleVersionId };
/** Dónde se iba leyendo (versículo + desfase) en una columna o en el
 *  Intercalado, válido solo para `loc` (versión|libro|capítulo). */
export type ParallelPosition = { loc: string; v: number; off: number };

export type ParallelSessionData = {
  columns: ParallelColumn[];
  columnLoc: Record<string, ParallelLoc>;
  shared: ParallelLoc;
  pageIdx: number;
  /** Posición por columna (clave de columna) y del Intercalado ("inter"). */
  positions?: Record<string, ParallelPosition>;
  /** Ya se abrió el Intercalado: desde entonces conserva su propio sitio. */
  interVisited?: boolean;
};

function isLoc(l: unknown): l is ParallelLoc {
  const o = l as ParallelLoc | null;
  return (
    !!o &&
    typeof o.book === "string" &&
    !!BOOKS_BY_SLUG[o.book] &&
    typeof o.chapter === "number" &&
    o.chapter >= 1 &&
    o.chapter <= BOOKS_BY_SLUG[o.book].chapters
  );
}

/** Sesión guardada en el dispositivo (solo con "Recordar" encendido). Se valida
 *  entera: un dato corrupto o de otra versión de la app se descarta. */
export function loadParallelSession(): ParallelSessionData | null {
  const raw = readJSON<ParallelSessionData | null>(LS_SESSION, null);
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.columns)) return null;
  const columns = raw.columns.filter(
    (c): c is ParallelColumn =>
      !!c && typeof c.key === "string" && typeof c.id === "string" && !!getVersion(c.id),
  );
  if (columns.length === 0 || !isLoc(raw.shared)) return null;
  const columnLoc: Record<string, ParallelLoc> = {};
  for (const c of columns) {
    const l = raw.columnLoc?.[c.key];
    if (isLoc(l)) columnLoc[c.key] = l;
  }
  const pageIdx = typeof raw.pageIdx === "number" && raw.pageIdx >= 0 ? raw.pageIdx : 0;
  const positions: Record<string, ParallelPosition> = {};
  for (const [k, p] of Object.entries(raw.positions ?? {})) {
    if (p && typeof p.loc === "string" && typeof p.v === "number" && typeof p.off === "number") {
      positions[k] = { loc: p.loc, v: p.v, off: p.off };
    }
  }
  return {
    columns,
    columnLoc,
    shared: raw.shared,
    pageIdx,
    positions,
    interVisited: raw.interVisited === true,
  };
}
export function saveParallelSession(data: ParallelSessionData) {
  writeJSON(LS_SESSION, data);
}

export function loadVersionColors(): Record<string, string> {
  const v = readJSON<Record<string, string>>(LS_VERSION_COLORS, {});
  return v && typeof v === "object" ? v : {};
}
export function saveVersionColors(colors: Record<string, string>) {
  writeJSON(LS_VERSION_COLORS, colors);
}

// Bordes del canon de la versión (para deshabilitar ‹ › en el primer/último libro).
export function canonEdges(versionId: BibleVersionId, book: string, chapter: number) {
  const canonBooks = booksForVersion(versionId);
  const first = canonBooks.reduce((a, b) => (b.order < a.order ? b : a), canonBooks[0]);
  const last = canonBooks.reduce((a, b) => (b.order > a.order ? b : a), canonBooks[0]);
  return {
    atStart: book === first?.slug && chapter <= 1,
    atEnd: book === last?.slug && chapter >= (BOOKS_BY_SLUG[book]?.chapters ?? 1),
  };
}
