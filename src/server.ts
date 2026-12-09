import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { createClient } from "@supabase/supabase-js";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m as { default?: ServerEntry }).default ?? (m as unknown as ServerEntry),
    );
  }
  return serverEntryPromise;
}

function brandedErrorResponse(): Response {
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isCatastrophicSsrErrorBody(body: string, responseStatus: number): boolean {
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return false;
  }

  if (!payload || Array.isArray(payload) || typeof payload !== "object") {
    return false;
  }

  const fields = payload as Record<string, unknown>;
  const expectedKeys = new Set(["message", "status", "unhandled"]);
  if (!Object.keys(fields).every((key) => expectedKeys.has(key))) {
    return false;
  }

  return (
    fields.unhandled === true &&
    fields.message === "HTTPError" &&
    (fields.status === undefined || fields.status === responseStatus)
  );
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isCatastrophicSsrErrorBody(body, response.status)) {
    return response;
  }

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return brandedErrorResponse();
}

// app_config is readable with the publishable (anon) key — the client app
// already reads it that way — so fall back to it when the service role key
// isn't configured. VITE_ values are inlined at build time as a last resort.
function getSupabaseCredentials(): { url: string; key: string } | null {
  const url =
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || import.meta.env.VITE_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  return url && key ? { url, key } : null;
}

// app_config cambia casi nunca, pero /api/manifest y /api/icon se piden en
// cada apertura/instalación de la PWA: sin esta caché en memoria cada request
// disparaba su propia lectura contra Supabase.
const APP_CONFIG_TTL_MS = 5 * 60 * 1000;
let appConfigCache: { at: number; cfg: Record<string, string> } | undefined;

async function getAppConfig(): Promise<Record<string, string>> {
  if (appConfigCache && Date.now() - appConfigCache.at < APP_CONFIG_TTL_MS) {
    return appConfigCache.cfg;
  }
  let cfg: Record<string, string> = {};
  try {
    const creds = getSupabaseCredentials();
    if (creds) {
      const db = createClient(creds.url, creds.key, { auth: { persistSession: false } });
      const { data } = await (db as any).from("app_config").select("key,value");
      if (data) cfg = Object.fromEntries(data.map((r: any) => [r.key, r.value]));
    }
  } catch {
    // sin credenciales o error transitorio: se sirven los defaults y se
    // reintenta pasado el TTL
  }
  appConfigCache = { at: Date.now(), cfg };
  return cfg;
}

async function getIconUrl(): Promise<string | null> {
  return (await getAppConfig()).pwa_icon_url || null;
}

async function fetchIcon(src: string, cacheable: boolean): Promise<Response | null> {
  try {
    const upstream = await fetch(src);
    if (upstream.ok) {
      return new Response(upstream.body, {
        headers: {
          "Content-Type": upstream.headers.get("Content-Type") || "image/png",
          // El icono servido de verdad se cachea 1 h; el fallback se cachea muy
          // poco para que la siguiente instalación reintente el icono real en
          // cuanto la red se recupere.
          "Cache-Control": cacheable ? "public, max-age=3600" : "public, max-age=0, s-maxage=60",
        },
      });
    }
  } catch {
    /* fall through */
  }
  return null;
}

async function handleIcon(request: Request): Promise<Response> {
  const iconUrl = await getIconUrl();
  const origin = new URL(request.url).origin;
  const fallbackSrc = `${origin}/icon-512.png`;

  // Icono personalizado configurado: se intenta primero.
  if (iconUrl) {
    const custom = await fetchIcon(iconUrl, true);
    if (custom) return custom;
    // Falla la red o el upstream: NUNCA devolver 404 aquí. El manifiesto lista
    // SOLO /api/icon cuando hay icono personalizado, así que un 404 deja la
    // instalación / el WebAPK sin ningún icono y el lanzador pinta la primera
    // letra de la app ("M") en vez del logo (el bug reportado con mala red).
    // Se cae al icono empaquetado —el logo real de Manantial— con caché corta.
    const fallback = await fetchIcon(fallbackSrc, false);
    if (fallback) return fallback;
    return new Response(null, { status: 404 });
  }

  // Sin icono personalizado: se sirve el empaquetado directamente.
  const bundled = await fetchIcon(fallbackSrc, true);
  if (bundled) return bundled;
  return new Response(null, { status: 404 });
}

async function handleManifest(): Promise<Response> {
  const cfg = await getAppConfig();

  const shortName = (cfg.app_name || "Manantial").split("—")[0].trim();
  const tagline = cfg.app_tagline || "";
  // Android shows `name` on the install dialog and under the icon, so it must be
  // the bare app name — the tagline belongs in `description` only.
  const name = shortName;
  const theme = cfg.pwa_theme_color || "#0c4a6e";
  const bg = cfg.pwa_background_color || "#f0f9ff";
  const iconUrl = cfg.pwa_icon_url || null;

  // When a custom icon is configured, list ONLY /api/icon: mixing in the static
  // icons at the same declared sizes lets Chrome/WebAPK pick the old artwork.
  // /api/icon itself falls back to /icon-512.png upstream if the custom URL
  // fails, so installability is never at risk.
  const icons = iconUrl
    ? [
        { src: "/api/icon", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/api/icon", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/api/icon", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ]
    : [
        { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ];

  return new Response(
    JSON.stringify({
      id: "/",
      name,
      short_name: shortName,
      description: tagline || "Biblia minimalista en español",
      start_url: "/",
      scope: "/",
      display: "standalone",
      display_override: ["standalone", "minimal-ui"],
      // Enlaces compartidos (…/biblia/juan/3?verse=16) → en la app instalada.
      // Android (instalada con Chrome = WebAPK) ya los captura por estar dentro
      // del `scope`; esto además: si la app YA está abierta, la reutiliza y la
      // lleva al enlace en vez de abrir otra ventana (`navigate-existing`), y en
      // escritorio pide abrir los enlaces del dominio en la app
      // (`handle_links`). iOS no permite que una app de la pantalla de inicio
      // abra enlaces: en iPhone siempre abren en Safari (límite de Apple).
      launch_handler: { client_mode: ["navigate-existing", "auto"] },
      handle_links: "preferred",
      background_color: bg,
      theme_color: theme,
      orientation: "any",
      lang: "es",
      prefer_related_applications: false,
      // Sin `screenshots`: con ellos, Chrome en Android muestra el diálogo de
      // instalación "enriquecido" (hoja inferior con una imagen grande). El
      // único screenshot era /icon-512.png —un cuadrado 512×512— metido en un
      // hueco con forma de móvil, que se veía descuadrado y feo. Al quitarlos,
      // Chrome usa el diálogo compacto y minimalista (icono + nombre + botón).
      icons,
    }),
    {
      headers: {
        "Content-Type": "application/manifest+json",
        // El navegador siempre revalida (max-age=0) pero el edge de Vercel
        // puede servirlo 5 min sin llegar a la función ni a Supabase.
        "Cache-Control": "public, max-age=0, s-maxage=300, stale-while-revalidate=86400",
      },
    },
  );
}

// fetchApiChapter/searchVerses/listApiBibles are unauthenticated GETs that
// return the same body for the same query params for every user — scripture
// text doesn't change. On top of the Supabase-level cache
// (apibible-server.ts), tagging them with s-maxage lets Vercel's shared edge
// cache serve repeat requests directly: a chapter/search/list already served
// to ANY user never reaches the function (or Supabase) again within the
// window. Matched by function-name prefix since generateFunctionId
// (vite.config.ts) appends a build hash to the path.
// max-age=0 keeps browsers from caching (they should still recheck via the
// SW/React Query layers); s-maxage is what the shared edge cache honors.
const EDGE_CACHEABLE_SERVER_FNS: { prefix: string; sMaxAge: number }[] = [
  { prefix: "/_serverFn/fetchApiChapter", sMaxAge: 60 * 60 * 24 * 14 },
  { prefix: "/_serverFn/searchVerses", sMaxAge: 60 * 60 * 24 * 14 },
  { prefix: "/_serverFn/listApiBibles", sMaxAge: 60 * 60 * 24 },
];

function withEdgeCacheHeaders(request: Request, response: Response): Response {
  if (request.method !== "GET" || !response.ok) return response;
  const pathname = new URL(request.url).pathname;
  const match = EDGE_CACHEABLE_SERVER_FNS.find((f) => pathname.startsWith(f.prefix));
  if (!match) return response;

  const headers = new Headers(response.headers);
  headers.set(
    "Cache-Control",
    `public, max-age=0, s-maxage=${match.sMaxAge}, stale-while-revalidate=86400`,
  );
  return new Response(response.body, { status: response.status, headers });
}

// App nativa (Capacitor): la página vive en capacitor://localhost y llama a
// este servidor (funciones del servidor `/_serverFn/*` y `/api/*`) desde otro
// origen. Solo esos orígenes reciben CORS (nunca `*`). El cliente de TanStack
// Start envía `x-tsr-serverFn` (y `accept`/`content-type`), y LEE
// `x-tss-serialized` / `x-tss-raw` / `content-type` de la respuesta: sin
// permitirlas y exponerlas, el preflight fallaba y ninguna función respondía.
const NATIVE_ORIGINS = new Set(["capacitor://localhost", "ionic://localhost"]);
const NATIVE_ALLOW_HEADERS = "Content-Type, Authorization, Accept, x-tsr-serverFn";
const NATIVE_EXPOSE_HEADERS = "x-tss-serialized, x-tss-raw, x-tss-framed, Content-Type";

function nativeOrigin(request: Request): string | null {
  const origin = request.headers.get("origin");
  return origin && NATIVE_ORIGINS.has(origin) ? origin : null;
}

function applyNativeCors(request: Request, response: Response): Response {
  const origin = nativeOrigin(request);
  if (!origin) return response;
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  headers.set("Access-Control-Allow-Headers", NATIVE_ALLOW_HEADERS);
  headers.set("Access-Control-Expose-Headers", NATIVE_EXPOSE_HEADERS);
  headers.append("Vary", "Origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      return applyNativeCors(request, await route(request, env, ctx));
    } catch (error) {
      console.error(error);
      return applyNativeCors(request, brandedErrorResponse());
    }
  },
};

async function route(request: Request, env: unknown, ctx: unknown): Promise<Response> {
  if (request.method === "OPTIONS" && nativeOrigin(request)) {
    return new Response(null, {
      status: 204,
      headers: { "Access-Control-Max-Age": "86400" },
    });
  }

  const url = new URL(request.url);
  if (url.pathname === "/api/manifest") return handleManifest();
  if (url.pathname === "/api/icon") return handleIcon(request);
  if (url.pathname === "/yt-embed") {
    // Puente de YouTube para la app de iPhone (ver src/lib/yt-embed-page.ts).
    const { handleYoutubeEmbed } = await import("./lib/yt-embed-page");
    return handleYoutubeEmbed();
  }
  if (url.pathname === "/api/yt-titles") {
    const { handleYoutubeTitles } = await import("./lib/yt-titles");
    return handleYoutubeTitles(request);
  }
  if (url.pathname === "/api/capitulo") {
    // Antes servía capítulos de API.Bible a Lamad con la licencia de
    // Manantial. Los términos de API.Bible piden una licencia por app: se
    // cerró para siempre (Lamad tendrá la suya). No volver a abrirlo.
    return new Response(JSON.stringify({ error: "retirado" }), {
      status: 410,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }
  if (url.pathname === "/api/push/send") {
    // Lazy import: web-push and the daily-verses data only load when the
    // cron actually hits this endpoint, not on every SSR request.
    const { handleSendDailyPush } = await import("./lib/push-sender");
    return handleSendDailyPush(request);
  }

  const handler = await getServerEntry();
  const response = await handler.fetch(request, env, ctx);
  return withEdgeCacheHeaders(request, await normalizeCatastrophicSsrResponse(response));
}
