import { useEffect, useState } from "react";

// Las animaciones de entrada (animate-float-up) deben sonar solo la PRIMERA
// vez que se visita una pantalla en la sesión: re-animar todas las secciones
// en cada vuelta a la pestaña se percibe como un parpadeo constante, no como
// una entrada elegante.
const seenScreens = new Set<string>();

export function useEntranceFloat(screen: string): string {
  const [cls] = useState(() => (seenScreens.has(screen) ? "" : "animate-float-up"));
  useEffect(() => {
    seenScreens.add(screen);
  }, [screen]);
  return cls;
}
