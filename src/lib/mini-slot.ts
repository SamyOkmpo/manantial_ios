import { useSyncExternalStore } from "react";

/**
 * Hueco para la barra mini de música DENTRO del bloque sticky de la barra de
 * pestañas (AppShell). La mini iba `fixed` y la barra `sticky`: en Safari (con
 * su barra de direcciones que se encoge y crece) las dos referencias se mueven
 * distinto y la mini subía unas veces más y otras menos que la barra. Dentro
 * del mismo bloque se mueven como una sola pieza (en la PWA ya iban iguales).
 */
let slot: HTMLElement | null = null;
const listeners = new Set<() => void>();

/** Ref de callback para el hueco (AppShell). */
export function setMiniSlot(el: HTMLElement | null): void {
  if (slot === el) return;
  slot = el;
  listeners.forEach((l) => l());
}

export function useMiniSlot(): HTMLElement | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => slot,
    () => null,
  );
}
