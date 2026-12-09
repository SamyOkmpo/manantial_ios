import { useEffect, useLayoutEffect } from "react";

/**
 * useLayoutEffect en el navegador, useEffect en SSR (donde useLayoutEffect
 * emite warning). Para estado que debe corregirse ANTES del primer pintado
 * del cliente (saludo por hora local, respaldos de localStorage): la página
 * hidrata con el markup del servidor y se re-renderiza en el mismo frame,
 * sin el parpadeo visible que produce un useEffect normal.
 */
export const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;
