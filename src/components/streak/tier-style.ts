import type { CSSProperties } from "react";
import { TIER_META } from "@/lib/achievements";

const CELESTIAL = TIER_META.celestial;

/** Fondo, filo y color del cuadrito/círculo de un logro según el color de su
 *  rareza. Celestial lleva su degradado nacarado (celeste → lavanda → rosa),
 *  QUIETO: sin animación, no gasta batería. Lo usan Constancia y el perfil. */
export function tierTileStyle(hex: string): CSSProperties {
  if (hex === CELESTIAL.hex && CELESTIAL.stops) {
    const [a, b, c] = CELESTIAL.stops;
    const mix = (x: string) => `color-mix(in oklab, ${x} 30%, transparent)`;
    return {
      color: hex,
      background: `linear-gradient(135deg, ${mix(a)}, ${mix(b)}, ${mix(c)})`,
      boxShadow: `inset 0 0 0 1.5px color-mix(in oklab, ${b} 55%, transparent), 0 0 14px -4px color-mix(in oklab, ${c} 60%, transparent)`,
    };
  }
  return {
    color: hex,
    backgroundColor: `color-mix(in oklab, ${hex} 14%, transparent)`,
    boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${hex} 28%, transparent)`,
  };
}

/** Color de las barras de progreso: Celestial va en degradado. */
export function tierBarBackground(hex: string): string {
  if (hex === CELESTIAL.hex && CELESTIAL.stops) {
    return `linear-gradient(90deg, ${CELESTIAL.stops.join(", ")})`;
  }
  return hex;
}

/** Fondo LLENO (ficha de celebración, icono en blanco): del tono claro al
 *  color de la rareza; Celestial con su degradado nacarado. */
export function tierSolidBackground(hex: string): string {
  if (hex === CELESTIAL.hex && CELESTIAL.stops) {
    return `linear-gradient(145deg, ${CELESTIAL.stops.join(", ")})`;
  }
  return `linear-gradient(145deg, color-mix(in oklab, ${hex} 60%, #fff), ${hex})`;
}
