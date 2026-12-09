import { useEffect, useSyncExternalStore } from "react";

// Panel de estudio ACOPLADO (PC). En pantallas anchas con mouse, Explorar,
// Comparar y Referencias no tapan el texto como en el teléfono: se acoplan a la
// derecha (ancho --dock-w) y la lectura se corre a la izquierda para dejarles
// sitio. Así se lee y se estudia a la vez (como Logos o los comentarios de un
// documento). Sin velo: el texto sigue vivo (seleccionar otro versículo,
// desplazarse) mientras el panel está abierto.
//
// · `useStudyDockMQ()`: ¿la pantalla admite el panel acoplado?
// · `useStudyDock(active)`: lo anterior + mientras `active`, marca
//   `<html data-study-dock>` (styles.css corre `.app-main` y las piezas fijas
//   `.dock-shift`). Lleva la cuenta: con dos paneles montados a la vez (p. ej.
//   uno saliendo y otro entrando), la marca se quita al irse el último.
//
// Por debajo de 1280 px no cabe texto cómodo (~640 px) + panel (400 px) +
// barra lateral (240 px): ahí siguen siendo ventanas centradas (sheet-desk).

export const STUDY_DOCK_MQ = "(min-width: 1280px) and (hover: hover) and (pointer: fine)";

function subscribe(cb: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia(STUDY_DOCK_MQ);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
function snapshot() {
  return typeof window !== "undefined" && !!window.matchMedia?.(STUDY_DOCK_MQ).matches;
}

/** ¿Pantalla de PC donde los paneles de estudio se acoplan? (servidor: no). */
export function useStudyDockMQ(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}

let mounted = 0;
function syncHtml() {
  if (typeof document === "undefined") return;
  document.documentElement.toggleAttribute("data-study-dock", mounted > 0 && snapshot());
}

/** Devuelve si el panel va acoplado y, mientras `active`, corre la lectura. */
export function useStudyDock(active: boolean): boolean {
  const docked = useStudyDockMQ();
  useEffect(() => {
    if (!active) return;
    mounted++;
    syncHtml();
    return () => {
      mounted--;
      syncHtml();
    };
  }, [active]);
  // Al cruzar el umbral (redimensionar la ventana) se recalcula la marca.
  useEffect(() => {
    if (active) syncHtml();
  }, [active, docked]);
  return docked;
}

/**
 * Esc cierra la hoja (PC) si es la de más arriba: su `.sheet-scrim` es la
 * última del documento. Para las hojas que no pasan por <BottomSheet>
 * (Explorar, Referencias), que lo trae de serie.
 */
export function useEscToClose(
  scrimRef: { current: HTMLElement | null },
  close: () => void,
  active: boolean,
) {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const el = scrimRef.current;
      const scrims = document.querySelectorAll(".sheet-scrim");
      if (!el || scrims[scrims.length - 1] !== el) return;
      e.preventDefault();
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [scrimRef, close, active]);
}
