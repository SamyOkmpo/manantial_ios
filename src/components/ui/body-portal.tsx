import type { ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Pinta a sus hijos directamente en <body>. Para capas a pantalla completa
 * (celebraciones) que se abren desde dentro de una página: así no heredan su
 * material (`.glass-surface` convierte `bg-card` en un tinte translúcido sin
 * desenfoque) ni quedan atrapadas en su contexto de apilamiento (la barra de
 * pestañas salía por encima aunque la capa tuviera z-[120]).
 * Solo se monta en el cliente (tras una acción), así que no afecta al SSR.
 */
export function BodyPortal({ children }: { children: ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(children, document.body);
}
