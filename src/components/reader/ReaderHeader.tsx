import { BookOpen, ChevronDown, Flame, SlidersHorizontal, WifiOff } from "lucide-react";

/**
 * Cabecera del lector — fija arriba y a TODO el ancho; al leer se DESLIZA
 * hacia arriba y desaparece (vuelve al subir), a la par que la barra inferior
 * (mismos 600 ms y misma curva).
 *
 * Franja OPACA del color de la página que cubre barra de estado + botones, con
 * un degradado corto debajo. NO volver a una «isla» flotante con huecos a los
 * lados: el número grande del capítulo asomaba por los costados y iOS teñía
 * mal la franja de la hora (el elemento fijo de arriba solo medía el notch).
 *
 * SIN vidrio: nada que recalcular en cada cuadro del scroll; todo es transform.
 *
 * Tres piezas del MISMO material (`.head-chip`) y de 36 px de alto: racha
 * (se ajusta a su número, en línea) · libro|versión · menú (círculo). Van en
 * columnas laterales del MISMO ancho (`--side`: 48 px; 56 con rachas de 2
 * cifras, 64 con 3, 72 con 4), así la pastilla queda centrada en la pantalla; los
 * botones NO se estiran a todo ese ancho. La racha sale siempre (sin sesión,
 * apagada y sin número); sin conexión es una insignia en la esquina del menú.
 */
export function ReaderHeader({
  visible,
  streak,
  todayCompleted,
  bookName,
  chapter,
  versionShort,
  online,
  onStreak,
  onBook,
  onVersion,
  onMenu,
}: {
  visible: boolean;
  streak: number;
  todayCompleted: boolean;
  bookName: string;
  chapter: number;
  versionShort: string;
  online: boolean;
  onStreak: () => void;
  onBook: () => void;
  onVersion: () => void;
  onMenu: () => void;
}) {
  return (
    <header
      data-reader-chrome
      className="reader-head dock-shift fixed top-0 left-0 right-0 md:left-16 lg:left-60 z-20"
      style={{
        // -100% y algo más: el degradado de debajo (::after) también debe salir.
        transform: visible ? "translateY(0)" : "translateY(calc(-100% - 24px))",
        transition: "transform 600ms cubic-bezier(0.4,0,0.2,1)",
      }}
    >
      <div
        className="mx-auto max-w-[430px] md:max-w-[680px] px-4 pb-2"
        style={{ paddingTop: "max(env(safe-area-inset-top), 0.75rem)" }}
      >
        {/* Lados de ANCHO IGUAL (--side) y centro flex-1 que trunca: la pastilla
            queda centrada y un nombre largo nunca pisa los botones. */}
        <div
          className="flex items-center gap-2 min-h-[2.5rem]"
          style={{
            ["--side" as string]:
              streak >= 1000 ? "4.5rem" : streak >= 100 ? "4rem" : streak >= 10 ? "3.5rem" : "3rem",
          }}
        >
          <div className="flex shrink-0 w-[var(--side)] justify-start">
            {/* Racha: número en línea, sin insignia colgando; color de premio
                solo con el día ya leído. */}
            <button
              onClick={onStreak}
              className={
                "head-chip inline-flex items-center justify-center gap-[3px] h-9 min-w-9 px-2 rounded-full font-sans text-callout font-semibold tabular-nums transition-transform active:scale-95 " +
                (todayCompleted ? "text-streak" : "text-muted-foreground")
              }
              aria-label={
                todayCompleted
                  ? `Racha de ${streak} días — hoy completado`
                  : `Racha de ${streak} días — lee hoy para mantenerla`
              }
            >
              <Flame
                className="size-[17px] shrink-0"
                strokeWidth={1.9}
                fill={todayCompleted ? "currentColor" : "none"}
              />
              {streak > 0 && <span className="leading-none">{streak}</span>}
            </button>
          </div>

          <div className="flex-1 min-w-0 flex justify-center">
            {/* Pastilla libro|versión — el diseño de siempre: libro a la
                izquierda, versión con velo primario y costura fina. El nombre
                del libro trunca; capítulo y versión se ven siempre. */}
            <div className="head-chip max-w-full min-w-0 inline-flex items-stretch rounded-full overflow-hidden">
              <button
                onClick={onBook}
                className="min-w-0 inline-flex items-center gap-1.5 pl-2.5 pr-2.5 py-1 transition-colors active:bg-foreground/5"
                aria-label="Elegir libro"
              >
                <BookOpen className="size-3.5 text-primary shrink-0" strokeWidth={2} />
                <span className="min-w-0 inline-flex items-baseline gap-1 font-sans font-semibold text-callout leading-tight tracking-tight">
                  <span className="min-w-0 truncate">{bookName}</span>
                  <span className="shrink-0 text-primary font-normal">{chapter}</span>
                </span>
              </button>
              <button
                onClick={onVersion}
                className="shrink-0 inline-flex items-center gap-0.5 pl-2.5 pr-2.5 py-1 bg-primary/10 border-l border-primary/15 text-primary font-bold text-caption tracking-wide transition-colors active:bg-primary/20"
                aria-label="Cambiar versión bíblica"
              >
                {versionShort}
                <ChevronDown className="size-3 text-primary shrink-0" />
              </button>
            </div>
          </div>

          <div className="flex shrink-0 w-[var(--side)] justify-end">
            <button
              onClick={onMenu}
              aria-label={online ? "Opciones del capítulo" : "Opciones del capítulo (sin conexión)"}
              className="head-chip relative inline-flex items-center justify-center size-9 rounded-full text-foreground/75 transition-transform active:scale-95"
            >
              <SlidersHorizontal className="size-[17px]" strokeWidth={1.9} />
              {/* Sin conexión: insignia en la esquina del propio botón (no
                  ensancha nada ni descentra la pastilla). */}
              {!online && (
                <span
                  role="status"
                  title="Sin conexión"
                  className="absolute -top-1 -left-1.5 size-[18px] grid place-items-center rounded-full bg-muted text-foreground/75 ring-2 ring-background"
                >
                  <WifiOff className="size-[11px]" strokeWidth={2.4} />
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
