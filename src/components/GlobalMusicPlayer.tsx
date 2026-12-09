import {
  useCallback,
  useDeferredValue,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { useMusicPlayer, type MusicItem } from "@/components/music-player-context";
import { isNativeApp, resolveApiUrl } from "@/lib/native";
import { bridgedYouTubeApi } from "@/lib/yt-bridge";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  X,
  ChevronDown,
  ChevronUp,
  Loader2,
  Music2,
  ExternalLink,
  ListMusic,
  RotateCw,
  Search,
  Volume2,
  Shuffle,
} from "lucide-react";
import { createPortal } from "react-dom";
import { useAutoHideNav } from "@/hooks/useAutoHideNav";
import { useMiniSlot } from "@/lib/mini-slot";
import { onMusicPauseRequest } from "@/lib/music-bus";
import { UNAVAILABLE_CODES, fetchUnavailableIds, reportUnavailable } from "@/lib/music-unavailable";
import {
  DRAG_CLOSE_PX,
  attachVerticalDrag,
  blockScrollThrough,
  shouldClose,
  shouldOpen,
} from "@/lib/sheet-physics";
import {
  RING_C,
  publishNowPlaying,
  setMusicActions,
  useMusicDocked,
  type NowPlaying,
} from "@/lib/music-dock";

// ─── Carga de la IFrame API de YouTube (una sola vez, promesa compartida) ─────
declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<any> | null = null;
function loadYouTubeApi(): Promise<any> {
  if (typeof window === "undefined") return Promise.resolve(null);
  // App de iPhone: el reproductor va en la página puente https (yt-bridge.ts);
  // directo desde capacitor://localhost YouTube da el error 150/152/153.
  if (isNativeApp()) return Promise.resolve(bridgedYouTubeApi());
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT);
    };
    document.getElementById("yt-iframe-api")?.remove();
    const s = document.createElement("script");
    s.id = "yt-iframe-api";
    s.src = "https://www.youtube.com/iframe_api";
    // Sin red (o red que corta) el script falla: se olvida la promesa para que
    // "Reintentar" / volver a tener conexión lo cargue de nuevo. Antes quedaba
    // pendiente para siempre y la música no volvía hasta cerrar la app.
    s.onerror = () => {
      s.remove();
      ytApiPromise = null;
      reject(new Error("No se pudo cargar la API de YouTube"));
    };
    document.head.appendChild(s);
  });
  return ytApiPromise;
}

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

// Movimiento de la hoja (curva de las hojas de iOS: arranca rápido y se posa
// despacio). Entrada algo más larga que la salida para que se sienta "premium".
const SHEET_IN_MS = 520;
const SHEET_OUT_MS = 380;
const SHEET_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
// Cerrada: bajo el borde (con margen para que no asome su sombra).
const SHEET_CLOSED = "calc(100% + 48px)";
// Pasar de una altura a otra (soltar o tocar «Ampliar»).
const SHEET_SETTLE_MS = 440;
// Miniatura del video en la vista de lista (w-28, 16:9).
const THUMB_W = 112;
const THUMB_H = (THUMB_W * 9) / 16;
// Barra mini: alto de la barra de pestañas (≈3.7rem) + 8 px de hueco; y lo que
// ocupa apilada (su alto 4rem + hueco) para subir la pastilla del lector.
const MINI_LIFT = "4.2rem";
const MINI_STACK = "4.1rem";

/** Índices 0..n-1 sin `skip`, en orden aleatorio (Fisher–Yates). */
function shuffledOrder(n: number, skip: number): number[] {
  const a: number[] = [];
  for (let i = 0; i < n; i++) if (i !== skip) a.push(i);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const thumbUrl = (videoId: string) => `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;

/** Máximo de IDs por petición a /api/yt-titles (el servidor corta en 50). */
const TITLE_CHUNK = 50;

/** Tiempo sin datos del video tras el que se ofrece "Reintentar" (no es error). */
const SLOW_LOAD_MS = 12000;

/** Mensaje para los códigos de error de la IFrame API de YouTube. Para quien
 *  escucha, sin jerga ni códigos (nov. 2026: «el mensaje no ayudaba»). */
function youtubeErrorMessage(code: number | null, offline: boolean): string {
  if (offline) return "Sin conexión. La música necesita internet para sonar.";
  switch (code) {
    case 100:
      return "Esta canción ya no está en YouTube.";
    case 101:
    case 150:
      return "Esta canción solo se puede escuchar en YouTube.";
    case 2:
    case 5:
    default:
      return "Esta canción no se pudo cargar.";
  }
}

/** Módulo: lista de canciones a saltar (se comparte entre aperturas). */
let unavailableCache: string[] | null = null;

/** Segundos antes de pasar sola a la siguiente cuando una canción no se puede oír. */
const SKIP_AFTER_S = 3;

/** Minúsculas y sin tildes, para buscar "senor" y encontrar "Señor". */
function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

function sameIds(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/**
 * Fondo "ambiental" del reproductor, al estilo de Spotify/Apple Music: la
 * portada del video actual muy desenfocada tiñe el vidrio. El color sale del
 * propio contenido (no es un degradado fijo) y una capa oscura lo apaga para
 * que se lea el texto y no resulte chillón. Mientras no hay portada, un brillo
 * suave con el color primario del tema.
 */
function PlayerAmbient({ thumb, expanded }: { thumb: string | null; expanded: boolean }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(120% 90% at 15% 0%, color-mix(in oklab, var(--primary) 45%, transparent), transparent 70%)",
        }}
      />
      {thumb && expanded && (
        // Hoja: SIN `filter` (el desenfoque era lo más caro de pintar y la hoja
        // se repintaba con él mientras se movía: tirones). La portada de
        // 120 px va AMPLIADA ×4 y tenue: estirada solo a la hoja todavía se
        // leían las letras del video detrás de los controles (nov. 2026). Así
        // queda una mancha de su color, sin formas, y sigue sin costar nada
        // (es una imagen quieta: no se anima ni se filtra).
        <img
          src={thumb.replace("mqdefault", "default")}
          alt=""
          decoding="async"
          className="absolute inset-0 size-full scale-[4] object-cover opacity-40"
        />
      )}
      {thumb && !expanded && (
        // Desenfoque BARATO: se desenfoca una copia a 1/4 de tamaño y se amplía
        // ×4 (mismo aspecto que un blur enorme a tamaño completo, ~16× menos
        // píxeles que rasterizar). Sin fundido: aparece ya pintado.
        <div className="absolute left-0 top-0 h-1/4 w-1/4 origin-top-left scale-[4]">
          <img
            src={thumb}
            alt=""
            decoding="async"
            className={"size-full object-cover scale-150 saturate-150 blur-[6px] opacity-55"}
          />
        </div>
      )}
      <div
        className={
          "absolute inset-0 " +
          (expanded ? "bg-gradient-to-b from-black/50 via-black/65 to-black/85" : "bg-black/35")
        }
      />
    </div>
  );
}

// Mueve un elemento con la Web Animations API DESDE donde se ve ahora (aunque
// esté a mitad de otra animación o recién soltado tras arrastrarlo) hasta
// `to`, y deja `to` escrito en su estilo. Antes eran transiciones de CSS: al
// soltar tras arrastrar se cambiaban a la vez `transition: none → …` y la
// posición, y Safari aplicaba la posición final DE GOLPE (la hoja «se cerraba
// de una»). Las hojas comunes ya usaban esto (useSheetExit) y sí se ven bajar.
const glides = new WeakMap<HTMLElement, Animation>();
function glide(el: HTMLElement, to: Record<string, string>, dur: number, easing: string) {
  const keys = Object.keys(to);
  const style = el.style as unknown as Record<string, string>;
  let from: Record<string, string> | null = null;
  if (dur && typeof el.animate === "function") {
    const cs = getComputedStyle(el) as unknown as Record<string, string>;
    from = {};
    for (const k of keys) from[k] = cs[k];
  }
  glides.get(el)?.cancel();
  glides.delete(el);
  el.style.transition = "none";
  for (const k of keys) style[k] = to[k];
  if (!from) return;
  // En los fotogramas, un valor vacío (quitar el estilo) es su valor neutro.
  const neutral = (k: string, v: string) => v || (k === "opacity" ? "1" : "none");
  const end: Record<string, string> = {};
  for (const k of keys) end[k] = neutral(k, to[k]);
  const a = el.animate([from, end], { duration: dur, easing });
  glides.set(el, a);
  a.onfinish = () => {
    if (glides.get(el) === a) glides.delete(el);
  };
}

// ─── UI + reproductor (un solo iframe que se mantiene mientras navegas) ────────
export default function GlobalMusicPlayer() {
  const { current, expanded, setExpanded, close } = useMusicPlayer();
  // Contenedor estable SIN hijos de React: el <div> que YouTube sustituye por su
  // iframe se crea a mano dentro, así "Reintentar" puede destruirlo y crear uno
  // nuevo sin que React y YouTube se peleen por el mismo nodo.
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<any>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const requestedRef = useRef<Set<string>>(new Set());
  // Pista en la que retomar la playlist tras "Reintentar" (0 al abrir otra).
  const resumeIdxRef = useRef(0);

  const [playing, setPlaying] = useState(false);
  const [engaged, setEngaged] = useState(false);
  // Error REAL de YouTube (onError) o de carga de la API. Se limpia en cuanto el
  // video vuelve a sonar o el usuario cambia de pista / reintenta.
  const [error, setError] = useState(false);
  const [errorCode, setErrorCode] = useState<number | null>(null);
  // Carga lenta (conexión mala): NO es un error, solo ofrece reintentar.
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [offline, setOffline] = useState(false);
  // El tiempo actual NO es estado de React: cambia cada medio segundo y
  // re-renderizar todo el reproductor (lista incluida) por eso daba tirones,
  // también en plena animación. Se pinta directo en el DOM (paintProgress).
  const curRef = useRef(0);
  const [dur, setDur] = useState(0);
  const durRef = useRef(0);
  durRef.current = dur;
  const paintProgress = useCallback(() => {
    const c = curRef.current;
    const d = durRef.current;
    // scaleX, no `width`: cambiar el ancho re-maquetaba y repintaba la hoja
    // cada medio segundo (también mientras se arrastraba).
    const sx = `scaleX(${d > 0 ? Math.min(1, c / d) : 0})`;
    document.querySelectorAll<HTMLElement>("[data-mp-prog]").forEach((el) => {
      if (el.style.transform !== sx) el.style.transform = sx;
    });
    // Aro de la portada en el riel del lector (ver music-dock.ts).
    const off = String(d > 0 ? RING_C * (1 - Math.min(1, c / d)) : RING_C);
    document.querySelectorAll<SVGCircleElement>("[data-mp-ring]").forEach((el) => {
      if (el.style.strokeDashoffset !== off) el.style.strokeDashoffset = off;
    });
    const t = fmtTime(c);
    document.querySelectorAll<HTMLElement>("[data-mp-cur]").forEach((el) => {
      if (el.textContent !== t) el.textContent = t;
    });
  }, []);
  const setCur = useCallback(
    (v: number) => {
      curRef.current = v;
      paintProgress();
    },
    [paintProgress],
  );
  // Tras cada render (p. ej. aparece la barra de la hoja) se repinta.
  useEffect(() => {
    paintProgress();
  });
  const [track, setTrack] = useState<{ title: string; author: string }>({ title: "", author: "" });
  const [idx, setIdx] = useState(0);
  const [count, setCount] = useState(0);
  const [videoId, setVideoId] = useState<string | null>(null);
  const [playlist, setPlaylist] = useState<string[]>([]);
  // Las filas de la lista se pintan con prioridad baja (React las dibuja por
  // partes cediendo el hilo): montar cientos de filas de golpe al llegar la
  // lista daba tirones si coincidía con la animación de apertura.
  const listIds = useDeferredValue(playlist);
  // Título por videoId; null = privado/eliminado; ausente = aún cargando.
  const [titles, setTitles] = useState<Record<string, string | null>>({});
  // Altura GRANDE de la hoja (detent): el video se encoge a miniatura y la
  // lista cubre los controles. El movimiento lo escribe el DOM (morph); este
  // estado solo decide inert/aria y el texto del botón.
  const [listOpen, setListOpen] = useState(false);
  const [query, setQuery] = useState("");
  // Aleatorio COMO SPOTIFY: la lista conserva su orden; lo que se sortea es
  // qué suena después (`queue`, sin repetir hasta agotarla) y `history`
  // permite volver atrás. (El setShuffle de YouTube reordenaba la lista
  // entera y confundía.) Se reinicia con cada lista.
  const [shuffle, setShuffle] = useState(false);
  const [queue, setQueue] = useState<number[]>([]);
  const [history, setHistory] = useState<number[]>([]);
  const shuffleRef = useRef(false);
  shuffleRef.current = shuffle;
  // Pista que ESPERAMOS que suene (la última que elegimos o confirmó YouTube):
  // si YouTube salta sola a la siguiente en orden estando en aleatorio (fin de
  // pista), se corrige a la siguiente sorteada.
  const expectedIdxRef = useRef(0);
  const nearEndRef = useRef(false);
  // Último salto que hicimos nosotros (aleatorio): si justo después YouTube
  // informa otra pista (p. ej. avanzó sola al terminar la anterior y pisó
  // nuestra elección), se re-impone UNA vez la elegida.
  const lastJumpRef = useRef({ t: 0, enforced: false });
  // Gestos estilo Spotify. La hoja está SIEMPRE montada (escondida bajo la
  // pantalla cuando no está abierta) y la barra mini es una pieza aparte que
  // nunca desaparece: al abrir/cerrar solo se mueve la hoja, sin montar nada.
  // Mientras el dedo arrastra, la posición se escribe directo en el DOM (sin
  // re-render de React en cada movimiento): solo transform/opacity.
  const sheetRef = useRef<HTMLDivElement>(null);
  const shadeRef = useRef<HTMLDivElement>(null);
  const miniRef = useRef<HTMLDivElement>(null);
  const miniTextRef = useRef<HTMLDivElement>(null);
  // Piezas que mueve el paso entre las dos alturas (ver `morph`).
  const stageRef = useRef<HTMLDivElement>(null);
  const infoRef = useRef<HTMLDivElement>(null);
  const listPanelRef = useRef<HTMLDivElement>(null);
  const compactRef = useRef<HTMLDivElement>(null);
  const detentRef = useRef<"medium" | "large">("medium");
  const geo = useRef({ H: 0, D: 0, shift: 0, hasList: false });
  const drag = useRef<{
    x: number;
    y: number;
    t: number;
    from: "mini" | "sheet";
    axis: "x" | "y" | null;
    /** Alto de la hoja y borde superior de la barra mini al empezar. */
    h: number;
    top: number;
    /** Posición actual de la hoja (px desde abierta) o desplazamiento del título. */
    pos: number;
  } | null>(null);

  const curId = current?.id ?? null;
  // Para el gesto del título (se declaran más abajo).
  const nextRef = useRef<() => void>(() => {});
  const prevRef = useRef<() => void>(() => {});
  const hasPlaylistRef = useRef(false);
  const hasPrevRef = useRef(false);
  const hasNextRef = useRef(false);
  // Cuando la barra de pestañas se esconde al leer, la barra mini baja a ocupar
  // su sitio (como Apple Music) en vez de quedar flotando sobre el texto. Misma
  // fuente de visibilidad, duración y curva que la barra: se mueven a la par.
  const navVisible = useAutoHideNav();
  // En el lector la mini no se apila sobre el riel: la música vive dentro del
  // riel (music-dock.ts) y la mini se retira.
  const docked = useMusicDocked();
  // Hueco junto a la barra de pestañas (solo móvil: en escritorio la barra
  // inferior no existe y la mini sigue fija abajo).
  const miniSlot = useMiniSlot();
  const mobile = useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia("(max-width: 767px)");
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia("(max-width: 767px)").matches,
    () => false,
  );
  const slotted = mobile && !docked && !!miniSlot;
  // Desde dónde crece la hoja al abrirla (la mini o, acoplada, el riel).
  const originRef = useRef<HTMLElement | null>(null);

  // Altura que ocupa la barra mini, para que lo que flota encima de la barra
  // de pestañas (la pastilla del lector) suba y no quede tapado.
  // La hoja se monta cerrada y se abre en el cuadro siguiente: así, al darle a
  // "reproducir" desde Contenido, también sube con animación.
  const [sheetReady, setSheetReady] = useState(false);
  const hasCurrent = !!current;
  const hasPlaylist2 = !!current?.listId && playlist.length > 1;
  useEffect(() => {
    if (!hasCurrent) {
      setSheetReady(false);
      return;
    }
    const r = requestAnimationFrame(() => requestAnimationFrame(() => setSheetReady(true)));
    return () => cancelAnimationFrame(r);
  }, [hasCurrent]);

  // (La mini sigue en su sitio aunque la hoja esté abierta encima.)
  const miniVisible = !!current && !docked;
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--music-mini-h", miniVisible ? MINI_STACK : "0px");
    return () => {
      root.style.removeProperty("--music-mini-h");
    };
  }, [miniVisible]);

  // Crea el reproductor la primera vez y encola cada nueva publicación. Un solo
  // iframe: mientras `current` no sea null y el nodo siga montado, sigue sonando
  // aunque cambies de pantalla.
  useEffect(() => {
    if (!curId || !current) return;
    let cancelled = false;
    let interval: ReturnType<typeof setInterval> | undefined;

    setEngaged(false);
    setError(false);
    setErrorCode(null);
    setSlow(false);
    setPlaying(false);
    setCur(0);
    setDur(0);
    setTrack({ title: "", author: "" });
    const resumeIdx = resumeIdxRef.current;
    resumeIdxRef.current = 0;
    setIdx(resumeIdx);
    setCount(0);
    setVideoId(current.videoId);
    setPlaylist([]);
    setShuffle(false);
    shuffleRef.current = false;
    setQueue([]);
    setHistory([]);
    expectedIdxRef.current = resumeIdx;
    nearEndRef.current = false;
    setTitles({});
    requestedRef.current = new Set();
    const readMeta = () => {
      const p = playerRef.current;
      if (!p) return;
      try {
        const d = p.getVideoData?.();
        if (d) {
          setTrack({ title: d.title || "", author: d.author || "" });
          if (d.video_id) setVideoId(d.video_id);
        }
        const pl = p.getPlaylist?.();
        if (Array.isArray(pl)) {
          setCount(pl.length);
          setPlaylist((prev) => (sameIds(prev, pl) ? prev : pl.slice()));
        }
        const i = p.getPlaylistIndex?.();
        if (typeof i === "number" && i >= 0 && i !== expectedIdxRef.current) {
          if (!shuffleRef.current) {
            expectedIdxRef.current = i;
            setIdx(i);
          } else if (nearEndRef.current && i === expectedIdxRef.current + 1) {
            // Aleatorio: YouTube pasó sola a la siguiente EN ORDEN → sorteada.
            nearEndRef.current = false;
            nextRef.current();
          } else if (performance.now() - lastJumpRef.current.t < 3000) {
            // Justo tras elegir nosotros: manda nuestra elección.
            if (!lastJumpRef.current.enforced) {
              lastJumpRef.current.enforced = true;
              p.playVideoAt?.(expectedIdxRef.current);
            }
          } else {
            expectedIdxRef.current = i;
            setIdx(i);
          }
        }
      } catch {
        /* aún no listo */
      }
    };

    const cue = (target: any) => {
      try {
        if (current.listId)
          target.cuePlaylist({ listType: "playlist", list: current.listId, index: resumeIdx });
        else if (current.videoId) target.cueVideoById(current.videoId);
      } catch {
        /* noop */
      }
    };

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled || !YT || !hostRef.current) return;
        if (!playerRef.current) {
          const el = document.createElement("div");
          hostRef.current.replaceChildren(el);
          playerRef.current = new YT.Player(el, {
            width: "100%",
            height: "100%",
            playerVars: {
              controls: 0,
              modestbranding: 1,
              rel: 0,
              playsinline: 1,
              origin: window.location.origin,
            },
            events: {
              onReady: (e: any) => {
                try {
                  const f = e.target.getIframe?.();
                  if (f) {
                    f.style.width = "100%";
                    f.style.height = "100%";
                  }
                } catch {
                  /* noop */
                }
                cue(e.target);
                readMeta();
              },
              onStateChange: (e: any) => {
                if (e.data !== -1) setEngaged(true);
                // Fin de pista en aleatorio: la siguiente la elegimos nosotros.
                if (e.data === YT.PlayerState.ENDED && shuffleRef.current) {
                  nearEndRef.current = false;
                  nextRef.current();
                  return;
                }
                if (e.data === YT.PlayerState.PLAYING || e.data === YT.PlayerState.BUFFERING) {
                  setError(false);
                  setErrorCode(null);
                  setSlow(false);
                }
                setPlaying(e.data === YT.PlayerState.PLAYING);
                readMeta();
              },
              onError: (e: any) => {
                setError(true);
                setErrorCode(typeof e?.data === "number" ? e.data : null);
              },
            },
          });
        } else {
          cue(playerRef.current);
          readMeta();
        }
        interval = setInterval(() => {
          const p = playerRef.current;
          if (p?.getCurrentTime) {
            const d = p.getDuration() || 0;
            const c = p.getCurrentTime() || 0;
            nearEndRef.current = d > 0 && c > d - 3;
            setCur(c);
            setDur(d);
            if (d > 0) setSlow(false);
          }
        }, 500);
      })
      .catch(() => {
        // La API no cargó (sin red / red cortada): error recuperable.
        if (cancelled) return;
        setOffline(!navigator.onLine);
        setError(true);
      });

    // Antes, a los 10 s sin duración se marcaba "No disponible" DE FORMA
    // PERMANENTE aunque el video acabara cargando (pasaba con conexión lenta o
    // al abrir la PWA justo tras actualizarse, con todo por descargar). Ahora
    // solo se avisa de que tarda y se ofrece reintentar; si carga, se quita.
    const timeout = setTimeout(() => {
      if (!cancelled && !playerRef.current?.getDuration?.()) setSlow(true);
    }, SLOW_LOAD_MS);

    return () => {
      cancelled = true;
      if (interval) clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [curId, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const destroyPlayer = useCallback(() => {
    try {
      playerRef.current?.destroy?.();
    } catch {
      /* noop */
    }
    playerRef.current = null;
    hostRef.current?.replaceChildren();
  }, []);

  // Al cerrar (X), destruye el reproductor de verdad.
  useEffect(() => {
    if (!current) destroyPlayer();
  }, [current, destroyPlayer]);

  // Reintento completo: iframe nuevo (el anterior puede haber quedado muerto,
  // p. ej. si iOS suspendió la PWA en segundo plano o la red se cortó).
  const retry = useCallback(() => {
    resumeIdxRef.current = idx;
    destroyPlayer();
    setAttempt((n) => n + 1);
  }, [destroyPlayer, idx]);

  // Sin conexión → con conexión: si la música se había quedado atascada, se
  // reintenta sola.
  const stuck = !!current && (error || slow);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    const onOnline = () => {
      update();
      if (stuck) retry();
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", update);
    };
  }, [stuck, retry]);

  // Títulos de la playlist: solo cuando se abre el reproductor (la lista solo se
  // ve ahí), por tandas y sin repetir IDs ya pedidos. Si falla (p. ej. sin red),
  // se liberan para reintentar la próxima vez y mientras se muestran "Pista N".
  useEffect(() => {
    if (playlist.length < 2) return;
    // Minimizado: solo la anterior y la siguiente (se ven al deslizar el título
    // de la barra mini). Abierto: toda la lista.
    const around = shuffle
      ? [history[history.length - 1] ?? -1, queue[0] ?? -1]
      : [idx - 1, idx + 1];
    const pool = expanded
      ? playlist
      : around.map((i) => playlist[i]).filter((id): id is string => !!id);
    const missing = pool.filter((id) => !requestedRef.current.has(id));
    if (missing.length === 0) return;
    const requested = requestedRef.current;
    missing.forEach((id) => requested.add(id));
    const run = async () => {
      for (let i = 0; i < missing.length; i += TITLE_CHUNK) {
        const chunk = missing.slice(i, i + TITLE_CHUNK);
        try {
          const res = await fetch(resolveApiUrl(`/api/yt-titles?ids=${chunk.join(",")}`));
          if (!res.ok) throw new Error(String(res.status));
          const data = (await res.json()) as { titles?: Record<string, string | null> };
          // Otra publicación empezó a sonar mientras tanto: descartar.
          if (requestedRef.current !== requested) return;
          setTitles((prev) => ({ ...prev, ...data.titles }));
        } catch {
          chunk.forEach((id) => requested.delete(id));
        }
      }
    };
    // Abierta: se espera a que termine la animación de subida. Pintar de golpe
    // cientos de títulos en plena animación daba tirones al abrir.
    let started = false;
    const timer = window.setTimeout(
      () => {
        started = true;
        void run();
      },
      expanded ? SHEET_IN_MS + 50 : 0,
    );
    return () => {
      if (started) return;
      window.clearTimeout(timer);
      missing.forEach((id) => requested.delete(id));
    };
  }, [expanded, playlist, idx, shuffle, queue, history]);

  // La lista ampliada y la búsqueda no sobreviven a minimizar ni a otra
  // publicación: al volver a abrir se ve el reproductor completo.
  useEffect(() => {
    setListOpen(false);
    detentRef.current = "medium";
    setQuery("");
  }, [expanded, curId]);
  useEffect(() => {
    if (!listOpen) setQuery("");
  }, [listOpen]);

  // Mantiene la pista que suena a la vista dentro de la lista (salvo mientras
  // se busca: ahí manda lo que el usuario está mirando). Al ampliar/reducir se
  // espera a que termine la animación: durante ella la lista cambia de alto y
  // el centrado quedaría torcido.
  const prevListOpenRef = useRef(listOpen);
  useEffect(() => {
    if (!expanded || query) return;
    const toggled = prevListOpenRef.current !== listOpen;
    prevListOpenRef.current = listOpen;
    const center = () => {
      const list = listRef.current;
      const el = list?.querySelector<HTMLElement>(`[data-idx="${idx}"]`);
      if (!list || !el) return;
      list.scrollTo({
        // En la mediana solo asoma el principio de la lista: la que suena,
        // arriba. En la grande, centrada.
        top: listOpen
          ? el.offsetTop - list.clientHeight / 2 + el.clientHeight / 2
          : el.offsetTop - 4,
        behavior: "smooth",
      });
    };
    if (!toggled) {
      center();
      return;
    }
    const t = setTimeout(center, SHEET_IN_MS);
    return () => clearTimeout(t);
  }, [expanded, idx, playlist.length, listOpen, query]);

  const reduceMotion = () =>
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ms = (n: number) => (reduceMotion() ? 0 : n);

  // Escribe la posición de la hoja y del velo oscuro directamente en el DOM.
  // Posición «escondida» en PÍXELES: Safari no interpola bien una transición
  // de translateY(Npx) a translateY(calc(100% + 48px)) (mezcla de unidades) y
  // la hoja saltaba al final en vez de deslizarse al minimizar.
  const closedY = () => `${(sheetRef.current?.offsetHeight || window.innerHeight) + 48}px`;
  const placeSheet = (y: string, dur: number) => {
    const el = sheetRef.current;
    if (!el) return;
    glide(el, { transform: `translateY(${y})` }, dur, SHEET_EASE);
  };
  const placeShade = (opacity: number, dur: number) => {
    const el = shadeRef.current;
    if (!el) return;
    glide(el, { opacity: String(opacity) }, dur, "ease");
  };
  // Como en Spotify: la hoja crece desde la barra mini y, al minimizar, se
  // desliza por DEBAJO de la barra de pestañas y de la mini (que quedan
  // encima), como si se recogiera en ellas. SOLO se anima transform (nada de
  // opacidad: la hoja lleva el iframe y el fondo desenfocado, y animar su
  // opacidad obligaba a repintarla entera en cada cuadro). El estado de React
  // se actualiza al TERMINAR la animación, para no re-renderizar a mitad.
  const shownRef = useRef(false);
  const animatingRef = useRef(false);
  const animTimer = useRef<number | undefined>(undefined);
  const Z_TOP = "110"; // abierta: por encima de todo
  const Z_UNDER = "49"; // cerrándose: bajo la barra de pestañas (50) y la mini (60)
  const miniOffset = (): number | null => {
    const sh = sheetRef.current;
    const mini = docked && originRef.current?.isConnected ? originRef.current : miniRef.current;
    if (!sh || !mini) return null;
    return Math.max(0, mini.getBoundingClientRect().top - (window.innerHeight - sh.offsetHeight));
  };
  const setLayer = (z: string) => {
    if (sheetRef.current) sheetRef.current.style.zIndex = z;
    if (shadeRef.current) shadeRef.current.style.zIndex = String(Number(z) - 5);
  };
  const animateOpen = (fromMini: boolean, then?: () => void) => {
    const el = sheetRef.current;
    if (!el) return;
    window.clearTimeout(animTimer.current);
    shownRef.current = true;
    animatingRef.current = true;
    setLayer(Z_TOP);
    const d = ms(SHEET_IN_MS);
    measure();
    if (fromMini) morph(detentRef.current === "large" ? 1 : 0, 0);
    if (fromMini && d) {
      const off = miniOffset();
      glide(
        el,
        { transform: `translateY(${off == null ? closedY() : `${off}px`})` },
        0,
        SHEET_EASE,
      );
      void el.offsetHeight; // fija el punto de partida antes de animar
    }
    place(restV(), d);
    animTimer.current = window.setTimeout(() => {
      animatingRef.current = false;
      // La lista (o un título más largo) puede llegar mientras sube la hoja:
      // el ResizeObserver no recoloca a mitad de animación, así que se mide
      // de nuevo al terminar y, si cambió, se asienta en su altura.
      measure();
      const v = restV();
      if (Math.abs(v - vRef.current) > 1) place(v, ms(260));
      then?.();
    }, d + 20);
  };
  const animateClose = (then?: () => void) => {
    const el = sheetRef.current;
    if (!el) return;
    window.clearTimeout(animTimer.current);
    shownRef.current = false;
    animatingRef.current = true;
    // Fuera del lector se recoge POR DEBAJO de la barra de pestañas y la mini.
    // En el lector (acoplada) no hay ninguna de las dos: bajo z 49 la tapaba
    // la página y desaparecía de golpe en vez de deslizarse.
    setLayer(docked ? Z_TOP : Z_UNDER);
    const d = ms(SHEET_OUT_MS);
    placeSheet(closedY(), d);
    placeShade(0, d);
    animTimer.current = window.setTimeout(() => {
      animatingRef.current = false;
      setLayer(Z_TOP);
      then?.();
    }, d + 20);
  };
  const openSheet = (fromMini = true) => {
    if (shownRef.current && !drag.current) return;
    animateOpen(fromMini, () => setExpanded(true));
  };
  const minimize = () => {
    if (!shownRef.current) return;
    animateClose(() => setExpanded(false));
  };
  // ── Dos alturas (detents, como las hojas de iOS) ─────────────────────────
  // La hoja mide SIEMPRE 94dvh. MEDIANA = la misma hoja bajada D px (asoma el
  // principio de la lista); GRANDE = arriba, con el video encogido a
  // miniatura y la lista cubriendo los controles. Todo lo mueve UNA posición
  // `v` (0 = grande, K = mediana, > K = bajando para minimizar) y SOLO con
  // transform/opacity. Antes ampliar animaba el ANCHO del iframe de YouTube
  // (se re-maquetaba en cada cuadro), filas de grid y márgenes: iba a tirones
  // y no había altura intermedia que se sintiera al arrastrar.
  const measure = () => {
    const sh = sheetRef.current;
    const info = infoRef.current;
    const stage = stageRef.current;
    if (!sh || !info || !stage) return;
    const H = sh.offsetHeight;
    const panel = listPanelRef.current;
    const hasList = !!panel;
    // offsetTop: la hoja (fixed) es el offsetParent de sus hijos directos.
    const infoBottom = info.offsetTop + info.offsetHeight;
    const topMedium = infoBottom + 12;
    // En la vista de lista, la lista va justo bajo la miniatura y el «sonando
    // ahora» compacto a su lado (dependen de la isla: se miden).
    const listTop = Math.round(stage.offsetTop + THUMB_H + 12);
    if (panel) panel.style.top = `${listTop}px`;
    if (compactRef.current) compactRef.current.style.top = `${stage.offsetTop}px`;
    geo.current = {
      H,
      // Pantalla completa (como Spotify): la hoja no baja entre las dos
      // vistas, solo cambia lo de dentro. D se queda por si vuelve una
      // altura mediana.
      D: 0,
      shift: hasList ? Math.max(0, topMedium - listTop) : 0,
      hasList,
    };
  };
  // Recorrido del dedo entre las dos alturas: el de la LISTA en pantalla
  // (hoja + lista dentro de ella), así la lista sigue al dedo.
  const travel = () => (geo.current.hasList ? geo.current.D + geo.current.shift : 0);
  const restV = () => (detentRef.current === "large" && geo.current.hasList ? 0 : travel());
  // p: 0 = mediana, 1 = grande. Escribe el «morph» directo en el DOM.
  const morph = (p: number, dur: number) => {
    const g = geo.current;
    const set = (el: HTMLElement | null, css: Record<string, string>) => {
      if (el) glide(el, css, dur, SHEET_EASE);
    };
    // El video NO se escala (escalar un iframe obligaba a Safari a
    // redibujarlo en cada cuadro): se funde y la lista sube por encima.
    set(stageRef.current, { opacity: String(Math.max(0, 1 - p * 2.5)) });
    set(infoRef.current, {
      opacity: String(Math.max(0, 1 - p * 4)),
      transform: p ? `translateY(${-p * 20}px)` : "",
    });
    set(compactRef.current, {
      opacity: String(Math.min(1, Math.max(0, (p - 0.45) / 0.55))),
      transform: `translateX(${(1 - p) * 16}px)`,
    });
    set(listPanelRef.current, { transform: `translateY(${(1 - p) * g.shift}px)` });
  };
  const vRef = useRef(0);
  const place = (v: number, dur: number) => {
    const g = geo.current;
    const k = travel();
    vRef.current = v;
    let y: number;
    if (v < 0)
      y = -Math.sqrt(-v) * 2; // por encima de la grande: resistencia
    else if (v <= k) y = k ? (v / k) * g.D : g.D;
    else y = g.D + (v - k);
    placeSheet(`${y}px`, dur);
    if (g.hasList) morph(v <= 0 ? 1 : v >= k ? 0 : 1 - v / k, dur);
    placeShade(v > k ? Math.max(0, 1 - (v - k) / Math.max(1, g.H - g.D)) : 1, dur);
  };
  const setDetent = (which: "medium" | "large", dur = ms(SHEET_SETTLE_MS)) => {
    detentRef.current = which;
    place(restV(), dur);
    setListOpen(which === "large");
  };
  const draggingRef = useRef(false);
  // Gesto de la hoja ABIERTA con la física común (sheet-physics.ts): desde
  // cualquier parte. En la mediana todo arrastre es de la hoja (subir = grande,
  // bajar = minimizar); en la grande, la lista se desplaza y, arriba del
  // todo, bajar vuelve a la mediana (o minimiza si se baja mucho más).
  const gesture = useRef({ measure, place, restV, travel, setDetent, minimize });
  gesture.current = { measure, place, restV, travel, setDetent, minimize };
  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    let v0 = 0;
    return attachVerticalDrag(el, {
      disabled: () => animatingRef.current || !shownRef.current,
      canGoUp: () => geo.current.hasList && detentRef.current === "medium",
      ownsGesture: () => detentRef.current === "medium",
      onStart: () => {
        const g = gesture.current;
        draggingRef.current = true;
        g.measure();
        v0 = g.restV();
      },
      onMove: (dy) => gesture.current.place(v0 + dy, 0),
      onEnd: (dy, speed) => {
        const g = gesture.current;
        draggingRef.current = false;
        const k = g.travel();
        if (detentRef.current === "large") {
          if (dy > k + DRAG_CLOSE_PX) g.minimize();
          else g.setDetent(shouldClose(dy, speed) ? "medium" : "large");
          return;
        }
        if (dy < 0) g.setDetent(shouldOpen(dy, speed) ? "large" : "medium");
        else if (shouldClose(dy, speed)) g.minimize();
        else g.setDetent("medium");
      },
    });
  }, [hasCurrent]);
  // Un gesto sobre el velo no desplaza la página de detrás (iOS).
  useEffect(() => {
    const el = shadeRef.current;
    if (el) return blockScrollThrough(el);
  }, [hasCurrent]);
  // Si cambia el alto (rotar, barra de Safari, título de dos líneas, aviso
  // de error), se recoloca sin animación en su altura.
  useEffect(() => {
    const sh = sheetRef.current;
    const info = infoRef.current;
    if (!sh || !info || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      measure();
      if (shownRef.current && !animatingRef.current && !draggingRef.current) place(restV(), 0);
    });
    ro.observe(sh);
    ro.observe(info);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasCurrent, hasPlaylist2]);

  // Aperturas/cierres que no pasan por aquí (p. ej. "reproducir" en Contenido).
  useEffect(() => {
    if (!sheetReady) return;
    if (expanded && !shownRef.current) animateOpen(true);
    else if (!expanded && shownRef.current) animateClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded, sheetReady]);

  // Tras deslizar el título, el "toque" final no debe abrir la hoja.
  const swipedRef = useRef(false);

  const startDrag = (e: React.TouchEvent, from: "mini" | "sheet") => {
    const t = e.touches[0];
    // Mientras se anima, los toques no mueven nada (evita estados a medias).
    if (animatingRef.current) {
      drag.current = null;
      return;
    }
    if (from === "mini") {
      setLayer(Z_TOP);
      detentRef.current = "medium";
      measure();
      morph(0, 0);
    }
    drag.current = {
      x: t.clientX,
      y: t.clientY,
      t: performance.now(),
      from,
      axis: null,
      h: sheetRef.current?.offsetHeight || window.innerHeight * 0.85,
      top: miniRef.current?.getBoundingClientRect().top ?? t.clientY,
      pos: 0,
    };
  };
  const moveDrag = (e: React.TouchEvent) => {
    const d = drag.current;
    if (!d) return;
    const t = e.touches[0];
    const dx = t.clientX - d.x;
    const dy = t.clientY - d.y;
    if (!d.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      // Horizontal sobre el título de la mini (con lista) = cambiar de canción.
      const onTitle =
        d.from === "mini" &&
        hasPlaylistRef.current &&
        !!miniTextRef.current?.contains(e.target as Node);
      // Claramente horizontal = cambiar de canción; hacia arriba = abrir. Un
      // gesto hacia abajo desde la mini no hace nada (no debe mover la hoja).
      if (onTitle && Math.abs(dx) > Math.abs(dy) * 1.2) d.axis = "x";
      else if (d.from === "mini" && dy > 0) {
        drag.current = null;
        return;
      } else d.axis = "y";
    }
    if (d.axis === "x") {
      // El título se desliza y asoma la canción anterior/siguiente (como en
      // Spotify); en los extremos de la lista, con resistencia.
      const edge = (dx > 0 && !hasPrevRef.current) || (dx < 0 && !hasNextRef.current);
      const x = edge ? dx * 0.3 : dx;
      d.pos = x;
      const el = miniTextRef.current;
      if (el) {
        el.style.transition = "none";
        el.style.transform = `translateX(${x}px)`;
      }
      return;
    }
    if (d.from === "mini") {
      // El borde superior de la hoja sigue al dedo desde donde estaba la mini.
      const D = geo.current.D;
      const follow = Math.min(d.h, Math.max(D, d.top + dy - (window.innerHeight - d.h)));
      d.pos = follow;
      placeSheet(`${follow}px`, 0);
      placeShade(1 - (follow - D) / Math.max(1, d.h - D), 0);
    } else {
      const down = Math.max(0, dy);
      d.pos = down;
      placeSheet(`${down}px`, 0);
      placeShade(1 - down / d.h, 0);
    }
  };
  const endDrag = (e: React.TouchEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || !d.axis) return; // un toque: lo maneja el onClick del botón
    const t = e.changedTouches[0];
    const elapsed = Math.max(1, performance.now() - d.t);
    if (d.axis === "x") {
      swipedRef.current = true;
      const el = miniTextRef.current;
      const dx = d.pos;
      const vx = dx / elapsed;
      const w = el?.parentElement?.clientWidth ?? 200;
      const canGo = dx < 0 ? hasNextRef.current : hasPrevRef.current;
      if (el && canGo && (Math.abs(dx) > w * 0.3 || Math.abs(vx) > 0.45)) {
        // Termina de deslizar hasta la canción de al lado, cambia y se recoloca
        // sin salto (la nueva ya está en el centro).
        const dir = dx < 0 ? -1 : 1;
        const d2 = ms(240);
        el.style.transition = d2 ? `transform ${d2}ms ${SHEET_EASE}` : "none";
        el.style.transform = `translateX(${dir * w}px)`;
        window.setTimeout(() => {
          if (dir < 0) nextRef.current();
          else prevRef.current();
          requestAnimationFrame(() => {
            el.style.transition = "none";
            el.style.transform = "translateX(0)";
          });
        }, d2);
      } else if (el) {
        el.style.transition = `transform ${ms(260)}ms ${SHEET_EASE}`;
        el.style.transform = "translateX(0)";
      }
      return;
    }
    const vy = (t.clientY - d.y) / elapsed; // px/ms (+ = abajo)
    if (d.from === "mini") {
      // Queda abierta si subió lo bastante o con un gesto rápido hacia arriba;
      // si no, vuelve a guardarse (se desliza bajo la mini).
      const D = geo.current.D;
      if (d.pos - D < (d.h - D) * 0.6 || vy < -0.3) {
        shownRef.current = false;
        animateOpen(false, () => setExpanded(true));
      } else {
        shownRef.current = true;
        animateClose();
      }
    } else {
      if (d.pos > 110 || (d.pos > 30 && vy > 0.5)) minimize();
      else animateOpen(false);
    }
  };

  // La lectura en voz alta pausa la música: las dos a la vez no se entienden.
  useEffect(
    () =>
      onMusicPauseRequest(() => {
        playerRef.current?.pauseVideo?.();
      }),
    [],
  );

  const toggle = () => {
    const p = playerRef.current;
    if (!p) return;
    if (playing) p.pauseVideo?.();
    else p.playVideo?.();
  };
  const seek = (e: ReactMouseEvent<HTMLDivElement>) => {
    const p = playerRef.current;
    if (!p || !dur) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    p.seekTo?.(frac * dur, true);
    setCur(frac * dur);
  };
  const clearError = () => {
    setError(false);
    setErrorCode(null);
  };
  const playAt = (i: number) => {
    const p = playerRef.current;
    if (!p) return;
    if (i === idx && !error) {
      toggle();
      return;
    }
    clearError();
    expectedIdxRef.current = i;
    lastJumpRef.current = { t: performance.now(), enforced: false };
    p.playVideoAt?.(i);
    setIdx(i);
    if (shuffle) {
      setHistory((h) => [...h, idx]);
      setQueue((q) => q.filter((n) => n !== i));
    }
  };
  // Cambio optimista de pista (título/portada al instante; YouTube confirma
  // después con readMeta). Así el título deslizado no "vuelve" al anterior.
  const stepTo = (i: number) => {
    const id = playlist[i];
    if (!id) return;
    expectedIdxRef.current = i;
    setIdx(i);
    setVideoId(id);
    setTrack({ title: titles[id] ?? "", author: "" });
  };
  const jumpTo = (i: number) => {
    nearEndRef.current = false;
    lastJumpRef.current = { t: performance.now(), enforced: false };
    // Antes de pedirla: YouTube puede avisar del cambio en el acto.
    expectedIdxRef.current = i;
    clearError();
    playerRef.current?.playVideoAt?.(i);
    stepTo(i);
  };
  const next = () => {
    if (shuffle) {
      const q = queue.length ? queue : shuffledOrder(playlist.length, idx);
      const n = q[0];
      if (n == null) return;
      // Al agotarse, se sortea otra vuelta (sin repetir la que acaba de sonar).
      const rest = q.slice(1);
      setQueue(rest.length ? rest : shuffledOrder(playlist.length, n));
      setHistory((h) => [...h, idx]);
      jumpTo(n);
      return;
    }
    clearError();
    playerRef.current?.nextVideo?.();
    if (idx + 1 < playlist.length) stepTo(idx + 1);
  };
  const prev = () => {
    if (shuffle) {
      const n = history[history.length - 1];
      if (n == null) {
        playerRef.current?.seekTo?.(0, true);
        return;
      }
      setHistory((h) => h.slice(0, -1));
      setQueue((q) => [idx, ...q.filter((x) => x !== idx)]);
      jumpTo(n);
      return;
    }
    clearError();
    playerRef.current?.previousVideo?.();
    if (idx > 0) stepTo(idx - 1);
  };
  const toggleShuffle = () => {
    const v = !shuffle;
    shuffleRef.current = v;
    setShuffle(v);
    setQueue(v ? shuffledOrder(playlist.length, idx) : []);
    setHistory([]);
  };
  nextRef.current = next;
  prevRef.current = prev;

  // ── Canciones que YouTube no deja reproducir aquí (music-unavailable.ts) ──
  // Las conocidas se SALTAN al llegar; la que falla por primera vez se anota
  // para todos y, tras una cuenta atrás corta, suena la siguiente.
  const [skipSet, setSkipSet] = useState<Set<string>>(() => new Set(unavailableCache ?? []));
  useEffect(() => {
    if (!curId) return;
    let off = false;
    void fetchUnavailableIds().then((ids) => {
      if (off) return;
      unavailableCache = ids;
      setSkipSet(new Set(ids));
    });
    return () => {
      off = true;
    };
  }, [curId]);
  const listReady = !!current?.listId && count > 1;
  const skippable = error && !offline && errorCode !== null && UNAVAILABLE_CODES.has(errorCode);
  const reportedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!skippable || !videoId || errorCode === null || reportedRef.current === videoId) return;
    reportedRef.current = videoId;
    reportUnavailable(videoId, track.title || titles[videoId] || null, errorCode);
    setSkipSet((prevSet) => new Set(prevSet).add(videoId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skippable, videoId, errorCode]);
  // Cuenta atrás (3, 2, 1) y salto. «Quedarme aquí» la cancela para ESTA pista.
  const [skipIn, setSkipIn] = useState<number | null>(null);
  const stayRef = useRef<string | null>(null);
  useEffect(() => {
    if (!skippable || !listReady || !videoId || stayRef.current === videoId) {
      setSkipIn(null);
      return;
    }
    setSkipIn(SKIP_AFTER_S);
    const t = setInterval(() => setSkipIn((n) => (n === null ? null : n - 1)), 1000);
    return () => clearInterval(t);
  }, [skippable, listReady, videoId]);
  useEffect(() => {
    if (skipIn !== 0) return;
    setSkipIn(null);
    nextRef.current();
  }, [skipIn]);
  const stayHere = () => {
    stayRef.current = videoId;
    setSkipIn(null);
  };
  // Llegar a una canción ya anotada: se salta en el acto (con tope, por si
  // toda la lista fallara, para no girar sin fin).
  const autoSkipsRef = useRef(0);
  useEffect(() => {
    if (!videoId || !listReady || !skipSet.has(videoId)) return;
    if (stayRef.current === videoId || autoSkipsRef.current >= 8) return;
    autoSkipsRef.current += 1;
    nextRef.current();
  }, [videoId, skipSet, listReady]);
  useEffect(() => {
    if (playing) autoSkipsRef.current = 0;
  }, [playing]);

  // Lo que suena, para el riel del lector (music-dock.ts). Se publica tras cada
  // render; el store solo avisa si algo cambió (no re-renderiza el riel por los
  // tics del progreso, que se pintan directo en el DOM).
  useEffect(() => {
    if (!current) {
      publishNowPlaying(null);
      return;
    }
    const withList = !!current.listId && count > 1;
    const pIdx = shuffle ? (history[history.length - 1] ?? -1) : idx - 1;
    const nIdx = shuffle ? (queue[0] ?? -1) : idx + 1;
    const np: NowPlaying = {
      title:
        error && !skippable
          ? "No disponible"
          : track.title || (videoId ? titles[videoId] : null) || current.title,
      sub: withList ? `Pista ${idx + 1} de ${count}` : track.author || "Reproduciendo",
      thumb: !error && videoId ? thumbUrl(videoId) : null,
      playing,
      loading: !error && !(engaged || !!track.title || dur > 0),
      error,
      hasPrev: withList && pIdx >= 0,
      hasNext: withList && nIdx >= 0 && nIdx < playlist.length,
      trackKey: `${current.id}:${videoId ?? ""}`,
    };
    publishNowPlaying(np);
  });
  useEffect(() => () => publishNowPlaying(null), []);
  // Acciones para el riel (siempre las de este render: usan el estado actual).
  useEffect(() => {
    setMusicActions({
      toggle,
      next,
      prev,
      open: (origin) => {
        originRef.current = origin ?? null;
        openSheet(true);
      },
    });
  });
  useEffect(() => () => setMusicActions(null), []);

  if (!current) return null;

  const hasPlaylist = !!current.listId && count > 1;
  hasPlaylistRef.current = hasPlaylist;
  const prevIdx = shuffle ? (history[history.length - 1] ?? -1) : idx - 1;
  const nextIdx = shuffle ? (queue[0] ?? -1) : idx + 1;
  hasPrevRef.current = hasPlaylist && prevIdx >= 0;
  hasNextRef.current = hasPlaylist && nextIdx >= 0 && nextIdx < playlist.length;
  // Títulos de las pistas vecinas (se ven al deslizar el título de la mini).
  const neighbor = (i: number) => {
    const id = playlist[i];
    if (!id) return null;
    return { title: titles[id] || `Pista ${i + 1}`, sub: `Pista ${i + 1} de ${count}` };
  };
  const prevTrack = hasPlaylist ? neighbor(prevIdx) : null;
  const nextTrack = hasPlaylist ? neighbor(nextIdx) : null;
  const loaded = engaged || !!track.title || dur > 0;
  const displayTitle =
    error && !skippable
      ? "No disponible"
      : track.title || (videoId ? titles[videoId] : null) || current.title;
  const thumb = (!error || skippable) && videoId ? thumbUrl(videoId) : null;
  const titleFor = (id: string, i: number): string | null | undefined =>
    i === idx && track.title ? track.title : titles[id];
  // En modo lista el escenario es una miniatura: nada de avisos grandes dentro.
  const bigStage = !listOpen;
  const q = normalize(query.trim());
  const visible = listIds
    .map((id, i) => ({ id, i }))
    .filter(({ id, i }) => {
      if (!q) return true;
      const t = titleFor(id, i);
      return String(i + 1) === q || (!!t && normalize(t).includes(q));
    });

  const miniBar = (
    <div
      ref={miniRef}
      className={
        (slotted
          ? "pointer-events-auto relative mb-2 w-full "
          : "fixed inset-x-0 z-[60] w-[calc(100%-2rem)] ") +
        "mini-player-glass mx-auto touch-none max-w-[360px] overflow-hidden rounded-3xl bg-neutral-900/60 backdrop-blur-xl backdrop-saturate-150 ring-1 ring-white/15 shadow-xl shadow-black/25 p-2 flex items-center gap-3"
      }
      style={{
        bottom: slotted
          ? undefined
          : `calc(max(env(safe-area-inset-bottom, 0px) - 6px, 0.6rem) + ${MINI_LIFT})`,
        // Al ocultarse la barra de pestañas (leyendo), baja a su sitio. En el
        // lector (acoplada) se retira hacia abajo y se funde. La opacidad va
        // en el MISMO elemento del backdrop-filter (sin «fantasma» en WebKit).
        transform: docked
          ? `translateY(calc(${MINI_LIFT} + 100%))`
          : `translateY(${navVisible ? "0px" : MINI_LIFT})`,
        opacity: docked ? 0 : 1,
        pointerEvents: docked ? "none" : undefined,
        transition: "transform 600ms cubic-bezier(0.4,0,0.2,1), opacity 300ms ease",
      }}
      aria-hidden={docked || undefined}
      inert={docked || undefined}
      onTouchStart={(e) => startDrag(e, "mini")}
      onTouchMove={moveDrag}
      onTouchEnd={endDrag}
      onTouchCancel={endDrag}
    >
      <PlayerAmbient thumb={thumb} expanded={false} />
      <button
        onClick={() => openSheet(true)}
        aria-label="Abrir reproductor"
        className="relative size-12 shrink-0 overflow-hidden rounded-lg bg-black"
      >
        {thumb ? (
          <img src={thumb} alt="" className="size-full object-cover" />
        ) : (
          <span className="flex size-full items-center justify-center">
            {error ? (
              <Music2 className="size-5 text-white/50" />
            ) : (
              <Loader2 className="size-4 animate-spin text-white/70" />
            )}
          </span>
        )}
      </button>
      {/* Título: tira de 3 (anterior · actual · siguiente) que se desliza con
          el dedo; solo se ve la del centro. */}
      <div className="relative flex-1 min-w-0 overflow-hidden">
        <div ref={miniTextRef} className="flex w-[300%] -ml-[100%] will-change-transform">
          <div className="w-1/3 min-w-0 pr-2" aria-hidden>
            {prevTrack && (
              <>
                <p className="text-footnote font-semibold text-white leading-snug line-clamp-1">
                  {prevTrack.title}
                </p>
                <p className="text-caption text-white/60 line-clamp-1">{prevTrack.sub}</p>
              </>
            )}
          </div>
          <button
            onClick={() => {
              if (swipedRef.current) {
                swipedRef.current = false;
                return;
              }
              openSheet(true);
            }}
            onTouchStart={() => {
              swipedRef.current = false;
            }}
            className="w-1/3 min-w-0 text-left"
            aria-label="Abrir reproductor"
          >
            <p className="text-footnote font-semibold text-white leading-snug line-clamp-1">
              {displayTitle}
            </p>
            <p className="text-caption text-white/60 line-clamp-1">
              {hasPlaylist ? `Pista ${idx + 1} de ${count}` : track.author || "Reproduciendo"}
            </p>
          </button>
          <div className="w-1/3 min-w-0 pl-2" aria-hidden>
            {nextTrack && (
              <>
                <p className="text-footnote font-semibold text-white leading-snug line-clamp-1">
                  {nextTrack.title}
                </p>
                <p className="text-caption text-white/60 line-clamp-1">{nextTrack.sub}</p>
              </>
            )}
          </div>
        </div>
      </div>
      <button
        onClick={toggle}
        aria-label={playing ? "Pausar" : "Reproducir"}
        className="relative size-9 rounded-full bg-white flex items-center justify-center shrink-0 active:scale-95 transition"
      >
        {playing ? (
          <Pause className="size-4 text-neutral-900 fill-current" />
        ) : (
          <Play className="size-4 text-neutral-900 fill-current ml-0.5" />
        )}
      </button>
      <button
        onClick={close}
        aria-label="Cerrar reproductor"
        className="relative size-8 rounded-full flex items-center justify-center text-white/70 hover:text-white shrink-0"
      >
        <X className="size-4" />
      </button>
      {/* Progreso fino pegado al borde inferior, como en Spotify. */}
      <div className="pointer-events-none absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-white/15">
        <div
          data-mp-prog
          className="h-full w-full origin-left rounded-full bg-white/80"
          style={{ transform: "scaleX(0)" }}
        />
      </div>
    </div>
  );

  return (
    <>
      <div
        ref={shadeRef}
        // Sin blur propio: la hoja de encima ya desenfoca (dos blurs apilados
        // de pantalla completa costaban el doble sin verse distinto).
        className="music-shade fixed inset-0 z-[105] bg-black/60"
        // Opacidad y transición las pone el gesto/animación (placeShade).
        style={{ opacity: 0, pointerEvents: expanded ? "auto" : "none" }}
        onClick={minimize}
        aria-hidden
      />

      {/* Hoja del reproductor: SIEMPRE montada (el iframe de YouTube vive aquí y
          no se recarga). Cerrada, queda escondida bajo el borde inferior. */}
      <div
        ref={sheetRef}
        className={
          // Hoja normal (90dvh, como las demás; la de pantalla completa no
          // gustó). Sin sombra grande ni filtros: solo se mueve con transform.
          "fixed inset-x-0 bottom-0 z-[110] mx-auto h-[90dvh] w-full max-w-[430px] overflow-hidden rounded-t-3xl bg-neutral-950 ring-1 ring-white/10 will-change-transform px-4 pt-2 flex flex-col gap-3 pb-[calc(env(safe-area-inset-bottom)+1rem)]"
        }
        // Posición inicial; desde aquí la mueven animateOpen/animateClose y el
        // dedo (valor constante: React no lo vuelve a escribir).
        style={{ transform: `translateY(${SHEET_CLOSED})` }}
        aria-hidden={!expanded || undefined}
        inert={!expanded || undefined}
      >
        <PlayerAmbient thumb={thumb} expanded />
        {/* Zona de arrastre para minimizar (como Spotify): el asa y la cabecera. */}
        {
          // Cabecera como Spotify: ⌄ · qué suena · ✕ (sin la palabra
          // «Minimizar»: el icono basta, igual que la ✕).
          <div data-drag-zone className="relative flex h-10 items-center gap-2 touch-none">
            <span
              aria-hidden
              className="pointer-events-none absolute left-1/2 -top-1 h-[3px] w-9 -translate-x-1/2 rounded-full bg-white/25"
            />
            <button
              onClick={minimize}
              aria-label="Minimizar"
              className="grid size-9 shrink-0 place-items-center rounded-full text-white/80 active:bg-white/10"
            >
              <ChevronDown className="size-6" />
            </button>
            {/* Sin rótulo aquí («Reproduciendo la lista» + nombre llenaban la
                cabecera): el nombre de la lista va en la cabecera de la lista,
                y la canción ya se lee bajo el video. */}
            <div className="min-w-0 flex-1" />
            <button
              onClick={close}
              aria-label="Cerrar reproductor"
              className="grid size-9 shrink-0 place-items-center rounded-full text-white/80 active:bg-white/10"
            >
              <X className="size-5" />
            </button>
          </div>
        }

        {/* Escenario del video — MISMO nodo en las dos vistas (no se
            recarga). En la de lista se funde y la lista sube encima: nunca se
            escala ni cambia de tamaño (Safari redibujaba el iframe). */}
        <div
          ref={stageRef}
          className="relative aspect-video w-full shrink-0 overflow-hidden rounded-2xl bg-black ring-1 ring-white/10"
        >
          <div ref={hostRef} className="absolute inset-0 h-full w-full" />
          {!loaded && !error && (
            // pointer-events-none: los toques pasan al iframe. En iPhone, si la
            // lista se quedó preparada sin arrancar, tocar el ▶ de YouTube (un
            // gesto DENTRO del iframe) es lo que la desbloquea; antes este velo
            // lo tapaba. Con carga lenta el velo se aclara para que se vea.
            <div
              className={
                "pointer-events-none absolute inset-0 flex flex-col items-center gap-2 px-6 text-center " +
                (bigStage && slow ? "justify-end pb-4 bg-black/35" : "justify-center bg-black/80")
              }
            >
              <Loader2
                className={"animate-spin text-white/80 " + (bigStage ? "size-6" : "size-4")}
              />
              {bigStage && slow && (
                <>
                  <p className="text-label text-white/90 leading-snug drop-shadow">
                    {offline
                      ? "Sin conexión. La música necesita internet para sonar."
                      : (current.hint ?? "Está tardando. Toca ▶ en el video o reintenta.")}
                  </p>
                  <button
                    onClick={retry}
                    className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1.5 text-label font-semibold text-white ring-1 ring-white/20 active:bg-black/70"
                  >
                    <RotateCw className="size-3.5" /> Reintentar
                  </button>
                </>
              )}
            </div>
          )}
          {error && !bigStage && (
            <div className="absolute inset-0 flex items-center justify-center bg-black">
              <Music2 className="size-5 text-white/50" />
            </div>
          )}
          {error && bigStage && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-black px-6 text-center">
              <p className="text-body-sm font-semibold text-white leading-snug text-balance">
                {youtubeErrorMessage(errorCode, offline)}
              </p>
              {skippable && skipIn !== null ? (
                <>
                  {/* Cuenta atrás: aro que se vacía (solo stroke-dashoffset). */}
                  <div className="relative size-11" aria-live="polite">
                    <svg className="size-11 -rotate-90" viewBox="0 0 56 56" aria-hidden="true">
                      <circle
                        cx="28"
                        cy="28"
                        r="24"
                        fill="none"
                        strokeWidth="4"
                        className="stroke-white/15"
                      />
                      <circle
                        cx="28"
                        cy="28"
                        r="24"
                        fill="none"
                        strokeWidth="4"
                        strokeLinecap="round"
                        className="stroke-white transition-[stroke-dashoffset] duration-1000 ease-linear"
                        style={{
                          strokeDasharray: 150.8,
                          strokeDashoffset: 150.8 * (1 - skipIn / SKIP_AFTER_S),
                        }}
                      />
                    </svg>
                    <span className="absolute inset-0 grid place-items-center text-body font-bold text-white tabular-nums">
                      {skipIn}
                    </span>
                  </div>
                  <p className="text-label text-white/65">Pasamos a la siguiente…</p>
                </>
              ) : (
                !skippable && (
                  <p className="text-label text-white/60 leading-snug">
                    {offline
                      ? "Vuelve a intentarlo cuando tengas conexión."
                      : "Revisa tu conexión y vuelve a intentarlo."}
                  </p>
                )
              )}
              <div className="flex flex-wrap items-center justify-center gap-2">
                {skippable && skipIn !== null ? (
                  <button
                    onClick={stayHere}
                    className="inline-flex items-center rounded-full bg-white/15 px-3.5 py-1.5 text-label font-semibold text-white active:bg-white/25"
                  >
                    Quedarme aquí
                  </button>
                ) : skippable ? (
                  hasPlaylist && (
                    <button
                      onClick={next}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 text-label font-semibold text-white active:bg-white/25"
                    >
                      <SkipForward className="size-3.5" /> Siguiente
                    </button>
                  )
                ) : (
                  <>
                    <button
                      onClick={retry}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 text-label font-semibold text-white active:bg-white/25"
                    >
                      <RotateCw className="size-3.5" /> Reintentar
                    </button>
                    {hasPlaylist && (
                      <button
                        onClick={next}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 text-label font-semibold text-white active:bg-white/25"
                      >
                        <SkipForward className="size-3.5" /> Siguiente
                      </button>
                    )}
                  </>
                )}
                {skippable && errorCode !== 100 && videoId && (
                  <a
                    href={`https://www.youtube.com/watch?v=${videoId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-label font-semibold text-black active:bg-white/85"
                  >
                    Escuchar en YouTube <ExternalLink className="size-3.5" />
                  </a>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Título, progreso y controles. Hijo DIRECTO de la hoja (measure usa
            su offsetTop). En la altura grande se funde (morph). */}
        <div
          ref={infoRef}
          // relative: sin posición, el fondo ambiental (absoluto) se pintaba
          // ENCIMA y título y controles se veían apagados.
          className="relative shrink-0"
          aria-hidden={listOpen || undefined}
          inert={listOpen || undefined}
        >
          {
            <>
              <p className="text-callout font-semibold text-white leading-snug line-clamp-1">
                {displayTitle}
              </p>
              <p className="text-label text-white/60 mt-0.5 line-clamp-1">
                {hasPlaylist ? `Pista ${idx + 1} de ${count}` : track.author || current.title}
              </p>

              <div
                className="mt-3 h-1.5 rounded-full bg-white/20 cursor-pointer relative"
                onClick={seek}
              >
                <div
                  data-mp-prog
                  className="absolute inset-0 origin-left rounded-full bg-white"
                  style={{ transform: "scaleX(0)" }}
                />
              </div>
              <div className="flex justify-between text-2xs text-white/50 mt-1.5 tabular-nums">
                <span data-mp-cur />
                <span>{fmtTime(dur)}</span>
              </div>

              <div className="flex items-center justify-center gap-7 mt-1">
                {/* Aleatorio (solo listas). Activo = blanco con punto debajo,
                      como en Spotify; a la derecha, un hueco igual para que el
                      ▶ quede centrado. */}
                {hasPlaylist && (
                  <button
                    onClick={toggleShuffle}
                    aria-label={shuffle ? "Desactivar aleatorio" : "Reproducción aleatoria"}
                    aria-pressed={shuffle}
                    className={
                      "relative p-1 transition-colors " + (shuffle ? "text-white" : "text-white/45")
                    }
                  >
                    <Shuffle className="size-[18px]" strokeWidth={2} />
                    {shuffle && (
                      <span className="absolute left-1/2 -bottom-1 size-1 -translate-x-1/2 rounded-full bg-white" />
                    )}
                  </button>
                )}
                <button
                  onClick={prev}
                  disabled={!hasPlaylist}
                  aria-label="Anterior"
                  className="text-white/85 disabled:opacity-30"
                >
                  <SkipBack className="size-5 fill-current" strokeWidth={1.5} />
                </button>
                <button
                  onClick={toggle}
                  aria-label={playing ? "Pausar" : "Reproducir"}
                  className="size-14 rounded-full bg-white flex items-center justify-center shadow-lg shadow-black/30 active:scale-95 transition"
                >
                  {playing ? (
                    <Pause className="size-6 text-neutral-900 fill-current" />
                  ) : (
                    <Play className="size-6 text-neutral-900 fill-current ml-0.5" />
                  )}
                </button>
                <button
                  onClick={next}
                  disabled={!hasPlaylist}
                  aria-label="Siguiente"
                  className="text-white/85 disabled:opacity-30"
                >
                  <SkipForward className="size-5 fill-current" strokeWidth={1.5} />
                </button>
                {hasPlaylist && <span className="w-[26px]" aria-hidden />}
              </div>

              {current.fallbackUrl && (
                <div className="mt-2 text-center">
                  <a
                    href={current.fallbackUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-caption text-white/50 hover:text-white/85 transition"
                  >
                    <ExternalLink className="size-3" /> Abrir en YouTube
                  </a>
                </div>
              )}
            </>
          }
        </div>

        {hasPlaylist && playlist.length > 1 && (
          // Lista: fija bajo la miniatura de la altura grande y, en la mediana,
          // bajada (translateY) justo debajo de los controles.
          <div
            ref={listPanelRef}
            className="absolute inset-x-4 top-[160px] bottom-[calc(env(safe-area-inset-bottom)+1rem)] flex flex-col rounded-2xl bg-neutral-900/90 ring-1 ring-white/10"
          >
            <button
              onClick={() => setDetent(listOpen ? "medium" : "large")}
              aria-expanded={listOpen}
              className="flex w-full items-center gap-1.5 px-3 pt-2.5 pb-1.5 text-left text-caption font-semibold text-white/55 active:text-white/80"
            >
              <ListMusic className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate text-label text-white/85">
                {current.title}
                <span className="font-medium text-white/45"> · {playlist.length}</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-white/75">
                {listOpen ? "Reducir" : "Ampliar"}
                <ChevronUp
                  className={
                    "size-3.5 transition-transform duration-500 " + (listOpen ? "rotate-180" : "")
                  }
                />
              </span>
            </button>
            {/* Buscador. text-base (16px) para que iOS no haga zoom al
                enfocar. Al enfocarlo, la hoja sube a la altura grande. */}
            <label className="mx-2 mb-2 mt-0.5 flex items-center gap-2 rounded-xl bg-white/10 px-3 py-1.5 ring-1 ring-white/10 focus-within:ring-white/30">
              <Search className="size-4 shrink-0 text-white/50" />
              <input
                value={query}
                onFocus={() => detentRef.current === "medium" && setDetent("large")}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar en la lista"
                enterKeyHint="search"
                className="min-w-0 flex-1 bg-transparent text-base text-white placeholder:text-white/40 outline-none"
              />
              {query && (
                <button
                  onClick={() => setQuery("")}
                  aria-label="Borrar búsqueda"
                  className="text-white/50"
                >
                  <X className="size-4" />
                </button>
              )}
            </label>
            <div
              ref={listRef}
              className="relative min-h-[7.5rem] flex-1 overflow-y-auto overscroll-contain px-1.5 pb-1.5"
            >
              {q && visible.length === 0 && (
                <p className="px-3 py-6 text-center text-footnote text-white/45">
                  Ninguna canción coincide con “{query.trim()}”.
                </p>
              )}
              {visible.map(({ id, i }) => {
                const active = i === idx;
                const title = titleFor(id, i);
                // Anotada como no disponible: se ve atenuada y se salta.
                const off = skipSet.has(id);
                return (
                  <button
                    key={`${id}-${i}`}
                    data-idx={i}
                    onClick={() => playAt(i)}
                    aria-current={active ? "true" : undefined}
                    className={
                      // content-visibility: las filas fuera de la vista no se
                      // pintan (listas de cientos de canciones: abrir la hoja
                      // ya no rasteriza la lista entera).
                      "flex w-full items-center gap-3 rounded-xl p-1.5 text-left transition-colors [content-visibility:auto] [contain-intrinsic-size:auto_48px] " +
                      (active ? "bg-white/15" : "hover:bg-white/5 active:bg-white/10") +
                      (off && !active ? " opacity-45" : "")
                    }
                  >
                    <div className="relative aspect-video w-16 shrink-0 overflow-hidden rounded-md bg-white/10">
                      <img
                        src={thumbUrl(id)}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover"
                      />
                      {active && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                          {playing ? (
                            <Volume2 className="size-4 text-white" />
                          ) : (
                            <Play className="size-4 text-white fill-current" />
                          )}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      {title === undefined ? (
                        <span className="block h-3 w-3/4 animate-pulse rounded bg-white/15" />
                      ) : (
                        <p
                          className={
                            "text-footnote leading-snug line-clamp-2 " +
                            (title === null
                              ? "italic text-white/40"
                              : active
                                ? "font-semibold text-white"
                                : "text-white/80")
                          }
                        >
                          {title ?? "Video no disponible"}
                        </p>
                      )}
                      {off && (
                        <span className="block text-caption text-white/45">
                          Solo en YouTube · se salta
                        </span>
                      )}
                    </div>
                    <span className="w-5 shrink-0 text-right text-caption tabular-nums text-white/35">
                      {i + 1}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* "Sonando ahora" compacto junto a la miniatura del video, en la
            altura grande. Posicionado a mano: top = padding (1rem) + cabecera
            h-7 + gap-3; alto = el de la miniatura (112 px en 16:9). Opacidad y
            posición las lleva el morph. */}
        {
          <div
            ref={compactRef}
            style={{ opacity: 0, transform: "translateX(16px)" }}
            className={
              "absolute inset-x-4 top-[4rem] flex h-[3.9375rem] items-center gap-3" +
              (listOpen ? "" : " pointer-events-none")
            }
            aria-hidden={!listOpen || undefined}
            inert={!listOpen || undefined}
          >
            {/* Portada (imagen, no el video: el iframe se queda quieto debajo). */}
            <div className="h-full w-28 shrink-0 overflow-hidden rounded-xl bg-white/10">
              {thumb && <img src={thumb} alt="" className="size-full object-cover" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-body-sm font-semibold leading-snug text-white line-clamp-2">
                {displayTitle}
              </p>
              <p className="mt-0.5 text-caption text-white/55 tabular-nums line-clamp-1">
                {hasPlaylist ? `Pista ${idx + 1} de ${count}` : track.author}
                {dur > 0 && (
                  <>
                    {" · "}
                    <span data-mp-cur />
                  </>
                )}
              </p>
            </div>
            <button
              onClick={toggle}
              aria-label={playing ? "Pausar" : "Reproducir"}
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white shadow-lg shadow-black/30 active:scale-95 transition"
            >
              {playing ? (
                <Pause className="size-4 text-neutral-900 fill-current" />
              ) : (
                <Play className="size-4 text-neutral-900 fill-current ml-0.5" />
              )}
            </button>
            <button
              onClick={next}
              disabled={!hasPlaylist}
              aria-label="Siguiente"
              className="shrink-0 p-1 text-white/85 disabled:opacity-30"
            >
              <SkipForward className="size-5 fill-current" strokeWidth={1.5} />
            </button>
          </div>
        }
      </div>

      {/* Barra mini (fuera del lector): pieza aparte que no desaparece al
          abrir/cerrar (la hoja se desliza por encima). Deslizarla hacia arriba
          abre la hoja siguiendo el dedo; deslizar el título a los lados cambia
          de canción. Aspecto oscuro de siempre. En el móvil va DENTRO del
          bloque sticky de la barra de pestañas (mini-slot.ts), justo encima de
          ella: así suben y bajan juntas también en Safari. En el lector se
          retira: la música vive en el riel (music-dock.ts). */}
      {slotted && miniSlot ? createPortal(miniBar, miniSlot) : miniBar}
    </>
  );
}
