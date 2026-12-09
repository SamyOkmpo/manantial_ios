import { useEffect, useState, type ReactNode } from "react";
import { useSheetExit } from "@/hooks/useSheetExit";
import { BodyPortal } from "@/components/ui/body-portal";
import * as SliderPrimitive from "@radix-ui/react-slider";
import {
  Pause,
  Play,
  SkipBack,
  SkipForward,
  ChevronDown,
  ChevronRight,
  X,
  Moon,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { haptic } from "@/lib/haptics";
import { DEFAULT_RATE, type SpeechPlaybackState } from "@/hooks/useChapterSpeech";
import { SpeechVoicePicker } from "@/components/SpeechVoicePicker";
import { buildVoiceLabels } from "@/lib/speech-voices";

const IS_IOS =
  typeof navigator !== "undefined" &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

const IS_ANDROID = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

// Velocidades a un toque (como el temporizador), en una sola fila. En iPhone
// la velocidad 1 ya suena rápida: 0,75–0,9 es un ritmo pausado de lectura.
const RATE_CHOICES = [0.6, 0.75, 0.9, 1, 1.25];
const SLEEP_CHOICES: Array<[number | null, string]> = [
  [null, "No"],
  [15, "15 min"],
  [30, "30 min"],
  [60, "60 min"],
];
// Tipografía del sistema (SF en iPhone): la hoja es «controles», no lectura.
const SYSTEM_FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif';

function fmtRate(r: number): string {
  return `${String(r).replace(".", ",")}×`;
}
function fmtLeft(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
function fmtRemaining(sec: number): string {
  if (sec < 60) return "< 1 min";
  const m = Math.round(sec / 60);
  return m < 60 ? `≈ ${m} min` : `≈ ${Math.floor(m / 60)} h ${m % 60} min`;
}

type Props = {
  state: SpeechPlaybackState;
  title: string;
  currentVerse: number | null;
  currentIndex: number;
  verseCount: number;
  /** Índices (0-based) de los versículos que abren una sección con título. */
  markers?: number[];
  /** Estimación del tiempo que queda de capítulo, en segundos. */
  remainingSec?: number;
  onPlayPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  onScrubToIndex: (index: number) => void;
  /** Deja de escuchar (la pastilla vuelve a ser la de capítulos). */
  onStop: () => void;
  /** Pliega la hoja; la lectura sigue y se controla desde la pastilla. */
  onMinimize: () => void;
  rate: number;
  onRateChange: (r: number) => void;
  voices: SpeechSynthesisVoice[];
  voiceURI: string | null;
  onVoiceChange: (uri: string | null) => void;
  /** Voz que realmente suena (la elegida o la mejor en automático). */
  activeVoice?: SpeechSynthesisVoice | null;
  hiddenVoiceURIs: Set<string>;
  onVoiceHiddenChange: (uri: string, hidden: boolean) => void;
  /** Voz que se está probando (voiceURI) o null. */
  previewURI: string | null;
  onPreviewVoice: (voice: SpeechSynthesisVoice) => void;
  onStopPreview: () => void;
  autoNext: boolean;
  onAutoNextChange: (on: boolean) => void;
  sleepUntil: number | null;
  onSleepChange: (minutes: number | null) => void;
  isDark: boolean;
};

/** Botón redondo tonal (estilo iOS): fondo tenue, se tiñe cuando está activo. */
function TonalButton({
  active,
  onClick,
  label,
  expanded,
  children,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  expanded?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      aria-expanded={expanded}
      className={
        "justify-self-center inline-flex items-center justify-center gap-1 h-11 min-w-11 px-2.5 rounded-full text-footnote font-semibold tabular-nums transition-[transform,background-color,color] duration-200 active:scale-90 " +
        (active ? "bg-primary/15 text-primary" : "bg-foreground/[0.06] text-foreground/75")
      }
    >
      {children}
    </button>
  );
}

/**
 * Hoja de «Escuchar capítulo», con lenguaje de iOS: fondo del tema con un
 * velo del color de la app, controles tonales y ajustes en lista agrupada.
 * El texto ya se lee en el lector (con el versículo marcado), así que aquí
 * solo hay controles.
 * RENDIMIENTO: opaca y SIN backdrop-filter (el lector se desplaza solo detrás
 * siguiendo la voz y el blur se recalcularía en cada cuadro). Degradado,
 * sombras y filo son estáticos: se pintan una vez. Lo único animado usa
 * transform/opacity (compositor).
 */
export function SpeechPlayerSheet({
  state,
  title,
  currentVerse,
  currentIndex,
  verseCount,
  markers,
  remainingSec,
  onPlayPause,
  onPrev,
  onNext,
  onScrubToIndex,
  onStop,
  onMinimize,
  rate,
  onRateChange,
  voices,
  voiceURI,
  onVoiceChange,
  activeVoice,
  hiddenVoiceURIs,
  onVoiceHiddenChange,
  previewURI,
  onPreviewVoice,
  onStopPreview,
  autoNext,
  onAutoNextChange,
  sleepUntil,
  onSleepChange,
  isDark,
}: Props) {
  const [helpOpen, setHelpOpen] = useState(false);
  const [picker, setPicker] = useState<"rate" | "sleep" | null>(null);
  // «main» = controles; «voices» = selector de voz empujado dentro de la hoja.
  const [view, setView] = useState<"main" | "voices">("main");
  const [returned, setReturned] = useState(false);
  // Salida animada y arrastre desde cualquier parte con la física COMÚN
  // (useSheetExit / sheet-physics.ts), como las demás hojas: antes era una
  // hoja de vaul que solo se arrastraba desde el asa. Bajarla = minimizar.
  const sheet = useSheetExit(onMinimize);
  const { panelRef, attachPanelDrag } = sheet;
  useEffect(() => {
    const el = panelRef.current;
    if (el) return attachPanelDrag(el);
  }, [panelRef, attachPanelDrag]);

  // Cuenta atrás del temporizador: solo re-renderiza esta hoja, una vez por
  // segundo y únicamente mientras hay temporizador.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (sleepUntil == null) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sleepUntil]);

  const voiceLabels = buildVoiceLabels(voices);
  const voiceName =
    voiceURI && activeVoice
      ? (voiceLabels.get(activeVoice.voiceURI) ?? activeVoice.name)
      : "Automática";
  const playing = state === "playing";
  // Se tiñe solo si no es la velocidad por defecto.
  const rateActive = Math.abs(rate - DEFAULT_RATE) > 0.01;
  const maxIdx = Math.max(verseCount - 1, 0);

  const minimize = () => {
    onStopPreview();
    sheet.dismiss();
  };
  const close = () => {
    haptic("light");
    onStopPreview();
    sheet.dismiss(onStop);
  };
  const tap = (fn: () => void) => () => {
    haptic("light");
    fn();
  };

  const chipCls = (on: boolean) =>
    "h-8 px-3.5 rounded-full text-footnote font-semibold tabular-nums transition-[transform,background-color,color] duration-200 active:scale-95 " +
    (on ? "chip is-on" : "chip");
  const rowCls = "flex items-center justify-between gap-3 min-h-11 px-4 py-2 text-callout";
  const sep = <div className="ml-4 h-px bg-foreground/[0.08]" aria-hidden="true" />;

  return (
    <BodyPortal>
      {/* Panel SIN velo (el lector sigue a la voz detrás): misma física que
          las hojas comunes. */}
      <div
        ref={panelRef}
        data-speech-player
        role="dialog"
        aria-label={`Escuchar ${title}`}
        className="animate-sheet-up dock-shift fixed bottom-0 left-0 right-0 z-[85] md:left-16 lg:left-60 md:max-w-[520px] md:mx-auto outline-none text-foreground flex flex-col max-h-[90dvh]"
        style={{
          fontFamily: SYSTEM_FONT,
          // Fondo OPACO del tema + velo muy suave del color de la app arriba.
          background:
            "linear-gradient(180deg, color-mix(in oklab, var(--primary) 9%, transparent) 0%, transparent 150px), var(--background)",
          borderRadius: "30px 30px 0 0",
          boxShadow: isDark
            ? "inset 0 1px 0 rgba(255,255,255,0.09), 0 -12px 40px rgba(0,0,0,0.55)"
            : "inset 0 1px 0 rgba(255,255,255,0.9), 0 -1px 0 rgba(0,0,0,0.05), 0 -12px 40px rgba(0,0,0,0.10)",
        }}
      >
        <div className="flex justify-center pt-2.5 pb-1.5 shrink-0" aria-hidden="true">
          <span className="sheet-grabber-bar" />
        </div>
        <div
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pt-1"
          style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom, 0px))" }}
        >
          {view === "voices" ? (
            <SpeechVoicePicker
              voices={voices}
              voiceURI={voiceURI}
              activeVoice={activeVoice}
              hiddenVoiceURIs={hiddenVoiceURIs}
              previewURI={previewURI}
              onVoiceChange={onVoiceChange}
              onVoiceHiddenChange={onVoiceHiddenChange}
              onPreview={onPreviewVoice}
              onStopPreview={onStopPreview}
              onBack={() => {
                setReturned(true);
                setView("main");
              }}
            />
          ) : (
            <div
              className={
                returned ? "animate-in fade-in slide-in-from-left-8 duration-300" : undefined
              }
            >
              {/* Cabecera: plegar · estado + capítulo · cerrar */}
              <div className="flex items-center gap-2">
                <button
                  onClick={minimize}
                  className="inline-flex items-center justify-center size-8 rounded-full bg-foreground/[0.06] text-foreground/60 transition-transform active:scale-90"
                  aria-label="Minimizar"
                >
                  <ChevronDown className="size-[18px]" strokeWidth={2.5} />
                </button>
                <div className="flex-1 min-w-0 text-center">
                  <div className="inline-flex items-center gap-1.5 text-caption font-semibold uppercase tracking-label text-primary">
                    <span className="inline-flex items-end gap-[2px] h-[10px]" aria-hidden="true">
                      {[0, 1, 2].map((i) => (
                        <span
                          key={i}
                          className="w-[2.5px] h-full rounded-full bg-primary origin-bottom"
                          style={
                            playing
                              ? {
                                  animation: `speech-eq 900ms ease-in-out ${-i * 300}ms infinite`,
                                }
                              : { transform: "scaleY(0.35)" }
                          }
                        />
                      ))}
                    </span>
                    {playing ? "Escuchando" : "En pausa"}
                  </div>
                  <h2 className="text-headline font-semibold tracking-[-0.01em] truncate leading-tight">
                    {title}
                  </h2>
                </div>
                <button
                  onClick={close}
                  className="inline-flex items-center justify-center size-8 rounded-full bg-foreground/[0.06] text-foreground/60 transition-transform active:scale-90"
                  aria-label="Dejar de escuchar"
                >
                  <X className="size-[17px]" strokeWidth={2.5} />
                </button>
              </div>

              {/* Avance: pista fina estilo iOS, con cortes donde empieza cada
                sección con título. */}
              <div className="mt-5">
                <SliderPrimitive.Root
                  value={[currentIndex]}
                  min={0}
                  max={maxIdx}
                  step={1}
                  onValueChange={([i]) => onScrubToIndex(i)}
                  aria-label="Versículo"
                  className="relative flex h-5 w-full touch-none select-none items-center"
                >
                  <SliderPrimitive.Track className="relative h-[5px] w-full grow overflow-hidden rounded-full bg-foreground/[0.12]">
                    <SliderPrimitive.Range className="absolute h-full bg-primary" />
                    {maxIdx > 0 &&
                      markers?.map((m) =>
                        m > 0 ? (
                          <span
                            key={m}
                            aria-hidden="true"
                            className="absolute top-0 h-full w-[3px] -translate-x-1/2"
                            style={{
                              left: `${(m / maxIdx) * 100}%`,
                              background: "var(--background)",
                            }}
                          />
                        ) : null,
                      )}
                  </SliderPrimitive.Track>
                  <SliderPrimitive.Thumb className="relative block size-[18px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.25),0_3px_10px_rgba(0,0,0,0.15)] transition-transform duration-150 active:scale-125 before:absolute before:-inset-3 before:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50" />
                </SliderPrimitive.Root>
                <div className="flex items-center justify-between mt-1 text-label font-medium tabular-nums text-muted-foreground">
                  <span>
                    Vers. {currentVerse ?? "—"}
                    <span className="opacity-60"> / {verseCount}</span>
                  </span>
                  <span>{remainingSec != null ? fmtRemaining(remainingSec) : ""}</span>
                </div>
              </div>

              {/* Velocidad · ⏮ · ▶ · ⏭ · temporizador */}
              <div className="grid grid-cols-[3.5rem_1fr_auto_1fr_3.5rem] items-center mt-4">
                <TonalButton
                  active={rateActive || picker === "rate"}
                  onClick={tap(() => setPicker((p) => (p === "rate" ? null : "rate")))}
                  label={`Velocidad ${fmtRate(rate)}`}
                  expanded={picker === "rate"}
                >
                  {fmtRate(rate)}
                </TonalButton>
                <button
                  onClick={tap(onPrev)}
                  className="justify-self-center inline-flex items-center justify-center size-12 rounded-full transition-transform duration-150 active:scale-85 active:bg-foreground/[0.06]"
                  aria-label="Versículo anterior"
                >
                  <SkipBack className="size-7" fill="currentColor" strokeWidth={1.5} />
                </button>
                <button
                  onClick={tap(onPlayPause)}
                  className="btn-tint relative inline-flex items-center justify-center size-[68px] rounded-full"
                  style={{
                    boxShadow:
                      "0 10px 26px -10px color-mix(in oklab, var(--primary) 85%, transparent), inset 0 1px 0 rgba(255,255,255,0.22)",
                  }}
                  aria-label={playing ? "Pausar" : "Reproducir"}
                >
                  {/* Iconos superpuestos: se cruzan con escala+opacidad (compositor). */}
                  <Pause
                    className="absolute size-7 transition-[transform,opacity] duration-200"
                    fill="currentColor"
                    strokeWidth={0}
                    style={{ opacity: playing ? 1 : 0, transform: `scale(${playing ? 1 : 0.6})` }}
                  />
                  <Play
                    className="absolute size-7 ml-1 transition-[transform,opacity] duration-200"
                    fill="currentColor"
                    strokeWidth={0}
                    style={{ opacity: playing ? 0 : 1, transform: `scale(${playing ? 0.6 : 1})` }}
                  />
                </button>
                <button
                  onClick={tap(onNext)}
                  className="justify-self-center inline-flex items-center justify-center size-12 rounded-full transition-transform duration-150 active:scale-85 active:bg-foreground/[0.06]"
                  aria-label="Versículo siguiente"
                >
                  <SkipForward className="size-7" fill="currentColor" strokeWidth={1.5} />
                </button>
                <TonalButton
                  active={sleepUntil != null || picker === "sleep"}
                  onClick={tap(() => setPicker((p) => (p === "sleep" ? null : "sleep")))}
                  label="Temporizador para pausar"
                  expanded={picker === "sleep"}
                >
                  <Moon className="size-[18px] shrink-0" strokeWidth={2.2} />
                  {sleepUntil != null && (
                    <span className="text-label">{fmtLeft(sleepUntil - now)}</span>
                  )}
                </TonalButton>
              </div>

              {/* Opciones a un toque de la velocidad o del temporizador */}
              {picker && (
                <div
                  key={picker}
                  className="mt-4 flex justify-center gap-1.5 animate-in fade-in slide-in-from-top-1 duration-200"
                >
                  {picker === "rate"
                    ? RATE_CHOICES.map((r) => (
                        <button
                          key={r}
                          onClick={tap(() => {
                            onRateChange(r);
                            setPicker(null);
                          })}
                          className={chipCls(Math.abs(r - rate) < 0.01)}
                        >
                          {fmtRate(r)}
                        </button>
                      ))
                    : SLEEP_CHOICES.map(([m, label]) => (
                        <button
                          key={label}
                          onClick={tap(() => {
                            onSleepChange(m);
                            setPicker(null);
                          })}
                          className={chipCls(m == null && sleepUntil == null)}
                        >
                          {label}
                        </button>
                      ))}
                </div>
              )}

              {/* Ajustes en lista agrupada (inset grouped de iOS) */}
              <div className="mt-5 rounded-xl bg-foreground/[0.05] overflow-hidden">
                <button
                  onClick={tap(() => setView("voices"))}
                  className={rowCls + " w-full text-left active:bg-foreground/[0.05]"}
                  aria-label={`Voz: ${voiceName}`}
                >
                  <span>Voz</span>
                  <span className="min-w-0 inline-flex items-center gap-1 text-muted-foreground">
                    <span className="truncate max-w-[12rem]">{voiceName}</span>
                    <ChevronRight className="size-4 shrink-0 opacity-60" />
                  </span>
                </button>
                {sep}
                <label className={rowCls + " cursor-pointer"}>
                  <span className="leading-snug">Seguir con el siguiente capítulo</span>
                  <Switch
                    checked={autoNext}
                    onCheckedChange={(on) => {
                      haptic("light");
                      onAutoNextChange(on);
                    }}
                    className="h-[28px] w-[46px] data-[state=unchecked]:bg-foreground/15 [&>span]:size-6 [&>span]:bg-white [&>span]:shadow-[0_2px_4px_rgba(0,0,0,0.2)] [&>span]:transition-transform [&>span]:duration-200 [&>span]:data-[state=checked]:translate-x-[18px]"
                  />
                </label>
                {sep}
                <button
                  onClick={() => setHelpOpen((o) => !o)}
                  className={rowCls + " w-full text-left active:bg-foreground/[0.05]"}
                  aria-expanded={helpOpen}
                >
                  <span>¿No se oye?</span>
                  <ChevronRight
                    className="size-4 text-muted-foreground opacity-60 transition-transform duration-200"
                    style={{ transform: helpOpen ? "rotate(90deg)" : undefined }}
                  />
                </button>
                {helpOpen && (
                  <div className="px-4 pb-3 text-footnote leading-snug text-muted-foreground space-y-2 max-h-[38dvh] overflow-y-auto overscroll-contain animate-in fade-in duration-200">
                    <p>
                      {IS_IOS
                        ? "Revisa que el iPhone no esté en silencio (interruptor lateral o campana tachada en el Centro de control): en silencio, la lectura en voz alta no suena. Sube también el volumen."
                        : IS_ANDROID
                          ? "Sube el volumen MULTIMEDIA (el de música y vídeos, no el del timbre): pulsa un botón de volumen y despliega los controles. Si sigue sin sonar, revisa que haya un motor de voz instalado."
                          : "Revisa el volumen del equipo y que el sonido no esté silenciado."}
                    </p>
                    <p>
                      Para probar otra voz o conseguir una más natural, entra en{" "}
                      <button
                        onClick={tap(() => setView("voices"))}
                        className="font-medium text-foreground underline underline-offset-2"
                      >
                        Voz
                      </button>
                      .
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </BodyPortal>
  );
}
