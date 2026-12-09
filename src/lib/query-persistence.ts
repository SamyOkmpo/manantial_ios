/**
 * Persistencia ligera de la caché de React Query para LECTURA sin conexión de
 * los datos de usuario (subrayados, notas, favoritos, posición, racha…).
 *
 * Por qué a mano y no @tanstack/react-query-persist-client: solo queremos
 * espejar unas pocas queries pequeñas (no la Biblia entera, que ya la sirve el
 * service worker), scoped por usuario, sin tocar el flujo SSR/hydration de
 * TanStack Start. Es puramente aditivo y solo corre en cliente.
 *
 * Seguridad/privacidad: los datos se guardan por id de usuario
 * ("manantial.qcache.<uid>") y se restauran solo para ESE usuario. Al cambiar
 * de usuario o cerrar sesión se limpia (clearOtherUsers/clearPersistedQueries),
 * así un invitado o un segundo usuario no ve datos ajenos.
 *
 * NO cubre escritura offline: las mutaciones del lector (subrayar, favorito,
 * nota) siguen necesitando red. La cola de racha (services/activityQueue.ts) ya
 * cubre el caso de escritura más importante.
 */
import type { QueryClient } from "@tanstack/react-query";

const KEY_PREFIX = "manantial.qcache.";

// Prefijos de queryKey (primer elemento) que SÍ persistimos: datos de usuario
// pequeños y útiles offline. Deliberadamente NO incluye "chapter" (la Biblia la
// sirve el SW) ni nada voluminoso.
const PERSISTED_PREFIXES = new Set([
  "highlights",
  "notes",
  "chapterFavs",
  "favorites",
  "reading-position",
  "custom-colors",
  "reading-stats",
  "streak",
  "achievements",
  // Perfil (rol, "miembro desde", avatar): sembrarlo al arrancar hace que el
  // botón "Panel de administración" aparezca en el primer render para el admin,
  // sin el hueco de red que antes obligaba a hacer scroll para que apareciera.
  "profile-meta",
  // Config de versiones (habilitadas/orden/por defecto del admin): sin esto,
  // offline se caía a "todas habilitadas" y mostraba versiones deshabilitadas.
  "bible-versions-config",
]);

type StoredEntry = { key: unknown[]; data: unknown; updatedAt?: number };

function lsKey(uid: string) {
  return KEY_PREFIX + uid;
}

function isPersistedKey(key: readonly unknown[]): boolean {
  return typeof key[0] === "string" && PERSISTED_PREFIXES.has(key[0]);
}

/** Restaura en la caché las queries persistidas del usuario (si no hay ya datos). */
export function restorePersistedQueries(qc: QueryClient, uid: string): void {
  try {
    const raw = localStorage.getItem(lsKey(uid));
    if (!raw) return;
    const entries = JSON.parse(raw) as StoredEntry[];
    if (!Array.isArray(entries)) return;
    for (const e of entries) {
      if (!Array.isArray(e.key) || !isPersistedKey(e.key)) continue;
      // Solo sembramos si la caché no tiene ya datos (no pisar lo fresco online).
      if (qc.getQueryData(e.key) === undefined) {
        // Restauramos el `dataUpdatedAt` original: sin él, setQueryData marca el
        // dato con la hora ACTUAL y React Query lo cree fresco durante todo el
        // staleTime (5 min en racha/estadísticas). Eso hacía que al abrir en
        // otro dispositivo (tablet) se viera la racha vieja sembrada del último
        // uso y NO se refetcheara la del servidor hasta pasados los 5 min.
        // Conservando la edad real, un dato ya viejo se considera "stale" y se
        // vuelve a pedir al montar/enfocar → la actividad del móvil aparece ya.
        qc.setQueryData(e.key, e.data, {
          updatedAt: typeof e.updatedAt === "number" ? e.updatedAt : 0,
        });
      }
    }
  } catch {
    /* storage no disponible o JSON corrupto: se ignora */
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
// Último JSON escrito: si no cambió nada, no se vuelve a escribir.
let lastWritten: string | null = null;

/** Tope de lo que se guarda, en CARACTERES. localStorage da ~5 MB por origen y
 *  Safari cuenta 2 bytes por carácter: con 2 M (≈4 MB) más las miniaturas de
 *  pestañas no quedaba sitio para la sesión de Supabase (ver PREVIEWS_BUDGET en
 *  reading-tabs.ts). 1 M ≈ 2 MB sigue siendo de sobra para datos de usuario. */
const MAX_BYTES = 1_000_000;
/** Máximo de queries guardadas (las más recientes). */
const MAX_ENTRIES = 300;

// Se sigue usando localStorage (y no IndexedDB) a propósito: su lectura es
// SÍNCRONA, así restorePersistedQueries siembra la caché ANTES del primer
// render (racha, perfil/rol, subrayados salen en el primer frame, también sin
// conexión). IndexedDB es asíncrono y volverían los parpadeos. Lo que costaba
// era la ESCRITURA, que ahora es barata (ver startPersisting).

/** Vuelca a localStorage las queries persistibles con datos exitosos. */
function persistNow(qc: QueryClient, uid: string): void {
  try {
    // Se parte de lo ya guardado: una query que React Query descartó de
    // memoria (gcTime, 30 min sin usarse) NO debe desaparecer de la copia
    // offline. Antes, la siguiente escritura la borraba (p. ej. los subrayados
    // tras un rato sin abrir el lector). Lo que sí está en caché lo reemplaza.
    const byKey = new Map<string, StoredEntry>();
    try {
      const prev = JSON.parse(localStorage.getItem(lsKey(uid)) ?? "[]") as StoredEntry[];
      if (Array.isArray(prev)) {
        for (const e of prev) {
          if (Array.isArray(e?.key) && isPersistedKey(e.key)) byKey.set(JSON.stringify(e.key), e);
        }
      }
    } catch {
      /* JSON corrupto: se reescribe desde la caché */
    }
    for (const q of qc.getQueryCache().getAll()) {
      if (q.state.status !== "success" || q.state.data === undefined) continue;
      if (!isPersistedKey(q.queryKey)) continue;
      byKey.set(JSON.stringify(q.queryKey), {
        key: q.queryKey as unknown[],
        data: q.state.data,
        updatedAt: q.state.dataUpdatedAt,
      });
    }
    // Hay datos por capítulo (subrayados, favoritos…): al conservar lo ya
    // guardado se irían acumulando. Se quedan las MAX_ENTRIES más recientes.
    const entries = [...byKey.values()]
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
      .slice(0, MAX_ENTRIES);
    // Cota de seguridad: si crece demasiado, se descartan las entradas más
    // grandes hasta que quepa. Antes simplemente NO se escribía nada, y la
    // copia offline se quedaba congelada en la última versión que cupo.
    let parts = entries.map((e) => JSON.stringify(e));
    let size = parts.reduce((n, p) => n + p.length + 1, 2);
    if (size > MAX_BYTES) {
      const order = parts.map((p, i) => [p.length, i] as const).sort((a, b) => b[0] - a[0]);
      const drop = new Set<number>();
      for (const [len, i] of order) {
        if (size <= MAX_BYTES) break;
        drop.add(i);
        size -= len + 1;
      }
      parts = parts.filter((_, i) => !drop.has(i));
    }
    const serialized = `[${parts.join(",")}]`;
    if (serialized === lastWritten) return;
    localStorage.setItem(lsKey(uid), serialized);
    lastWritten = serialized;
  } catch {
    /* storage lleno o no disponible: se ignora */
  }
}

/**
 * Suscribe la persistencia a los cambios de la caché (con debounce). Devuelve
 * una función para cancelar la suscripción.
 */
export function startPersisting(qc: QueryClient, uid: string): () => void {
  lastWritten = null;
  let idle: number | null = null;
  // requestIdleCallback no existe en Safari/iOS: ahí basta un setTimeout 0.
  const hasIdle = typeof requestIdleCallback === "function";
  const ric = (cb: () => void): number =>
    hasIdle ? requestIdleCallback(cb, { timeout: 2000 }) : (setTimeout(cb, 0) as unknown as number);
  const cancelIdle = (id: number) => (hasIdle ? cancelIdleCallback(id) : clearTimeout(id));
  const unsubscribe = qc.getQueryCache().subscribe((event) => {
    // Solo interesan cambios de DATOS de las queries que se guardan. Antes
    // cualquier evento de la caché (cargar un capítulo, un observer que se
    // monta…) disparaba la serialización y la escritura síncrona de todo.
    if (event.type !== "updated") return;
    if (!isPersistedKey(event.query.queryKey)) return;
    if (
      event.type === "updated" &&
      event.action.type !== "success" &&
      event.action.type !== "setState"
    )
      return;
    if (saveTimer) clearTimeout(saveTimer);
    // Debounce + momento ocioso: la escritura (JSON + localStorage, síncrona)
    // no compite con un toque o una animación.
    saveTimer = setTimeout(() => {
      if (idle !== null) cancelIdle(idle);
      idle = ric(() => {
        idle = null;
        persistNow(qc, uid);
      });
    }, 1000);
  });
  return () => {
    if (saveTimer) clearTimeout(saveTimer);
    if (idle !== null) cancelIdle(idle);
    unsubscribe();
  };
}

/** Borra la caché persistida de un usuario (p. ej. al cerrar sesión). */
export function clearPersistedQueries(uid: string): void {
  lastWritten = null;
  try {
    localStorage.removeItem(lsKey(uid));
  } catch {
    /* ignore */
  }
}

/** Borra las cachés persistidas de CUALQUIER otro usuario (privacidad). */
export function clearOtherUsers(currentUid: string): void {
  try {
    const keep = lsKey(currentUid);
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(KEY_PREFIX) && k !== keep) localStorage.removeItem(k);
    }
  } catch {
    /* ignore */
  }
}
