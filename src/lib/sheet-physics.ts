// Física COMÚN de las hojas (nov. 2026, «¿por qué tantos gestos distintos?»).
// Hay tres tipos de hoja —normal (`BottomSheet`), de dos alturas (Explorar,
// reproductor de música) y panel sin velo (acciones del versículo, Escuchar
// capítulo)— y TODAS deciden igual cuándo un arrastre es suyo, cuándo un tirón
// cierra y cuánto hay que bajar. Cambiar aquí cambia todas a la vez.

/** Bajar más de esto (px) desde la posición de reposo cierra / baja un nivel. */
export const DRAG_CLOSE_PX = 80;
/** PC con mouse: las hojas (`BottomSheet`) se muestran como ventana centrada
 *  (styles.css, `.sheet-desk`) y salen fundiéndose, no hacia abajo. */
export const DESK_SHEET_MQ = "(min-width: 1024px) and (hover: hover) and (pointer: fine)";
export const isDeskSheet = () =>
  typeof window !== "undefined" && window.matchMedia(DESK_SHEET_MQ).matches;
/** Un tirón rápido (px/ms en los últimos 100 ms) cierra aunque recorra poco. */
export const FLICK_PX_PER_MS = 0.35;
export const FLICK_MIN_PX = 24;
/** Curvas: rebote al soltar sin cerrar y asentarse en una altura. */
export const SPRING_BACK = "transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)";
export const SETTLE = "transform 0.42s cubic-bezier(0.32, 0.72, 0, 1)";

/** Velocidad del dedo en los ÚLTIMOS ~100 ms (no desde el inicio: un
 *  arrastre que empieza lento y acaba en un tirón también cuenta). */
export function velocityTracker() {
  let pts: { t: number; y: number }[] = [];
  return {
    reset(y: number) {
      pts = [{ t: performance.now(), y }];
    },
    add(y: number) {
      const t = performance.now();
      pts.push({ t, y });
      while (pts.length > 2 && t - pts[0].t > 100) pts.shift();
    },
    /** px/ms (+ = hacia abajo). */
    speed(y: number) {
      const t = performance.now();
      const first = pts[0];
      if (!first) return 0;
      return (y - first.y) / Math.max(t - first.t, 16);
    },
  };
}

/** ¿Bajar `d` px con velocidad `speed` cierra (o baja un nivel)? */
export function shouldClose(d: number, speed: number): boolean {
  return d > DRAG_CLOSE_PX || (d > FLICK_MIN_PX && speed > FLICK_PX_PER_MS);
}
/** ¿Subir `-d` px con velocidad `speed` sube un nivel? (simétrico) */
export function shouldOpen(d: number, speed: number): boolean {
  return -d > DRAG_CLOSE_PX || (-d > FLICK_MIN_PX && -speed > FLICK_PX_PER_MS);
}

/** ¿Hay, entre el toque y el panel, algo desplazado o que necesita el gesto
 *  (deslizador, campo de texto, zona marcada)? Entonces el arrastre es suyo. */
export function blocksSheetDrag(target: EventTarget | null, panel: HTMLElement): boolean {
  let el = target instanceof Element ? target : null;
  while (el && el !== panel) {
    if (
      el.closest(
        "[data-no-sheet-drag], input[type=range], [role=slider], textarea, [contenteditable=true]",
      )
    )
      return true;
    if (el instanceof HTMLElement && el.scrollTop > 0) {
      const oy = getComputedStyle(el).overflowY;
      if (oy === "auto" || oy === "scroll") return true;
    }
    el = el.parentElement;
  }
  return false;
}

/** ¿Puede algo desplazable entre `target` y `panel` moverse con este gesto
 *  (dx/dy del dedo)? Si no, el gesto no tiene a quién desplazar y en iOS
 *  acabaría desplazando la PÁGINA de detrás (encadenamiento de scroll a
 *  través de capas fijas): hay que frenarlo. Campos de texto y deslizadores
 *  nativos cuentan como «sí» (necesitan su gesto). */
export function canScrollInside(
  target: EventTarget | null,
  panel: HTMLElement,
  dx: number,
  dy: number,
): boolean {
  let el = target instanceof Element ? target : null;
  const horizontal = Math.abs(dx) > Math.abs(dy);
  while (el) {
    if (el.matches("input, textarea, select, [contenteditable=true]")) return true;
    if (el instanceof HTMLElement) {
      const cs = getComputedStyle(el);
      if (horizontal) {
        const ox = cs.overflowX;
        if ((ox === "auto" || ox === "scroll") && el.scrollWidth > el.clientWidth + 1) {
          if (dx < 0 ? el.scrollLeft + el.clientWidth < el.scrollWidth - 1 : el.scrollLeft > 0)
            return true;
        }
      } else {
        const oy = cs.overflowY;
        if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight + 1) {
          // Dedo hacia arriba (dy < 0) = el contenido baja.
          if (dy < 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0)
            return true;
        }
      }
    }
    if (el === panel) break;
    el = el.parentElement;
  }
  return false;
}

/** Frena el desplazamiento «a través» de una capa (velo, hoja): un gesto que
 *  no puede desplazar nada dentro de `el` no llega a la página de detrás.
 *  Devuelve la función para soltar los oyentes. */
export function blockScrollThrough(el: HTMLElement): () => void {
  let x0 = 0;
  let y0 = 0;
  const start = (e: TouchEvent) => {
    x0 = e.touches[0]?.clientX ?? 0;
    y0 = e.touches[0]?.clientY ?? 0;
  };
  const move = (e: TouchEvent) => {
    if (!e.cancelable || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - x0;
    const dy = e.touches[0].clientY - y0;
    if (!canScrollInside(e.target, el, dx, dy)) e.preventDefault();
  };
  el.addEventListener("touchstart", start, { passive: true });
  el.addEventListener("touchmove", move, { passive: false });
  return () => {
    el.removeEventListener("touchstart", start);
    el.removeEventListener("touchmove", move);
  };
}

/**
 * Arrastre vertical desde CUALQUIER parte de un panel, con oyentes nativos
 * (el `touchmove` de React es pasivo y no puede frenar el rebote del
 * contenido). Un gesto es de la hoja si lo tocado no está desplazado y es
 * claramente vertical; hacia arriba solo si `canGoUp()` (hojas de dos alturas
 * en su altura media). Devuelve la función para soltar los oyentes.
 */
export function attachVerticalDrag(
  panel: HTMLElement,
  opts: {
    /** Se ignora el toque que empiece dentro de esto (p. ej. el asa propia). */
    ignore?: string;
    canGoUp?: () => boolean;
    /** true = el gesto es de la hoja aunque lo tocado esté desplazado (hojas
     *  de dos alturas en la mediana: arrastrar la lista sube la hoja). */
    ownsGesture?: () => boolean;
    disabled?: () => boolean;
    onStart?: () => void;
    /** dy: px desde el inicio del arrastre (+ = abajo). */
    onMove: (dy: number) => void;
    onEnd: (dy: number, speed: number) => void;
  },
): () => void {
  let x0 = 0;
  let y0 = 0;
  let lastY = 0;
  let mode: "idle" | "pending" | "drag" | "off" = "idle";
  const vel = velocityTracker();
  const onStart = (e: TouchEvent) => {
    mode = "idle";
    if (e.touches.length !== 1) return;
    const t = e.target as Element | null;
    // Desactivada o en una zona con gesto propio: la hoja no se mueve, pero
    // el gesto tampoco debe pasar a la página de detrás.
    if (opts.disabled?.() || (opts.ignore && t?.closest?.(opts.ignore))) {
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
      mode = "off";
      return;
    }
    x0 = e.touches[0].clientX;
    y0 = e.touches[0].clientY;
    if (!opts.ownsGesture?.() && blocksSheetDrag(t, panel)) {
      mode = "off";
      return;
    }
    mode = "pending";
  };
  // Un gesto que no es de la hoja y no puede desplazar nada dentro se frena:
  // si no, iOS desplazaba la página de DETRÁS («deslizo la hoja y se mueve el
  // fondo»). Se decide en el PRIMER movimiento: si ese no se frena, iOS
  // empieza a desplazar y luego ya no se puede cancelar.
  const guard = (e: TouchEvent, dx: number, dy: number) => {
    if (e.cancelable && !canScrollInside(e.target, panel, dx, dy)) e.preventDefault();
  };
  const onMove = (e: TouchEvent) => {
    if (mode === "idle" || e.touches.length !== 1) return;
    const y = e.touches[0].clientY;
    const dx = e.touches[0].clientX - x0;
    const dy = y - y0;
    if (mode === "off") {
      guard(e, dx, dy);
      return;
    }
    if (mode === "pending") {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) {
        guard(e, dx, dy);
        return;
      }
      const up = dy < 0;
      if (Math.abs(dx) > Math.abs(dy) || (up && !opts.canGoUp?.())) {
        mode = "off";
        guard(e, dx, dy);
        return;
      }
      mode = "drag";
      y0 = y;
      vel.reset(y);
      opts.onStart?.();
    }
    vel.add(y);
    lastY = y;
    e.preventDefault();
    e.stopPropagation();
    opts.onMove(y - y0);
  };
  const onEnd = (e: TouchEvent) => {
    const was = mode;
    mode = "idle";
    if (was !== "drag") return;
    const y = e.changedTouches[0]?.clientY || lastY;
    opts.onEnd(y - y0, vel.speed(y));
  };
  panel.addEventListener("touchstart", onStart, { passive: true });
  panel.addEventListener("touchmove", onMove, { passive: false });
  panel.addEventListener("touchend", onEnd);
  panel.addEventListener("touchcancel", onEnd);
  return () => {
    panel.removeEventListener("touchstart", onStart);
    panel.removeEventListener("touchmove", onMove);
    panel.removeEventListener("touchend", onEnd);
    panel.removeEventListener("touchcancel", onEnd);
  };
}

/** Ref ESTABLE (React 19: el ref devuelve su limpieza) con blockScrollThrough,
 *  para capas que no pasan por <BottomSheet>. */
export const scrollGuardRef = (n: HTMLElement | null) => (n ? blockScrollThrough(n) : undefined);
