import { useEffect, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import { addReadingTime } from "@/lib/reading-time.functions";

/**
 * Mide el tiempo REAL de lectura mientras el lector está montado, y lo envía al
 * servidor en lotes (contador global por usuario). "Real" = la app está en
 * primer plano (pestaña visible) Y ha habido interacción reciente: así el
 * contador NO se infla con el teléfono en la mesa y la app abierta.
 *
 * Modelo: una "ventana activa" se abre mientras se cumplen las condiciones y se
 * cierra al ocultar la app o al pasar IDLE_MS sin interacción. Cada pocos
 * segundos se cuadra (bank) el tiempo transcurrido y, si sigue habiendo
 * elegibilidad, se reabre. Lo acumulado se persiste en localStorage antes de
 * enviarse, para que un cierre brusco (recarga, cerrar la PWA) no pierda el
 * tiempo: el próximo montaje lo reenvía.
 */

const IDLE_MS = 90_000; // sin interacción durante este tiempo → se pausa el conteo
const TICK_MS = 5_000; // resolución con la que se cuadra el tiempo acumulado
const FLUSH_MS = 30_000; // cada cuánto se sube al servidor lo acumulado
const MAX_FLUSH_SECONDS = 3600; // tope por envío (coincide con la RPC)
const LS_PENDING = "manantial.readingTimePendingMs";

function readPending(): number {
  try {
    const v = localStorage.getItem(LS_PENDING);
    const n = v ? Number(v) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function useReadingTimer(enabled: boolean) {
  const addTime = useServerFn(addReadingTime);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  // Refs (no estado: nada de esto debe re-renderizar el lector).
  const pendingMsRef = useRef(0);
  const activeSinceRef = useRef<number | null>(null);
  const lastInteractionRef = useRef(Date.now());
  const flushingRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Arranca con lo que quedara sin enviar de una sesión anterior.
    pendingMsRef.current = readPending();

    const persist = () => {
      try {
        localStorage.setItem(LS_PENDING, String(Math.round(pendingMsRef.current)));
      } catch {
        /* almacenamiento lleno o bloqueado — best-effort */
      }
    };

    const isVisible = () =>
      typeof document === "undefined" || document.visibilityState === "visible";

    const isEligible = () =>
      enabledRef.current && isVisible() && Date.now() - lastInteractionRef.current < IDLE_MS;

    // Cuadra el tiempo transcurrido en la ventana activa y la cierra.
    const bank = () => {
      if (activeSinceRef.current !== null) {
        pendingMsRef.current += Date.now() - activeSinceRef.current;
        activeSinceRef.current = null;
        persist();
      }
    };

    // Cuadra y, si sigue siendo elegible, reabre la ventana.
    const reevaluate = () => {
      bank();
      if (isEligible()) activeSinceRef.current = Date.now();
    };

    const onInteraction = () => {
      lastInteractionRef.current = Date.now();
      // Reanudar de inmediato si estábamos pausados por inactividad.
      if (activeSinceRef.current === null && enabledRef.current && isVisible()) {
        activeSinceRef.current = Date.now();
      }
    };

    const flush = (opts?: { keepWindowOpen?: boolean }) => {
      bank();
      if (opts?.keepWindowOpen && isEligible()) activeSinceRef.current = Date.now();

      const seconds = Math.floor(pendingMsRef.current / 1000);
      if (seconds < 1 || flushingRef.current) return;

      // Optimista: descuenta ya (dejando el resto sub-segundo) y devuelve el
      // tiempo si el envío falla, para no perderlo ni contarlo doble.
      const chunk = Math.min(seconds, MAX_FLUSH_SECONDS);
      pendingMsRef.current -= chunk * 1000;
      persist();
      flushingRef.current = true;
      void addTime({ data: { seconds: chunk } })
        .catch(() => {
          pendingMsRef.current += chunk * 1000;
          persist();
        })
        .finally(() => {
          flushingRef.current = false;
        });
    };

    const onVisibility = () => {
      if (isVisible()) {
        lastInteractionRef.current = Date.now();
        reevaluate();
      } else {
        // Al pasar a segundo plano: cierra la ventana y sube lo acumulado.
        flush();
      }
    };

    // Arranque: si ya estamos mirando el lector, abre la ventana.
    lastInteractionRef.current = Date.now();
    reevaluate();
    // Reenvía cuanto antes lo que quedara pendiente de la sesión anterior.
    flush({ keepWindowOpen: true });

    const tick = window.setInterval(reevaluate, TICK_MS);
    const flushTimer = window.setInterval(() => flush({ keepWindowOpen: true }), FLUSH_MS);

    const interactionEvents: (keyof WindowEventMap)[] = [
      "pointerdown",
      "touchstart",
      "keydown",
      "scroll",
      "wheel",
    ];
    const onPageHide = () => flush();

    interactionEvents.forEach((e) => window.addEventListener(e, onInteraction, { passive: true }));
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      window.clearInterval(tick);
      window.clearInterval(flushTimer);
      interactionEvents.forEach((e) => window.removeEventListener(e, onInteraction));
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      // Envío final al desmontar (salir del lector).
      flush();
    };
    // Solo debe montarse una vez por vida del lector; los cambios de `enabled`
    // se leen vía enabledRef sin re-armar los timers/listeners.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
