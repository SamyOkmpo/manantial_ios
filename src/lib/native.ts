import { Capacitor } from "@capacitor/core";

/**
 * Origen del backend en producción para llamadas `/_serverFn/*`, `/api/*` y
 * Biblias no empaquetadas cuando la app corre dentro de Capacitor.
 */
export const REMOTE_ORIGIN =
  (typeof import.meta !== "undefined" && import.meta.env?.VITE_API_ORIGIN) ||
  "https://manantial-mu.vercel.app";

/** True cuando la app corre empaquetada como app nativa (iOS / iPadOS / macOS / Android). */
export function isNativeApp(): boolean {
  try {
    return typeof window !== "undefined" && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** True en iOS / iPadOS nativo (Capacitor). */
export function isNativeIOS(): boolean {
  try {
    return isNativeApp() && Capacitor.getPlatform() === "ios";
  } catch {
    return false;
  }
}

/**
 * Resuelve URLs relativas de API (`/api/...`, `/_serverFn/...`) hacia el
 * servidor remoto cuando corre dentro del contenedor nativo.
 */
export function resolveApiUrl(url: string): string {
  if (!isNativeApp()) return url;
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith("/")) return `${REMOTE_ORIGIN}${url}`;
  return `${REMOTE_ORIGIN}/${url}`;
}

/**
 * Versiones/archivos de Biblia empaquetados dentro del binario iOS para
 * arranque instantáneo sin conexión. El resto se pide al origen remoto.
 */
const BUNDLED_BIBLE_PREFIXES = [
  "/bibles/vbl/",
  "/bibles/paragraphs.json",
  "/bibles/headings-es.json",
];

/**
 * Resuelve URLs de `/bibles/...`: usa el bundle local si está empaquetado,
 * y el servidor remoto en caso contrario.
 */
/** ¿Este archivo de `/bibles/` va dentro del binario de la app? */
export function isBundledBibleAsset(path: string): boolean {
  return BUNDLED_BIBLE_PREFIXES.some((p) => path.startsWith(p));
}

export function resolveBibleAssetUrl(path: string): string {
  if (!isNativeApp()) return path;
  if (/^https?:\/\//i.test(path)) return path;
  if (isBundledBibleAsset(path)) return path;
  return path.startsWith("/") ? `${REMOTE_ORIGIN}${path}` : `${REMOTE_ORIGIN}/${path}`;
}
