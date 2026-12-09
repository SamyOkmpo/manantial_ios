// Cookie + IndexedDB-backed mirror of the Supabase session.
//
// Safari (web, not installed as a PWA) aggressively clears localStorage via
// Intelligent Tracking Prevention — after 7 days without a top-level
// interaction, the storage entries that Supabase Auth relies on are wiped
// and the user is silently signed out on the next reload.
//
// We can't change the Supabase client's `storage` option (the generated
// client file is locked), so instead we mirror the active session to:
//   1. A long-lived first-party cookie (SameSite=Lax; Secure) — survives
//      Safari ITP for installed top-level sites.
//   2. IndexedDB — second-tier fallback (Safari treats IndexedDB more
//      generously than localStorage for first-party storage).
//
// On app boot, if Supabase reports no session, we try to restore from these
// mirrors via `supabase.auth.setSession`.

import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { logAuth } from "@/lib/auth-log";

const COOKIE_NAME = "mn_sess";
const IDB_NAME = "manantial-auth";
const IDB_STORE = "session";
const IDB_KEY = "current";
const MAX_AGE_DAYS = 365;

type Mirror = { access_token: string; refresh_token: string };

function isBrowser() {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

function writeCookie(value: string) {
  if (!isBrowser()) return;
  const maxAge = MAX_AGE_DAYS * 24 * 60 * 60;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${COOKIE_NAME}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/; SameSite=Lax${secure}`;
}

function readCookie(): string | null {
  if (!isBrowser()) return null;
  const match = document.cookie.split("; ").find((c) => c.startsWith(`${COOKIE_NAME}=`));
  if (!match) return null;
  try {
    return decodeURIComponent(match.slice(COOKIE_NAME.length + 1));
  } catch {
    return null;
  }
}

function clearCookie() {
  if (!isBrowser()) return;
  document.cookie = `${COOKIE_NAME}=; Max-Age=0; Path=/; SameSite=Lax`;
}

function idb(): Promise<IDBDatabase | null> {
  if (!isBrowser() || !("indexedDB" in window)) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut(value: string) {
  const db = await idb();
  if (!db) return;
  try {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).put(value, IDB_KEY);
  } catch {
    /* ignore */
  }
}

async function idbGet(): Promise<string | null> {
  const db = await idb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve((req.result as string | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbDelete() {
  const db = await idb();
  if (!db) return;
  try {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).delete(IDB_KEY);
  } catch {
    /* ignore */
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// Distingue un fallo de AUTH confirmado (el refresh token ya no sirve: caducó,
// se revocó, no existe) de uno transitorio (red no lista, timeout, 5xx). Solo
// el primero justifica borrar el espejo y aceptar el cierre de sesión; el resto
// se reintenta / se conserva para no expulsar al usuario por un tropiezo de red.
function isConfirmedAuthError(
  error: { message?: string; name?: string; status?: number } | null | undefined,
): boolean {
  // Un fallo de red o del servidor (5xx, sin respuesta) NUNCA es un rechazo
  // del token, diga lo que diga su mensaje: borrar el espejo por eso cerraba
  // la sesión sin motivo.
  if (error?.name === "AuthRetryableFetchError") return false;
  if (typeof error?.status === "number" && (error.status === 0 || error.status >= 500))
    return false;
  const msg = error?.message?.toLowerCase() ?? "";
  if (!msg) return false;
  return (
    msg.includes("invalid") ||
    msg.includes("expired") ||
    msg.includes("revoked") ||
    msg.includes("not found") ||
    msg.includes("already used") ||
    (msg.includes("refresh") && msg.includes("token")) ||
    msg.includes("jwt")
  );
}

// La sesión que guarda el propio supabase-js (`sb-<ref>-auth-token` en
// localStorage). Ante un fallo de red al refrescar NO la borra (solo ante un
// error de auth confirmado), así que sin conexión sigue ahí aunque getSession()
// devuelva null: es el último respaldo de identidad si falta el espejo.
function readSupabaseStorage(): string | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && /^sb-.+-auth-token$/.test(key)) return localStorage.getItem(key);
    }
  } catch {
    /* sin storage */
  }
  return null;
}

function parse(raw: string | null): Mirror | null {
  if (!raw) return null;
  try {
    const obj = JSON.parse(raw);
    if (obj && typeof obj.access_token === "string" && typeof obj.refresh_token === "string") {
      return obj;
    }
  } catch {
    /* ignore */
  }
  return null;
}

// Decodifica el payload (base64url) de un JWT sin verificar la firma: offline
// solo necesitamos la IDENTIDAD (id, email) para que la UI siga reconociendo al
// usuario. La autorización real la hace el servidor al reconectar (el token se
// refresca y valida entonces). Devuelve null si el token es ilegible.
function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const json = decodeURIComponent(
      atob(b64)
        .split("")
        .map((c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0"))
        .join(""),
    );
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Sesión "degradada" para uso OFFLINE: cuando Supabase no puede restaurar la
 * sesión sin red (p. ej. el access_token caducó y refrescarlo necesita
 * internet), reconstruimos la identidad del usuario decodificando el JWT del
 * espejo. Así la app sigue reconociendo al usuario sin conexión —la racha
 * aparece, los subrayados se ven y persisten, y no se expulsa al login— y al
 * reconectar Supabase toma el control con la sesión real. Devuelve null si no
 * hay espejo o el token no trae identidad. NO usar para autorizar nada en el
 * servidor: solo alimenta la UI y la cola offline (que se valida al sincronizar).
 */
export async function offlineSessionFromMirror(): Promise<Session | null> {
  if (!isBrowser()) return null;
  const mirror = parse(readCookie()) ?? parse(await idbGet()) ?? parse(readSupabaseStorage());
  if (!mirror) return null;
  const payload = decodeJwtPayload(mirror.access_token);
  const sub = payload?.sub;
  if (typeof sub !== "string" || !sub) return null;
  const email = typeof payload?.email === "string" ? payload.email : undefined;
  const user = {
    id: sub,
    aud: (payload?.aud as string) ?? "authenticated",
    role: (payload?.role as string) ?? "authenticated",
    email,
    app_metadata: (payload?.app_metadata as Record<string, unknown>) ?? {},
    user_metadata: (payload?.user_metadata as Record<string, unknown>) ?? {},
    is_anonymous: (payload?.is_anonymous as boolean) ?? false,
    created_at: "",
  };
  return {
    access_token: mirror.access_token,
    refresh_token: mirror.refresh_token,
    token_type: "bearer",
    expires_at: typeof payload?.exp === "number" ? payload.exp : undefined,
    expires_in: 0,
    user,
  } as unknown as Session;
}

/** ¿Queda un espejo de sesión (cookie o IndexedDB)? Solo un cierre REAL o un
 *  fallo de auth confirmado lo borran; si sigue ahí, la pérdida es transitoria. */
export async function hasSessionMirror(): Promise<boolean> {
  if (!isBrowser()) return false;
  return !!(parse(readCookie()) ?? parse(await idbGet()));
}

export function mirrorSession(session: { access_token: string; refresh_token: string } | null) {
  if (!isBrowser()) return;
  if (!session) {
    clearCookie();
    void idbDelete();
    return;
  }
  const payload = JSON.stringify({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  });
  writeCookie(payload);
  void idbPut(payload);
}

/**
 * Boot-time recovery: if Supabase has no session (e.g. Safari ITP wiped
 * localStorage), try to restore it from the cookie/IndexedDB mirror.
 * Safe to call before any auth-dependent query runs.
 */
export async function recoverSessionFromMirror(): Promise<boolean> {
  if (!isBrowser()) return false;
  const { data } = await supabase.auth.getSession();
  if (data.session) return true;

  let mirror = parse(readCookie());
  if (!mirror) mirror = parse(await idbGet());
  if (!mirror) return false;

  // Reintenta el restablecimiento: en el arranque en frío de la PWA (sobre todo
  // iOS) la red del SO puede no estar lista todavía y el primer intento falla de
  // forma transitoria. Un par de reintentos cortos evitan el logout falso sin
  // bloquear el arranque de forma perceptible. Solo un error de AUTH confirmado
  // (token inválido/revocado) corta el bucle y limpia el espejo; cualquier otro
  // (red, timeout, 5xx, desconocido) se trata como transitorio y CONSERVA el
  // espejo, para que el próximo arranque —o el reintento en segundo plano de
  // useSession— pueda recuperar.
  //
  // CLAVE: Supabase rota el refresh token en cada uso y su detección de reuso
  // REVOCA toda la familia si un token ya rotado se vuelve a presentar. Por eso
  // NUNCA reenviamos el mismo refresh token: si el primer setSession llegó al
  // servidor y lo rotó pero se perdió la respuesta (se ve igual que un fallo de
  // red), reenviarlo sería presentar un token "ya usado" y provocar un logout
  // real. En cada vuelta: (1) miramos si una restauración concurrente
  // (auto-refresh, otra pestaña, o el intento anterior cuya respuesta llegó
  // tarde) ya dejó sesión; (2) releemos el espejo, que el listener reescribe con
  // el token nuevo tras cada rotación; (3) solo presentamos un refresh token que
  // no hayamos presentado ya.
  let presented: string | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await sleep(250 * attempt);

    const { data: cur } = await supabase.auth.getSession();
    if (cur.session) return true;

    const fresh = parse(readCookie()) ?? parse(await idbGet());
    if (fresh) mirror = fresh;

    // Mismo token que ya presentamos: no reenviar (evita revocar la familia).
    // Esperamos a que aparezca uno nuevo (rotación en segundo plano) o a que
    // getSession confirme la sesión en la próxima vuelta.
    if (mirror.refresh_token === presented) continue;
    presented = mirror.refresh_token;

    const { data: restored, error } = await supabase.auth.setSession({
      access_token: mirror.access_token,
      refresh_token: mirror.refresh_token,
    });
    if (!error && restored.session) return true;
    if (isConfirmedAuthError(error)) {
      logAuth("espejo-rechazado", error?.message);
      clearCookie();
      void idbDelete();
      return false;
    }
  }
  // Reintentos agotados por causa transitoria: se conserva el espejo intacto.
  return false;
}
