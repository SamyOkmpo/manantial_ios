import { useEffect, useId, useRef, type ReactNode } from "react";
import { Loader2, Music2, Play } from "lucide-react";
import { haptic } from "@/lib/haptics";
import { RING_C, RING_R, musicActions, type NowPlaying } from "@/lib/music-dock";

/**
 * La música dentro del riel del lector (en vez de una barra mini apilada).
 *
 * - `RailMusicCover`: portada redonda con aro de progreso en el hueco
 *   izquierdo del riel. Tocar = pausar/seguir; mantener = abrir el reproductor.
 * - `RailCenter`: mientras SUENA la música, el hueco central muestra solo la
 *   canción (título + pista) en lugar de ‹ 3 / 21 ›; en pausa, o sin música,
 *   vuelve ‹ 3 / 21 ›. Tocar el título abre el reproductor; deslizarlo cambia
 *   de canción. Con ‹ 3 / 21 › a la vista, deslizar el riel no toca la música.
 * - Sin tinte de la portada (nov. 2026): con portadas rojas/naranjas teñía el
 *   vidrio entero y el riel se veía sucio. La música se nota en la portadita
 *   con su aro (del color de la portada) y en el título; el vidrio es el de la barra.
 *
 * Nada se anima de forma continua DENTRO del riel (lleva backdrop-filter, y lo
 * que se mueve dentro obliga a recalcularlo): el aro lo repinta el reproductor
 * dos veces por segundo y el resto son transiciones cortas al cambiar algo.
 */

const LONG_PRESS_MS = 420;
const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

export function RailMusicCover({ np }: { np: NowPlaying }) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const press = useRef<{ x: number; y: number; timer: number; fired: boolean } | null>(null);

  // Aro del COLOR DE LA CANCIÓN: se pinta con la propia portada muy
  // desenfocada (patrón SVG). Las miniaturas de YouTube no dan permiso CORS
  // para leer sus píxeles en un canvas; así el color sale sin leerlos.
  const uid = useId().replace(/:/g, "");
  const patId = `mp-ring-pat-${uid}`;
  const filterId = `mp-ring-tint-${uid}`;
  const cancel = () => {
    if (press.current) window.clearTimeout(press.current.timer);
  };
  useEffect(() => cancel, []);

  return (
    <button
      ref={btnRef}
      type="button"
      onPointerDown={(e) => {
        cancel();
        const p = { x: e.clientX, y: e.clientY, timer: 0, fired: false };
        p.timer = window.setTimeout(() => {
          p.fired = true;
          haptic("medium");
          musicActions()?.open(btnRef.current?.closest<HTMLElement>(".reader-glass") ?? null);
        }, LONG_PRESS_MS);
        press.current = p;
      }}
      onPointerMove={(e) => {
        const p = press.current;
        if (p && !p.fired && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) cancel();
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => {
        if (press.current?.fired) {
          press.current = null;
          return;
        }
        haptic("light");
        musicActions()?.toggle();
      }}
      aria-label={
        np.playing
          ? `Pausar música: ${np.title}. Mantén pulsado para abrir el reproductor`
          : `Reproducir música: ${np.title}. Mantén pulsado para abrir el reproductor`
      }
      className="rail-cover relative grid place-items-center size-9 shrink-0 rounded-full select-none transition-transform active:scale-95"
    >
      <svg className="absolute inset-0 size-9 -rotate-90" viewBox="0 0 36 36" aria-hidden="true">
        {np.thumb && (
          <defs>
            <filter id={filterId} x="0" y="0" width="36" height="36" filterUnits="userSpaceOnUse">
              <feGaussianBlur stdDeviation="7" edgeMode="duplicate" />
              <feColorMatrix type="saturate" values="1.7" />
            </filter>
            <pattern id={patId} patternUnits="userSpaceOnUse" width="36" height="36">
              <image
                href={np.thumb}
                x="0"
                y="0"
                width="36"
                height="36"
                preserveAspectRatio="xMidYMid slice"
                filter={`url(#${filterId})`}
              />
            </pattern>
          </defs>
        )}
        <circle
          cx="18"
          cy="18"
          r={RING_R}
          fill="none"
          strokeWidth="2"
          className="stroke-foreground/10"
        />
        <circle
          data-mp-ring
          cx="18"
          cy="18"
          r={RING_R}
          fill="none"
          strokeLinecap="round"
          className={np.thumb ? undefined : "stroke-primary"}
          stroke={np.thumb ? `url(#${patId})` : undefined}
          strokeWidth="2.5"
          style={{ strokeDasharray: RING_C, strokeDashoffset: RING_C }}
        />
      </svg>
      <span className="rail-cover-art relative grid place-items-center size-[27px] overflow-hidden rounded-full bg-muted">
        {np.thumb ? (
          <img src={np.thumb} alt="" decoding="async" className="size-full object-cover" />
        ) : np.loading ? (
          <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
        ) : (
          <Music2 className="size-3.5 text-muted-foreground" />
        )}
        {/* En pausa: portada atenuada con el ▶ encima (sin animación continua). */}
        <span
          className={
            "absolute inset-0 grid place-items-center bg-black/40 transition-opacity duration-200 " +
            (!np.playing && !np.loading && !np.error ? "opacity-100" : "opacity-0")
          }
        >
          <Play className="size-3 text-white fill-current ml-px" strokeWidth={0} />
        </span>
      </span>
    </button>
  );
}

/**
 * Hueco central del riel: ‹ 3 / 21 › (children) o, MIENTRAS SUENA la música,
 * el título de la canción ENCIMA de ese mismo hueco (flechas incluidas): la
 * pastilla mide siempre lo mismo y música y capítulo no se mezclan. Al pausar
 * (tocar la portada) o quitar la música vuelve ‹ 3 / 21 ›.
 */
export function RailCenter({
  np,
  shown,
  children,
}: {
  np: NowPlaying;
  /** Mientras suena la música: el título en lugar de ‹ 3 / 21 ›. */
  shown: boolean;
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  // Deslizar el título = cambiar de canción (como la mini). Solo se escribe
  // transform en el DOM mientras el dedo se mueve.
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    t: number;
    axis: "x" | "y" | null;
    dx: number;
  } | null>(null);
  const place = (x: number, ms: number) => {
    const el = trackRef.current;
    if (!el) return;
    el.style.transition = ms ? `transform ${ms}ms ${EASE}, opacity ${ms}ms ease` : "none";
    el.style.transform = `translateX(${x}px)`;
    el.style.opacity = String(1 - Math.min(Math.abs(x) / 140, 0.6));
  };

  const onDown = (e: React.PointerEvent) => {
    if (!shown) return;
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      t: performance.now(),
      axis: null,
      dx: 0,
    };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      d.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? "x" : "y";
      if (d.axis === "x") {
        // En el MISMO elemento que escucha (capturar en un ancestro desviaba
        // los movimientos siguientes fuera de estos manejadores).
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* noop */
        }
      }
    }
    if (d.axis !== "x") return;
    // En los extremos de la lista, con resistencia.
    const edge = (dx < 0 && !np.hasNext) || (dx > 0 && !np.hasPrev);
    d.dx = edge ? dx * 0.3 : dx;
    place(d.dx, 0);
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== e.pointerId) return;
    if (!d.axis) {
      // Toque: abre el reproductor creciendo desde el riel.
      musicActions()?.open(rootRef.current?.closest<HTMLElement>(".reader-glass") ?? null);
      return;
    }
    if (d.axis !== "x") return;
    const v = d.dx / Math.max(1, performance.now() - d.t);
    const forward = d.dx < 0;
    const can = forward ? np.hasNext : np.hasPrev;
    const w = (titleRef.current?.offsetWidth ?? 120) * 0.7;
    if (can && (Math.abs(d.dx) > 36 || Math.abs(v) > 0.45)) {
      haptic("light");
      place(forward ? -w : w, 180);
      window.setTimeout(() => {
        const a = musicActions();
        if (forward) a?.next();
        else a?.prev();
        // La nueva entra desde el otro lado.
        place(forward ? w : -w, 0);
        requestAnimationFrame(() => requestAnimationFrame(() => place(0, 260)));
      }, 180);
    } else {
      place(0, 260);
    }
  };
  const onCancel = () => {
    drag.current = null;
    place(0, 200);
  };

  return (
    // ‹ capítulo › en flujo (marca el ancho) y el título ENCIMA, del mismo
    // ancho: el riel nunca cambia de tamaño al mostrar u ocultar la canción.
    <div ref={rootRef} className="relative inline-flex items-center">
      <div
        ref={navRef}
        className="inline-flex items-center gap-0.5 transition-[opacity,transform] duration-200"
        style={{
          opacity: shown ? 0 : 1,
          transform: shown ? "scale(0.96)" : "none",
          pointerEvents: shown ? "none" : undefined,
        }}
        inert={shown || undefined}
      >
        {children}
      </div>
      <div
        ref={titleRef}
        className="absolute inset-0 overflow-hidden rounded-full touch-pan-y cursor-pointer select-none transition-[opacity,transform] duration-200"
        style={{
          opacity: shown ? 1 : 0,
          transform: shown ? "none" : "scale(0.96)",
          pointerEvents: shown ? undefined : "none",
        }}
        aria-hidden={!shown || undefined}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
      >
        <div
          ref={trackRef}
          className="flex h-full flex-col items-center justify-center px-3 text-center"
          role="button"
          aria-label={`${np.title}. Abrir reproductor`}
          aria-live="polite"
        >
          <p className="w-full truncate text-label font-semibold leading-tight text-foreground">
            {np.title}
          </p>
          <p className="w-full truncate text-2xs leading-tight text-muted-foreground">{np.sub}</p>
        </div>
      </div>
    </div>
  );
}
