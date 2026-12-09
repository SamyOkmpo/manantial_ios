// Referencias cruzadas por versículo. La data estática vive en
// public/bibles/xref/<slug>.json (generada por scripts/build-crossrefs.mjs a
// partir del dataset de OpenBible.info, CC BY) y se carga por libro vía
// fetch(), igual que las Biblias (ver loadBook en bible.ts). Es independiente
// de la versión y del idioma: son coordenadas libro/capítulo/versículo.
//
// Coste: cero llamadas a API.Bible, cero Supabase, funciona offline. El texto
// de los pasajes destino se lee de las versiones LOCALES (ver VerseRefsSheet),
// así ni las versiones de API.Bible gastan cuota por mostrar referencias.

import { fetchWithTimeout } from "@/lib/network";
import { resolveBibleAssetUrl } from "@/lib/native";
import {
  BOOKS_BY_SLUG,
  getVersion,
  loadVerseByRef,
  refLabel,
  type BibleVersionId,
} from "@/lib/bible";

/** Una referencia cruzada destino. `ve` solo está en rangos dentro del mismo
 *  capítulo (p. ej. Efesios 4:22-24). `score` es el peso de votos de OpenBible. */
export type CrossRef = { b: string; c: number; v: number; ve?: number; score: number };

/** chapter → verse → refs (ya ordenadas por score desc desde el build). */
export type BookCrossRefs = Record<number, Record<number, CrossRef[]>>;

// Umbral de votos para PINTAR el icono al final del versículo: solo se marca
// el versículo si su mejor referencia tiene al menos este puntaje. Evita
// marcar casi todos los versículos (ver la distribución en build-crossrefs.mjs).
// Es una constante de presentación: subirla/bajarla NO requiere regenerar la
// data (los archivos guardan todas las refs con voto ≥ 1).
export const CROSSREF_ICON_MIN_SCORE = 8;

// Versiones locales en español usadas para el texto de vista previa cuando la
// versión que se lee es de API.Bible (sin JSON local). Orden de preferencia:
// VBL primero (moderna, registro cercano al de las versiones de API como NBLA/
// NVI/NTV), luego las Reina-Valera como red de seguridad.
const PREVIEW_FALLBACK_VERSIONS: BibleVersionId[] = ["vbl", "rvg", "rv1909"];

const cache = new Map<string, BookCrossRefs | null>();

/** Carga (y cachea) las referencias cruzadas de un libro. `null` si no hay. */
export async function loadCrossRefs(slug: string): Promise<BookCrossRefs | null> {
  if (cache.has(slug)) return cache.get(slug) ?? null;
  try {
    const res = await fetchWithTimeout(
      resolveBibleAssetUrl(`/bibles/xref/${slug}.json`),
      undefined,
      20_000,
    );
    if (!res.ok) {
      cache.set(slug, null);
      return null;
    }
    const data = (await res.json()) as BookCrossRefs;
    cache.set(slug, data);
    return data;
  } catch {
    // Sin red: NO se recuerda el fallo (antes se guardaba null y, tras un corte,
    // las referencias de ese libro no volvían hasta reiniciar la app).
    return null;
  }
}

/** ¿El versículo debe mostrar el icono de referencias? (mira solo la mejor,
 *  que por venir ordenada es la primera de la lista). */
export function verseHasStrongRefs(refs: CrossRef[] | undefined): boolean {
  return !!refs && refs.length > 0 && refs[0].score >= CROSSREF_ICON_MIN_SCORE;
}

/** Etiqueta legible de una referencia, p. ej. "Romanos 5:8" o "Efesios 4:22-24". */
export function crossRefLabel(ref: CrossRef): string {
  return refLabel(ref.b, ref.c, ref.v, ref.ve);
}

/** Nombre del libro de una referencia (para agrupar/mostrar), o el slug si no
 *  se reconoce. */
export function crossRefBookName(ref: CrossRef): string {
  return BOOKS_BY_SLUG[ref.b]?.name ?? ref.b;
}

/**
 * Texto del pasaje destino para el popup de lectura. Intenta primero la
 * versión que el usuario lee; si es de API.Bible (sin data local) o el libro
 * no está en su canon, cae a una versión local en español. Devuelve el texto
 * del versículo inicial (y, si es rango, concatena hasta `ve`), o null.
 */
export async function loadCrossRefText(
  preferredVersion: BibleVersionId,
  ref: CrossRef,
): Promise<string | null> {
  const seen = new Set<BibleVersionId>();
  const candidates = [preferredVersion, ...PREVIEW_FALLBACK_VERSIONS].filter((ver) => {
    if (seen.has(ver)) return false;
    seen.add(ver);
    // Solo versiones con JSON local: las de API.Bible (dataDir vacío) no tienen
    // data local, así que se saltan directamente en vez de provocar un 404.
    return !!getVersion(ver)?.dataDir;
  });

  for (const ver of candidates) {
    try {
      const start = ref.v;
      const end = ref.ve && ref.ve > ref.v ? ref.ve : ref.v;
      const parts: string[] = [];
      for (let vn = start; vn <= end; vn++) {
        const verse = await loadVerseByRef(ver, ref.b, ref.c, vn);
        if (verse?.t) parts.push(verse.t);
      }
      if (parts.length > 0) return parts.join(" ");
    } catch {
      // canon/versión sin data local: probamos la siguiente candidata
    }
  }
  return null;
}
