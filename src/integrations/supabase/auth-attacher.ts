import { createMiddleware } from "@tanstack/react-start";
import { supabase } from "./client";

// Must be registered as a global `functionMiddleware` in `src/start.ts`; otherwise
// the browser never attaches the bearer token to serverFn RPCs.
const SESSION_WAIT_MS = 4000;

/** Token que supabase-js guardó en este dispositivo (sin pasar por la red). */
function storedAccessToken(): string | undefined {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && /^sb-.+-auth-token$/.test(key)) {
        const raw = JSON.parse(localStorage.getItem(key) ?? "null");
        return typeof raw?.access_token === "string" ? raw.access_token : undefined;
      }
    }
  } catch {
    /* sin storage */
  }
  return undefined;
}

export const attachSupabaseAuth = createMiddleware({ type: "function" }).client(
  async ({ next }) => {
    // getSession() renueva el token si caducó, y con mala señal eso podía tardar
    // decenas de segundos: TODAS las llamadas al servidor (subrayados, racha,
    // notas…) esperaban detrás. Se espera como mucho unos segundos; si no, se
    // manda el token guardado (si caducó, el servidor responde 401 y la llamada
    // falla como cualquier otra en vez de quedarse colgada).
    const result = await Promise.race([
      supabase.auth.getSession(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), SESSION_WAIT_MS)),
    ]);
    const token = result ? result.data.session?.access_token : storedAccessToken();
    return next({
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },
);
