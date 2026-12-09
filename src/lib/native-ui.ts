// Comportamiento «de app» dentro de la app nativa (Capacitor). Solo se instala
// en la app (NativeAppBridge, __root); la web no cambia.
//
// - `html[data-native]`: ganchos de CSS (styles.css, bloque «App nativa»).
// - Enlaces externos: en el WebView, un enlace a otro sitio sacaba al usuario
//   a Safari (Capacitor lo abre fuera). Se abren en el navegador DENTRO de la
//   app (SFSafariViewController, @capacitor/browser), con «Listo» para volver.
//   Los enlaces a la propia web (manantial-mu.vercel.app) se abren DENTRO de
//   la app, en su ruta. mailto:/tel:/sms: los abre el sistema.
// - Segundo plano: la renovación del token de Supabase se detiene al irse la
//   app y se reanuda al volver (iOS congela el WebView en segundo plano; una
//   renovación a medias es lo que revocaba sesiones, ver CLAUDE.md).

import { supabase } from "@/integrations/supabase/client";
import { REMOTE_ORIGIN } from "@/lib/native";
import { deepLinkToPath, openInSystemBrowser } from "@/lib/native-auth";

type Navigate = (path: string) => void;

const REMOTE_HOST = new URL(REMOTE_ORIGIN).host;

/** ¿Hay que abrir esta URL fuera del WebView? Devuelve qué hacer. */
function classify(href: string): { kind: "internal"; path: string } | { kind: "browser" } | null {
  let url: URL;
  try {
    url = new URL(href, window.location.href);
  } catch {
    return null;
  }
  if (url.protocol === "http:" || url.protocol === "https:") {
    if (url.host === REMOTE_HOST) {
      const path = deepLinkToPath(url.href);
      return path ? { kind: "internal", path } : null;
    }
    return { kind: "browser" };
  }
  return null; // capacitor://localhost (rutas propias), mailto:, tel:… siguen su curso
}

export function installNativeUi(navigate: Navigate): () => void {
  const root = document.documentElement;
  root.dataset.native = "ios";

  function onClick(e: MouseEvent) {
    if (e.defaultPrevented || e.button !== 0) return;
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a) return;
    const what = classify(a.getAttribute("href") ?? "");
    if (!what) return;
    e.preventDefault();
    if (what.kind === "internal") navigate(what.path);
    else void openInSystemBrowser(a.href);
  }
  document.addEventListener("click", onClick);

  // window.open(url) de enlaces externos → navegador dentro de la app.
  const originalOpen = window.open.bind(window);
  window.open = ((url?: string | URL, target?: string, features?: string) => {
    const href = url ? String(url) : "";
    const what = href ? classify(href) : null;
    if (what?.kind === "browser") {
      void openInSystemBrowser(new URL(href, window.location.href).href);
      return null;
    }
    if (what?.kind === "internal") {
      navigate(what.path);
      return null;
    }
    return originalOpen(url, target, features);
  }) as typeof window.open;

  let removeAppState: (() => void) | undefined;
  let disposed = false;
  void import("@capacitor/app").then(async ({ App }) => {
    const handle = await App.addListener("appStateChange", ({ isActive }) => {
      try {
        if (isActive) void supabase.auth.startAutoRefresh();
        else void supabase.auth.stopAutoRefresh();
      } catch {
        /* sin cliente: nada que hacer */
      }
    });
    if (disposed) void handle.remove();
    else removeAppState = () => void handle.remove();
  });

  return () => {
    disposed = true;
    delete root.dataset.native;
    document.removeEventListener("click", onClick);
    window.open = originalOpen;
    removeAppState?.();
  };
}
