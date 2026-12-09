import { useSyncExternalStore } from "react";
import {
  subscribe,
  getSnapshot,
  getServerSnapshot,
  subscribeSwitcher,
  isSwitcherOpen,
  type TabsState,
} from "@/lib/reading-tabs";

/**
 * Estado reactivo de las pestañas de lectura. Los mutadores viven en
 * `@/lib/reading-tabs` y se importan directamente donde se necesiten
 * (lector, conmutador); este hook solo expone la lectura del estado.
 */
export function useReadingTabs(): TabsState {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

const countSnapshot = () => getSnapshot().tabs.length;
const countServerSnapshot = () => 0;

/**
 * Solo el NÚMERO de pestañas (insignia del botón del lector). Un primitivo:
 * React no re-renderiza mientras no cambie, aunque cambien posiciones o
 * miniaturas — con useReadingTabs() el lector entero se re-renderizaba cada vez
 * que se guardaba la posición al dejar de desplazarse.
 */
export function useReadingTabCount(): number {
  return useSyncExternalStore(subscribe, countSnapshot, countServerSnapshot);
}

/** ¿Está abierto el conmutador? (ver `setSwitcherOpen` en reading-tabs). */
export function useSwitcherOpen(): boolean {
  return useSyncExternalStore(subscribeSwitcher, isSwitcherOpen, () => false);
}
