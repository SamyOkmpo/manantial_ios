import { useSyncExternalStore } from "react";

// Modo oscuro REAL (la clase `.dark` de <html>), reactivo. No derivarlo de
// `mode` + matchMedia en el render: con el modo "system", un cambio del sistema
// (claro ↔ oscuro automático del iPhone) no re-renderiza el componente y el valor
// se quedaba viejo (p. ej. resaltados calculados para claro estando en oscuro).
//
// Con useSyncExternalStore (nov. 2026): el servidor no sabe si el sistema está
// en oscuro, así que su valor es `false`; al hidratar React usa ese mismo valor
// y luego pasa al real. Antes el primer render del navegador ya leía `.dark` y
// no coincidía con el HTML del servidor: React avisaba («attributes didn't
// match… won't be patched») y dejaba clases y estilos de claro en la tarjeta
// del versículo (temas de vidrio en oscuro).
function subscribe(onChange: () => void) {
  const obs = new MutationObserver(onChange);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => obs.disconnect();
}
const getSnapshot = () => document.documentElement.classList.contains("dark");
const getServerSnapshot = () => false;

export function useIsDark(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
