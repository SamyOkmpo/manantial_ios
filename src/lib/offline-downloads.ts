/**
 * Descarga de versiones locales para uso sin conexión.
 *
 * Guarda los JSON por libro en una Cache Storage DEDICADA ("bible-download"),
 * separada de la caché de runtime del service worker ("bible-data"). Motivos:
 *   - "bible-data" la gestiona Workbox con ExpirationPlugin (LRU + caducidad),
 *     que podría desalojar libros descargados a propósito. "bible-download" no
 *     tiene caducidad: lo que el usuario baja se queda hasta que lo borre.
 *   - El service worker (src/sw.js) sirve /bibles/*.json mirando PRIMERO esta
 *     caché, así que los libros descargados se leen sin red.
 *
 * En la APP NATIVA (Capacitor) no hay service worker: cada función de aquí
 * cambia a archivos (`src/lib/bible-files.ts`, Directory.Data), y el lector
 * los lee primero con `fetchBibleAsset`. Misma interfaz para la UI.
 *
 * Solo se pueden descargar las versiones LOCALES (con `dataDir` y sin
 * `apiSource`): las de API.Bible se piden por capítulo al servidor y no se
 * pueden empaquetar (licencia + cuota).
 */
import { fetchWithTimeout } from "@/lib/network";
import { isNativeApp, resolveBibleAssetUrl } from "@/lib/native";
import {
  deleteDownloadedFile,
  downloadedBytes,
  hasDownloadedFile,
  writeDownloadedFile,
} from "@/lib/bible-files";
import {
  VERSIONS,
  BOOKS,
  booksForVersion,
  type VersionMeta,
  type BibleVersionId,
} from "@/lib/bible";

/** Nombre de la caché dedicada. DEBE coincidir con src/sw.js. */
export const DOWNLOAD_CACHE = "bible-download";

/** Mapa de párrafos: pequeño pero necesario para renderizar poesía/prosa bien. */
const PARAGRAPHS_URL = "/bibles/paragraphs.json";

/** Overlay de títulos de sección para versiones locales en español. */
const HEADINGS_ES_URL = "/bibles/headings-es.json";

/** Versiones que se pueden descargar (datos locales, no API.Bible, no futuras). */
export function getDownloadableVersions(): VersionMeta[] {
  return VERSIONS.filter((v) => v.dataDir && !v.apiSource && !v.upcoming);
}

/** URLs de los JSON por libro de una versión (dentro de su canon). */
export function versionBookUrls(versionId: BibleVersionId): string[] {
  const v = VERSIONS.find((x) => x.id === versionId);
  if (!v || !v.dataDir) return [];
  return booksForVersion(versionId).map((b) => `/bibles/${v.dataDir}/${b.slug}.json`);
}

/** Todas las URLs de referencias cruzadas (compartidas entre versiones). */
export function crossRefUrls(): string[] {
  return BOOKS.map((b) => `/bibles/xref/${b.slug}.json`);
}

export type DownloadItemId = BibleVersionId | "crossrefs";

/** URLs que componen un item descargable. */
function itemUrls(id: DownloadItemId): string[] {
  if (id === "crossrefs") return crossRefUrls();
  // Una versión = sus libros + el mapa de párrafos compartido (+ el overlay de
  // títulos en español, para que los títulos también se vean sin conexión).
  const v = VERSIONS.find((x) => x.id === id);
  const urls = [...versionBookUrls(id), PARAGRAPHS_URL];
  if (v?.language === "es") urls.push(HEADINGS_ES_URL);
  return urls;
}

export type DownloadStatus = {
  cached: number;
  total: number;
  complete: boolean;
  partial: boolean;
};

/** Cuántas URLs del item están ya en la caché de descargas. */
export async function getItemStatus(id: DownloadItemId): Promise<DownloadStatus> {
  const urls = itemUrls(id);
  const total = urls.length;
  const native = isNativeApp();
  if (!native && typeof caches === "undefined") {
    return { cached: 0, total, complete: false, partial: false };
  }
  const cache = native ? null : await caches.open(DOWNLOAD_CACHE);
  let cached = 0;
  // matchAll de una sola llamada por item sería ideal, pero match por URL es
  // simple y fiable. Se hace en paralelo acotado para no bloquear.
  await runPooled(urls, 24, async (url) => {
    const hit = cache ? await cache.match(url, { ignoreVary: true }) : await hasDownloadedFile(url);
    if (hit) cached += 1;
  });
  return {
    cached,
    total,
    complete: cached >= total,
    // "crossrefs" tiene libros sin archivo (404 esperado); se considera
    // completo aunque falten algunos, así que partial solo aplica a versiones.
    partial: cached > 0 && cached < total,
  };
}

export type DownloadProgress = { done: number; total: number };

/**
 * Descarga (o completa) un item en la caché de descargas. Idempotente: los que
 * ya están no se vuelven a pedir. `signal` permite cancelar. Los 404 (p. ej.
 * libros sin referencias cruzadas) se ignoran.
 */
export async function downloadItem(
  id: DownloadItemId,
  onProgress?: (p: DownloadProgress) => void,
  signal?: AbortSignal,
): Promise<{ ok: number; failed: number }> {
  const urls = itemUrls(id);
  const total = urls.length;
  const cache = isNativeApp() ? null : await caches.open(DOWNLOAD_CACHE);
  let done = 0;
  let ok = 0;
  let failed = 0;

  await runPooled(urls, 6, async (url) => {
    if (signal?.aborted) return;
    try {
      const existing = cache
        ? await cache.match(url, { ignoreVary: true })
        : await hasDownloadedFile(url);
      if (existing) {
        ok += 1;
      } else {
        // Con tiempo límite: con mala señal un libro colgado dejaba la descarga
        // detenida para siempre (p. ej. en 40/66). El que falle se reintenta al
        // volver a tocar Descargar (lo ya guardado no se vuelve a pedir).
        const res = await fetchWithTimeout(
          resolveBibleAssetUrl(url),
          { cache: "no-store", signal },
          30_000,
        );
        if (res.ok) {
          // Guardar una respuesta LIMPIA: sin `Content-Encoding` ni `Vary`. En
          // Safari/iOS, cache.match() sobre una entrada con `Vary` guardada por
          // URL (sin los headers de negociación) devuelve MISS y el libro
          // descargado no se sirve sin conexión. Reempaquetar el cuerpo ya
          // decodificado elimina el problema de raíz (además del ignoreVary del
          // service worker, que cubre entradas descargadas por versiones previas).
          if (!cache) {
            // App nativa: a un archivo (lo lee fetchBibleAsset sin conexión).
            await writeDownloadedFile(url, await res.text());
            ok += 1;
            return;
          }
          const buf = await res.arrayBuffer();
          await cache.put(
            url,
            new Response(buf, {
              status: 200,
              headers: {
                "Content-Type":
                  res.headers.get("Content-Type") || "application/json; charset=utf-8",
              },
            }),
          );
          ok += 1;
        } else if (res.status === 404) {
          // Recurso inexistente (libro sin xref): no es un fallo real.
          ok += 1;
        } else {
          failed += 1;
        }
      }
    } catch {
      if (!signal?.aborted) failed += 1;
    } finally {
      done += 1;
      onProgress?.({ done, total });
    }
  });

  return { ok, failed };
}

/** Borra de la caché de descargas las URLs de un item. */
export async function removeItem(id: DownloadItemId): Promise<void> {
  if (isNativeApp()) {
    // Lo empaquetado (VBL, párrafos, títulos) no se borra: deleteDownloadedFile lo ignora.
    await runPooled(itemUrls(id), 24, async (url) => {
      if (url === PARAGRAPHS_URL || url === HEADINGS_ES_URL) return;
      await deleteDownloadedFile(url);
    });
    return;
  }
  if (typeof caches === "undefined") return;
  const cache = await caches.open(DOWNLOAD_CACHE);
  const urls = itemUrls(id);
  // paragraphs.json es compartido: solo se borra si ninguna otra versión
  // descargada lo necesita.
  await runPooled(urls, 24, async (url) => {
    if (url === PARAGRAPHS_URL) return;
    await cache.delete(url);
  });
  if (id !== "crossrefs") {
    const stillNeeded = await anyVersionDownloaded(id);
    if (!stillNeeded) await cache.delete(PARAGRAPHS_URL);
  }
}

/** ¿Hay alguna OTRA versión (distinta de `except`) con libros descargados? */
async function anyVersionDownloaded(except?: BibleVersionId): Promise<boolean> {
  const cache = await caches.open(DOWNLOAD_CACHE);
  for (const v of getDownloadableVersions()) {
    if (v.id === except) continue;
    const first = versionBookUrls(v.id)[0];
    if (first && (await cache.match(first))) return true;
  }
  return false;
}

/**
 * Pide al navegador que NO desaloje el almacenamiento de la app bajo presión de
 * espacio (descargas, sesión, pestañas, caché offline). Sin esto, iOS/Chrome
 * pueden borrarlo en silencio. Chrome lo concede sin preguntar a las PWA
 * instaladas; Safari decide solo. Best-effort.
 */
export async function requestPersistentStorage(): Promise<void> {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted?.())) {
      await navigator.storage.persist();
    }
  } catch {
    /* no soportado */
  }
}

/** Estimación de almacenamiento del origen (uso/cuota), si el navegador lo da. */
export async function estimateStorage(): Promise<{ usage: number; quota: number } | null> {
  // App nativa: lo que ocupan los archivos descargados (sin cuota: la decide iOS).
  if (isNativeApp()) return { usage: await downloadedBytes(), quota: 0 };
  try {
    if (navigator.storage?.estimate) {
      const { usage = 0, quota = 0 } = await navigator.storage.estimate();
      return { usage, quota };
    }
  } catch {
    /* no soportado */
  }
  return null;
}

export function formatBytes(bytes: number): string {
  if (!bytes) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${(bytes / 1024).toFixed(0)} KB`;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

/** Ejecuta `fn` sobre `items` con como mucho `concurrency` en vuelo a la vez. */
async function runPooled<T>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let i = 0;
  const workers = new Array(Math.min(concurrency, items.length)).fill(0).map(async () => {
    while (i < items.length) {
      const idx = i++;
      await fn(items[idx]);
    }
  });
  await Promise.all(workers);
}
