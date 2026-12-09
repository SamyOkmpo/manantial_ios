import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { HapticSwitch } from "@/components/HapticSwitch";
import { startMotionBudget } from "@/lib/motion-budget";
import { installViewTransitionFlag } from "@/lib/view-transition-flag";
import { installHoverTitles } from "@/lib/hover-titles";
import { installChunkReload, isChunkLoadError, reloadForNewVersion } from "@/lib/chunk-reload";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect } from "react";
import { ThemeProvider, DefaultVersionSync, GlassModeSync } from "@/components/ThemeProvider";
import { readSsrPrefs } from "@/lib/prefs-cookie";
import { MusicPlayerProvider } from "@/components/music-player-context";
import { isNativeApp, isNativeIOS } from "@/lib/native";
import { AUTH_LINK_EVENT, closeSystemBrowser, deepLinkToPath, isAuthPath } from "@/lib/native-auth";
import { installNativeUi } from "@/lib/native-ui";
import { useIsDark } from "@/hooks/useIsDark";
import { supabase } from "@/integrations/supabase/client";
import { registerPwa } from "@/lib/pwa-register";
// Efecto de importación: registra pronto (a nivel de módulo) el listener de
// `beforeinstallprompt`, que en Android puede dispararse antes de montar la UI.
import "@/lib/pwa-install";
import { LS_CUSTOM_THEME, LS_MODE, LS_THEME } from "@/lib/themes";
import { LS_VERSE_CFG } from "@/lib/verse-card-config";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { useSession } from "@/hooks/useSession";
import { flushPendingActivities, hasPendingActivities } from "@/services/activityQueue";
import { flushMutations, hasPendingMutations } from "@/services/mutationQueue";
import { tryEnsureUser } from "@/lib/guest";
import { restorePersistedQueries, startPersisting, clearOtherUsers } from "@/lib/query-persistence";
import { compactStoredPreviews } from "@/lib/reading-tabs";
import { startReadingTabsSync } from "@/lib/reading-tabs-sync";

import appCss from "../styles.css?url";
import { toastIcon } from "@/lib/toast-icon";
import { Flame as ToastFlame } from "lucide-react";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6">
      <div className="max-w-md text-center">
        <p className="page-eyebrow">Error 404</p>
        <h1 className="page-title-sm">No encontramos esta página</h1>
        <p className="page-subtitle">Puede que el enlace esté mal escrito o que ya no exista.</p>
        <div className="mt-6">
          <Link
            to="/"
            className="btn-tint inline-flex items-center justify-center rounded-full px-5 py-2.5 text-body-sm font-semibold"
          >
            Volver al inicio
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  const chunkError = isChunkLoadError(error);
  // Trozo de una versión anterior (hubo un deploy con la página abierta):
  // recargar una vez deja la versión nueva (ver lib/chunk-reload.ts).
  useEffect(() => {
    if (chunkError) reloadForNewVersion();
  }, [chunkError]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6">
      <div className="max-w-md text-center">
        <h1 className="page-title-sm">Esta página no cargó</h1>
        <p className="page-subtitle">
          Algo falló de nuestro lado. Puedes intentarlo de nuevo o volver al inicio.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2.5">
          <button
            onClick={() => {
              // Un trozo que ya no existe no vuelve a cargar sin recargar.
              if (chunkError) {
                window.location.reload();
                return;
              }
              router.invalidate();
              reset();
            }}
            className="btn-tint inline-flex items-center justify-center rounded-full px-5 py-2.5 text-body-sm font-semibold"
          >
            Intentar de nuevo
          </button>
          <a
            href="/"
            className="raised inline-flex items-center justify-center rounded-full px-5 py-2.5 text-body-sm font-semibold text-foreground/80"
          >
            Volver al inicio
          </a>
        </div>
      </div>
    </div>
  );
}

// El loader raíz corre en cada carga SSR y en cada preload de navegación; el
// icono PWA cambia casi nunca, así que una caché en memoria del módulo evita
// repetir la misma lectura de app_config contra Supabase una y otra vez.
const PWA_ICON_TTL_MS = 5 * 60 * 1000;
let pwaIconCache: { at: number; url: string | null } | undefined;

async function getPwaIconUrl(): Promise<string | null> {
  // En el navegador NUNCA se espera a la red: este loader es de la ruta raíz y,
  // si se re-ejecuta (arranque sin conexión desde el cascarón guardado, volver
  // a validar el router), una consulta colgada por mala señal dejaba TODA la
  // app en blanco. El ícono ya viene en el HTML del servidor: se reutiliza.
  if (typeof window !== "undefined") {
    if (pwaIconCache) return pwaIconCache.url;
    const href = document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href");
    return href && href !== "/icon-192.png" ? href : null;
  }
  if (pwaIconCache && Date.now() - pwaIconCache.at < PWA_ICON_TTL_MS) return pwaIconCache.url;
  try {
    const { data } = await (supabase as any)
      .from("app_config")
      .select("value")
      .eq("key", "pwa_icon_url")
      .abortSignal(AbortSignal.timeout(3000))
      .single();
    pwaIconCache = { at: Date.now(), url: (data?.value as string) || null };
  } catch {
    pwaIconCache = { at: Date.now(), url: null };
  }
  return pwaIconCache.url;
}

// Imagen al compartir el enlace (WhatsApp, Telegram, redes). Es la del dueño,
// ahora en /public: antes se pedía a un almacén de Lovable (si la borraban,
// el enlace salía sin imagen) y pesaba 1,2 MB. URL absoluta: las redes no
// resuelven rutas relativas.
const OG_IMAGE = "https://manantial-mu.vercel.app/og-manantial.jpg";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  // `prefs`: tema/modo/versión… de la cookie, para que el HTML del servidor
  // ya salga con los ajustes de cada quien (en el navegador devuelve null).
  loader: async () => ({ pwaIconUrl: await getPwaIconUrl(), prefs: readSsrPrefs() }),
  head: ({ loaderData }) => {
    const icon = loaderData?.pwaIconUrl || "/icon-192.png";
    const iconLg = loaderData?.pwaIconUrl || "/icon-512.png";
    return {
      meta: [
        { charSet: "utf-8" },
        {
          name: "viewport",
          // maximum-scale=1 + user-scalable=no: se quita el zoom (pinch y
          // doble-toque) para que la PWA instalada se sienta como una app
          // nativa. iOS lo respeta en modo standalone; en el navegador el
          // gesto sigue disponible por accesibilidad. El resto del "anti-zoom"
          // (doble-toque, auto-zoom de fuentes) se refuerza en CSS con
          // touch-action/text-size-adjust — ver styles.css.
          content:
            "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover, interactive-widget=resizes-content",
        },
        { title: "Manantial — Biblia" },
        {
          name: "description",
          content:
            "Una experiencia de lectura bíblica serena, artística y profundamente espiritual, diseñada para acompañarte en momentos de calma y reflexión.",
        },
        { name: "author", content: "Manantial" },
        // Baseline for no-JS only: the inline script in RootShell corrects it
        // before first paint (dark for dark mode), and syncThemeColorMeta()
        // (ThemeProvider) later refines it to the exact theme background so the
        // system UI (Android status bar, Safari chrome) always matches. A dark
        // baseline here caused a dark flash for light-mode users.
        { name: "theme-color", content: "#f7f9fb" },
        { name: "apple-mobile-web-app-capable", content: "yes" },
        { name: "apple-mobile-web-app-status-bar-style", content: "default" },
        { name: "apple-mobile-web-app-title", content: "Manantial" },
        { property: "og:title", content: "Manantial — Biblia" },
        {
          property: "og:description",
          content:
            "Una experiencia de lectura bíblica serena, artística y profundamente espiritual, diseñada para acompañarte en momentos de calma y reflexión.",
        },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: "Manantial — Biblia" },
        {
          name: "twitter:description",
          content:
            "Una experiencia de lectura bíblica serena, artística y profundamente espiritual, diseñada para acompañarte en momentos de calma y reflexión.",
        },
        { property: "og:image", content: OG_IMAGE },
        { property: "og:image:width", content: "1200" },
        { property: "og:image:height", content: "630" },
        { name: "twitter:image", content: OG_IMAGE },
      ],
      links: [
        { rel: "stylesheet", href: appCss },
        // La fuente del texto de la interfaz, pedida ya desde el <head> (si no,
        // el navegador no la descubre hasta procesar el CSS).
        {
          rel: "preload",
          href: "/fonts/public-sans-normal-latin.woff2",
          as: "font",
          type: "font/woff2",
          crossOrigin: "anonymous",
        },
        { rel: "preconnect", href: "https://fonts.googleapis.com" },
        { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
        ...(import.meta.env.DEV ? [] : [{ rel: "manifest", href: "/api/manifest" }]),
        { rel: "apple-touch-icon", href: icon },
        { rel: "icon", type: "image/png", sizes: "192x192", href: icon },
        { rel: "icon", type: "image/png", sizes: "512x512", href: iconLg },
      ],
    };
  },
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

// Runs before first paint (blocking, inline in <head>): applies the stored
// theme + light/dark mode to <html> and fixes the theme-color meta, so the
// page never flashes the wrong mode while React mounts. ThemeProvider re-reads
// the same localStorage keys on mount and takes over from here.
const PRE_PAINT_THEME_SCRIPT = `
(function () {
  try {
    var d = document.documentElement;
    var theme = localStorage.getItem(${JSON.stringify(LS_THEME)}) || "deep-blue";
    var mode = localStorage.getItem(${JSON.stringify(LS_MODE)}) || "system";
    var dark =
      mode === "dark" ||
      (mode !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    d.setAttribute("data-theme", theme);
    d.setAttribute("data-mode", mode);
    // Modo vidrio (fondo ambiental + tarjetas de cristal): aurora siempre, o el
    // tema con fondo «Vidrio» según la última config del admin cacheada. Misma
    // regla que isGlassModeCached (verse-card-config.ts); GlassModeSync lo sigue.
    var glass = theme === "aurora" || theme === "custom";
    // Tema personalizado (en pruebas): su tono e intensidad, antes de pintar.
    var cu = null;
    if (theme === "custom") {
      try {
        cu = JSON.parse(localStorage.getItem(${JSON.stringify(LS_CUSTOM_THEME)}) || "null");
      } catch (e) {}
      if (!cu || !isFinite(cu.h) || !isFinite(cu.k)) cu = { h: 200, k: 1 };
      d.style.setProperty("--cu-h", String(cu.h));
      d.style.setProperty("--cu-k", String(cu.k));
    }
    try {
      var vc = JSON.parse(localStorage.getItem(${JSON.stringify(LS_VERSE_CFG)}) || "null");
      if (vc && vc["verse_bg_" + theme] === "glass") glass = true;
    } catch (e) {}
    if (glass) d.setAttribute("data-glass", "");
    d.classList.toggle("dark", dark);
    // color-scheme + background-color inline ANTES de que cargue el CSS: fijan
    // el color del lienzo raíz que pinta el navegador en el arranque en frío y,
    // sobre todo, al RELANZAR la PWA desde segundo plano (iOS purga el WebView y
    // recarga la URL; el SW también puede recargar tras un deploy). Sin el
    // background-color explícito, ese primer frame —antes de que aplique el CSS
    // externo— quedaba sin pintar y se veía un flash. ThemeProvider QUITA este
    // inline al montar (releaseBootBackground en themes.ts): si se quedara,
    // ganaría al CSS y el fondo no seguiría los cambios de modo.
    d.style.colorScheme = dark ? "dark" : "light";
    // Fondo EXACTO del tema activo en ese primer frame, para que NINGÚN tema
    // muestre flash. Son los mismos valores --theme-bg / --theme-bg-dark de
    // styles.css (oklch, soportado donde corre la app). "river" y cualquier tema
    // desconocido usan el fondo por defecto.
    var BG = {
      "deep-blue": ["oklch(0.985 0.005 240)", "oklch(0.14 0.025 260)"],
      "olive": ["oklch(0.98 0.012 105)", "oklch(0.17 0.018 115)"],
      "warm-beige": ["oklch(0.97 0.018 75)", "oklch(0.18 0.018 60)"],
      "bosque-cedros": ["oklch(0.98 0.012 150)", "oklch(0.14 0.025 150)"],
      "gracia-carmesi": ["oklch(0.985 0.006 14)", "oklch(0.14 0.03 18)"],
      "rosa-saron": ["oklch(0.985 0.008 350)", "oklch(0.15 0.026 348)"],
      "piedra-pizarra": ["oklch(0.985 0.006 238)", "oklch(0.15 0.022 238)"],
      "clean-white": ["oklch(1 0 0)", "oklch(0.15 0 0)"],
      "spiritual-purple": ["oklch(0.985 0.008 300)", "oklch(0.15 0.025 300)"]
    };
    if (cu) {
      BG.custom = [
        "oklch(0.985 " + 0.006 * cu.k + " " + cu.h + ")",
        "oklch(0.145 " + 0.025 * cu.k + " " + cu.h + ")"
      ];
    }
    var pair = BG[theme];
    var bg = pair
      ? (dark ? pair[1] : pair[0])
      : (dark ? "oklch(0.16 0.018 250)" : "oklch(0.985 0.003 240)");
    d.style.backgroundColor = bg;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#12151c" : "#f7f9fb");
  } catch (e) {}
})();
`;

// Familias OPCIONALES (fuentes de lectura/versículo elegibles, notas, tarjetas
// para compartir). Las críticas (Public Sans, Fraunces, Lora, Manrope) van
// alojadas en la app (styles.css). Estas se piden a Google con una hoja
// insertada por script: una hoja insertada así NO bloquea el primer pintado
// (antes las 10 familias iban en un <link> que sí lo bloqueaba). display=swap:
// si alguien eligió una de estas, se ve la de respaldo un instante y cambia.
const LAZY_FONTS_HREF =
  "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,300..700&family=Newsreader:ital,opsz,wght@0,6..72,400..700;1,6..72,400..700&family=Source+Serif+4:ital,opsz,wght@0,8..60,300..900;1,8..60,300..900&family=Gentium+Book+Plus:ital,wght@0,400;0,700;1,400;1,700&family=Dancing+Script:wght@400..700&family=Kalam:wght@400;700&display=swap";
const LAZY_FONTS_SCRIPT = `
(function () {
  try {
    var l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = ${JSON.stringify(LAZY_FONTS_HREF)};
    document.head.appendChild(l);
  } catch (e) {}
})();
`;

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: the pre-paint script mutates <html> (class,
    // data-theme, data-mode) before React hydrates.
    <html lang="es" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: PRE_PAINT_THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: LAZY_FONTS_SCRIPT }} />
      </head>
      <body>
        {/* Fondo ambiental del vidrio: una sola capa para toda la sesión (no
          se vuelve a rasterizar al cambiar de página; ver styles.css). */}
        <div className="glass-ambient-layer" aria-hidden="true" />
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const { prefs } = Route.useLoaderData();

  useEffect(() => {
    registerPwa();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider ssrPrefs={prefs}>
        <DefaultVersionSync />
        <GlassModeSync />
        <NativeAppBridge />
        <MotionBudget />
        <HapticSwitch />
        <AuthSync />
        <PendingActivityFlush />
        <OfflineMutationSync />
        <QueryPersistence />
        <ReadingTabsSync />
        <MusicPlayerProvider>
          <Outlet />
        </MusicPlayerProvider>
        <Toaster />
      </ThemeProvider>
    </QueryClientProvider>
  );
}

// El enlace con el que se lanzó la app (getLaunchUrl) se atiende una vez.
let launchUrlHandled = false;

function NativeAppBridge() {
  const router = useRouter();
  const isDark = useIsDark();

  // Comportamiento de app: enlaces externos dentro de la app, ganchos de CSS
  // (html[data-native]) y sesión al pasar a segundo plano. Ver native-ui.ts.
  useEffect(() => {
    if (!isNativeApp()) return;
    return installNativeUi((path) => router.history.push(path));
  }, [router]);

  useEffect(() => {
    if (!isNativeApp()) return;
    void import("@capacitor/splash-screen").then(({ SplashScreen }) => SplashScreen.hide());
  }, []);

  useEffect(() => {
    if (!isNativeIOS()) return;
    void import("@capacitor/status-bar").then(({ StatusBar, Style }) =>
      StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light }),
    );
  }, [isDark]);

  useEffect(() => {
    if (!isNativeApp()) return;
    let cleanup: (() => void) | undefined;
    let disposed = false;
    // Enlaces que abren la app: esquema propio (app.manantial.biblia://…, la
    // vuelta de Google y de los correos de acceso) o https de la web. Se llevan
    // a su ruta con búsqueda incluida (el ?code= lo canjea esa página). Ver
    // src/lib/native-auth.ts.
    const openLink = (url: string) => {
      const path = deepLinkToPath(url);
      if (!path) return;
      if (isAuthPath(path)) void closeSystemBrowser();
      router.history.push(path);
      window.dispatchEvent(new CustomEvent(AUTH_LINK_EVENT, { detail: { path } }));
    };
    void import("@capacitor/app").then(async ({ App }) => {
      const handle = await App.addListener("appUrlOpen", ({ url }) => openLink(url));
      if (disposed) {
        void handle.remove();
        return;
      }
      cleanup = () => void handle.remove();
      // App cerrada y abierta POR el enlace: ese aviso llegó antes de que
      // hubiera oyente. Se atiende una sola vez por proceso (el código es de
      // un solo uso).
      if (!launchUrlHandled) {
        launchUrlHandled = true;
        const launch = await App.getLaunchUrl().catch(() => undefined);
        if (launch?.url) openLink(launch.url);
      }
    });
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [router]);

  return null;
}

/** Marca <html> con low-fps / low-end para simplificar animaciones caras. */
function MotionBudget() {
  useEffect(() => {
    startMotionBudget();
    installViewTransitionFlag();
    installHoverTitles();
    installChunkReload();
  }, []);
  return null;
}

function AuthSync() {
  const router = useRouter();
  const qc = useQueryClient();
  useEffect(() => {
    // Antes de que supabase-js renueve el token: liberar el sitio que las
    // miniaturas de pestañas ocupaban de más en localStorage (ver PREVIEWS_BUDGET).
    compactStoredPreviews();
    // undefined = aún no vimos ningún evento (distinto de null = sin sesión).
    let lastUserId: string | null | undefined;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const uid = session?.user?.id ?? null;
      // Invalidar TODAS las queries en cada evento re-descargaba la app entera
      // contra Supabase una vez por hora: TOKEN_REFRESHED llega con cada
      // renovación de sesión (~55 min) y SIGNED_IN se re-emite al volver a la
      // pestaña, sin que cambie la identidad. Solo refetcheamos cuando cambia
      // el usuario (login/logout/conversión de invitado) o sus datos
      // (USER_UPDATED cubre el updateUser/linkIdentity del flujo de invitados).
      const identityChanged = lastUserId !== undefined && uid !== lastUserId;
      lastUserId = uid;
      if (event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED") return;
      if (event === "USER_UPDATED" || identityChanged) {
        router.invalidate();
        qc.invalidateQueries();
      }
    });
    return () => subscription.unsubscribe();
  }, [router, qc]);
  return null;
}

// Registra las finalizaciones de capítulo que quedaron pendientes en la cola
// local (la app se cerró antes de cumplirse el dwell mínimo, o falló la red al
// registrar): se vacía al abrir la app y al volver a primer plano. No es el
// viejo DailyVisitBumper — solo entrega lecturas reales ya completadas.
function PendingActivityFlush() {
  const { user, loading } = useSession();
  const qc = useQueryClient();
  useEffect(() => {
    if (!user) {
      // Lectura completada SIN sesión y sin red (no se pudo crear el invitado
      // en el lector): al reconectar se crea ahora y, con la sesión nueva, este
      // efecto se re-ejecuta y la entrega.
      if (loading) return;
      return retryGuestWhenOnline(hasPendingActivities);
    }
    let cancelled = false;
    const flush = async () => {
      const res = await flushPendingActivities();
      if (cancelled || res.flushed === 0) return;
      qc.invalidateQueries({ queryKey: ["reading-stats"] });
      qc.invalidateQueries({ queryKey: ["streak"] });
      if (res.dayCompleted) {
        toast(`Racha al día: ${res.streak} días`, {
          icon: toastIcon(ToastFlame, { filled: true }),
          description: "Registramos la lectura que tenías pendiente.",
          duration: 5000,
        });
      }
    };
    void flush();
    const onVisibility = () => {
      if (document.visibilityState === "visible") void flush();
    };
    // También al recuperar la red con la app abierta (antes solo al volver a
    // primer plano: la lectura encolada sin red esperaba a cerrar y abrir).
    const onOnline = () => void flush();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
    };
  }, [user, loading, qc]);
  return null;
}

// Sin sesión pero con escrituras/lecturas encoladas offline: crea el invitado
// (src/lib/guest.ts) en cuanto haya red, para poder sincronizarlas. Devuelve la
// limpieza de los listeners.
function retryGuestWhenOnline(hasPending: () => boolean): () => void {
  const attempt = () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    if (hasPending()) void tryEnsureUser();
  };
  attempt();
  const onVis = () => {
    if (document.visibilityState === "visible") attempt();
  };
  window.addEventListener("online", attempt);
  document.addEventListener("visibilitychange", onVis);
  return () => {
    window.removeEventListener("online", attempt);
    document.removeEventListener("visibilitychange", onVis);
  };
}

// Sincroniza el outbox de ESCRITURAS offline (subrayados, favoritos, notas)
// al reconectar / volver a primer plano. Ver src/services/mutationQueue.ts.
function OfflineMutationSync() {
  const { user, loading } = useSession();
  const qc = useQueryClient();
  useEffect(() => {
    if (!user) {
      if (loading) return;
      return retryGuestWhenOnline(hasPendingMutations);
    }
    let cancelled = false;
    const sync = async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      const res = await flushMutations();
      if (cancelled || res.flushed === 0) return;
      // Refrescar con la verdad del servidor los datos que se sincronizaron.
      for (const key of ["highlights", "chapterFavs", "favorites", "notes", "all-notes"]) {
        qc.invalidateQueries({ queryKey: [key] });
      }
    };
    void sync();
    const onOnline = () => void sync();
    window.addEventListener("online", onOnline);
    const onVis = () => {
      if (document.visibilityState === "visible") void sync();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [user, loading, qc]);
  return null;
}

// Persistencia de la caché de React Query para LECTURA offline de los datos de
// usuario (subrayados, notas, favoritos, posición, racha…). Aditivo y solo
// cliente: restaura lo persistido de ESTE usuario al entrar y va guardando los
// cambios. Ver src/lib/query-persistence.ts.
function QueryPersistence() {
  const { user } = useSession();
  const qc = useQueryClient();
  useEffect(() => {
    const uid = user?.id;
    if (!uid) return;
    clearOtherUsers(uid);
    restorePersistedQueries(qc, uid);
    const stop = startPersisting(qc, uid);
    return stop;
  }, [user, qc]);
  return null;
}

// Pestañas de lectura ⇄ cuenta (ver reading-tabs-sync.ts). Solo con sesión:
// no se crea un invitado para esto.
function ReadingTabsSync() {
  const { user } = useSession();
  const uid = user?.id;
  useEffect(() => {
    if (!uid) return;
    return startReadingTabsSync(uid);
  }, [uid]);
  return null;
}

// NOTE: the old DailyVisitBumper (streak bump on app open) was removed on
// purpose: the streak now measures actual reading. It only advances through
// registerDailyActivity when a chapter is completed in the reader.
