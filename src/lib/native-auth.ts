// Acceso (Google, confirmar correo, recuperar contraseña) dentro de la app
// nativa (Capacitor).
//
// En el WebView, `window.location.origin` es `capacitor://localhost`: ni
// Supabase ni Google pueden volver ahí, y Google bloquea el OAuth dentro de un
// WebView («disallowed_useragent»). En la app nativa:
//   1. El OAuth se abre en el navegador del sistema (`@capacitor/browser`,
//      SFSafariViewController) con `skipBrowserRedirect`.
//   2. Supabase vuelve al esquema propio `app.manantial.biblia://…`
//      (CFBundleURLTypes en ios/App/App/Info.plist).
//   3. `appUrlOpen` (NativeAppBridge en __root) cierra el navegador y lleva el
//      enlace a su ruta de siempre (`/auth/callback`, `/reset-password`), que
//      canjea el `?code=` como en la web: el «code verifier» PKCE está en el
//      almacenamiento de ESTE WebView, así que el canje funciona.
// En la web nada de esto cambia.

import { isNativeApp } from "@/lib/native";

/** Esquema de URL propio de la app iOS (= bundle id). */
export const NATIVE_URL_SCHEME = "app.manantial.biblia";

/** Evento que avisa a una página ya abierta de que llegó un enlace de acceso. */
export const AUTH_LINK_EVENT = "manantial:auth-link";

/**
 * URL de vuelta para Supabase (`redirectTo` / `emailRedirectTo`): en la web el
 * origen actual; en la app nativa el esquema propio
 * (`app.manantial.biblia://auth/callback`). Debe estar en Supabase →
 * Authentication → URL Configuration → Redirect URLs, o Supabase vuelve al
 * Site URL (la web).
 */
export function authRedirectUrl(path: "/auth/callback" | "/reset-password"): string {
  if (isNativeApp()) return `${NATIVE_URL_SCHEME}:/${path}`;
  return `${window.location.origin}${path}`;
}

/**
 * Convierte un enlace que abrió la app (esquema propio o enlace https de la
 * web) en una ruta interna con su búsqueda y hash. En
 * `app.manantial.biblia://auth/callback?code=x` el «host» es `auth`, así que se
 * vuelve a unir: `/auth/callback?code=x`. Devuelve null si no es nuestro.
 */
export function deepLinkToPath(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  let path: string;
  if (parsed.protocol === `${NATIVE_URL_SCHEME}:`) {
    path = `/${parsed.host}${parsed.pathname}`.replace(/\/+$/, "");
  } else if (parsed.protocol === "https:" || parsed.protocol === "http:") {
    path = parsed.pathname;
  } else {
    return null;
  }
  return `${path || "/"}${parsed.search}${parsed.hash}`;
}

/** ¿La ruta es de un enlace de acceso (y conviene cerrar el navegador del OAuth)? */
export function isAuthPath(path: string): boolean {
  return path.startsWith("/auth/callback") || path.startsWith("/reset-password");
}

/** Abre la URL del OAuth en el navegador del sistema (solo app nativa). */
export async function openInSystemBrowser(url: string): Promise<void> {
  const { Browser } = await import("@capacitor/browser");
  await Browser.open({ url, presentationStyle: "fullscreen" });
}

/** Cierra el navegador del OAuth si sigue abierto (no falla si no lo está). */
export async function closeSystemBrowser(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    const { Browser } = await import("@capacitor/browser");
    await Browser.close();
  } catch {
    /* no había navegador abierto */
  }
}
