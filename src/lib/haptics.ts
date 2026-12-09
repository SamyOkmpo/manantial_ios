/**
 * Háptica (vibración) — Fase 1.
 *
 * Una capa fina sobre `navigator.vibrate`. En Android/Chrome (incluida la PWA
 * instalada) da vibración real; en iPhone (iOS 18+) un interruptor nativo
 * oculto da un toque (ver `iosTick`); donde no hay nada, no hace nada (nunca
 * lanza). El objetivo es que el CÓDIGO de la app
 * exprese la INTENCIÓN ("esto fue un toque", "esto fue un éxito") en un solo
 * lugar, para poder ajustar los patrones —o enchufar háptica nativa de iOS el
 * día que exista— sin tocar cada componente.
 *
 * Se llama desde manejadores de eventos de usuario (tap, submit): el gesto
 * previo es lo que permite vibrar. No depende de "prefers-reduced-motion"
 * (esa preferencia es sobre movimiento en pantalla, no sobre el tacto), pero
 * si algún día se quiere respetar, este es el único punto a cambiar.
 */

export type HapticKind =
  | "light" // toque ligero: tabs, botones, chips, abrir/cerrar hojas
  | "medium" // acción con algo de peso: guardar, enviar
  | "success" // logro, racha completada, favorito añadido
  | "warning"; // algo que pide atención / se deshace

// Patrones en milisegundos (número = un pulso; array = pulso/pausa/pulso…).
// Nov. 2026: antes 8/14 ms. Muchos motores de Android (Samsung sobre todo)
// ignoran pulsos de menos de ~20 ms y no vibraba nada, ni el interruptor de
// Perfil. Solo afecta a Android: iPhone usa el interruptor nativo (un pulso).
const PATTERNS: Record<HapticKind, number | number[]> = {
  light: 25,
  medium: 35,
  success: [30, 50, 40],
  warning: [40, 70, 40],
};

function canVibrate(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
}

// iPhone (Safari 18+): no hay `navigator.vibrate`, pero el interruptor nativo
// (`<input type="checkbox" switch>`) da un toque háptico al cambiar. Se crea un
// <label> oculto con el interruptor DENTRO, se «pulsa» y se quita, todo en el
// mismo gesto. Es la receta conocida que funciona (p. ej. la librería
// ios-haptics); la anterior (input y label sueltos, fuera de pantalla con
// pointer-events: none) no vibraba en iOS 26. Además hay que llamarlo desde un
// CLIC: en iOS el «gesto del usuario» llega al soltar, no en pointerdown.
// Solo un pulso (sin patrones).
let clickGuard = false;
function iosTick(): void {
  if (typeof document === "undefined") return;
  // Si el toque ya cae en un <label> del interruptor oculto, el propio toque
  // vibra (HapticSwitch): no repetir.
  const ev = (window as Window & { event?: Event }).event;
  const t = ev?.target as Element | null | undefined;
  if (t?.closest?.(`label[for="${HAPTIC_SWITCH_ID}"]`)) return;
  if (!clickGuard) {
    clickGuard = true;
    // Ese clic sintético NO debe llegar a nadie más: los detectores de «tocar
    // fuera» (hoja de acciones del lector, lectura paralela…) lo tomaban por un
    // toque fuera de la hoja. En `window` y en captura = antes que nadie;
    // cortar la propagación no impide que el interruptor cambie (y vibre).
    window.addEventListener(
      "click",
      (e) => {
        const t = e.target as HTMLElement | null;
        if (t && t.closest?.("[data-haptic-switch]")) e.stopImmediatePropagation();
      },
      { capture: true },
    );
  }
  const label = document.createElement("label");
  label.setAttribute("data-haptic-switch", "");
  label.setAttribute("aria-hidden", "true");
  label.style.display = "none";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.setAttribute("switch", "");
  input.tabIndex = -1;
  label.appendChild(input);
  document.head.appendChild(label);
  try {
    label.click();
  } finally {
    label.remove();
  }
}
const isIOS =
  typeof navigator !== "undefined" &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

const LS_HAPTICS = "manantial.haptics";

/** id del interruptor oculto (HapticSwitch, en __root). Un `<label htmlFor>`
 *  con este id convierte el toque del usuario en vibración en iOS 26. */
export const HAPTIC_SWITCH_ID = "manantial-haptic-switch";

const prefListeners = new Set<(on: boolean) => void>();
export function onHapticsPrefChange(fn: (on: boolean) => void): () => void {
  prefListeners.add(fn);
  return () => prefListeners.delete(fn);
}
let enabledCache: boolean | null = null;

/** Preferencia del usuario (Perfil → Vibración). Encendida por defecto. */
export function hapticsEnabled(): boolean {
  if (enabledCache !== null) return enabledCache;
  try {
    enabledCache = localStorage.getItem(LS_HAPTICS) !== "off";
  } catch {
    enabledCache = true;
  }
  return enabledCache;
}

export function setHapticsEnabled(on: boolean): void {
  enabledCache = on;
  prefListeners.forEach((fn) => fn(on));
  try {
    localStorage.setItem(LS_HAPTICS, on ? "on" : "off");
  } catch {
    /* sin almacenamiento: vale para esta sesión */
  }
}

/** iPhone/iPad (para elegir el interruptor nativo en Perfil). */
export const IS_IOS =
  typeof navigator !== "undefined" &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";
import { isNativeApp } from "@/lib/native";

/** Dispara una vibración con la intención dada. No-op donde no hay soporte. */
export function haptic(kind: HapticKind = "light"): void {
  if (!hapticsEnabled()) return;
  if (isNativeApp()) {
    try {
      if (kind === "success") void Haptics.notification({ type: NotificationType.Success });
      else if (kind === "warning") void Haptics.notification({ type: NotificationType.Warning });
      else if (kind === "medium") void Haptics.impact({ style: ImpactStyle.Medium });
      else void Haptics.impact({ style: ImpactStyle.Light });
    } catch {
      /* sin soporte: se ignora */
    }
    return;
  }
  if (!canVibrate()) {
    if (isIOS) {
      try {
        iosTick();
      } catch {
        /* sin soporte: se ignora */
      }
    }
    return;
  }
  try {
    navigator.vibrate(PATTERNS[kind]);
  } catch {
    /* algunos navegadores lanzan si se llama fuera de un gesto: se ignora */
  }
}
