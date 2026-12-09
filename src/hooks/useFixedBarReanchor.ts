import { useEffect, useRef, type RefObject } from "react";

/**
 * WebKit (iOS, PWA instalada) a veces desincroniza los elementos
 * `position: fixed` del viewport real cuando el teclado en pantalla
 * aparece/desaparece o la app vuelve de segundo plano: el elemento queda
 * anclado a un "fondo" que ya no es el real y aparece flotando a media
 * pantalla. Fuerza un reflow + un empujón de scroll de ±1px (demasiado
 * pequeño para verse, suficiente para re-anclar) cada vez que el visual
 * viewport cambia, la página vuelve a ser visible, o cambia la orientación.
 */
export function useFixedBarReanchor(ref: RefObject<HTMLElement | null>, onVisible?: () => void) {
  const onVisibleRef = useRef(onVisible);
  onVisibleRef.current = onVisible;

  useEffect(() => {
    let raf = 0;
    const reanchor = () => {
      if (document.visibilityState !== "visible") return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = ref.current;
        if (el) {
          const prev = el.style.display;
          el.style.display = "none";
          void el.offsetHeight;
          el.style.display = prev;
        }
        // El empujón de scroll debe ir hacia donde SÍ queda recorrido: en el
        // tope inferior (donde el bug aparecía — barra flotando sobre el fin de
        // capítulo) un scrollBy(+1) está topado y el re-anclaje quedaba a
        // medias. Empujamos primero en la dirección disponible y volvemos.
        const doc = document.documentElement;
        const max = Math.max(doc.scrollHeight - window.innerHeight, 0);
        const atBottom = window.scrollY >= max - 1;
        const dir = atBottom ? -1 : 1;
        window.scrollBy(0, dir);
        window.scrollBy(0, -dir);
      });
    };
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      onVisibleRef.current?.();
      reanchor();
    };
    const vv = window.visualViewport;
    vv?.addEventListener("resize", reanchor);
    window.addEventListener("pageshow", onVisibility);
    window.addEventListener("orientationchange", reanchor);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelAnimationFrame(raf);
      vv?.removeEventListener("resize", reanchor);
      window.removeEventListener("pageshow", onVisibility);
      window.removeEventListener("orientationchange", reanchor);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [ref]);
}
