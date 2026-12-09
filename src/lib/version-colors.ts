// Utilidades de color por versión, compartidas por "Comparar versiones" y
// "Lectura paralela": convierten el hex de una versión en fondos/insignias con
// alfa, y las etiquetas de idioma. (La ELECCIÓN del color por versión vive en
// `parallel-reading.ts#versionColor`; aquí solo van las utilidades de pintado.)
import type { CSSProperties } from "react";

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (isNaN(r) || isNaN(g) || isNaN(b)) return `rgba(148,163,184,${alpha})`;
  return `rgba(${r},${g},${b},${alpha})`;
}

/** Insignia de versión: tinte del color de fondo + texto en el color pleno. */
export function badgeStyle(hex: string): CSSProperties {
  return { backgroundColor: hexToRgba(hex, 0.15), color: hex };
}

export const LANG_LABELS: Record<string, string> = {
  es: "Español",
  en: "English",
  he: "עברית · Hebreo",
  el: "Ελληνικά · Griego",
};
