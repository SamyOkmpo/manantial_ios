// Google OAuth that keeps the installed PWA in standalone mode.
//
// A full-page redirect to accounts.google.com leaves the manifest scope,
// which kicks the app into browser UI (a Custom Tab on Android; Safari on
// older iOS) — and on iOS the redirect can land in a browser context whose
// storage the app can't read, so the PKCE exchange fails and the app stays
// logged out. Inside an installed PWA we instead open OAuth in the in-app
// browser via window.open(): it shares storage with the app, the callback
// page completes the exchange there, and the standalone window picks the
// session up when it regains focus (see useOAuthReturn).

import { supabase } from "@/integrations/supabase/client";
import { isPwaStandalone } from "@/lib/pwa-utils";
import { claimGuestData } from "@/lib/account-merge.functions";
import { isNativeApp } from "@/lib/native";
import { authRedirectUrl, openInSystemBrowser } from "@/lib/native-auth";

const CHANNEL_NAME = "manantial-oauth";
const STANDALONE_FLAG_KEY = "manantial.oauthStandaloneLaunch";
const STANDALONE_FLAG_MAX_AGE_MS = 10 * 60 * 1000;

// Sesión de invitado guardada justo antes de lanzar Google OAuth, para poder
// reclamar su progreso si el enlace no conservó el mismo id (ver oauth.ts y
// claim_anonymous_user_data). El refresh_token prueba, al canjearse en el
// servidor, que éramos dueños de esa sesión.
const GUEST_CLAIM_KEY = "manantial.guestClaim";
const GUEST_CLAIM_MAX_AGE_MS = 15 * 60 * 1000;

type GuestClaim = { refresh_token: string; uid: string; ts: number };

// True while this window has launched OAuth in a separate browser window and
// is waiting for the session to appear in shared storage. In-memory on
// purpose: an app relaunch re-reads the persisted session on boot anyway.
let oauthReturnPending = false;

export function isOAuthReturnPending(): boolean {
  return oauthReturnPending;
}

export function clearOAuthReturnPending(): void {
  oauthReturnPending = false;
}

type GoogleOAuthOptions = {
  redirectTo: string;
  queryParams: { prompt: string };
  skipBrowserRedirect?: boolean;
};

// Con sesión de invitado (usuario anónimo) intenta VINCULAR Google al usuario
// actual — mismo id, así que conserva favoritos, racha y logros. Requiere
// "Enable manual linking" en Supabase (Authentication → Settings); si está
// desactivado cae al flujo normal, que crea un usuario nuevo.
async function startGoogleOAuth(options: GoogleOAuthOptions) {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user?.is_anonymous) {
    // Guardamos la sesión de invitado ANTES de enlazar: si linkIdentity no
    // conserva el id (manual linking desactivado en Supabase) y caemos a
    // signInWithOAuth, reclamaremos su progreso tras entrar (claimGuestDataIfPending).
    stashGuestClaim(data.session.refresh_token, data.session.user.id);
    const linked = await supabase.auth.linkIdentity({ provider: "google", options });
    if (!linked.error) return linked;
  }
  return supabase.auth.signInWithOAuth({ provider: "google", options });
}

/**
 * Antes de entrar a una cuenta con correo y contraseña desde una sesión de
 * invitado: guarda esa sesión para reclamar su progreso tras el login (el mismo
 * mecanismo que Google). Sin esto, lo guardado como invitado quedaba huérfano.
 */
export async function stashGuestSessionIfAny(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const s = data.session;
  if (s?.user?.is_anonymous) stashGuestClaim(s.refresh_token, s.user.id);
}

function stashGuestClaim(refresh_token: string, uid: string) {
  try {
    localStorage.setItem(GUEST_CLAIM_KEY, JSON.stringify({ refresh_token, uid, ts: Date.now() }));
  } catch {
    /* storage no disponible: sin red de seguridad para el reclamo, pero el login sigue */
  }
}

function clearGuestClaim() {
  try {
    localStorage.removeItem(GUEST_CLAIM_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Tras completar el login con Google, si hay una sesión de invitado guardada y
 * el usuario resultante es OTRO id (linkIdentity no fusionó), reclama el
 * progreso del invitado hacia la cuenta nueva. Idempotente y seguro de llamar
 * más de una vez (el stash se limpia y la cuenta de invitado se borra al
 * fusionar). Devuelve true sólo si realmente fusionó algo.
 */
export async function claimGuestDataIfPending(): Promise<boolean> {
  let stash: GuestClaim | null = null;
  try {
    const raw = localStorage.getItem(GUEST_CLAIM_KEY);
    if (!raw) return false;
    stash = JSON.parse(raw) as GuestClaim;
  } catch {
    clearGuestClaim();
    return false;
  }
  if (!stash?.refresh_token || !stash.ts || Date.now() - stash.ts > GUEST_CLAIM_MAX_AGE_MS) {
    clearGuestClaim();
    return false;
  }

  // Sólo reclamar cuando ya hay una sesión REAL (no anónima): si el OAuth se
  // canceló seguimos siendo invitado y no hay a dónde fusionar todavía.
  const { data } = await supabase.auth.getSession();
  const current = data.session?.user;
  if (!current || current.is_anonymous) return false;
  if (current.id === stash.uid) {
    // Mismo id: linkIdentity sí conservó la cuenta, no hay nada que fusionar.
    clearGuestClaim();
    return false;
  }

  try {
    const res = await claimGuestData({ data: { guestRefreshToken: stash.refresh_token } });
    clearGuestClaim();
    return !!res.merged;
  } catch {
    // Error de red: dejamos el stash para reintentar en el próximo arranque
    // (dentro de la ventana de validez).
    return false;
  }
}

export async function signInWithGoogle(): Promise<{ error: string | null }> {
  const baseOptions = {
    redirectTo: authRedirectUrl("/auth/callback"),
    queryParams: { prompt: "select_account" },
  };

  // App nativa (Capacitor): Google no deja hacer OAuth dentro del WebView. Se
  // abre en el navegador del sistema y Supabase vuelve por el esquema propio
  // (app.manantial.biblia://auth/callback), que NativeAppBridge lleva a
  // /auth/callback. Ver src/lib/native-auth.ts.
  if (isNativeApp()) {
    const { data, error } = await startGoogleOAuth({ ...baseOptions, skipBrowserRedirect: true });
    if (error) return { error: error.message };
    if (!data?.url) return { error: "No se pudo iniciar el flujo de Google." };
    try {
      await openInSystemBrowser(data.url);
    } catch {
      return { error: "No se pudo abrir Google." };
    }
    return { error: null };
  }

  if (!isPwaStandalone()) {
    const { error } = await startGoogleOAuth(baseOptions);
    return { error: error?.message ?? null };
  }

  const { data, error } = await startGoogleOAuth({ ...baseOptions, skipBrowserRedirect: true });
  if (error) return { error: error.message };
  if (!data?.url) return { error: "No se pudo iniciar el flujo de Google." };

  // Timestamped so an abandoned attempt can't misroute a later login that
  // runs in a browser sharing this storage (Chrome ↔ WebAPK on Android).
  try {
    localStorage.setItem(STANDALONE_FLAG_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }

  const popup = window.open(data.url, "_blank");
  if (!popup) {
    // Popup blocked: fall back to the redirect this code path replaced.
    // Standalone may degrade for this launch, but login still completes.
    try {
      localStorage.removeItem(STANDALONE_FLAG_KEY);
    } catch {
      /* ignore */
    }
    window.location.assign(data.url);
    return { error: null };
  }

  oauthReturnPending = true;
  return { error: null };
}

/**
 * Called by /auth/callback to decide whether it is running in the in-app
 * browser window of a standalone launch (in which case it must NOT navigate —
 * the user has to go back to the app). Reading consumes the flag.
 */
export function consumeStandaloneOAuthFlag(): boolean {
  try {
    const raw = localStorage.getItem(STANDALONE_FLAG_KEY);
    if (!raw) return false;
    localStorage.removeItem(STANDALONE_FLAG_KEY);
    const launchedAt = Number(raw);
    return Number.isFinite(launchedAt) && Date.now() - launchedAt < STANDALONE_FLAG_MAX_AGE_MS;
  } catch {
    return false;
  }
}

/** Called by /auth/callback after a successful sign-in. */
export function notifyOAuthComplete(): void {
  try {
    if ("BroadcastChannel" in window) {
      const channel = new BroadcastChannel(CHANNEL_NAME);
      channel.postMessage("signed-in");
      channel.close();
    }
  } catch {
    /* ignore */
  }
}

/** Invokes `onMessage` when another window reports a completed sign-in. */
export function subscribeOAuthComplete(onMessage: () => void): () => void {
  if (!("BroadcastChannel" in window)) return () => {};
  try {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = onMessage;
    return () => channel.close();
  } catch {
    return () => {};
  }
}
