// FUMS (Fair Use Management System) de API.Bible, versión 3.
//
// Los términos de API.Bible exigen que toda app WEB que muestre su contenido
// lo reporte a FUMS (así las editoriales —Lockman, Biblica, Tyndale…— saben
// cuánto se lee su texto). Cada respuesta de capítulo/búsqueda pedida con
// `fums-version=3` trae un `meta.fumsToken`; el servidor lo guarda junto al
// texto (también en la caché compartida de Supabase) y aquí se reporta cada
// vez que el texto se MUESTRA:
//   GET https://fums.api.bible/f3?t=<token>&dId=<dispositivo>&sId=<sesión>
// - dId/sId son ids aleatorios anónimos (nada del usuario ni de su cuenta).
// - Un mismo token se reporta una sola vez por sesión (FUMS cuenta vistas, no
//   re-renders).
// - Sin conexión (p. ej. un capítulo reciente guardado en el dispositivo) el
//   reporte queda en cola y se envía al volver la red.
// Todo es best-effort: un fallo de FUMS nunca debe afectar a la lectura.

const ENDPOINT = "https://fums.api.bible/f3";
const DEVICE_KEY = "manantial.fums.dId";
const SESSION_KEY = "manantial.fums.sId";
const QUEUE_KEY = "manantial.fums.queue";
const MAX_QUEUE = 200;

const reportedThisSession = new Set<string>();

function randomId(): string {
  try {
    return crypto.randomUUID().replace(/-/g, "");
  } catch {
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}

function storedId(storage: Storage | undefined, key: string): string {
  try {
    const existing = storage?.getItem(key);
    if (existing) return existing;
    const id = randomId();
    storage?.setItem(key, id);
    return id;
  } catch {
    return randomId();
  }
}

let ids: { dId: string; sId: string } | null = null;
function getIds() {
  ids ??= {
    dId: storedId(globalThis.localStorage, DEVICE_KEY),
    sId: storedId(globalThis.sessionStorage, SESSION_KEY),
  };
  return ids;
}

type Pending = { t: string; dId: string; sId: string };

function readQueue(): Pending[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    return raw ? (JSON.parse(raw) as Pending[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(q: Pending[]) {
  try {
    if (q.length === 0) localStorage.removeItem(QUEUE_KEY);
    else localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-MAX_QUEUE)));
  } catch {
    /* almacenamiento lleno o bloqueado: se pierde el reporte, no la lectura */
  }
}

async function send(p: Pending): Promise<boolean> {
  const url = `${ENDPOINT}?t=${encodeURIComponent(p.t)}&dId=${p.dId}&sId=${p.sId}`;
  try {
    // no-cors: no necesitamos leer la respuesta, solo que la petición salga.
    await fetch(url, { mode: "no-cors", keepalive: true, credentials: "omit" });
    return true;
  } catch {
    return false;
  }
}

let flushing = false;
async function flushQueue() {
  if (flushing || typeof navigator === "undefined" || !navigator.onLine) return;
  flushing = true;
  try {
    const queue = readQueue();
    const sent = new Set<Pending>();
    for (const p of queue) {
      if (await send(p)) sent.add(p);
    }
    // Releer y quitar solo lo enviado: lo encolado durante el envío se perdía.
    const same = (a: Pending, b: Pending) => a.t === b.t && a.dId === b.dId && a.sId === b.sId;
    if (sent.size > 0) writeQueue(readQueue().filter((q) => ![...sent].some((s) => same(q, s))));
  } finally {
    flushing = false;
  }
}

let listening = false;
function ensureOnlineListener() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("online", () => void flushQueue());
  void flushQueue();
}

/** Reporta a FUMS que se mostró contenido de API.Bible. Sin token (versiones
 *  locales, entradas de caché anteriores a FUMS) no hace nada. */
export function reportFums(token: string | undefined | null): void {
  if (!token || typeof window === "undefined") return;
  if (reportedThisSession.has(token)) return;
  reportedThisSession.add(token);
  ensureOnlineListener();

  const pending: Pending = { t: token, ...getIds() };
  if (!navigator.onLine) {
    writeQueue([...readQueue(), pending]);
    return;
  }
  void send(pending).then((ok) => {
    if (!ok) writeQueue([...readQueue(), pending]);
  });
}
