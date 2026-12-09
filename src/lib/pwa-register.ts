// Registers the PWA service worker only outside iframes and outside editor/
// preview hosts. This prevents the SW from caching stale builds inside editors
// while still enabling full offline support on production domains.
//
// Canonical Vercel URLs that should have full PWA support:
const ALLOWED_VERCEL_HOSTS = new Set(["manantial-mu.vercel.app"]);

import { isNativeApp } from "@/lib/native";

export function registerPwa() {
  if (typeof window === "undefined") return;
  if (isNativeApp()) return;
  if (!("serviceWorker" in navigator)) return;

  const isInIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  // Opt-in de pruebas: en un host de preview el SW está apagado por defecto.
  // Abre la URL del preview con `?sw=1` UNA vez para activarlo en ese host (se
  // recuerda) y poder probar el modo offline; `?sw=0` lo apaga y desregistra.
  // No afecta a producción (allí isPreviewHost es false y el SW va siempre).
  try {
    const swParam = new URLSearchParams(window.location.search).get("sw");
    if (swParam === "1") localStorage.setItem("pwa:preview-sw", "1");
    else if (swParam === "0") localStorage.removeItem("pwa:preview-sw");
  } catch {
    /* navegación privada sin storage: se ignora */
  }
  let forcePreviewSw = false;
  try {
    forcePreviewSw = localStorage.getItem("pwa:preview-sw") === "1";
  } catch {
    /* sin storage */
  }

  const host = window.location.hostname;
  const isPreviewHost =
    // Vercel Preview Deployments — never register SW so stale caches
    // don't intercept navigations on short-lived preview URLs.
    // Only canonical Vercel hosts (listed above) get full PWA support,
    // salvo que se active a mano con ?sw=1 para pruebas.
    host.endsWith(".vercel.app") && !ALLOWED_VERCEL_HOSTS.has(host);

  if (isInIframe || (isPreviewHost && !forcePreviewSw)) {
    console.info(
      `[pwa] service worker disabled on ${host} (preview/iframe). ` +
        `PWA install requires the production URL (o ?sw=1 en el preview para probar).`,
    );
    navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((r) => r.unregister());
    });
    return;
  }

  import("workbox-window")
    .then(({ Workbox }) => {
      const wb = new Workbox("/sw.js", { scope: "/" });

      wb.addEventListener("waiting", () => {
        // NO borrar cachés aquí. Antes se borraban todas (menos "bible-download")
        // antes de activar el SW nuevo, y eso incluía SU PROPIO precache recién
        // instalado (Workbox usa el mismo nombre de caché entre versiones y no lo
        // repara sin `integrity`): tras cada actualización la app se quedaba sin
        // su código guardado y no arrancaba sin conexión hasta el siguiente
        // deploy; también se perdían páginas, imágenes y los capítulos recientes
        // de API.Bible. La limpieza la hace el propio SW al activarse (precache
        // de Workbox, cachés de páginas de builds anteriores, ver src/sw.js).
        const applyUpdate = () => wb.messageSkipWaiting();

        // skipWaiting dispara "controlling" → reload. Una recarga en primer plano
        // SIEMPRE se percibe (parpadeo + el capítulo re-renderiza), así que NUNCA
        // se aplica con la app visible —ni siquiera recién abierta, porque ese es
        // justo el momento en que el usuario está leyendo—. La actualización se
        // aplica solo cuando la app pasa a segundo plano: la recarga ocurre oculta
        // y al volver ya está la versión nueva, sin salto perceptible. Si la app
        // ya está oculta ahora mismo (update llegó en background), se aplica ya.
        const applyWhenHidden = () => {
          if (document.visibilityState !== "hidden") return;
          document.removeEventListener("visibilitychange", applyWhenHidden);
          applyUpdate();
        };
        if (document.visibilityState === "hidden") applyUpdate();
        else document.addEventListener("visibilitychange", applyWhenHidden);
      });

      // Solo se recarga al cambiar de una versión a otra (no en la primera
      // instalación, cuando clientsClaim toma el control de una página que ya
      // es la versión actual) y NUNCA con la app visible: si por lo que sea el
      // cambio llega en primer plano, la recarga espera a que se oculte.
      wb.addEventListener("controlling", (event) => {
        if (!event.isUpdate) return;
        if (document.visibilityState === "hidden") {
          window.location.reload();
          return;
        }
        const reloadWhenHidden = () => {
          if (document.visibilityState !== "hidden") return;
          document.removeEventListener("visibilitychange", reloadWhenHidden);
          window.location.reload();
        };
        document.addEventListener("visibilitychange", reloadWhenHidden);
      });

      wb.register()
        .then(() => {
          // Con red, pedir al SW que compruebe su precache y baje lo que falte
          // (ver repairPrecache en src/sw.js): la app se "cura" sola si alguien
          // le vació la caché, en vez de no arrancar la próxima vez sin conexión.
          const check = () => {
            if (navigator.onLine)
              navigator.serviceWorker.controller?.postMessage({ type: "CHECK_PRECACHE" });
          };
          setTimeout(check, 8000);
          // App instalada: pedir almacenamiento persistente (ver offline-downloads).
          if (window.matchMedia?.("(display-mode: standalone)").matches) {
            void import("@/lib/offline-downloads").then((m) => m.requestPersistentStorage());
          }
          window.addEventListener("online", check);
        })
        .catch((err) => console.warn("[pwa] register failed", err));
    })
    .catch((err) => console.warn("[pwa] workbox-window load failed", err));
}
