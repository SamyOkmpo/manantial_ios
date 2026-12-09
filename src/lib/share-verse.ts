// Formato de lo que se comparte desde el lector (texto, enlace y referencia).
// Única fuente para "Compartir como texto", el pie de la imagen y "Copiar":
// así un pasaje de varios versículos se lee igual en todos lados.

export type SharedVerse = { v: number; t: string };

// Host canónico del enlace: el que se comparte debe abrir SIEMPRE la app de
// producción, aunque se comparta desde un preview o desde localhost.
export const SHARE_ORIGIN = "https://manantial-mu.vercel.app";

// Tope de versículos que acepta `?hl=` al abrir un enlace (ningún capítulo
// pasa de 176) — evita que un enlace manipulado genere rangos enormes.
const MAX_SHARED = 200;

/** [2,3,5,7,8,9] → "2-3,5,7-9" (tramos consecutivos comprimidos). */
export function formatVerseRange(nums: number[]): string {
  const sorted = [...new Set(nums)].sort((a, b) => a - b);
  if (sorted.length === 0) return "";
  const parts: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (const v of sorted.slice(1)) {
    if (v === prev + 1) {
      prev = v;
      continue;
    }
    parts.push(start === prev ? `${start}` : `${start}-${prev}`);
    start = prev = v;
  }
  parts.push(start === prev ? `${start}` : `${start}-${prev}`);
  return parts.join(",");
}

/** "2-3,5" → [2,3,5]. Ignora trozos inválidos; devuelve [] si no hay nada útil. */
export function parseVerseRange(raw: unknown): number[] {
  if (raw == null) return [];
  const out = new Set<number>();
  for (const part of String(raw).split(",")) {
    const m = part.trim().match(/^(\d{1,3})(?:-(\d{1,3}))?$/);
    if (!m) continue;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (a < 1 || b < a) continue;
    for (let v = a; v <= b && out.size < MAX_SHARED; v++) out.add(v);
  }
  return [...out].sort((x, y) => x - y);
}

/** Enlace que abre el lector en el pasaje, con los versículos marcados. */
export function buildShareUrl(opts: {
  book: string;
  chapter: number;
  verses: number[];
  version?: string;
}): string {
  const sorted = [...opts.verses].sort((a, b) => a - b);
  // Se arma a mano (no URLSearchParams) para que la coma del rango quede
  // legible en el mensaje: ?hl=16-17,19 y no ?hl=16-17%2C19.
  const params: string[] = [];
  if (sorted.length > 0) {
    // verse = a dónde hace scroll el lector; hl = qué versículos marca.
    params.push(`verse=${sorted[0]}`, `hl=${formatVerseRange(sorted)}`);
  }
  if (opts.version) params.push(`version=${encodeURIComponent(opts.version)}`);
  const qs = params.join("&");
  return `${SHARE_ORIGIN}/biblia/${opts.book}/${opts.chapter}${qs ? `?${qs}` : ""}`;
}

const SUPERSCRIPT = ["⁰", "¹", "²", "³", "⁴", "⁵", "⁶", "⁷", "⁸", "⁹"];
export function toSuperscript(n: number): string {
  return String(n)
    .split("")
    .map((d) => SUPERSCRIPT[Number(d)] ?? d)
    .join("");
}

/** Divide la selección en tramos consecutivos: [2,3,5] → [[2,3],[5]]. */
export function groupContiguous<T extends { v: number }>(verses: T[]): T[][] {
  const sorted = [...verses].sort((a, b) => a.v - b.v);
  const groups: T[][] = [];
  for (const verse of sorted) {
    const last = groups[groups.length - 1];
    if (last && verse.v === last[last.length - 1].v + 1) last.push(verse);
    else groups.push([verse]);
  }
  return groups;
}

/**
 * Texto para WhatsApp/Notas/portapapeles. La referencia va SIEMPRE abajo.
 *
 * Un versículo:
 *   “Porque de tal manera amó Dios al mundo…”
 *   — Juan 3:16 (RVR1960)
 *
 * Varios: un versículo por línea con su número volado, para que se pueda
 * seguir el pasaje (sin comillas: abrirían y cerrarían líneas después). Los
 * saltos entre tramos no consecutivos se marcan con "…".
 *   ¹⁶ Porque de tal manera amó Dios…
 *   ¹⁷ Porque no envió Dios a su Hijo…
 *   — Juan 3:16-17 (RVR1960)
 *
 * Con `url` (Compartir texto) se añade "Léelo en Manantial:" + enlace al
 * final; Copiar no lo pasa y queda solo el pasaje.
 */
export function buildShareText(opts: {
  verses: SharedVerse[];
  reference: string;
  version?: string;
  url?: string;
}): string {
  const { verses, reference, version, url } = opts;
  const refLine = version ? `${reference} (${version.toUpperCase()})` : reference;
  const tail = url ? `\n\nLéelo en Manantial:\n${url}` : "";
  const body =
    verses.length === 1
      ? `“${verses[0].t.trim()}”`
      : groupContiguous(verses)
          .map((g) => g.map((v) => `${toSuperscript(v.v)} ${v.t.trim()}`).join("\n"))
          .join("\n…\n");
  return `${body}\n— ${refLine}${tail}`;
}
