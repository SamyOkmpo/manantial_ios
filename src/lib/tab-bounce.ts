/**
 * Rebote del ícono al tocar una pestaña de la barra inferior (como iOS:
 * se hunde y salta un poco por encima de su tamaño antes de asentarse).
 *
 * Cada página pinta su propio AppShell, así que al navegar la barra se monta
 * de nuevo a mitad del rebote. Se recuerda qué pestaña se tocó y cuándo: la
 * barra nueva sigue la animación donde iba (retraso negativo), sin cortes.
 */

export const TAB_BOUNCE_MS = 600;
export const BAR_BOUNCE_MS = 520;

let last: { to: string; t: number; tapX: string } | null = null;

/** Llamar en el toque: arranca el rebote en el ícono tocado. */
export function startTabBounce(to: string, icon: HTMLElement | null) {
  const bar = icon?.closest<HTMLElement>(".glassnav") ?? null;
  // La barra se aplasta desde la pestaña tocada (transform-origin), no desde
  // el centro: se siente «empujada» donde está el dedo.
  let tapX = "50%";
  if (icon && bar) {
    const ib = icon.getBoundingClientRect();
    const bb = bar.getBoundingClientRect();
    if (bb.width > 0)
      tapX = `${(((ib.left + ib.width / 2 - bb.left) / bb.width) * 100).toFixed(1)}%`;
  }
  last = { to, t: performance.now(), tapX };
  if (!icon) return;
  icon.classList.remove("is-bounce");
  // Reiniciar la animación si ya estaba (toques seguidos).
  void icon.offsetWidth;
  icon.classList.add("is-bounce");
  // Dos animaciones (resorte y saltito): se quita al acabar la MÁS larga.
  const end = (e: AnimationEvent) => {
    if (e.animationName !== "tab-pop") return;
    icon.classList.remove("is-bounce");
    icon.removeEventListener("animationend", end);
  };
  icon.addEventListener("animationend", end);
  // La barra entera también rebota (más suave), como la de iOS.
  if (bar) {
    bar.style.setProperty("--tap-x", tapX);
    bar.classList.remove("is-bar-bounce");
    void bar.offsetWidth;
    bar.classList.add("is-bar-bounce");
    const done = (e: AnimationEvent) => {
      if (e.target !== bar) return;
      bar.classList.remove("is-bar-bounce");
      bar.removeEventListener("animationend", done);
    };
    bar.addEventListener("animationend", done);
  }
}

/** Punto de la barra desde el que rebota (para la barra de la página nueva). */
export function barBounceOrigin(): string {
  return last?.tapX ?? "50%";
}

/** Milisegundos ya transcurridos del rebote de la barra (cualquier pestaña). */
export function barBounceElapsed(): number | null {
  if (!last || typeof performance === "undefined") return null;
  const e = performance.now() - last.t;
  return e < BAR_BOUNCE_MS ? e : null;
}

/** Milisegundos ya transcurridos del rebote de esta pestaña, o null. */
export function tabBounceElapsed(to: string): number | null {
  if (!last || last.to !== to || typeof performance === "undefined") return null;
  const e = performance.now() - last.t;
  return e < TAB_BOUNCE_MS ? e : null;
}
