/**
 * Service worker SOURCE para injectManifest (lo empaqueta scripts/generate-sw.mjs
 * con esbuild e inyecta el manifiesto de precache en self.__WB_MANIFEST).
 *
 * Antes el SW se generaba con Workbox generateSW, que NO permite controlar las
 * navegaciones ni servir un cascarón offline: cualquier carga en frío sin red
 * mostraba el error nativo del navegador. Ahora, con injectManifest, añadimos:
 *
 *   1. Navegaciones NetworkFirst. Online siempre va a la red (SSR fresco) y
 *      guarda la última copia buena de cada página; si la red FALLA se sirve
 *      esa copia. Si la red no responde en NAV_SLOW_MS (8 s, mala señal) se
 *      arranca con la copia de este build (ver la ruta de navegaciones). NO
 *      bajar ese límite a pocos segundos: con 3 s (PR #271) un cold-start de
 *      Vercel hacía que se sirviera la copia estando online.
 *   2. setCatchHandler: una navegación que falla en red y no está cacheada
 *      (página nunca abierta offline) sirve /offline.html en vez del error
 *      crudo del navegador.
 *
 * Seguridad del cacheo de HTML: la app renderiza los datos de cada usuario en
 * el CLIENTE (la sesión de Supabase vive en el navegador), así que el HTML de
 * SSR es el cascarón neutro/anónimo — cachearlo y reusarlo offline no filtra
 * datos de nadie. Y como las navegaciones son NetworkFirst, online nunca sirve
 * HTML viejo; la copia cacheada solo se usa sin conexión.
 */
import { cacheNames, clientsClaim } from "workbox-core";
import {
  precacheAndRoute,
  cleanupOutdatedCaches,
  matchPrecache,
  getCacheKeyForURL,
} from "workbox-precaching";
import { registerRoute, setCatchHandler } from "workbox-routing";
import { CacheFirst, NetworkFirst, StaleWhileRevalidate } from "workbox-strategies";
import { ExpirationPlugin } from "workbox-expiration";
import { CacheableResponsePlugin } from "workbox-cacheable-response";

/* global importScripts */
// Handlers de Web Push / notificaciones (archivo aparte, ver CLAUDE.md).
importScripts("/sw-push.js");

// El SW nuevo NO se activa solo: espera a que pwa-register.ts le mande
// SKIP_WAITING, y eso solo pasa con la app en segundo plano. Activarlo aquí
// con un `self.skipWaiting()` suelto hacía que, a los pocos segundos de abrir
// la app tras un deploy, el SW tomara el control y la página se RECARGARA en
// primer plano (te sacaba de lo que estabas haciendo y te devolvía al lector,
// cortaba la música…). Si se cierran todas las ventanas, el navegador lo
// activa por su cuenta en el siguiente arranque.
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
  // La app lo pide al arrancar con red (pwa-register.ts): mantenimiento que
  // necesita red y que NO puede ir en `activate` (ver allí).
  if (event.data && event.data.type === "CHECK_PRECACHE") event.waitUntil(maintenance());
});
// Primera instalación: toma el control sin recargar (pwa-register.ts solo
// recarga cuando es una actualización).
clientsClaim();

// App shell (JS/CSS/íconos/fuentes) + offline.html, inyectado por injectManifest.
const PRECACHE_MANIFEST = self.__WB_MANIFEST || [];
precacheAndRoute(PRECACHE_MANIFEST);

/**
 * fetch con tiempo límite para el trabajo de fondo del SW: con mala señal una
 * petición sin respuesta lo dejaba colgado para siempre (y con él, el install o
 * el mantenimiento). Al vencer rechaza como un fallo de red.
 */
function fetchWithTimeout(url, init, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

/** Mantenimiento con red, uno detrás de otro (no compiten por la conexión). */
let maintaining = null;
function maintenance() {
  if (maintaining) return maintaining;
  maintaining = (async () => {
    try {
      await repairPrecache();
      const pages = await caches.open(PAGES_CACHE);
      if (!(await pages.match("/"))) await cacheAppShell();
      await refreshDownloadedBibles();
    } catch {
      /* best-effort */
    } finally {
      maintaining = null;
    }
  })();
  return maintaining;
}

/**
 * Vuelve a descargar lo que falte del precache. Workbox NO lo repara solo (sin
 * `integrity` sirve desde la red pero no guarda): si algo lo vacía —como hacía
 * la versión anterior de pwa-register.ts al actualizar, o el sistema bajo
 * presión de espacio—, la app dejaba de arrancar sin conexión. Barato si está
 * completo (solo `match`); best-effort sin red.
 */
let repairing = null;
function repairPrecache() {
  if (repairing) return repairing;
  repairing = (async () => {
    try {
      const cache = await caches.open(cacheNames.precache);
      const missing = [];
      for (const entry of PRECACHE_MANIFEST) {
        const url = typeof entry === "string" ? entry : entry.url;
        const key = getCacheKeyForURL(url);
        if (key && !(await cache.match(key))) missing.push({ url, key });
      }
      // De 6 en 6; al primer fallo de red se para (se reintenta otro día).
      let offline = false;
      const worker = async () => {
        while (!offline && missing.length) {
          const { url, key } = missing.shift();
          try {
            const res = await fetchWithTimeout(url, { cache: "reload" }, 30000);
            if (res.ok) await cache.put(key, res);
          } catch {
            offline = true;
          }
        }
      };
      await Promise.all([1, 2, 3, 4, 5, 6].map(worker));
    } catch {
      /* best-effort */
    } finally {
      repairing = null;
    }
  })();
  return repairing;
}
cleanupOutdatedCaches();

const YEAR = 60 * 60 * 24 * 365;

// Assets con hash de contenido: CacheFirst para siempre (el hash cambia si el
// contenido cambia, así que nunca sirve algo obsoleto).
registerRoute(
  /\/assets\//,
  new CacheFirst({
    cacheName: "assets",
    plugins: [new ExpirationPlugin({ maxEntries: 200, maxAgeSeconds: YEAR * 30 })],
  }),
);

// Fondos de la tarjeta del versículo (uno por tema): fuera del precache (ver
// generate-sw.mjs); se guarda el que se ve, así también sale sin conexión.
// ignoreVary: Vercel responde con `Vary: Accept-Encoding` y Safari/iOS lo exige
// en cache.match (ver la nota de "bible-download" abajo); sin él la imagen
// guardada no se encontraba sin conexión y la tarjeta salía sin fondo.
registerRoute(
  /\/verse-bg\/.+\.(webp|png|jpe?g)$/,
  new CacheFirst({
    cacheName: "verse-bg",
    matchOptions: { ignoreVary: true },
    plugins: [new ExpirationPlugin({ maxEntries: 30, maxAgeSeconds: YEAR })],
  }),
);

// Imágenes públicas de Supabase Storage: foto de perfil (Avatars) y fondos
// propios del versículo que sube el admin (app-assets). Sin esto, sin conexión
// la foto salía rota y la tarjeta sin fondo. StaleWhileRevalidate: con red
// también se ven al instante desde la caché y se refrescan por detrás (las
// URLs llevan ?t= / ?v= que cambian en cada subida). Status 0 = respuesta
// opaca de un <img> sin CORS.
registerRoute(
  /\/storage\/v1\/object\/public\/(Avatars|app-assets)\//,
  new StaleWhileRevalidate({
    cacheName: "storage-images",
    matchOptions: { ignoreVary: true },
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 40, maxAgeSeconds: YEAR, purgeOnQuotaError: true }),
    ],
  }),
);

// Biblias locales (JSON por libro). Dos cachés:
//   - "bible-download": la puebla "Descargar para uso sin conexión"
//     (src/lib/offline-downloads.ts). Persistente, sin caducidad: lo que el
//     usuario descarga NO se desaloja. Se consulta PRIMERO.
//   - "bible-data-vN": runtime CacheFirst para lo que se lee sin haber descargado
//     (bajo demanda), con caducidad/LRU gestionada por Workbox.
// Revisión de los TEXTOS de /bibles/: los JSON no llevan hash en la URL y se
// sirven CacheFirst, así que una corrección de texto (scripts/fix-local-text.mjs)
// no llegaría a quien ya leyó ese libro. Al subirla: la caché de runtime cambia
// de nombre (la vieja se borra en `activate`) y lo descargado se re-descarga una
// vez por detrás (ver refreshDownloadedBibles).
const BIBLE_DATA_REV = 2;
const BIBLE_RUNTIME_CACHE = `bible-data-v${BIBLE_DATA_REV}`;
const bibleRuntime = new CacheFirst({
  cacheName: BIBLE_RUNTIME_CACHE,
  plugins: [new ExpirationPlugin({ maxEntries: 2000, maxAgeSeconds: YEAR })],
});
registerRoute(/\/bibles\/.+\.json$/, async (params) => {
  const download = await caches.open("bible-download");
  // ignoreVary: Vercel sirve los JSON con `Vary: Accept-Encoding`. Safari/iOS
  // exige que ese header coincida en cache.match; como las entradas de descarga
  // se guardan por URL (sin los headers de negociación de la petición), sin
  // ignoreVary Safari devuelve MISS y el libro descargado NO se sirve offline
  // (Chromium es indulgente, por eso no se veía en las pruebas). ignoreSearch
  // por si acaso llega algún query accidental.
  const hit = await download.match(params.request, { ignoreVary: true, ignoreSearch: true });
  if (hit) return hit;
  return bibleRuntime.handle(params);
});

// Capítulos de API.Bible (NBLA/NVI/NTV…): el SW NO los intercepta. Con red
// siempre van al servidor; sin red, el propio cliente sirve los últimos
// capítulos leídos (tope de versículos y días por los términos de API.Bible,
// ver src/lib/api-chapter-recent.ts). No se pueden descargar en bloque. Antes
// había un CacheFirst "apibible-chapters-v2" aquí, sin topes — se elimina
// abajo en `activate` para no dejar capítulos huérfanos servibles.
const LEGACY_APIBIBLE_CACHE = "apibible-chapters-v2";

// Google Fonts (familias opcionales del lector, ver LAZY_FONTS en __root.tsx).
registerRoute(
  /^https:\/\/fonts\.(googleapis|gstatic)\.com/,
  new CacheFirst({
    cacheName: "google-fonts",
    matchOptions: { ignoreVary: true },
    // La hoja de fonts.googleapis.com se pide con un <link> sin CORS → llega
    // OPACA (status 0) y CacheFirst por defecto solo guarda 200: nunca se
    // cacheaba y sin conexión las fuentes opcionales no cargaban.
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 30, maxAgeSeconds: YEAR }),
    ],
  }),
);

/**
 * Una navegación que la resuelve el SW con fetch(redirect:"follow") devuelve una
 * respuesta "redirigida"; el navegador RECHAZA usar una respuesta redirigida
 * para un documento (redirect mode "manual"). El lector hace un 307 para
 * canonizar los search params (?openNotes=false), así que sin esto la primera
 * carga del capítulo se rompería. Se clona la respuesta como una normal (mismo
 * body/headers/estado) para que sea válida como documento.
 */
async function cleanRedirect(response) {
  if (!response || !response.redirected) return response;
  const body = await response.clone().arrayBuffer();
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

// Páginas HTML guardadas, POR BUILD: cada HTML apunta a los JS/CSS con hash de
// su build, y al activarse un SW nuevo el precache borra los del anterior. Con
// una sola caché "pages", una página guardada antes de un deploy se servía sin
// conexión y salía en blanco (sus scripts ya no existían). Ahora cada build
// tiene la suya: el `install` guarda "/" del build nuevo (en ese momento hay
// red seguro, se está descargando el precache) y el `activate` borra las de
// builds anteriores; cualquier otra ruta sin copia arranca desde ese "/".
const BUILD_ID = self.__BUILD_ID || "dev";
const PAGES_CACHE = `pages-${BUILD_ID}`;

const navigationStrategy = new NetworkFirst({
  cacheName: PAGES_CACHE,
  // Sin networkTimeoutSeconds a propósito (ver cabecera del archivo).
  plugins: [
    new CacheableResponsePlugin({ statuses: [200] }),
    new ExpirationPlugin({ maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 30 }),
  ],
});

// Navegaciones (documentos HTML): NetworkFirst con normalización de redirects.
//
// Red que NO responde (cobertura intermitente, wifi sin internet): sin límite,
// la página se quedaba en blanco hasta que Safari se rendía (a veces más de un
// minuto) o mostraba «se interrumpió la conexión de red». Pasados
// NAV_SLOW_MS se arranca con la copia guardada de ESTE build (la de la página o
// el app shell "/"), y la petición sigue por detrás y actualiza la copia.
// Es seguro (no como el timeout de 3 s del PR #271): la copia es del build
// vigente (cachés `pages-<BUILD_ID>`) y el HTML no lleva datos del usuario; un
// cold-start normal de Vercel (1-4 s) no llega a este límite. Si no hay copia,
// se sigue esperando a la red.
const NAV_SLOW_MS = 8000;
const SLOW = Symbol("slow");
registerRoute(
  ({ request }) => request.mode === "navigate",
  async (params) => {
    const network = navigationStrategy.handle(params).then(cleanRedirect);
    if (params.event && params.event.waitUntil) params.event.waitUntil(network.catch(() => {}));
    let timer;
    const slow = new Promise((resolve) => {
      timer = setTimeout(() => resolve(SLOW), NAV_SLOW_MS);
    });
    try {
      const first = await Promise.race([network, slow]);
      if (first !== SLOW) return first;
      const pages = await caches.open(PAGES_CACHE);
      const saved = (await pages.match(params.request)) || (await getAppShell());
      return saved || (await network);
    } finally {
      clearTimeout(timer);
    }
  },
);

/**
 * Devuelve cualquier página de app ya cacheada, para usarla como "app shell":
 * al arrancar, el router de TanStack re-resuelve la ruta desde window.location,
 * así que servir p. ej. la home cacheada para /biblia/levitico/1 hace que la
 * SPA arranque y renderice el LECTOR, que a su vez lee el JSON descargado. Se
 * prefiere "/" (start_url de la PWA, casi siempre cacheada).
 */
async function getAppShell() {
  // Un fallo aquí no puede tumbar la navegación: sin copia, se sigue con la red
  // o con offline.html.
  try {
    const pages = await caches.open(PAGES_CACHE);
    const preferred = (await pages.match("/")) || (await pages.match("/?openNotes=false"));
    // OJO: nunca `new Request(url, { mode: "navigate" })`: el constructor lo
    // prohíbe y lanza TypeError (Safari mostraba «Request constructor does not
    // accept navigate fetch mode» en vez de la app). `match` ignora el modo.
    if (preferred) return preferred;
    const anyPage = await pages.keys();
    if (anyPage.length) return pages.match(anyPage[0]);
    return null;
  } catch {
    return null;
  }
}

// Red de seguridad para navegaciones que fallan en red y no están cacheadas:
//   1) arrancar la SPA desde un app-shell cacheado (para leer lo descargado sin
//      conexión aunque la página del capítulo no se hubiera visitado);
//   2) si no hay ninguna página cacheada todavía, el cascarón offline.html;
//   3) en último caso, el error normal.
// Solo aplica a navegaciones; el resto de peticiones propaga su error.
setCatchHandler(async ({ request }) => {
  if (request.mode === "navigate") {
    const shell = await getAppShell();
    if (shell) return shell;
    const offline = await matchPrecache("/offline.html");
    if (offline) return offline;
  }
  return Response.error();
});

/**
 * Lo descargado para leer sin conexión ("bible-download") no caduca: tras subir
 * BIBLE_DATA_REV se vuelve a pedir cada libro UNA vez para que tenga el texto
 * corregido. Si un libro falla (sin red) se conserva el viejo y se reintenta en
 * la siguiente activación (la revisión solo se apunta si todo salió bien).
 */
async function refreshDownloadedBibles() {
  try {
    const download = await caches.open("bible-download");
    const REV_KEY = "/__bible-data-rev";
    const stored = await download.match(REV_KEY);
    if (stored && Number(await stored.text()) >= BIBLE_DATA_REV) return;
    const keys = (await download.keys()).filter((r) => /\/bibles\/.+\.json$/.test(r.url));
    let ok = true;
    for (const req of keys) {
      try {
        const res = await fetchWithTimeout(req.url, { cache: "reload" }, 30000);
        if (res.ok) await download.put(req, res);
        // Libro que ya no existe: se quita (si no, se re-descargaba TODO en
        // cada arranque intentando renovarlo).
        else if (res.status === 404) await download.delete(req);
        else ok = false;
      } catch {
        ok = false;
        break; // sin red: se reintenta en el próximo arranque con red
      }
    }
    if (ok) await download.put(REV_KEY, new Response(String(BIBLE_DATA_REV)));
  } catch {
    /* best-effort */
  }
}

/** Guarda "/" (app shell de ESTE build) en la caché de páginas. */
async function cacheAppShell() {
  try {
    const res = await fetchWithTimeout("/", { redirect: "follow", cache: "no-store" }, 20000);
    if (res && res.ok) {
      const pages = await caches.open(PAGES_CACHE);
      await pages.put("/", await cleanRedirect(res));
    }
  } catch {
    /* sin red: "/" se cacheará en la primera navegación online */
  }
}

// En la instalación hay red (se está bajando el precache): se guarda ya el app
// shell del build nuevo, para que exista aunque al ACTIVARSE no haya red. Con
// tiempo límite: la instalación ocurre por detrás y no bloquea la página.
self.addEventListener("install", (event) => {
  event.waitUntil(cacheAppShell());
});

// Al activarse: solo limpieza de cachés (local, instantánea). El app shell "/"
// de este build lo guarda el install y, si faltara, maintenance().
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Borra la caché de capítulos de API.Bible de versiones anteriores del SW
      // (sin topes, ver arriba): esas entradas ya no deben servirse.
      await caches.delete(LEGACY_APIBIBLE_CACHE).catch(() => {});
      // Cachés de runtime de Biblias de revisiones anteriores (texto viejo).
      for (const name of await caches.keys()) {
        if (/^bible-data(-v\d+)?$/.test(name) && name !== BIBLE_RUNTIME_CACHE) {
          await caches.delete(name).catch(() => {});
        }
      }
      // Páginas de builds anteriores (y la antigua "pages", sin build): sus
      // scripts ya no están en el precache, servirlas daría una pantalla vacía.
      for (const name of await caches.keys()) {
        if ((name === "pages" || name.startsWith("pages-")) && name !== PAGES_CACHE) {
          await caches.delete(name).catch(() => {});
        }
      }
      // NADA con red aquí: mientras `activate` no termina, TODAS las peticiones
      // de la página esperan. Antes se re-descargaban aquí los libros
      // guardados (uno por uno) y el app shell: tras cada actualización, con
      // mala señal, la app se quedaba en blanco mucho rato. Ahora lo hace
      // `maintenance()` cuando la app lo pide ya abierta (CHECK_PRECACHE).
    })(),
  );
});
