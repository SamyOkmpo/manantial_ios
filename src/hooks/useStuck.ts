import { useCallback, useRef, useState } from "react";

/**
 * ¿Está PEGADA arriba una barra `sticky`? Se coloca un centinela de 1px justo
 * antes de la barra (`<div ref={sentinelRef} aria-hidden className="h-px -mb-px" />`):
 * cuando sale del viewport por arriba, la barra está pegada.
 *
 * Lo usan las barras fijas con `.aurora-sticky` (styles.css): en el tema aurora
 * son transparentes en reposo y solo ponen tinte + blur pegadas — un tinte
 * permanente se veía como una franja plana más oscura sobre el fondo ambiental.
 */
export function useStuck() {
  const [stuck, setStuck] = useState(false);
  const ioRef = useRef<IntersectionObserver | null>(null);
  const sentinelRef = useCallback((el: HTMLDivElement | null) => {
    ioRef.current?.disconnect();
    ioRef.current = null;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) =>
      setStuck(!e.isIntersecting && e.boundingClientRect.top < 0),
    );
    io.observe(el);
    ioRef.current = io;
  }, []);
  return { sentinelRef, stuck };
}
