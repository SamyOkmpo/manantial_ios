import { useEffect, useRef, useState } from "react";
import { AudioLines, Pause, Play, SkipBack, SkipForward, X } from "lucide-react";
import type { SpeechPlaybackState } from "@/hooks/useChapterSpeech";
import { CoachMark } from "@/components/CoachMark";

// Avisos de primera vez (se guardan como vistos solo si estuvieron ≥ 2 s en
// pantalla o se cerraron a mano: un aviso que nadie llegó a ver vuelve a salir).
const LS_TIP = "manantial.speechRailTip2";
const LS_TIP_RESUME = "manantial.speechResumeTip";
const SEEN_AFTER_MS = 2000;
// Circunferencia del anillo de avance (r = 16 en un viewBox de 36).
const RING = 2 * Math.PI * 16;

type Props = {
  state: Exclude<SpeechPlaybackState, "idle">;
  currentVerse: number | null;
  currentIndex: number;
  verseCount: number;
  onPlayPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  /** Abre la hoja con el resto de controles. */
  onOpen: () => void;
  /** Deja de escuchar: la pastilla vuelve a ser la de capítulos. */
  onStop: () => void;
  /** Sube cada vez que se pliega la hoja (para el aviso «La lectura sigue»). */
  minimizeTick?: number;
};

function seen(key: string): boolean {
  try {
    return !!localStorage.getItem(key);
  } catch {
    return true; // sin almacenamiento no se puede recordar: mejor no insistir
  }
}
function markSeen(key: string) {
  try {
    localStorage.setItem(key, "1");
  } catch {
    /* ignore */
  }
}

/**
 * Contenido de la pastilla de capítulos mientras se escucha el capítulo. La
 * pastilla es la MISMA pieza de vidrio (no añade capas): cambia su contenido.
 * Las flechas pasan de ‹ › a ⏮ ⏭ (saltan de versículo) para que no parezca que
 * los mismos botones hacen dos cosas; la × devuelve la pastilla de capítulos.
 */
export function SpeechRail({
  state,
  currentVerse,
  currentIndex,
  verseCount,
  onPlayPause,
  onPrev,
  onNext,
  onOpen,
  onStop,
  minimizeTick = 0,
}: Props) {
  const playing = state === "playing";
  const progress = verseCount > 0 ? (currentIndex + 1) / verseCount : 0;

  // Aviso de la primera vez: explica ⏮ ⏭ y el centro, con halo en esos
  // botones. Se va con «Entendido», tocando fuera o a los 8 s.
  const [tip, setTip] = useState<"intro" | "resume" | null>(null);
  const shownAt = useRef(0);
  useEffect(() => {
    if (seen(LS_TIP)) return;
    const t0 = setTimeout(() => {
      shownAt.current = Date.now();
      setTip("intro");
    }, 300);
    const t1 = setTimeout(() => closeTip(false), 8300);
    return () => {
      clearTimeout(t0);
      clearTimeout(t1);
      // Si se desmonta antes de 2 s (dejó de escuchar), vuelve a salir otro día.
      if (shownAt.current && Date.now() - shownAt.current >= SEEN_AFTER_MS) markSeen(LS_TIP);
    };
  }, []);
  function closeTip(byUser: boolean) {
    setTip((cur) => {
      if (cur === "intro" && (byUser || Date.now() - shownAt.current >= SEEN_AFTER_MS)) {
        markSeen(LS_TIP);
      }
      return null;
    });
  }
  // La primera vez que se pliega la hoja: «La lectura sigue».
  useEffect(() => {
    if (minimizeTick === 0 || seen(LS_TIP_RESUME)) return;
    markSeen(LS_TIP_RESUME);
    const t0 = setTimeout(() => setTip("resume"), 450);
    const t1 = setTimeout(() => setTip((c) => (c === "resume" ? null : c)), 4450);
    return () => {
      clearTimeout(t0);
      clearTimeout(t1);
    };
  }, [minimizeTick]);
  // Halo sobre los botones que explica el aviso (solo transform/opacity).
  const halo = (on: boolean) => (on ? " speech-halo" : "");

  const iconBtn =
    "inline-flex items-center justify-center size-9 rounded-full text-foreground/70 transition-all active:scale-95 hover:bg-muted/70 hover:text-foreground";

  return (
    <>
      {/* Play/pausa con anillo de avance del capítulo */}
      <button
        onClick={onPlayPause}
        aria-label={playing ? "Pausar lectura" : "Reanudar lectura"}
        className="relative inline-flex items-center justify-center size-9 rounded-full bg-primary/15 text-primary transition-all active:scale-95"
      >
        <svg
          viewBox="0 0 36 36"
          aria-hidden="true"
          className="absolute inset-0 size-9 -rotate-90 pointer-events-none"
        >
          <circle
            cx="18"
            cy="18"
            r="16"
            fill="none"
            strokeWidth="2"
            className="stroke-primary/20"
          />
          <circle
            cx="18"
            cy="18"
            r="16"
            fill="none"
            strokeWidth="2"
            strokeLinecap="round"
            className="stroke-primary"
            strokeDasharray={RING}
            strokeDashoffset={RING * (1 - progress)}
            style={{ transition: "stroke-dashoffset 400ms ease" }}
          />
        </svg>
        {playing ? (
          <Pause className="size-3.5" fill="currentColor" />
        ) : (
          <Play className="size-3.5 ml-0.5" fill="currentColor" />
        )}
      </button>
      <span className="w-px h-5 bg-border/50 mx-0.5 shrink-0" aria-hidden="true" />

      <button
        onClick={onPrev}
        aria-label="Versículo anterior"
        className={iconBtn + halo(tip === "intro")}
      >
        <SkipBack className="size-4" fill="currentColor" />
      </button>

      {/* Centro: estado + versículo; abre la hoja */}
      <button
        onClick={() => {
          closeTip(true);
          onOpen();
        }}
        aria-label="Abrir controles de audio"
        className={
          "relative flex flex-col items-center justify-center h-9 min-w-[6.5rem] px-2 rounded-full leading-none transition-all active:scale-95 hover:bg-muted/70" +
          halo(tip !== null)
        }
      >
        <span className="text-micro font-bold uppercase tracking-label text-primary">
          {playing ? "Escuchando" : "En pausa"}
        </span>
        <span className="mt-0.5 text-footnote font-semibold tabular-nums text-foreground">
          v. {currentVerse ?? "—"}
          <span className="text-muted-foreground/70 font-normal"> / {verseCount}</span>
        </span>
      </button>

      <button
        onClick={onNext}
        aria-label="Versículo siguiente"
        className={iconBtn + halo(tip === "intro")}
      >
        <SkipForward className="size-4" fill="currentColor" />
      </button>
      <span className="w-px h-5 bg-border/50 mx-0.5 shrink-0" aria-hidden="true" />

      <button onClick={onStop} aria-label="Dejar de escuchar" className={iconBtn}>
        <X className="size-4" />
      </button>

      <CoachMark
        open={tip === "intro"}
        onDismiss={() => closeTip(true)}
        icon={<AudioLines className="size-5" />}
        title="Estás escuchando"
        body="La pastilla ahora controla el audio."
        chips={[
          <>
            <SkipBack className="size-3" fill="currentColor" />
            <SkipForward className="size-3" fill="currentColor" />
            Saltan de versículo
          </>,
          "Centro · más opciones",
        ]}
        actionLabel="Entendido"
      />
      <CoachMark
        open={tip === "resume"}
        onDismiss={() => setTip(null)}
        icon={<Pause className="size-4" fill="currentColor" />}
        title="La lectura sigue"
        body="Toca aquí para volver a los controles."
        compact
      />
    </>
  );
}
