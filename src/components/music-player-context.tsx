import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

/**
 * Estado global del reproductor de música (YouTube). El reproductor en sí
 * (GlobalMusicPlayer, ~1.700 líneas con la API de YouTube) NO va en el
 * arranque: se carga cuando el teléfono queda libre tras abrir la app, o al
 * instante si se pone una canción antes. En un Android de gama baja ejecutarlo
 * en cada arranque alargaba el rato en que la app no responde a los toques; en
 * un teléfono bueno la diferencia es imperceptible (el código ya está en la
 * caché del service worker).
 */

export type MusicItem = {
  id: string; // id de la publicación (para saber qué suena y no reiniciar)
  title: string; // título de la publicación (respaldo mientras carga)
  videoId: string | null;
  listId: string | null;
  fallbackUrl: string | null;
  /** Sospecha sobre el enlace (p. ej. id de playlist de longitud rara, ver
   *  mediaEmbed.ts). NO bloquea: siempre se intenta reproducir (hay enlaces
   *  «raros» que YouTube sí acepta); solo se muestra si YouTube falla o tarda. */
  hint?: string;
};

type Ctx = {
  current: MusicItem | null;
  expanded: boolean;
  play: (item: MusicItem) => void;
  setExpanded: (v: boolean) => void;
  close: () => void;
};

const MusicPlayerCtx = createContext<Ctx | null>(null);

export function useMusicPlayer(): Ctx {
  const ctx = useContext(MusicPlayerCtx);
  if (!ctx) throw new Error("useMusicPlayer debe usarse dentro de <MusicPlayerProvider>");
  return ctx;
}

const loadPlayer = () => import("@/components/GlobalMusicPlayer");
const GlobalMusicPlayer = lazy(loadPlayer);

export function MusicPlayerProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<MusicItem | null>(null);
  const [expanded, setExpanded] = useState(false);
  // El reproductor se monta una vez cargado y ya no se desmonta.
  const [mountPlayer, setMountPlayer] = useState(false);

  useEffect(() => {
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      setMountPlayer(true);
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
    };
    // Tras el arranque: cuando el hilo principal quede libre (máx. ~4 s).
    const t = setTimeout(() => {
      if (w.requestIdleCallback) w.requestIdleCallback(go, { timeout: 2500 });
      else go();
    }, 1500);
    return () => clearTimeout(t);
  }, []);

  const play = useCallback((item: MusicItem) => {
    setMountPlayer(true);
    setCurrent(item);
    setExpanded(true);
  }, []);
  const close = useCallback(() => {
    setCurrent(null);
    setExpanded(false);
  }, []);

  return (
    <MusicPlayerCtx.Provider value={{ current, expanded, play, setExpanded, close }}>
      {children}
      {mountPlayer && (
        <Suspense fallback={null}>
          <GlobalMusicPlayer />
        </Suspense>
      )}
    </MusicPlayerCtx.Provider>
  );
}
