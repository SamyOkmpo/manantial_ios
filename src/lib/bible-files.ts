/**
 * Archivos de `/bibles/` (libros, párrafos, títulos, referencias cruzadas):
 * de dónde se leen.
 *
 * - Web / PWA: `fetch` normal; el service worker sirve lo descargado (caché
 *   `bible-download`) antes que la red.
 * - App nativa (Capacitor): NO hay service worker. Lo descargado vive en
 *   archivos (`@capacitor/filesystem`, Directory.Data, `bibles/…`, mismo
 *   camino que la URL) y se lee PRIMERO de ahí; si no está, se pide al
 *   servidor. Lo empaquetado en el binario (`isBundledBibleAsset`: VBL,
 *   párrafos, títulos) se lee del propio paquete.
 *
 * Toda lectura de `/bibles/` en el cliente pasa por `fetchBibleAsset`.
 */
import { fetchWithTimeout } from "@/lib/network";
import { isBundledBibleAsset, isNativeApp, resolveBibleAssetUrl } from "@/lib/native";

/** `/bibles/rvg/juan.json` → `bibles/rvg/juan.json` (relativo a Directory.Data). */
function filePath(url: string): string {
  return url.replace(/^\/+/, "").split("?")[0];
}

async function fs() {
  return import("@capacitor/filesystem");
}

/** Texto de un archivo descargado en la app nativa, o null si no está. */
export async function readDownloadedFile(url: string): Promise<string | null> {
  if (!isNativeApp()) return null;
  try {
    const { Filesystem, Directory, Encoding } = await fs();
    const r = await Filesystem.readFile({
      path: filePath(url),
      directory: Directory.Data,
      encoding: Encoding.UTF8,
    });
    return typeof r.data === "string" ? r.data : await r.data.text();
  } catch {
    return null;
  }
}

/** ¿Está descargado (app nativa)? Lo empaquetado cuenta como descargado. */
export async function hasDownloadedFile(url: string): Promise<boolean> {
  if (isBundledBibleAsset(url)) return true;
  try {
    const { Filesystem, Directory } = await fs();
    await Filesystem.stat({ path: filePath(url), directory: Directory.Data });
    return true;
  } catch {
    return false;
  }
}

export async function writeDownloadedFile(url: string, text: string): Promise<void> {
  const { Filesystem, Directory, Encoding } = await fs();
  await Filesystem.writeFile({
    path: filePath(url),
    data: text,
    directory: Directory.Data,
    encoding: Encoding.UTF8,
    recursive: true,
  });
}

export async function deleteDownloadedFile(url: string): Promise<void> {
  if (isBundledBibleAsset(url)) return;
  try {
    const { Filesystem, Directory } = await fs();
    await Filesystem.deleteFile({ path: filePath(url), directory: Directory.Data });
  } catch {
    /* no estaba */
  }
}

/** Bytes que ocupan las descargas de la app nativa (carpeta `bibles/`). */
export async function downloadedBytes(): Promise<number> {
  try {
    const { Filesystem, Directory } = await fs();
    const top = await Filesystem.readdir({ path: "bibles", directory: Directory.Data });
    let total = 0;
    for (const entry of top.files) {
      if (entry.type === "file") {
        total += entry.size;
        continue;
      }
      const inner = await Filesystem.readdir({
        path: `bibles/${entry.name}`,
        directory: Directory.Data,
      });
      for (const f of inner.files) total += f.type === "file" ? f.size : 0;
    }
    return total;
  } catch {
    return 0;
  }
}

/**
 * Lee un archivo de `/bibles/`: en la app nativa, primero lo descargado; si
 * no, la red (o el paquete). Devuelve una Response como `fetch`.
 */
export async function fetchBibleAsset(
  url: string,
  init: RequestInit | undefined,
  timeoutMs: number,
): Promise<Response> {
  if (isNativeApp() && !isBundledBibleAsset(url)) {
    const local = await readDownloadedFile(url);
    if (local != null) {
      return new Response(local, {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }
  }
  return fetchWithTimeout(resolveBibleAssetUrl(url), init, timeoutMs);
}
