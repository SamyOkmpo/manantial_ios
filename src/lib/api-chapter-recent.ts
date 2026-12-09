// Capítulos RECIENTES de las versiones de API.Bible (NBLA/NVI/NTV…) guardados
// en el dispositivo, para releerlos sin conexión.
//
// No es una "descarga": API.Bible permite cachear su contenido pero pide
// guardar menos de 500 versículos consecutivos y refrescar lo cacheado a
// menudo (FAQ: cada 14 días o menos; términos: como mucho 30). Por eso aquí
// solo se guarda lo que el usuario YA leyó con red, con dos topes:
//   - MAX_VERSES_PER_VERSION versículos por versión (los más recientes ganan);
//   - MAX_AGE_MS de antigüedad: pasado ese plazo la copia ya no se sirve y se
//     borra.
// Con red el capítulo SIEMPRE se pide al servidor (que a su vez cachea en
// Supabase); esta copia solo se usa cuando la llamada falla por falta de red.
//
// Vive en la Cache API (asíncrona, fuera de localStorage, que ya usa la caché
// de datos de usuario) bajo URLs sintéticas que el SW nunca recibe.
import type { BibleVersionId, Chapter } from "@/lib/bible";

const CACHE_NAME = "apibible-recent-v1";
const URL_PREFIX = "/__apibible-recent/";
export const MAX_VERSES_PER_VERSION = 400;
export const MAX_AGE_DAYS = 14;
const MAX_AGE_MS = MAX_AGE_DAYS * 24 * 60 * 60 * 1000;

const SAVED_AT = "x-saved-at";
const VERSES = "x-verses";

function supported(): boolean {
  return typeof caches !== "undefined";
}

function entryUrl(version: BibleVersionId, book: string, chapter: number): string {
  return `${URL_PREFIX}${encodeURIComponent(version)}/${encodeURIComponent(book)}/${chapter}`;
}

function savedAtOf(res: Response): number {
  return Number(res.headers.get(SAVED_AT)) || 0;
}

/** Guarda (o refresca) un capítulo recién leído con red y recorta lo que
 *  sobre de esa versión. Best-effort: nunca lanza. */
export async function saveRecentApiChapter(
  version: BibleVersionId,
  book: string,
  chapter: number,
  data: Chapter,
): Promise<void> {
  if (!supported() || !data.verses?.length) return;
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(
      entryUrl(version, book, chapter),
      new Response(JSON.stringify(data), {
        headers: {
          "content-type": "application/json",
          [SAVED_AT]: String(Date.now()),
          [VERSES]: String(data.verses.length),
        },
      }),
    );
    await prune(cache, version);
  } catch {
    /* cuota llena, modo privado… leer sin copia offline no es un error */
  }
}

/** Copia guardada de un capítulo, si existe y no ha caducado. */
export async function readRecentApiChapter(
  version: BibleVersionId,
  book: string,
  chapter: number,
): Promise<Chapter | null> {
  if (!supported()) return null;
  try {
    const cache = await caches.open(CACHE_NAME);
    const url = entryUrl(version, book, chapter);
    const res = await cache.match(url);
    if (!res) return null;
    if (Date.now() - savedAtOf(res) > MAX_AGE_MS) {
      await cache.delete(url);
      return null;
    }
    return (await res.json()) as Chapter;
  } catch {
    return null;
  }
}

// Deja en la versión solo las entradas vigentes más recientes cuya suma de
// versículos no pase de MAX_VERSES_PER_VERSION.
async function prune(cache: Cache, version: BibleVersionId): Promise<void> {
  const prefix = `${URL_PREFIX}${encodeURIComponent(version)}/`;
  const reqs = (await cache.keys()).filter((r) => new URL(r.url).pathname.startsWith(prefix));
  const entries: { req: Request; savedAt: number; verses: number }[] = [];
  for (const req of reqs) {
    const res = await cache.match(req);
    if (!res) continue;
    entries.push({
      req,
      savedAt: savedAtOf(res),
      verses: Number(res.headers.get(VERSES)) || 0,
    });
  }
  entries.sort((a, b) => b.savedAt - a.savedAt);
  const now = Date.now();
  let total = 0;
  for (const e of entries) {
    const expired = now - e.savedAt > MAX_AGE_MS;
    if (!expired && total + e.verses <= MAX_VERSES_PER_VERSION) {
      total += e.verses;
      continue;
    }
    await cache.delete(e.req);
  }
}
