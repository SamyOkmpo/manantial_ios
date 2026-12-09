import { useEffect, useSyncExternalStore } from "react";

/**
 * Puente entre el reproductor global de música (GlobalMusicPlayer) y el riel
 * del lector.
 *
 * En el lector la barra mini NO se apila sobre el riel: el lector se «acopla»
 * (`useMusicDock`) y la música vive DENTRO del riel (portada con aro de
 * progreso + título unos segundos al cambiar de canción). Fuera del lector,
 * la mini de siempre.
 *
 * Store externo mínimo (useSyncExternalStore): el reproductor publica lo que
 * suena y registra sus acciones; el riel solo lee. Solo notifica si algo
 * cambió de verdad (comparación superficial), así el riel no se re-renderiza
 * con cada tic del reproductor. El progreso NO pasa por aquí: el reproductor lo
 * pinta directo en el DOM (`[data-mp-ring]`), como la barra fina de la mini.
 */

export type NowPlaying = {
  title: string;
  sub: string;
  thumb: string | null;
  playing: boolean;
  /** Aún sin datos del video (cargando): la portada muestra un spinner. */
  loading: boolean;
  error: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  /** Cambia con cada pista (videoId): el riel enseña el título al cambiar. */
  trackKey: string;
};

export type MusicActions = {
  toggle: () => void;
  next: () => void;
  prev: () => void;
  /** Abre la hoja del reproductor creciendo desde `origin` (el riel). */
  open: (origin?: HTMLElement | null) => void;
};

type Listener = () => void;

let now: NowPlaying | null = null;
const nowListeners = new Set<Listener>();

function shallowEqual(a: NowPlaying | null, b: NowPlaying | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  for (const k of Object.keys(a) as (keyof NowPlaying)[]) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

export function publishNowPlaying(next: NowPlaying | null): void {
  if (shallowEqual(now, next)) return;
  now = next;
  nowListeners.forEach((l) => l());
}

export function useNowPlaying(): NowPlaying | null {
  return useSyncExternalStore(
    (l) => {
      nowListeners.add(l);
      return () => nowListeners.delete(l);
    },
    () => now,
    () => null,
  );
}

let actions: MusicActions | null = null;
export function setMusicActions(a: MusicActions | null): void {
  actions = a;
}
/** Acciones del reproductor (null si no hay ninguno montado). */
export function musicActions(): MusicActions | null {
  return actions;
}

// ─── Acople (el lector oculta la mini y la integra en su riel) ────────────────
let docks = 0;
const dockListeners = new Set<Listener>();

/** El lector lo llama al montarse: mientras esté montado, no hay barra mini. */
export function useMusicDock(): void {
  useEffect(() => {
    docks += 1;
    dockListeners.forEach((l) => l());
    return () => {
      docks -= 1;
      dockListeners.forEach((l) => l());
    };
  }, []);
}

export function useMusicDocked(): boolean {
  return useSyncExternalStore(
    (l) => {
      dockListeners.add(l);
      return () => dockListeners.delete(l);
    },
    () => docks > 0,
    () => false,
  );
}

/** Aro de progreso de la portada del riel (radio en px dentro de 36×36). */
export const RING_R = 16.5;
export const RING_C = 2 * Math.PI * RING_R;
