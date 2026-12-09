import { useEffect, useState } from "react";

// «Pantalla encendida al leer» (nov. 2026): mientras el lector está abierto la
// pantalla no se apaga sola (Screen Wake Lock API). Preferencia del
// dispositivo (localStorage), se cambia en Perfil → Lectura o en el menú del
// capítulo. El sistema suelta el bloqueo al cambiar de app o bloquear el
// teléfono: se vuelve a pedir al regresar (visibilitychange).
// Soporte: Chrome/Android y Safari 16.4+; en la app instalada de iPhone desde
// iOS 18.4. Sin soporte, el interruptor no se muestra.

const KEY = "manantial.keepAwake";
const EVT = "manantial:keep-awake";

type WakeLockSentinelLike = { release: () => Promise<void>; released?: boolean };

export function keepAwakeSupported(): boolean {
  return typeof navigator !== "undefined" && "wakeLock" in navigator;
}

export function keepAwakeEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function setKeepAwakeEnabled(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento: dura solo esta sesión */
  }
  window.dispatchEvent(new Event(EVT));
}

/** Estado de la preferencia + soporte (ambos tras montar: en SSR no hay navegador). */
export function useKeepAwakePref(): {
  supported: boolean;
  on: boolean;
  setOn: (v: boolean) => void;
} {
  const [supported, setSupported] = useState(false);
  const [on, setOnState] = useState(false);
  useEffect(() => {
    setSupported(keepAwakeSupported());
    setOnState(keepAwakeEnabled());
    const sync = () => setOnState(keepAwakeEnabled());
    window.addEventListener(EVT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return { supported, on, setOn: setKeepAwakeEnabled };
}

/** Mantiene la pantalla encendida mientras `active` y la preferencia estén
 *  activos. Úsalo en el lector. */
export function useKeepAwake(active = true): void {
  const { on } = useKeepAwakePref();
  useEffect(() => {
    if (!active || !on || !keepAwakeSupported()) return;
    let lock: WakeLockSentinelLike | null = null;
    let cancelled = false;
    const request = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const l = (await (navigator as any).wakeLock.request("screen")) as WakeLockSentinelLike;
        if (cancelled) void l.release();
        else lock = l;
      } catch {
        /* denegado (batería baja, ahorro de energía): se reintenta al volver */
      }
    };
    const onVis = () => {
      if (document.visibilityState === "visible" && (!lock || lock.released)) void request();
    };
    void request();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVis);
      void lock?.release().catch(() => {});
      lock = null;
    };
  }, [active, on]);
}
