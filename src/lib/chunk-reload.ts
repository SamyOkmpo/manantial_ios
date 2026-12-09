/**
 * Tras un deploy nuevo, una pestaña abierta todavía pide los trozos de JS de
 * la versión ANTERIOR (p. ej. el editor de notas, cargado con React.lazy) y
 * esos archivos ya no existen: el `import()` falla y la ruta mostraba «Esta
 * página no cargó» (pasó en la vista previa, dic. 2026). En ese caso la
 * página se RECARGA sola una vez y queda en la versión nueva. El tope evita
 * un bucle si el fallo fuera otro (p. ej. sin conexión).
 */
const KEY = "manantial.chunkReloadAt";
const WINDOW_MS = 30_000;

export function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err ?? "");
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Unable to preload CSS/i.test(
    msg,
  );
}

/** Recarga una vez (por ventana de 30 s). Devuelve true si va a recargar. */
export function reloadForNewVersion(): boolean {
  if (typeof window === "undefined") return false;
  if (navigator.onLine === false) return false;
  try {
    const last = Number(sessionStorage.getItem(KEY) || 0);
    if (Date.now() - last < WINDOW_MS) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* sin sessionStorage: recargar igual, una vez */
  }
  window.location.reload();
  return true;
}

/** Vite avisa con `vite:preloadError` cuando falla un trozo en el build. */
export function installChunkReload(): void {
  if (typeof window === "undefined") return;
  window.addEventListener("vite:preloadError", (e) => {
    if (reloadForNewVersion()) e.preventDefault();
  });
}
