import { Link, useMatch, useRouterState } from "@tanstack/react-router";
import {
  startTabBounce,
  tabBounceElapsed,
  barBounceElapsed,
  barBounceOrigin,
} from "@/lib/tab-bounce";
import { BookOpen, Droplet, X } from "lucide-react";
import {
  HomeIcon as HomeOutline,
  BookOpenIcon as BookOpenOutline,
  BookmarkIcon as BookmarkOutline,
  Squares2X2Icon as GridOutline,
  UserIcon as UserOutline,
} from "@heroicons/react/24/outline";
import {
  HomeIcon as HomeSolid,
  BookOpenIcon as BookOpenSolid,
  BookmarkIcon as BookmarkSolid,
  Squares2X2Icon as GridSolid,
  UserIcon as UserSolid,
} from "@heroicons/react/24/solid";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useAppConfig } from "@/hooks/useAppConfig";
import { useFixedBarReanchor } from "@/hooks/useFixedBarReanchor";
import { setMiniSlot } from "@/lib/mini-slot";
import { useAutoHideNav, showNav } from "@/hooks/useAutoHideNav";
import { useIsoLayoutEffect } from "@/hooks/useIsoLayoutEffect";
import { OfflineBanner } from "@/components/OfflineBanner";
import { readLocalLastRead } from "@/lib/last-read";
import { haptic } from "@/lib/haptics";
import { syncThemeColorMeta } from "@/lib/themes";
import { BOOKS_BY_SLUG } from "@/lib/bible";

// Cada tab lleva su ícono de contorno (inactivo) y relleno (activo) de
// heroicons — el relleno/contorno es el rasgo distintivo del estilo YouVersion.
const tabs = [
  { to: "/", label: "Inicio", Out: HomeOutline, Sol: HomeSolid },
  { to: "/biblia", label: "Biblia", Out: BookOpenOutline, Sol: BookOpenSolid },
  { to: "/favoritos", label: "Guardados", Out: BookmarkOutline, Sol: BookmarkSolid },
  { to: "/comunidad", label: "Contenido", Out: GridOutline, Sol: GridSolid },
  { to: "/perfil", label: "Perfil", Out: UserOutline, Sol: UserSolid },
] as const;

export function AppShell({
  children,
  showOfflineIndicator = true,
  wide = false,
}: {
  children: ReactNode;
  /** En PC (lg+) la página usa más ancho (varias columnas). El lector y las
   *  páginas de lectura larga se quedan en su columna cómoda de ~680 px. */
  wide?: boolean;
  // El lector lo pone en false: allí el indicador de sin conexión vive DENTRO
  // de su cabecera fija (junto al menú ⋮), para no quedar tapado por ella ni
  // solaparse con sus controles. El resto de páginas usan el chip flotante.
  showOfflineIndicator?: boolean;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // Visibilidad compartida (fuente única): la barra y los controles del lector
  // se ocultan/aparecen SIEMPRE juntos. Ver src/hooks/useAutoHideNav.ts.
  const navVisible = useAutoHideNav();
  // Rebote de la barra entera al tocar una pestaña (sigue al navegar).
  const barBounceAt = barBounceElapsed();
  const bottomNavRef = useRef<HTMLElement | null>(null);
  const { data: appConfig } = useAppConfig();
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const showBanner = !bannerDismissed && !!appConfig?.banner_enabled && !!appConfig?.banner_text;

  // Destino PREDECIBLE del tab "Biblia":
  //  · Estando YA dentro de la sección (lector, lista, parrilla, buscar) →
  //    siempre la lista de libros, y sube al inicio si ya estás en ella.
  //  · Entrando DESDE OTRA sección → reanuda el último capítulo leído (si hay).
  // Antes el destino dependía de una bandera de sesión invisible, así que a
  // veces reanudaba y a veces no: eso era la intermitencia.
  const inBiblia = pathname === "/biblia" || pathname.startsWith("/biblia/");

  // La barra inferior SOLO se auto-oculta en el LECTOR (para leer inmersivo,
  // como YouVersion); en el resto de páginas se queda fija. El lector es
  // /biblia/<libro>/<capítulo> (último segmento numérico).
  const isReader = /^\/biblia\/[^/]+\/\d/.test(pathname);
  // Para ocultar el fondo ambiental se mira la ruta de ESTA página (la del
  // match que pinta este AppShell), no `location`: `location` cambia al EMPEZAR
  // a navegar, mientras la página anterior (con su propio AppShell) sigue en
  // pantalla hasta que carga el lector; con `location` el ambiente
  // desaparecía ~1 s antes de cambiar de página.
  const ownRouteId = useMatch({ strict: false, select: (m) => m.routeId });
  const showsReader = ownRouteId === "/biblia/$book/$chapter";
  // data-reader en <html>: la barra de estado usa el fondo de la página del
  // lector y no el del ambiente («Barra de estado» en styles.css).
  useIsoLayoutEffect(() => {
    if (!showsReader) return;
    const root = document.documentElement;
    root.setAttribute("data-reader", "");
    syncThemeColorMeta();
    return () => {
      root.removeAttribute("data-reader");
      syncThemeColorMeta();
    };
  }, [showsReader]);

  // Último capítulo leído (respaldo local que escribe el lector). Se relee en
  // cada navegación por si abriste un capítulo nuevo. Arranca en null (igual en
  // SSR y en el primer render de cliente) para no romper la hidratación.
  const [bibliaResume, setBibliaResume] = useState<{ book: string; chapter: number } | null>(null);
  useIsoLayoutEffect(() => {
    const local = readLocalLastRead();
    setBibliaResume(local ? { book: local.book, chapter: local.chapter } : null);
  }, [pathname]);

  const markResumed = () => {
    // Marca la sesión como "ya reanudada" para que la lista NO rebote al último
    // capítulo por su auto-reanudación al montarse.
    try {
      sessionStorage.setItem("manantial.lastRead.resumed", "1");
    } catch {
      /* almacenamiento no disponible */
    }
  };

  const tabLinkProps = (to: string) => {
    if (to !== "/biblia") return { to } as const;
    if (inBiblia) {
      return {
        to: "/biblia",
        onClick: () => {
          markResumed();
          if (pathname === "/biblia") window.scrollTo({ top: 0, behavior: "smooth" });
        },
      } as const;
    }
    if (bibliaResume) {
      return {
        to: "/biblia/$book/$chapter",
        params: { book: bibliaResume.book, chapter: String(bibliaResume.chapter) },
        search: { verse: undefined, openNotes: false },
        onClick: markResumed,
      } as const;
    }
    return { to: "/biblia" } as const;
  };

  // Al navegar entre páginas la barra siempre reaparece (y se resincroniza el
  // scroll conocido). El auto-ocultado en sí vive en useAutoHideNav (fuente
  // única compartida con el lector), no aquí.
  useEffect(() => {
    showNav();
  }, [pathname]);

  // Re-anclaje de la barra en la PWA (iOS standalone) — ver useFixedBarReanchor.
  // El nudge de scroll re-ancla también el resto de elementos fijos de la
  // página (controles del lector), no solo esta barra.
  useFixedBarReanchor(bottomNavRef, () => {
    // Tras volver del fondo el último scroll conocido puede ser basura:
    // resincroniza y deja todo visible (barra + controles a la par).
    showNav();
  });

  // La cuenta es OPCIONAL: ninguna página expulsa al login. Sin sesión todo
  // se puede leer; lo que se guarda crea un invitado al vuelo (src/lib/guest.ts)
  // y "Crear cuenta / Iniciar sesión" vive en el Perfil.

  return (
    <>
      {/* Columna flex de pantalla completa: el contenido crece (flex-1) y la
          barra inferior vive EN EL FLUJO como último elemento sticky, no como
          position:fixed — ver el comentario de la barra. */}
      {/* min-h-[100dvh] (no 100vh): en iOS el 100vh usa el viewport GRANDE
          —incluye el área bajo la barra de URL—, y al aparecer/ocultarse esa
          barra el alto del contenedor y el punto de anclaje de la barra sticky
          se desincronizaban, dejándola "volando" a media pantalla. El viewport
          dinámico sigue el alto realmente visible y la mantiene pegada abajo. */}
      <div
        className={
          "min-h-[100dvh] flex flex-col bg-background text-foreground theme-fade" +
          (showsReader ? " is-reader" : "")
        }
      >
        {showOfflineIndicator && <OfflineBanner />}
        {/* Global banner */}
        {showBanner && (
          <div className="fixed top-0 inset-x-0 z-[200] flex items-center justify-between gap-3 px-4 py-2.5 bg-primary text-primary-foreground text-footnote font-medium shadow-md">
            <span className="flex-1 text-center leading-snug">{appConfig.banner_text}</span>
            <button
              onClick={() => setBannerDismissed(true)}
              className="shrink-0 opacity-80 hover:opacity-100"
            >
              <X className="size-4" />
            </button>
          </div>
        )}
        {/* Navegación lateral. Tableta (md): riel de íconos de 64 px. PC (lg+):
            barra de 240 px con logo, pestañas con su nombre y «Seguir
            leyendo» (dic. 2026). Las piezas FIJAS de las páginas que se
            alinean con ella usan md:left-16 lg:left-60. */}
        <nav
          aria-label="Secciones"
          className="aurora-rail hidden md:flex fixed left-0 top-0 h-full w-16 lg:w-60 flex-col items-center lg:items-stretch py-8 lg:px-4 gap-1 bg-background/85 backdrop-blur-xl border-r border-border/60 z-50"
        >
          <Link
            to="/"
            className="hidden lg:flex items-center gap-2.5 px-3 mb-6 text-foreground"
            aria-label="Manantial, inicio"
          >
            <span className="grid place-items-center size-9 rounded-xl bg-primary/10">
              <Droplet className="size-5 text-primary" strokeWidth={1.7} />
            </span>
            <span className="font-display italic text-2xl leading-none">Manantial</span>
          </Link>
          {tabs.map(({ to, label, Out, Sol }) => {
            const active = to === "/" ? pathname === "/" : pathname.startsWith(to);
            const Icon = active ? Sol : Out;
            return (
              <Link
                key={to}
                {...(tabLinkProps(to) as any)}
                aria-current={active ? "page" : undefined}
                onClick={(e: MouseEvent<HTMLAnchorElement>) => {
                  haptic("light");
                  (tabLinkProps(to) as any).onClick?.(e);
                }}
                className={
                  "press flex flex-col lg:flex-row items-center gap-1 lg:gap-3 group w-full px-2 py-2 lg:px-3 lg:py-2.5 lg:rounded-xl transition-colors " +
                  (active ? "lg:bg-foreground/[0.07]" : "lg:hover:bg-foreground/[0.04]")
                }
              >
                <div
                  className={
                    "p-2 lg:p-0 rounded-xl transition-all " +
                    (active
                      ? "bg-foreground/10 lg:bg-transparent text-foreground"
                      : "text-foreground/50 group-hover:text-foreground")
                  }
                >
                  <Icon className="size-5" />
                </div>
                <span
                  className={
                    "text-micro lg:text-body-sm font-medium lg:font-semibold tracking-wide lg:tracking-normal text-center leading-tight " +
                    (active
                      ? "text-foreground"
                      : "text-muted-foreground group-hover:text-foreground")
                  }
                >
                  {label}
                </span>
              </Link>
            );
          })}
          {bibliaResume && BOOKS_BY_SLUG[bibliaResume.book] && !showsReader && (
            <Link
              to="/biblia/$book/$chapter"
              params={{ book: bibliaResume.book, chapter: String(bibliaResume.chapter) }}
              search={{ verse: undefined, openNotes: false } as any}
              onClick={markResumed}
              className="hidden lg:flex items-center gap-3 mt-6 rounded-2xl bg-card ring-1 ring-border/60 px-3 py-3 hover:ring-primary/40 transition"
            >
              <span className="grid place-items-center size-9 shrink-0 rounded-xl bg-primary/10 text-primary">
                <BookOpen className="size-4.5" strokeWidth={1.8} />
              </span>
              <span className="min-w-0">
                <span className="block text-caption text-muted-foreground">Seguir leyendo</span>
                <span className="block text-body-sm font-semibold text-foreground truncate">
                  {BOOKS_BY_SLUG[bibliaResume.book].name} {bibliaResume.chapter}
                </span>
              </span>
            </Link>
          )}
        </nav>

        <div className="app-main md:pl-16 lg:pl-60 flex-1">
          {/* pb-4 (no pb-28): la barra sticky ya ocupa su propio espacio en el
              flujo al final del documento, no hace falta reservarle hueco. */}
          <div
            className={
              "mx-auto max-w-[430px] md:max-w-[680px] pb-4 md:pb-8 relative" +
              (wide ? " lg:max-w-[1080px] lg:px-4" : "")
            }
          >
            {children}
          </div>
        </div>

        {/* Bottom nav — mobile only.
            STICKY, no fixed: WebKit (iOS) desincroniza a veces los elementos
            position:fixed del viewport real (teclado, volver del fondo) y la
            barra quedaba "volando" a media pantalla aunque useFixedBarReanchor
            intentara re-anclarla. Un elemento sticky se posiciona con el scroll
            del documento (como las cabeceras sticky de cualquier web) y ese bug
            no le afecta. El contenedor con overflow-hidden recorta la barra
            cuando se oculta con translateY, para que el transform no añada
            scroll fantasma al final de la página. */}
        {/* Bottom nav — mobile only. Barra FLOTANTE de cristal iOS (estilo
            YouVersion): material translúcido con vibrancy y una píldora neutra
            tras el ícono de la pestaña activa (íconos rellenos/contorno). Todo
            el material/indicador vive en el CSS de .glassnav.
            Se conserva el mecanismo delicado ya probado (ver notas de PWA/iOS):
            STICKY + overflow-hidden + fade de opacidad. El transform de
            ocultado va en el <nav> EXTERIOR (posición/re-anclaje); el blur y la
            opacidad van juntos en la lámina INTERIOR (.glassnav), porque el
            "fantasma" de blur de WebKit solo se desvanece si la opacidad va en
            el MISMO elemento que lleva el backdrop-filter. La barra flota pegada
            al borde inferior con un margen lateral mínimo. */}
        <div
          data-reader-chrome
          className="md:hidden sticky bottom-0 z-50 overflow-hidden pointer-events-none px-4 pt-11"
        >
          {/* Lo de detrás se apaga antes de llegar a la barra (ver .nav-fade). */}
          <div
            aria-hidden="true"
            className="nav-fade"
            style={{
              opacity: navVisible ? 1 : 0,
              transition: "opacity 600ms cubic-bezier(0.4,0,0.2,1)",
            }}
          />
          {/* Hueco de la barra mini de música (GlobalMusicPlayer la pinta aquí
              con un portal): en el MISMO bloque sticky que la barra, para que
              se muevan juntas también en Safari (ver lib/mini-slot.ts). */}
          <div ref={setMiniSlot} />
          <nav
            ref={bottomNavRef}
            className="pointer-events-auto mx-auto w-full max-w-[360px]"
            style={{
              // viewport-fit=cover draws the app under the iPhone home indicator;
              // la barra flota sobre el indicador con una separación equilibrada
              // (simétrica con el margen lateral), sin taparlo y sin desperdiciar
              // espacio. En pantallas grandes el max-w la mantiene compacta y
              // centrada (no se estira ni separa los íconos de más).
              paddingBottom: "max(calc(env(safe-area-inset-bottom) - 6px), 0.6rem)",
              transform: navVisible ? "translateY(0)" : "translateY(140%)",
              transition: "transform 600ms cubic-bezier(0.4,0,0.2,1)",
            }}
          >
            <div
              className={"glassnav" + (barBounceAt !== null ? " is-bar-bounce" : "")}
              style={{
                // Mismos 600 ms y easing que la píldora de capítulos del lector
                // (que corre su propio navVisible con los mismos umbrales de
                // scroll): así barra y píldora se ocultan/aparecen a la par.
                opacity: navVisible ? 1 : 0,
                transition: "opacity 600ms cubic-bezier(0.4,0,0.2,1)",
                animationDelay: barBounceAt !== null ? `-${barBounceAt}ms` : undefined,
                ["--tap-x" as string]: barBounceAt !== null ? barBounceOrigin() : undefined,
              }}
            >
              <div className="relative flex items-stretch">
                {tabs.map(({ to, label, Out, Sol }) => {
                  const active = to === "/" ? pathname === "/" : pathname.startsWith(to);
                  const linkProps = tabLinkProps(to) as any;
                  const bounceAt = tabBounceElapsed(to);
                  return (
                    <Link
                      key={to}
                      {...linkProps}
                      // En el CLIC (no en pointerdown): iOS solo concede el
                      // «gesto del usuario» al soltar, y sin él no hay toque
                      // háptico. Rebote del ícono: src/lib/tab-bounce.ts.
                      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
                        haptic("light");
                        startTabBounce(
                          to,
                          e.currentTarget.querySelector<HTMLElement>(".glassnav-icon"),
                        );
                        linkProps.onClick?.(e);
                      }}
                      className={
                        "glassnav-tab press relative z-10 flex flex-1 min-w-0 flex-col items-center gap-[3px] py-1 group" +
                        (active ? " active" : "")
                      }
                    >
                      {/* Sin fondo/píldora: el ícono relleno/contorno (heroicons)
                          y la etiqueta en negrita marcan la selección. El swap de
                          íconos y el color los maneja el CSS vía la clase .active. */}
                      <span
                        className={"glassnav-icon" + (bounceAt !== null ? " is-bounce" : "")}
                        style={bounceAt !== null ? { animationDelay: `-${bounceAt}ms` } : undefined}
                      >
                        <Out
                          className="glassnav-ico glassnav-ico-out size-[24px]"
                          aria-hidden="true"
                        />
                        <Sol
                          className="glassnav-ico glassnav-ico-sol size-[24px]"
                          aria-hidden="true"
                        />
                      </span>
                      <span
                        className={
                          "glassnav-lbl text-2xs tracking-tight leading-none transition-colors " +
                          (active ? "text-foreground font-bold" : "font-semibold")
                        }
                      >
                        {label}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          </nav>
        </div>
      </div>
    </>
  );
}
