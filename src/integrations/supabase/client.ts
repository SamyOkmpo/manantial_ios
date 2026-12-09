import { createClient } from "@supabase/supabase-js";
import type { Database } from "./types";
import { resilientFetch } from "@/lib/network";
import { logAuth } from "@/lib/auth-log";

// Ninguna petición a Supabase espera para siempre (ver resilientFetch): con
// cobertura mala la sesión, los datos y las colas se quedaban colgados. Las
// subidas a Storage (foto de perfil, fondos) pueden tardar más y no se cortan.
//
// La RENOVACIÓN DEL TOKEN (/auth/v1/token?grant_type=refresh_token; también
// la usa setSession) tampoco se corta por tiempo: cortarla CERRABA LA SESIÓN. Supabase rota el refresh token en cada uso; si el
// servidor ya lo había rotado y la respuesta tardaba más de 15 s, el corte hacía
// que supabase-js reintentara con el token VIEJO, ya fuera del margen de reuso
// (10 s): Supabase lo trata como token robado y revoca toda la sesión → «Tu
// sesión se cerró» (nov. 2026, frecuente con mala señal y tras cada deploy,
// que recarga la app y la obliga a renovar al volver). Nada se queda colgado
// por esto: el arranque (useSession, 3,5 s) y las funciones (auth-attacher,
// 4 s) ya siguen con la sesión guardada sin esperar a la red.
const urlOf = (input: RequestInfo | URL) =>
  typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
const isRefreshUrl = (url: string) =>
  url.includes("/auth/v1/token") && url.includes("grant_type=refresh_token");

const baseFetch = resilientFetch(15_000, (input, init) => {
  const url = urlOf(input);
  if (isRefreshUrl(url)) return true;
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  return url.includes("/storage/v1/object") && method !== "GET";
});

/** Resuelve cuando la página vuelve a estar visible (al instante si ya lo está). */
function whenVisible(): Promise<void> {
  if (typeof document === "undefined" || document.visibilityState !== "hidden") {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const on = () => {
      if (document.visibilityState === "hidden") return;
      document.removeEventListener("visibilitychange", on);
      resolve();
    };
    document.addEventListener("visibilitychange", on);
  });
}

// La renovación del token SOLO sale con la app en PRIMER PLANO (nov. 2026,
// «me sacó de la sesión» otra vez). En iOS una PWA oculta se congela a los
// pocos segundos: si la renovación salía justo entonces (la recarga tras un
// deploy ocurre A PROPÓSITO con la app oculta, ver pwa-register.ts, y al
// arrancar renueva el token caducado), Supabase rotaba el refresh token pero la
// respuesta no llegaba nunca al teléfono. Al volver, horas después, se
// presentaba el token VIEJO, fuera del margen de reuso (10 s) → Supabase lo
// toma por robado y revoca la sesión entera. Esperando a estar visible, la
// respuesta se recibe y se guarda. Cada renovación queda en el registro de
// diagnóstico (auth-log.ts) con su código de error, si lo hay.
const supabaseFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = urlOf(input);
  if (!isRefreshUrl(url)) return baseFetch(input, init);
  if (typeof document !== "undefined" && document.visibilityState === "hidden") {
    logAuth("refresh-espera", "app oculta");
    await whenVisible();
  }
  try {
    const res = await baseFetch(input, init);
    if (res.ok) logAuth("refresh-ok");
    else {
      let code = String(res.status);
      try {
        const body = (await res.clone().json()) as { error_code?: string; code?: string };
        code = `${res.status} ${body.error_code ?? body.code ?? ""}`.trim();
      } catch {
        /* cuerpo no JSON */
      }
      logAuth("refresh-error", code);
    }
    return res;
  } catch (e) {
    logAuth("refresh-red", e instanceof Error ? e.message : "fallo de red");
    throw e;
  }
}) as typeof fetch;

// Almacenamiento de la sesión que NUNCA se queda sin sitio: si localStorage
// está lleno, supabase-js no podía guardar el token recién renovado (el servidor
// ya lo había rotado), el siguiente refresh presentaba el viejo y Supabase
// revocaba la sesión: la cuenta «se cerraba sola». Ante un fallo de cuota se
// liberan cachés que se regeneran solas (miniaturas de pestañas, caché offline
// de queries) y se reintenta.
const authStorage = {
  getItem: (key: string) => localStorage.getItem(key),
  removeItem: (key: string) => localStorage.removeItem(key),
  setItem: (key: string, value: string) => {
    try {
      localStorage.setItem(key, value);
      return;
    } catch {
      /* cuota llena: liberar y reintentar */
    }
    try {
      localStorage.removeItem("manantial.readingTabs.previews");
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        // Cachés de queries y miniaturas de pestañas (una clave por pestaña).
        if (k?.startsWith("manantial.qcache.") || k?.startsWith("manantial.readingTabs.preview."))
          localStorage.removeItem(k);
      }
    } catch {
      /* ignore */
    }
    localStorage.setItem(key, value);
  },
};

function createSupabaseClient() {
  // Use import.meta.env for client-side (Vite build-time replacement)
  // Fall back to process.env for SSR (server-side rendering)
  const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const SUPABASE_PUBLISHABLE_KEY =
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;

  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
    const missing = [
      ...(!SUPABASE_URL ? ["SUPABASE_URL"] : []),
      ...(!SUPABASE_PUBLISHABLE_KEY ? ["SUPABASE_PUBLISHABLE_KEY"] : []),
    ];
    const message = `Missing Supabase environment variable(s): ${missing.join(", ")}. Configúralas en Vercel (o en .env para desarrollo local).`;
    console.error(`[Supabase] ${message}`);
    throw new Error(message);
  }

  const client = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    global: { fetch: supabaseFetch },
    auth: {
      storage: typeof window !== "undefined" ? authStorage : undefined,
      persistSession: true,
      autoRefreshToken: true,
      flowType: "pkce",
      detectSessionInUrl: true,
    },
  });
  // postgrest-js reintenta en silencio cada LECTURA que falla por red, 3 veces
  // con esperas de 1, 2 y 4 s: sin conexión cada pantalla tardaba ~8 s en
  // mostrar su aviso (o en caer a la copia guardada), y con mala señal cada
  // intento podía agotar el tiempo límite (≈1 min por consulta). supabase-js no
  // expone la opción; se apaga en el cliente REST. Los reintentos que sí se
  // quieren los hace React Query o la cola sin conexión.
  (client as unknown as { rest: { retry?: boolean } }).rest.retry = false;
  return client;
}

let _supabase: ReturnType<typeof createSupabaseClient> | undefined;

// Import the supabase client like this:
// import { supabase } from "@/integrations/supabase/client";
export const supabase = new Proxy({} as ReturnType<typeof createSupabaseClient>, {
  get(_, prop, receiver) {
    if (!_supabase) _supabase = createSupabaseClient();
    return Reflect.get(_supabase, prop, receiver);
  },
});
