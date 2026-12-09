import { useSyncExternalStore } from "react";
import { isNativeApp } from "@/lib/native";

const subscribe = () => () => {};

/**
 * ¿Corre dentro de la app nativa (Capacitor)? Con `useSyncExternalStore` el
 * servidor (y el HTML prerenderizado) dicen «no» y el cliente corrige tras
 * hidratar, sin desajuste de hidratación.
 */
export function useIsNativeApp(): boolean {
  return useSyncExternalStore(subscribe, isNativeApp, () => false);
}
