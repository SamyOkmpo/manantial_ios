import { useCallback, useMemo, useRef, type TouchEvent as ReactTouchEvent } from "react";
import {
  SPRING_BACK,
  attachVerticalDrag,
  isDeskSheet,
  shouldClose,
  velocityTracker,
} from "@/lib/sheet-physics";

// Salida animada de las hojas inferiores. Antes TODAS se desmontaban de golpe
// al cerrarlas (entraban con animación y salían con un corte seco). La hoja baja
// deslizándose y el velo oscuro se apaga; cuando termina se llama a `onClose`
// (que desmonta la hoja). Solo transform + background-color con la Web
// Animations API (compositor), y `fill: "forwards"` para que no reaparezca un
// cuadro antes de desmontarse.
//
// `keepScrim`: para PASAR de una hoja a otra (libros → capítulos): solo baja el
// panel y el velo se queda, porque la hoja siguiente trae el suyo igual.
//
// `grabProps`: arrastrar el asa (o la cabecera) hacia abajo mueve la hoja con el
// dedo; al soltar más de DRAG_CLOSE_PX la cierra, si no vuelve con un rebote.
// Lo usa <SheetGrabber> de <BottomSheet> (src/components/ui/bottom-sheet.tsx).

const EXIT_MS = 260;
const EXIT_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
export type SheetController<P extends HTMLElement = HTMLDivElement> = ReturnType<
  typeof useSheetExit<P>
>;

export function useSheetExit<P extends HTMLElement = HTMLDivElement>(onClose: () => void) {
  const panelRef = useRef<P | null>(null);
  const scrimRef = useRef<HTMLDivElement | null>(null);
  const leaving = useRef(false);
  /** Lo que se hace apenas la hoja empieza a irse (devolver la franja de la hora, ver BottomSheet). */
  const onLeave = useRef<(() => void) | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const dismiss = useCallback((then?: () => void, opts?: { keepScrim?: boolean }) => {
    const done = () => {
      leaving.current = false;
      (then ?? onCloseRef.current)();
    };
    if (leaving.current) return;
    const panel = panelRef.current;
    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!panel || reduce || typeof panel.animate !== "function") {
      done();
      return;
    }
    leaving.current = true;
    const scrim = scrimRef.current;
    if (scrim) scrim.style.pointerEvents = "none";
    // Desde donde esté AHORA (si aún corre la animación de entrada o se está
    // arrastrando, sin salto).
    const from = getComputedStyle(panel).transform;
    panel.style.transition = "none";
    // En PC (ventana centrada) se funde en su sitio; en el teléfono baja.
    // Acoplado a la derecha (panel de estudio, study-dock.ts): sale hacia la
    // derecha con `translate` (el `transform` lo fija el CSS del acople).
    const exit = panel.closest("[data-docked]")
      ? panel.animate(
          [
            { opacity: 1, translate: "0 0" },
            { opacity: 0, translate: "28px 0" },
          ],
          { duration: 180, easing: "ease-out", fill: "forwards" },
        )
      : isDeskSheet()
        ? panel.animate(
            [
              { opacity: 1, transform: "none" },
              { opacity: 0, transform: "translateY(10px) scale(0.985)" },
            ],
            { duration: 180, easing: "ease-out", fill: "forwards" },
          )
        : panel.animate(
            [
              { transform: from === "none" ? "translateY(0)" : from },
              { transform: "translateY(calc(100% + 24px))" },
            ],
            { duration: EXIT_MS, easing: EXIT_EASE, fill: "forwards" },
          );
    if (scrim && !opts?.keepScrim) {
      // La franja de la hora vuelve a su color en el mismo momento en que el velo empieza a irse.
      onLeave.current?.();
      scrim.classList.add("is-leaving");
      // El color del velo va en --scrim (styles.css, .sheet-scrim: degradado
      // que se funde bajo la isla). Velos sin ella siguen con background-color.
      const tone = getComputedStyle(scrim).getPropertyValue("--scrim").trim();
      scrim.animate(
        tone
          ? [{ "--scrim": tone }, { "--scrim": "rgba(0, 0, 0, 0)" }]
          : [
              { backgroundColor: getComputedStyle(scrim).backgroundColor },
              { backgroundColor: "rgba(0, 0, 0, 0)" },
            ],
        { duration: EXIT_MS, easing: "ease-out", fill: "forwards" },
      );
    }
    exit.finished.then(done, done);
  }, []);

  // Arrastre del asa. Los toques no burbujean al lector de detrás.
  const dragY = useRef<number | null>(null);
  const grabVel = useRef(velocityTracker());
  const grabProps = useMemo(
    () => ({
      onTouchStart: (e: ReactTouchEvent) => {
        if (leaving.current) return;
        dragY.current = e.touches[0].clientY;
        grabVel.current.reset(dragY.current);
        const el = panelRef.current;
        if (el) el.style.transition = "none";
      },
      onTouchMove: (e: ReactTouchEvent) => {
        if (dragY.current === null) return;
        e.stopPropagation();
        grabVel.current.add(e.touches[0].clientY);
        const d = Math.max(0, e.touches[0].clientY - dragY.current);
        const el = panelRef.current;
        if (el) el.style.transform = `translateY(${d}px)`;
      },
      onTouchEnd: (e: ReactTouchEvent) => {
        if (dragY.current === null) return;
        const d = e.changedTouches[0].clientY - dragY.current;
        dragY.current = null;
        const el = panelRef.current;
        if (!el) return;
        if (shouldClose(d, grabVel.current.speed(e.changedTouches[0].clientY))) {
          dismiss();
          return;
        }
        el.style.transition = "transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)";
        el.style.transform = "translateY(0)";
      },
    }),
    [dismiss],
  );

  /**
   * Arrastre desde CUALQUIER parte del panel (como las hojas de iOS), no solo
   * desde el asa: si lo tocado no está desplazado (lista ya arriba del todo) y
   * el dedo va hacia abajo, la hoja sigue al dedo. Oyentes nativos: el
   * `touchmove` debe poder llamar a preventDefault (en React es pasivo) para
   * que el contenido no rebote mientras baja la hoja. Lo monta <BottomSheet>.
   */
  const attachPanelDrag = useCallback(
    (panel: HTMLElement) =>
      attachVerticalDrag(panel, {
        // El asa ya tiene su propio arrastre (grabProps).
        ignore: ".sheet-grabber",
        disabled: () => leaving.current,
        onStart: () => {
          panel.style.transition = "none";
        },
        onMove: (dy) => {
          panel.style.transform = `translateY(${Math.max(0, dy)}px)`;
        },
        onEnd: (dy, speed) => {
          if (shouldClose(dy, speed)) {
            dismiss();
            return;
          }
          panel.style.transition = SPRING_BACK;
          panel.style.transform = "translateY(0)";
        },
      }),
    [dismiss],
  );

  return { panelRef, scrimRef, dismiss, grabProps, attachPanelDrag, onLeave };
}
