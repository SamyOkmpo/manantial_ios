import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { Verse, LanguageId } from "@/lib/bible";
import { toastIcon } from "@/lib/toast-icon";
import { Moon as ToastMoon } from "lucide-react";

export type SpeechPlaybackState = "idle" | "playing" | "paused";

const LS_RATE = "manantial.speechRate";
const LS_VOICE = "manantial.speechVoiceURI";
const LS_AUTONEXT = "manantial.speechAutoNext";
// voiceURI → visible (true) / oculta (false). Sin entrada: se ocultan solo las
// «básicas» (Eddy, Grandma…), que suenan robóticas.
const LS_VOICE_VISIBILITY = "manantial.speechVoiceVisibility";

const IS_IOS =
  typeof navigator !== "undefined" &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

// Tiempo máximo entre speak() y el evento «start». Si no llega, el motor se
// tragó el enunciado (ver `say`).
const START_TIMEOUT_MS = 2500;

const LANG_TO_SPEECH_LOCALE: Record<LanguageId, string> = {
  es: "es-ES",
  en: "en-US",
  he: "he-IL",
  el: "el-GR",
};

// Velocidad por defecto algo por debajo de 1: en iPhone la «1» del motor de
// voz suena apresurada para leer la Biblia.
export const DEFAULT_RATE = 0.9;
function loadRate(): number {
  try {
    const v = Number(localStorage.getItem(LS_RATE));
    return v >= 0.5 && v <= 2 ? v : DEFAULT_RATE;
  } catch {
    return DEFAULT_RATE;
  }
}
function saveRate(rate: number) {
  try {
    localStorage.setItem(LS_RATE, String(rate));
  } catch {}
}
function loadAutoNext(): boolean {
  try {
    return localStorage.getItem(LS_AUTONEXT) !== "0";
  } catch {
    return true;
  }
}
function saveAutoNext(on: boolean) {
  try {
    localStorage.setItem(LS_AUTONEXT, on ? "1" : "0");
  } catch {}
}
function loadVoiceURI(): string | null {
  try {
    return localStorage.getItem(LS_VOICE);
  } catch {
    return null;
  }
}
function loadVoiceVisibility(): Record<string, boolean> {
  try {
    const v = JSON.parse(localStorage.getItem(LS_VOICE_VISIBILITY) ?? "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}
function saveVoiceVisibility(map: Record<string, boolean>) {
  try {
    localStorage.setItem(LS_VOICE_VISIBILITY, JSON.stringify(map));
  } catch {}
}
function saveVoiceURI(uri: string | null) {
  try {
    if (uri) localStorage.setItem(LS_VOICE, uri);
    else localStorage.removeItem(LS_VOICE);
  } catch {}
}

// ── Calidad de las voces ────────────────────────────────────────────────────
// El sistema expone voces de muy distinta calidad. En iPhone, las "Premium" y
// "Mejoradas" (se descargan gratis en Ajustes → Accesibilidad → Contenido leído
// → Voces) suenan mucho más naturales que las "compactas" que vienen de serie;
// las Eloquence/novedad (Eddy, Grandma, Bells…) suenan robóticas. En Android,
// las que no son `localService` necesitan internet.
export type VoiceQuality = "premium" | "enhanced" | "standard" | "online" | "basic";

export function voiceQuality(v: SpeechSynthesisVoice): VoiceQuality {
  const id = `${v.voiceURI} ${v.name}`.toLowerCase();
  if (/premium|superior/.test(id)) return "premium";
  if (/enhanced|mejorad|neural|natural|siri/.test(id)) return "enhanced";
  if (
    /eloquence|novelty|superstar|bells|bubbles|grandma|grandpa|jester|whisper|zarvox|bahh|boing|cellos|organ|trinoids/.test(
      id,
    )
  )
    return "basic";
  if (v.localService === false) return "online";
  return "standard";
}

const QUALITY_RANK: Record<VoiceQuality, number> = {
  premium: 5,
  enhanced: 4,
  standard: 3,
  online: 2,
  basic: 1,
};

export const VOICE_QUALITY_LABEL: Record<VoiceQuality, string | null> = {
  // iOS en español llama «(superior)» a las Premium.
  premium: "Superior",
  enhanced: "Mejorada",
  standard: null,
  online: "Con internet",
  basic: "Básica",
};

/** Voces del idioma ordenadas de mejor a peor. */
function rankVoices(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  return [...voices].sort(
    (a, b) =>
      QUALITY_RANK[voiceQuality(b)] - QUALITY_RANK[voiceQuality(a)] ||
      Number(b.default) - Number(a.default) ||
      a.name.localeCompare(b.name),
  );
}

/** Identidad de una voz tal como la ve el usuario: nombre + región + calidad. */
function voiceKey(v: SpeechSynthesisVoice): string {
  return `${v.name.trim().toLowerCase()}|${v.lang.replace("_", "-").toLowerCase()}|${voiceQuality(v)}`;
}

/** Quita duplicados conservando la primera aparición (la mejor si ya viene ordenada). */
function dedupeVoices(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  const seen = new Set<string>();
  return voices.filter((v) => {
    const k = voiceKey(v);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// ── Pausas naturales ────────────────────────────────────────────────────────
// Las voces del navegador no entienden marcas de pausa (SSML), así que las
// pausas son SILENCIOS reales entre enunciados: se lee por trozos (anuncio del
// capítulo, título, versículo) y se espera entre uno y otro. Se alargan al
// bajar la velocidad (÷ rate) para que el ritmo sea coherente.
const PAUSE_AFTER_INTRO = 900;
const PAUSE_BEFORE_HEADING = 1300;
const PAUSE_AFTER_HEADING = 900;
const PAUSE_PARAGRAPH = 650;
const PAUSE_VERSE = 150;
// Modo Estudio (un versículo por renglón): cada versículo se medita aparte,
// así que la voz deja más aire entre uno y otro.
const PAUSE_VERSE_STUDY = 900;

/**
 * Del encabezado se lee SOLO el título de sección. Los encabezados combinados
 * de API.Bible traen además división mayor y referencias en otras líneas
 * («Libro V\nSalmos 107–150\nAlabanza…»): se descartan las líneas con
 * referencias (rangos «107–150», «18:13», entre paréntesis) y, de las que
 * quedan, se usa la última (la sección va después de la división mayor).
 */
function isReferenceLine(l: string): boolean {
  return (
    /^\(.*\)$/.test(l) || // (Mt 5:1–12)
    /\d+\s*[:.,–—-]\s*\d+/.test(l) || // Salmos 107–150 · 2 R 18:13
    /\s\d+$/.test(l) || // Salmo 23
    /^libro\s+[ivx]+$/i.test(l) // división mayor de los Salmos («Libro V»)
  );
}

export function speakableHeading(heading: string | undefined): string | null {
  if (!heading) return null;
  const lines = heading
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !isReferenceLine(l));
  return lines.length ? lines[lines.length - 1] : null;
}

/** Opciones de lectura que dependen del capítulo en pantalla. */
export type SpeechLayout = {
  /** verso → encabezado de sección que va antes de él */
  headings?: Record<number, string> | null;
  /** versos que abren párrafo (pausa más larga antes) */
  paraStarts?: Set<number> | null;
  /** Modo Estudio: pausa larga entre todos los versículos. */
  study?: boolean;
};

/** True when the browser exposes SpeechSynthesis (absent in some in-app webviews / SSR). */
export const speechSupported = typeof window !== "undefined" && "speechSynthesis" in window;

/**
 * Drives verse-by-verse playback of a chapter with the Web Speech API.
 * Utterances are chained one verse at a time (rather than one utterance for
 * the whole chapter) so the currently-spoken verse can be highlighted and so
 * playback can resume mid-chapter from an arbitrary verse.
 */
export function useChapterSpeech(languageId: LanguageId) {
  const [state, setState] = useState<SpeechPlaybackState>("idle");
  const [currentVerse, setCurrentVerse] = useState<number | null>(null);
  const [rate, setRateState] = useState(() => loadRate());
  const [voiceURI, setVoiceURIState] = useState<string | null>(() => loadVoiceURI());
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceVisibility, setVoiceVisibility] = useState(() => loadVoiceVisibility());
  // Voz que se está probando desde el selector (voiceURI), o null.
  const [previewURI, setPreviewURI] = useState<string | null>(null);
  // «Al terminar, pasar al siguiente capítulo» (preferencia guardada).
  const [autoNext, setAutoNextState] = useState(() => loadAutoNext());
  const autoNextRef = useRef(autoNext);
  // Temporizador para apagar: instante (ms) en que se pausa la lectura.
  const [sleepUntil, setSleepUntil] = useState<number | null>(null);
  // Starts false on both server and first client render (matching SSR output),
  // then flips after mount — avoids a hydration mismatch from feature-detecting
  // `window.speechSynthesis` directly in render.
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    setSupported(speechSupported);
  }, []);

  const rateRef = useRef(rate);
  const onChapterEndRef = useRef<(() => void) | null>(null);
  const versesRef = useRef<Verse[]>([]);
  // verse number → section heading spoken right before that verse (optional)
  const headingsRef = useRef<Record<number, string> | null>(null);
  const paraStartsRef = useRef<Set<number> | null>(null);
  const studyRef = useRef(false);
  // Silencio en curso entre dos enunciados (se cancela al parar/pausar).
  const gapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tokenRef = useRef(0); // bumped on every stop/new play so stale onend callbacks are ignored
  const errorStreakRef = useRef(0); // consecutive failed utterances; caps runaway advance when no voice/engine is available

  const locale = LANG_TO_SPEECH_LOCALE[languageId] ?? "es-ES";

  useEffect(() => {
    if (!speechSupported) return;
    function refreshVoices() {
      setVoices(window.speechSynthesis.getVoices());
    }
    refreshVoices();
    window.speechSynthesis.addEventListener("voiceschanged", refreshVoices);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", refreshVoices);
  }, []);

  // Sin duplicados: iOS entrega la misma voz varias veces, a veces con voiceURI
  // DISTINTOS (la lista mostraba «Paulina · México · Compacta» y «… (2)»). Se
  // agrupan por nombre + región + calidad y se queda la mejor clasificada.
  const langVoices = dedupeVoices(
    rankVoices(voices.filter((v) => v.lang.split(/[-_]/)[0] === locale.split("-")[0])),
  );
  // Voz efectiva: la elegida si existe; si no (o "Automática"), la mejor
  // instalada. No se guarda la automática: si el usuario descarga luego una voz
  // Premium, se usa sola. Si la guardada era un duplicado descartado, se usa su
  // gemela (mismo nombre, región y calidad) en vez de caer a "Automática".
  const savedVoice = voiceURI ? voices.find((v) => v.voiceURI === voiceURI) : undefined;
  const chosenVoice =
    langVoices.find((v) => v.voiceURI === voiceURI) ??
    (savedVoice ? langVoices.find((v) => voiceKey(v) === voiceKey(savedVoice)) : undefined) ??
    null;
  const isVoiceHidden = (v: SpeechSynthesisVoice) =>
    voiceVisibility[v.voiceURI] === undefined
      ? voiceQuality(v) === "basic"
      : !voiceVisibility[v.voiceURI];
  const hiddenVoiceURIs = new Set(langVoices.filter(isVoiceHidden).map((v) => v.voiceURI));
  const effectiveVoice =
    chosenVoice ?? langVoices.find((v) => !isVoiceHidden(v)) ?? langVoices[0] ?? null;
  const effectiveVoiceRef = useRef<SpeechSynthesisVoice | null>(effectiveVoice);
  effectiveVoiceRef.current = effectiveVoice;
  // Voz que no respondió en esta sesión: mientras siga siendo la efectiva se lee
  // con la del sistema (ver `say`).
  const failedVoiceURIRef = useRef<string | null>(null);
  // Algunos motores nunca emiten «start»: si se ve un «end» sin «start», se
  // desactiva la vigilancia para no cortar una lectura que sí suena.
  const noStartEventsRef = useRef(false);
  // Referencia al enunciado en curso: si nadie la retiene, WebKit/Chrome pueden
  // recolectarlo y sus eventos (onend) no llegan nunca.
  const liveUtterRef = useRef<SpeechSynthesisUtterance | null>(null);
  // Índice del versículo que suena (para retomar tras pausa / vuelta a la app).
  const currentIdxRef = useRef(0);
  const stateRef = useRef<SpeechPlaybackState>("idle");
  stateRef.current = state;

  /**
   * Deja el motor listo para hablar. cancel() solo si hay algo en cola: en iOS
   * un speak() justo después de un cancel() innecesario a veces no suena. Y si
   * quedó en pausa nativa (otra app, versiones viejas), se reanuda o todo lo que
   * se encole esperaría en silencio.
   */
  function resetEngine() {
    const ss = window.speechSynthesis;
    if (ss.speaking || ss.pending) ss.cancel();
    if (ss.paused) ss.resume();
    setPreviewURI(null);
  }

  function clearGap() {
    if (gapTimerRef.current) clearTimeout(gapTimerRef.current);
    gapTimerRef.current = null;
  }

  /** Actualiza títulos/párrafos si llegan después de empezar (overlay, mapa). */
  const updateLayout = useCallback((layout: SpeechLayout) => {
    headingsRef.current = layout.headings ?? null;
    paraStartsRef.current = layout.paraStarts ?? null;
    studyRef.current = !!layout.study;
  }, []);

  const stop = useCallback(() => {
    tokenRef.current += 1;
    clearGap();
    if (speechSupported) window.speechSynthesis.cancel();
    setState("idle");
    setCurrentVerse(null);
    setSleepUntil(null);
    setPreviewURI(null);
  }, []);

  // Stop on unmount so speech never keeps running after leaving the reader.
  useEffect(() => stop, [stop]);

  const speakFrom = useCallback(
    (
      verses: Verse[],
      startIdx: number,
      myToken: number,
      // Primer enunciado de una reproducción (play/reanudar): sin pausa previa.
      leading = false,
      intro?: string | null,
    ) => {
      const alive = () => tokenRef.current === myToken;
      if (startIdx >= verses.length) {
        if (alive()) {
          setState("idle");
          setCurrentVerse(null);
          setSleepUntil(null);
          if (autoNextRef.current) onChapterEndRef.current?.();
        }
        return;
      }
      const verse = verses[startIdx];
      currentIdxRef.current = startIdx;
      setCurrentVerse(verse.v);

      const wait = (ms: number, next: () => void) => {
        if (ms <= 0) return next();
        gapTimerRef.current = setTimeout(
          () => {
            gapTimerRef.current = null;
            if (alive()) next();
          },
          ms / Math.max(rateRef.current, 0.5),
        );
      };
      const say = (text: string, next: () => void, isVerse: boolean) => {
        // iOS a veces se TRAGA un speak(): sobre todo justo después de un
        // cancel() o cuando el motor quedó atascado tras pasar la app a segundo
        // plano. No da error ni «end»: simplemente no suena. Por eso cada
        // enunciado se vigila: si «start» no llega a tiempo se reintenta una
        // vez, luego con la voz del sistema (la elegida puede no estar
        // disponible de verdad) y, si tampoco, se para y se avisa.
        let attempt = 0;
        const speakOnce = () => {
          const utter = new SpeechSynthesisUtterance(text);
          utter.lang = locale;
          utter.rate = rateRef.current;
          const chosen = effectiveVoiceRef.current;
          const voice = chosen && chosen.voiceURI !== failedVoiceURIRef.current ? chosen : null;
          if (voice) utter.voice = voice;
          let started = false;
          let settled = false;
          let watchdog: ReturnType<typeof setTimeout> | undefined;
          const settle = () => {
            if (settled) return false;
            settled = true;
            clearTimeout(watchdog);
            return true;
          };
          utter.onstart = () => {
            started = true;
            clearTimeout(watchdog);
          };
          utter.onend = () => {
            // Terminó sin «start» y sin que nadie lo cancelara: este motor no
            // emite «start» (una cancelación nuestra ya marcó settled o cambió
            // el token, y no cuenta).
            if (!started && !settled && alive()) noStartEventsRef.current = true;
            if (!settle() || !alive()) return;
            errorStreakRef.current = 0;
            next();
          };
          utter.onerror = () => {
            if (!settle() || !alive()) return;
            if (!isVerse) return next();
            errorStreakRef.current += 1;
            // Bails instead of chaining onward (and auto-advancing chapters) forever
            // when the device has no usable voice/engine and every utterance fails.
            if (errorStreakRef.current >= 3) {
              setState("idle");
              setCurrentVerse(null);
              toast.error("No se pudo leer en voz alta", {
                description: "Prueba a elegir otra voz en el reproductor.",
              });
              return;
            }
            next();
          };
          if (!noStartEventsRef.current) {
            watchdog = setTimeout(() => {
              // En segundo plano iOS retrasa los eventos: lo resuelve el
              // manejador de visibilidad al volver.
              if (started || !alive() || document.visibilityState !== "visible") return;
              if (!settle()) return;
              attempt += 1;
              window.speechSynthesis.cancel();
              if (attempt === 1 || (attempt === 2 && voice)) {
                if (attempt === 2 && voice) {
                  failedVoiceURIRef.current = voice.voiceURI;
                  toast("La voz elegida no respondió", {
                    description: "Se lee con la voz del sistema. Puedes elegir otra en Voz.",
                  });
                }
                // Un respiro tras el cancel(): hablar justo después es lo que falla.
                setTimeout(() => alive() && speakOnce(), 200);
                return;
              }
              tokenRef.current += 1;
              setState("idle");
              setCurrentVerse(null);
              toast.error("No se oye la lectura", {
                description: IS_IOS
                  ? "Revisa que el iPhone no esté en silencio y vuelve a tocar Escuchar."
                  : "Revisa el volumen y vuelve a tocar Escuchar.",
              });
            }, START_TIMEOUT_MS);
          }
          liveUtterRef.current = utter;
          window.speechSynthesis.speak(utter);
        };
        speakOnce();
      };

      const goNext = () => speakFrom(verses, startIdx + 1, myToken);
      const heading = speakableHeading(headingsRef.current?.[verse.v]);
      const readVerse = () => say(verse.t, goNext, true);
      const readHeadingThenVerse = () =>
        heading ? say(heading, () => wait(PAUSE_AFTER_HEADING, readVerse), false) : readVerse();

      // Pausa ANTES de este versículo (tras el anterior): más larga si abre
      // párrafo y más aún si empieza un título en medio del capítulo.
      const before = heading
        ? PAUSE_BEFORE_HEADING
        : studyRef.current
          ? PAUSE_VERSE_STUDY
          : paraStartsRef.current?.has(verse.v)
            ? PAUSE_PARAGRAPH
            : PAUSE_VERSE;

      if (intro) say(intro, () => wait(PAUSE_AFTER_INTRO, readHeadingThenVerse), false);
      else wait(leading ? 0 : before, readHeadingThenVerse);
    },
    [locale],
  );

  const play = useCallback(
    (
      verses: Verse[],
      fromVerse?: number,
      onChapterEnd?: () => void,
      layout?: SpeechLayout,
      /** Anuncio al empezar el capítulo desde el principio («Jeremías, capítulo 42»). */
      intro?: string,
    ) => {
      if (!speechSupported || verses.length === 0) return;
      tokenRef.current += 1;
      const myToken = tokenRef.current;
      errorStreakRef.current = 0;
      clearGap();
      resetEngine();
      versesRef.current = verses;
      headingsRef.current = layout?.headings ?? null;
      paraStartsRef.current = layout?.paraStarts ?? null;
      studyRef.current = !!layout?.study;
      onChapterEndRef.current = onChapterEnd ?? null;
      const startIdx = fromVerse
        ? Math.max(
            0,
            verses.findIndex((v) => v.v === fromVerse),
          )
        : 0;
      setState("playing");
      speakFrom(verses, startIdx, myToken, true, fromVerse ? null : intro);
    },
    [speakFrom],
  );

  // Pausa = cortar y recordar el versículo; reanudar = volver a leer desde ese
  // versículo. El pause()/resume() nativo falla a menudo en iPhone: tras una
  // pausa larga o salir de la app, "reanuda" sin sonido y se queda mudo.
  const pause = useCallback(() => {
    if (!speechSupported) return;
    tokenRef.current += 1;
    clearGap();
    window.speechSynthesis.cancel();
    setState("paused");
  }, []);

  const restartFromCurrent = useCallback(() => {
    if (!speechSupported || versesRef.current.length === 0) return;
    tokenRef.current += 1;
    const myToken = tokenRef.current;
    errorStreakRef.current = 0;
    clearGap();
    resetEngine();
    setState("playing");
    speakFrom(versesRef.current, currentIdxRef.current, myToken, true);
  }, [speakFrom]);

  const resume = useCallback(() => {
    restartFromCurrent();
  }, [restartFromCurrent]);

  // Al volver a la app: si iOS cortó o dejó atascada la voz mientras estaba en
  // segundo plano (pantalla bloqueada, otra app), se retoma desde el versículo
  // actual. Si siguió sonando (Android), no se toca.
  useEffect(() => {
    if (!speechSupported) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(t);
      t = setTimeout(() => {
        if (stateRef.current !== "playing") return;
        const ss = window.speechSynthesis;
        // En un silencio entre enunciados no suena nada a propósito.
        if (gapTimerRef.current) return;
        if (!ss.speaking || ss.paused) restartFromCurrent();
      }, 600);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [restartFromCurrent]);

  const setRate = useCallback((r: number) => {
    rateRef.current = r;
    setRateState(r);
    saveRate(r);
  }, []);

  const setAutoNext = useCallback((on: boolean) => {
    autoNextRef.current = on;
    setAutoNextState(on);
    saveAutoNext(on);
  }, []);

  /** Minutos hasta pausar la lectura; null lo apaga. */
  const setSleepMinutes = useCallback((min: number | null) => {
    setSleepUntil(min ? Date.now() + min * 60_000 : null);
  }, []);

  useEffect(() => {
    if (sleepUntil == null) return;
    const t = setTimeout(
      () => {
        setSleepUntil(null);
        if (stateRef.current === "playing") {
          pause();
          toast("Temporizador: se pausó la lectura", { icon: toastIcon(ToastMoon) });
        }
      },
      Math.max(0, sleepUntil - Date.now()),
    );
    return () => clearTimeout(t);
  }, [sleepUntil, pause]);

  const setVoiceURI = useCallback((uri: string | null) => {
    setVoiceURIState(uri);
    saveVoiceURI(uri);
  }, []);

  /** Oculta o vuelve a mostrar una voz en el selector (y en «Automática»). */
  const setVoiceHidden = useCallback((uri: string, hidden: boolean) => {
    setVoiceVisibility((prev) => {
      const next = { ...prev, [uri]: !hidden };
      saveVoiceVisibility(next);
      return next;
    });
  }, []);

  /**
   * Lee una frase de prueba con `voice`. Si el capítulo sonaba, se pausa (la
   * voz es una sola: no pueden sonar las dos) y se retoma con Reproducir.
   */
  const previewVoice = useCallback(
    (voice: SpeechSynthesisVoice, text: string) => {
      if (!speechSupported) return;
      if (stateRef.current === "playing") pause();
      const ss = window.speechSynthesis;
      if (ss.speaking || ss.pending) ss.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.voice = voice;
      utter.lang = voice.lang;
      utter.rate = rateRef.current;
      const done = () => setPreviewURI((p) => (p === voice.voiceURI ? null : p));
      utter.onend = done;
      utter.onerror = done;
      liveUtterRef.current = utter;
      setPreviewURI(voice.voiceURI);
      ss.speak(utter);
    },
    [pause],
  );

  const previewURIRef = useRef(previewURI);
  previewURIRef.current = previewURI;
  const stopPreview = useCallback(() => {
    if (!previewURIRef.current) return;
    if (speechSupported && stateRef.current !== "playing") window.speechSynthesis.cancel();
    setPreviewURI(null);
  }, []);

  return {
    supported,
    state,
    currentVerse,
    play,
    updateLayout,
    pause,
    resume,
    stop,
    rate,
    setRate,
    voices: langVoices,
    voiceURI,
    setVoiceURI,
    hiddenVoiceURIs,
    setVoiceHidden,
    previewURI,
    previewVoice,
    stopPreview,
    autoNext,
    setAutoNext,
    sleepUntil,
    setSleepMinutes,
    /** Voz que realmente se usa (la elegida o, en automático, la mejor). */
    effectiveVoice,
  };
}
