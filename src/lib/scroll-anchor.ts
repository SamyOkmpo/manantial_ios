// Ancla de lectura dentro de un contenedor con scroll propio (columnas y
// Intercalado de la Lectura paralela): el primer versículo visible y el desfase
// de su borde superior respecto al borde del contenedor. Restaurar por versículo
// (no por píxeles) cae en el mismo sitio aunque cambie la altura del texto.

export type ScrollAnchor = { v: number; off: number };

/** Primer versículo (elemento `[attr]`) cuyo texto sigue visible arriba. */
export function readAnchor(scroller: HTMLElement, attr: string): ScrollAnchor | null {
  const top = scroller.getBoundingClientRect().top;
  for (const el of Array.from(scroller.querySelectorAll<HTMLElement>(`[${attr}]`))) {
    const r = el.getBoundingClientRect();
    if (r.bottom > top + 1) {
      const v = Number(el.getAttribute(attr));
      return Number.isFinite(v) ? { v, off: Math.round(r.top - top) } : null;
    }
  }
  return null;
}

function applyAnchor(scroller: HTMLElement, attr: string, a: ScrollAnchor): boolean {
  const el = scroller.querySelector<HTMLElement>(`[${attr}="${a.v}"]`);
  if (!el) return false;
  const delta = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - a.off;
  if (Math.abs(delta) >= 1)
    scroller.scrollTop = Math.max(0, Math.round(scroller.scrollTop + delta));
  return true;
}

/**
 * Lleva el contenedor al ancla y la mantiene fija mientras el texto termina de
 * asentarse (mapa de párrafos, fuentes): un ResizeObserver la reaplica hasta
 * que el usuario toca/desplaza o pasan unos segundos. Devuelve `stop`.
 */
export function restoreAnchor(scroller: HTMLElement, attr: string, a: ScrollAnchor): () => void {
  applyAnchor(scroller, attr, a);
  if (typeof ResizeObserver === "undefined") return () => {};
  const content = scroller.firstElementChild ?? scroller;
  let raf = 0;
  const ro = new ResizeObserver(() => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => applyAnchor(scroller, attr, a));
  });
  const events = ["touchstart", "wheel", "pointerdown", "keydown"] as const;
  const stop = () => {
    ro.disconnect();
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    for (const ev of events) scroller.removeEventListener(ev, stop);
  };
  const timer = setTimeout(stop, 2500);
  for (const ev of events) scroller.addEventListener(ev, stop, { passive: true });
  ro.observe(content);
  return stop;
}
