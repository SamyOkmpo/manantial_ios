import { useEffect, useState } from "react";

/** Estado de conexión reactivo (navigator.onLine + eventos online/offline). */
export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    sync();
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    // navigator.onLine puede reportar `false` de forma transitoria al abrir la
    // app (arranque en frío desde una notificación, volver de segundo plano):
    // la red del SO aún no está lista. Si no re-evaluáramos, el lector se
    // quedaría mostrando "sin conexión" teniendo internet hasta que llegara un
    // evento `online` que a veces nunca llega (la conexión ya estaba activa).
    // Re-sincronizamos cuando la pestaña vuelve a ser visible o recupera foco.
    const onVisible = () => {
      if (document.visibilityState === "visible") sync();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, []);
  return online;
}
