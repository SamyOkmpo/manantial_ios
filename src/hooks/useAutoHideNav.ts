import { useEffect, useSyncExternalStore } from "react";

/**
 * Fuente ÚNICA de visibilidad del "auto-ocultado" (barra inferior + controles
 * del lector). Antes había DOS cálculos paralelos —uno en AppShell (la barra) y
 * otro en el lector (cabecera + píldora + botones)— con acumuladores propios que
 * cruzaban el umbral en frames distintos: por eso a veces la barra se ocultaba y
 * los controles no (o al revés). Aquí vive un solo listener de scroll y un solo
 * estado; todos los consumidores obtienen EXACTAMENTE el mismo valor, así se
 * ocultan y aparecen SIEMPRE juntos.
 *
 * El auto-ocultado solo actúa mientras hay algún "lector" montado (readers > 0);
 * fuera del lector la barra queda siempre visible, como en YouVersion.
 */

let visible = true;
let readers = 0;
let lastY = 0;
let accum = 0;
let lastH = 0;
let ticking = false;
let started = false;
const subs = new Set<() => void>();

function emit() {
  for (const f of subs) f();
}
function setVisible(v: boolean) {
  if (v !== visible) {
    visible = v;
    emit();
  }
}
function clampY() {
  const max = Math.max(document.documentElement.scrollHeight - window.innerHeight, 0);
  return Math.min(Math.max(window.scrollY, 0), max);
}

// Misma lógica estable de siempre: throttle con rAF, se ignora el scroll falso
// del resize de viewport (barra de URL del navegador) y se exige recorrido
// SOSTENIDO antes de alternar, para que no parpadee.
function evaluate() {
  ticking = false;
  const y = clampY();
  // Fuera del lector la barra NUNCA se oculta.
  if (readers === 0) {
    accum = 0;
    lastY = y;
    setVisible(true);
    return;
  }
  if (window.innerHeight !== lastH) {
    lastH = window.innerHeight;
    lastY = y;
    return; // resize del viewport, no un scroll real
  }
  const delta = y - lastY;
  lastY = y;
  if (y < 60) {
    accum = 0;
    setVisible(true);
    return;
  }
  if (delta > 0 !== accum > 0) accum = 0;
  accum += delta;
  if (accum > 36) {
    accum = 0;
    setVisible(false);
  } else if (accum < -28) {
    accum = 0;
    setVisible(true);
  }
}
function onScroll() {
  if (ticking) return;
  ticking = true;
  window.requestAnimationFrame(evaluate);
}
function resync() {
  if (document.visibilityState !== "visible") return;
  // Igual que showNav (abajo): la posición se toma en el siguiente cuadro.
  // `pageshow` llega en plena carga y leer scrollHeight ahí forzaba la
  // maquetación antes de tiempo.
  showNav();
}
function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  lastH = window.innerHeight;
  window.addEventListener("scroll", onScroll, { passive: true });
  // Al volver del segundo plano (PWA) el scroll conocido puede ser basura:
  // resincroniza y deja todo visible.
  window.addEventListener("pageshow", resync);
  document.addEventListener("visibilitychange", resync);
}

function subscribe(cb: () => void) {
  start();
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
}

/** Fuerza TODO visible y resincroniza (cambio de capítulo, re-anclaje PWA, nav). */
let resyncFrame = 0;

export function showNav() {
  accum = 0;
  setVisible(true);
  if (typeof window === "undefined" || resyncFrame) return;
  // La posición se toma en el siguiente cuadro: leer scrollHeight en pleno
  // montaje obligaba a calcular la maquetación antes de tiempo (se veía en el
  // arranque de gama baja). Un scroll antes de ese cuadro no puede ocultar la
  // barra: hace falta recorrido sostenido.
  resyncFrame = requestAnimationFrame(() => {
    resyncFrame = 0;
    lastY = clampY();
    lastH = window.innerHeight;
    accum = 0;
  });
}

/** Devuelve la visibilidad compartida. La usa la barra inferior (AppShell). */
export function useAutoHideNav() {
  return useSyncExternalStore(
    subscribe,
    () => visible,
    () => true,
  );
}

/**
 * Igual que useAutoHideNav, pero además ACTIVA el auto-ocultado mientras el
 * componente (el lector) esté montado. Al montar/desmontar deja todo visible.
 */
export function useReaderAutoHide() {
  useEffect(() => {
    readers += 1;
    showNav();
    return () => {
      readers -= 1;
      if (readers === 0) {
        accum = 0;
        setVisible(true);
      }
    };
  }, []);
  return useAutoHideNav();
}
