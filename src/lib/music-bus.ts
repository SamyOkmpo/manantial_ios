// Aviso ligero entre el lector y el reproductor global de música, sin que el
// lector tenga que importar el reproductor (y su código de YouTube).

const PAUSE_MUSIC_EVENT = "manantial:pause-music";

/** Pide al reproductor de música que pause (p. ej. al empezar a escuchar un capítulo). */
export function requestMusicPause(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(PAUSE_MUSIC_EVENT));
}

/** Suscribe al aviso de pausa; devuelve la función para anular la suscripción. */
export function onMusicPauseRequest(fn: () => void): () => void {
  window.addEventListener(PAUSE_MUSIC_EVENT, fn);
  return () => window.removeEventListener(PAUSE_MUSIC_EVENT, fn);
}
