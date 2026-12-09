// Rótulos al pasar el mouse (PC). Muchos botones de la app son solo un ícono
// (racha, menú del capítulo, cerrar, ‹ ›…) y llevan `aria-label` para lectores
// de pantalla, pero con mouse no había forma de saber qué hacen sin pulsarlos.
// Un único oyente delegado copia `aria-label` a `title` la PRIMERA vez que el
// puntero pasa por encima de un botón sin texto propio (o con una cifra corta,
// como la racha). Sin coste en el arranque ni en el teléfono (no hay hover) y
// sin tocar el HTML del servidor (nada que desajustar al hidratar).

const SELECTOR = 'button[aria-label], a[aria-label], [role="button"][aria-label]';

let installed = false;

export function installHoverTitles() {
  if (installed || typeof window === "undefined") return;
  if (!window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) return;
  installed = true;
  document.addEventListener(
    "mouseover",
    (e) => {
      const el = (e.target as Element | null)?.closest?.(SELECTOR);
      if (!el || el.hasAttribute("title")) return;
      // Con texto visible (más que una cifra corta) el rótulo sobra.
      if ((el.textContent ?? "").trim().length > 3) return;
      const label = el.getAttribute("aria-label");
      if (label) el.setAttribute("title", label);
    },
    { passive: true },
  );
}
