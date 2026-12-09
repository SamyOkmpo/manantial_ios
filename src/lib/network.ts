// ¿Un fallo es por la RED (sin conexión, wifi sin internet, corte a mitad)?
//
// `navigator.onLine` solo dice si hay interfaz de red: en iPhone, con un wifi
// sin internet o una red inestable, sigue en `true` y la petición falla igual.
// Antes los guardados solo se encolaban con `onLine === false`; en esos casos
// salía «No se pudo guardar» y el cambio se perdía. fetch rechaza con TypeError
// ("Failed to fetch" en Chromium, "Load failed" en Safari, "NetworkError…" en
// Firefox) cuando no hay respuesta del servidor.

const NETWORK_MESSAGE =
  /failed to fetch|load failed|networkerror|network request failed|fetch failed|network connection was lost|internet connection appears to be offline|network timeout/i;

export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  if (err instanceof TypeError) return true;
  const msg = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  return NETWORK_MESSAGE.test(msg);
}

// ── Peticiones que NO se quedan colgadas ─────────────────────────────────────
// fetch no tiene tiempo límite: con cobertura mala (finca, metro, wifi que no
// responde) una petición puede quedarse esperando minutos sin fallar. Eso dejaba
// el lector cargando para siempre, la pantalla en blanco o las colas de
// guardado bloqueadas (nunca fallaban, así que tampoco se encolaban).
//
// El tiempo cuenta hasta que llegan las CABECERAS de la respuesta: una red
// lenta pero viva descarga el cuerpo sin cortes. Al vencer, el fallo es un
// TypeError —igual que un corte de red—, así `isNetworkError` lo reconoce y
// todo lo que ya sabe trabajar sin conexión (colas, copias guardadas) actúa.

export class NetworkTimeoutError extends TypeError {
  constructor() {
    super("Network timeout: la red no respondió a tiempo");
    this.name = "NetworkTimeoutError";
  }
}

type FetchInput = Parameters<typeof fetch>[0];
type FetchInit = Parameters<typeof fetch>[1];

export function fetchWithTimeout(
  input: FetchInput,
  init: FetchInit,
  timeoutMs: number,
  opts: { offlineFastFail?: boolean } = {},
): Promise<Response> {
  // Sin interfaz de red no hay nada que esperar. NO usar con peticiones que el
  // service worker puede servir de su caché (Biblias, páginas): esas sí
  // funcionan sin conexión.
  if (opts.offlineFastFail && typeof navigator !== "undefined" && navigator.onLine === false) {
    return Promise.reject(new TypeError("Failed to fetch (sin conexión)"));
  }
  const ctrl = new AbortController();
  const outer = init?.signal ?? (input instanceof Request ? input.signal : undefined);
  if (outer) {
    if (outer.aborted) ctrl.abort(outer.reason);
    else outer.addEventListener("abort", () => ctrl.abort(outer.reason), { once: true });
  }
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  return fetch(input, { ...init, signal: ctrl.signal })
    .catch((err: unknown) => {
      throw timedOut ? new NetworkTimeoutError() : err;
    })
    .finally(() => clearTimeout(timer));
}

/** `fetch` con tiempo límite y fallo inmediato sin conexión, para pasarlo a
 *  clientes (Supabase, funciones del servidor) que aceptan un fetch propio. */
export function resilientFetch(
  timeoutMs: number,
  skip?: (input: FetchInput, init: FetchInit) => boolean,
): typeof fetch {
  return ((input: FetchInput, init?: FetchInit) => {
    if (skip?.(input, init)) return fetch(input, init);
    return fetchWithTimeout(input, init, timeoutMs, { offlineFastFail: true });
  }) as typeof fetch;
}
