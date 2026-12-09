import React from "react";
import { createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState, useCallback, lazy, Suspense } from "react";
import { saveServerPositionInOrder, writeLocalLastRead } from "@/lib/last-read";
import { useFontMetrics } from "@/hooks/useFontMetrics";
import { useIsoLayoutEffect } from "@/hooks/useIsoLayoutEffect";
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  Share2,
  Highlighter,
  X,
  Check,
  Copy,
  StickyNote,
  GitCompare,
  Star,
  Search,
  Link2,
  WifiOff,
  Columns2,
  SlidersHorizontal,
  Play,
  Pause,
  Headphones,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { BookPickerSheet } from "@/components/reader/BookPickerSheet";
import { VersionCredit } from "@/components/reader/VersionCredit";
import { ReaderSettingsSheet } from "@/components/reader/ReaderSettingsSheet";
import { KeepAwakeRow } from "@/components/reader/KeepAwakeRow";
import { useKeepAwake } from "@/lib/keep-awake";
import { FootnotePopup, VerseText } from "@/components/reader/VerseText";
import { TRAILING_MUSICAL_NOTE } from "@/lib/musical-note";
import { ChapterPickerSheet } from "@/components/reader/ChapterPickerSheet";
import { SpeechRail } from "@/components/reader/SpeechRail";
import { ReaderHeader } from "@/components/reader/ReaderHeader";
import { RailCenter, RailMusicCover } from "@/components/reader/RailMusic";
import { useMusicDock, useNowPlaying } from "@/lib/music-dock";
import { Sheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";
import { shouldClose } from "@/lib/sheet-physics";
import { useStudyDockMQ } from "@/lib/study-dock";
import { requestMusicPause } from "@/lib/music-bus";
import { toast } from "sonner";
import { ensureUser, tryEnsureUser } from "@/lib/guest";
import {
  BOOKS,
  BOOKS_BY_SLUG,
  refLabel,
  LANGUAGES,
  getVersion,
  getVersionDir,
  bookInVersionCanon,
  booksForVersion,
  type Verse,
  type Footnote,
  type BibleVersionId,
} from "@/lib/bible";
import {
  buildShareText,
  formatVerseRange,
  parseVerseRange,
  type SharedVerse,
} from "@/lib/share-verse";
import { chapterQueryOptions } from "@/lib/chapter-query";
import { useIsDark } from "@/hooks/useIsDark";
import { reportFums } from "@/lib/fums";
import { MAX_AGE_DAYS, MAX_VERSES_PER_VERSION } from "@/lib/api-chapter-recent";
import {
  loadParagraphMap,
  loadHeadingsOverlay,
  HEADINGS_OVERLAY_CREDIT,
  POETIC_BOOKS,
  blockIndentEm,
  composeReaderBlocks,
  type ReaderBlock,
} from "@/lib/paragraphs";
import { useBibleVersionsConfig } from "@/hooks/useBibleVersionsConfig";
import { useTheme } from "@/components/ThemeProvider";
import { resolveReaderFontStack } from "@/lib/themes";
import { useSession } from "@/hooks/useSession";
import { useReaderAutoHide, showNav } from "@/hooks/useAutoHideNav";
import {
  listChapterHighlights,
  listChapterFavorites,
  listChapterNotes,
  markChapterRead,
  saveReadingPosition,
  toggleFavorite,
} from "@/lib/bible.functions";
import { VerseNotePopup } from "@/components/VerseNotePopup";
import {
  loadCrossRefs,
  verseHasStrongRefs,
  type BookCrossRefs,
  type CrossRef,
} from "@/lib/crossrefs";
import { registerDailyActivity } from "@/services/dailyEngine";
import { enqueuePendingActivity, removePendingActivity } from "@/services/activityQueue";
import { enqueueMutation } from "@/services/mutationQueue";
import { isNetworkError } from "@/lib/network";
import { useOnline } from "@/hooks/useOnline";
import { useHighlightActions } from "@/hooks/useHighlightActions";
import { HighlightPicker } from "@/components/highlight/HighlightPicker";
import { syncAchievements } from "@/lib/achievements.functions";
import { supabase } from "@/integrations/supabase/client";
import { useReadingTimer } from "@/hooks/useReadingTimer";
import { StreakCelebration } from "@/components/StreakCelebration";
import { AchievementCelebration } from "@/components/AchievementCelebration";
import { useCelebrationQueue } from "@/hooks/useCelebrationQueue";
import {
  useDailyActivity,
  fetchReadingStats,
  READING_STATS_STALE_MS,
} from "@/hooks/useDailyActivity";
import { localDayKey } from "@/lib/day";
import { useChapterSpeech, speechSupported } from "@/hooks/useChapterSpeech";
import { useReadingTabCount } from "@/hooks/useReadingTabs";
import { useOpenPassage } from "@/hooks/useOpenPassage";
import * as readingTabs from "@/lib/reading-tabs";
import { announceCapacityDrop } from "@/lib/tab-capacity";
import { ReadingTabsSwitcher } from "@/components/ReadingTabsSwitcher";
import type { ParallelTabColumn } from "@/components/ParallelReader";
import { badgeStyle, hexToRgba } from "@/lib/version-colors";
import { versionColor, loadVersionColors, saveVersionColors } from "@/lib/parallel-reading";
import { VersionManageList } from "@/components/VersionManageList";
import {
  loadVersionPrefs,
  saveVersionPrefs,
  applyVersionPrefs,
  toggleHidden,
  type VersionPrefs,
} from "@/lib/version-prefs";
import {
  type HighlightStyle,
  type RGB,
  PRESET_HEX,
  isPresetColor,
  parseHL,
  getGroupPos,
  measurePageBg,
  customHighlightStyle,
} from "@/lib/highlight-style";
import { HAPTIC_SWITCH_ID, haptic } from "@/lib/haptics";
import { toastIcon } from "@/lib/toast-icon";
import { rateLimitMessage } from "@/lib/rate-limit-message";
import { Heart as ToastHeart, Copy as ToastCopy, CloudOff as ToastCloudOff } from "lucide-react";

// Paneles que solo aparecen al abrirlos: se cargan bajo demanda (el editor de
// notas —TipTap— son ~130 KB comprimidos que el lector descargaba siempre).
// Se precargan al seleccionar un versículo (ver prefetchVersePanels), y el
// service worker los precachea, así que también abren sin conexión.
const ShareVerseSheet = lazy(() =>
  import("@/components/ShareVerseSheet").then((m) => ({ default: m.ShareVerseSheet })),
);
const VerseCompareSheet = lazy(() =>
  import("@/components/VerseCompareSheet").then((m) => ({ default: m.VerseCompareSheet })),
);
const VerseNotesSheet = lazy(() =>
  import("@/components/VerseNotesSheet").then((m) => ({ default: m.VerseNotesSheet })),
);
const VerseExploreSheet = lazy(() =>
  import("@/components/VerseExploreSheet").then((m) => ({ default: m.VerseExploreSheet })),
);
const VerseRefsSheet = lazy(() =>
  import("@/components/VerseRefsSheet").then((m) => ({ default: m.VerseRefsSheet })),
);
const SpeechPlayerSheet = lazy(() =>
  import("@/components/SpeechPlayerSheet").then((m) => ({ default: m.SpeechPlayerSheet })),
);
const ParallelReader = lazy(() =>
  import("@/components/ParallelReader").then((m) => ({ default: m.ParallelReader })),
);

function prefetchVersePanels() {
  void import("@/components/VerseNotesSheet");
  void import("@/components/ShareVerseSheet");
  void import("@/components/VerseExploreSheet");
  void import("@/components/VerseCompareSheet");
  void import("@/components/VerseRefsSheet");
}

// Línea de referencia (px desde el borde superior) bajo la cabecera fija donde
// se ancla la restauración de lectura: el primer versículo cuyo texto sigue
// visible por debajo de la cabecera. computeTop y la restauración usan el mismo
// valor para que guardar y restaurar coincidan exactamente.
const READER_ANCHOR_TOP = 130;
// Gestos del usuario que sueltan el ancla restaurada (ver restauración).
const USER_SCROLL_EVENTS = ["touchstart", "wheel", "keydown", "pointerdown"] as const;

/**
 * Progreso de lectura del capítulo: una barrita de 2px DENTRO del botón «3 / 21»
 * del riel inferior (antes era una línea en el borde superior de la pantalla,
 * bajo el reloj y la isla, que restaba a la cabecera). El riel sigue visible al
 * leer (baja, no se va), así que el progreso también. Escribe el transform
 * directamente en el DOM (sin re-render por cada cuadro de scroll); escala en X
 * por GPU. Puro adorno: aria-hidden.
 */
function ChapterProgressBar() {
  const fillRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const max = document.documentElement.scrollHeight - window.innerHeight;
        const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
        if (fillRef.current) fillRef.current.style.transform = `scaleX(${p})`;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute left-2.5 right-2.5 bottom-[5px] h-[2px] rounded-full bg-foreground/10 overflow-hidden"
    >
      <span
        ref={fillRef}
        className="block h-full rounded-full bg-primary origin-left"
        style={{ transform: "scaleX(0)", transition: "transform 80ms linear" }}
      />
    </span>
  );
}

/** Apunta un capítulo escuchado entero (logros de «Escuchar»). Falla en
 *  silencio: sin la migración o sin red, la lectura cuenta igual. */
async function recordListen(book: string, chapter: number): Promise<void> {
  try {
    await (supabase as any).rpc("record_chapter_listen", {
      p_book: book,
      p_chapter: chapter,
      p_day: localDayKey(),
    });
  } catch {
    /* sin red */
  }
}

export const Route = createFileRoute("/biblia/$book/$chapter")({
  head: ({ params, match }) => {
    // Enlace compartido (?verse=16&hl=16-17): la vista previa de WhatsApp/
    // iMessage muestra el pasaje exacto, no solo el capítulo.
    const bookName = BOOKS_BY_SLUG[params.book]?.name ?? "";
    const hl = parseVerseRange(match.search.hl);
    const shared = hl.length ? hl : match.search.verse ? [match.search.verse] : [];
    const passage = shared.length
      ? `${bookName} ${params.chapter}:${formatVerseRange(shared)}`
      : `${bookName} ${params.chapter}`;
    return {
      meta: [
        { title: `${passage} · Manantial` },
        { property: "og:title", content: `${passage} · Manantial` },
        { name: "twitter:title", content: `${passage} · Manantial` },
        {
          property: "og:description",
          content: `Lee ${passage} en Manantial, la Biblia en español.`,
        },
      ],
    };
  },
  validateSearch: (
    search: Record<string, unknown>,
  ): { verse?: number; openNotes: boolean; hl?: string; version?: string } => {
    // hl se guarda como texto canónico ("16-17,19"), no como array: así la URL
    // sigue legible si el router la reescribe (p. ej. al quitar `version`).
    const hl = formatVerseRange(parseVerseRange(search.hl));
    return {
      verse: search.verse ? Number(search.verse) : undefined,
      openNotes: search.openNotes === true || search.openNotes === "true",
      // Enlace compartido: versículos a marcar y versión con la que se compartió.
      hl: hl || undefined,
      version: typeof search.version === "string" ? search.version : undefined,
    };
  },
  component: ChapterPage,
});

// Splits a trailing "Selah"/"(Selah)"/"(Interludio)" off the verse so the
// reader can render it OUTSIDE the highlight wrapper — otherwise its own
// full-width line picks up the verse's underline/background over empty space.
function splitTrailingNote(text: string): { body: string; note: string | null } {
  const m = text.match(TRAILING_MUSICAL_NOTE);
  if (!m) return { body: text, note: null };
  return { body: m[1], note: m[2] };
}

/** The set-apart musical annotation line (own line, right-aligned, italic). */
function MusicalNoteLine({ text }: { text: string }) {
  return (
    <span
      className="italic text-muted-foreground"
      style={{ display: "block", width: "100%", textAlign: "right" }}
    >
      {text}
    </span>
  );
}

// Placeholder del capítulo mientras carga (sobre todo en versiones de API, que
// hacen una llamada de red por capítulo). Imita la maqueta real —numeral +
// párrafos en Lectura, versículos por renglón en Estudio— y se dimensiona en
// `em`, así hereda el tamaño de fuente del lector y ocupa el ALTO REAL del texto
// que va a llegar: llena la pantalla y evita el salto al aparecer el capítulo.
// Referencia estable para «sin versículos» (no rehace los useMemo que dependen de ella).
const NO_VERSES: Verse[] = [];

function speechCurrentIndexFor(verses: { v: number }[], current: number | null): number {
  return current != null ? verses.findIndex((v) => v.v === current) : -1;
}

function ChapterSkeleton({ isParagraph }: { isParagraph: boolean }) {
  const bar = "rounded bg-muted/40 animate-pulse";
  if (isParagraph) {
    // Modo Estudio: numeral grande + cada versículo en su renglón, con su numerito delante.
    // Segunda línea = null en versículos cortos que no llegan a envolver.
    const rows: (string | null)[] = [
      "82%",
      "68%",
      null,
      "90%",
      "55%",
      null,
      "74%",
      "60%",
      null,
      "85%",
    ];
    return (
      <div aria-hidden="true" className="animate-skeleton-in">
        <div className={`${bar} mx-auto mt-2 mb-6 h-[2.4em] w-[1.3em] rounded-xl`} />
        {rows.map((w, i) => (
          <div key={i} className="flex items-start gap-2 my-[0.7em]">
            <div className={`${bar} h-[0.7em] w-[0.7em] shrink-0 mt-[0.2em]`} />
            <div className="flex-1 space-y-[0.5em]">
              <div className={`${bar} h-[0.8em]`} />
              {w && <div className={`${bar} h-[0.8em]`} style={{ width: w }} />}
            </div>
          </div>
        ))}
      </div>
    );
  }
  // Modo Lectura: numeral grande + párrafos en prosa, con un encabezado de
  // sección simulado en medio (imita los `headings`).
  const para = (widths: string[]) => (
    <div className="space-y-[0.55em]">
      {widths.map((w, i) => (
        <div key={i} className={`${bar} h-[0.85em]`} style={{ width: w }} />
      ))}
    </div>
  );
  return (
    <div aria-hidden="true" className="animate-skeleton-in">
      <div className={`${bar} mx-auto mt-2 mb-6 h-[2.4em] w-[1.3em] rounded-xl`} />
      {para(["100%", "100%", "88%", "62%"])}
      <div className="rounded bg-muted/50 animate-pulse h-[0.9em] w-1/2 my-[1.4em]" />
      {para(["100%", "95%", "100%", "70%"])}
      <div className="h-[0.9em]" />
      {para(["92%", "100%", "100%", "48%"])}
    </div>
  );
}

function ChapterPage() {
  const { book, chapter } = Route.useParams();
  const {
    verse: targetVerse,
    openNotes: autoOpenNotes,
    hl: sharedHl,
    version: sharedVersion,
  } = Route.useSearch();
  const chapterNum = parseInt(chapter, 10);
  const meta = BOOKS_BY_SLUG[book];
  if (!meta || isNaN(chapterNum) || chapterNum < 1 || chapterNum > meta.chapters) throw notFound();

  const { version } = useTheme();
  const {
    setVersion,
    language,
    setLanguage,
    readerFont,
    readerSize,
    verseLayout,
    redLetters,
    setReaderFont,
    customFonts,
    versionFavorites,
    toggleVersionFav,
    mode,
    theme,
  } = useTheme();
  const { user } = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();

  // Contador de tiempo de lectura real (primer plano + interacción reciente),
  // enviado en lotes. Solo con sesión: los invitados también son usuarios reales.
  useReadingTimer(!!user);
  const speech = useChapterSpeech(language);
  // Hoja de «Escuchar capítulo»: abierta o plegada en la pastilla de capítulos.
  // Al empezar a escuchar NO se abre (la pastilla pasa a modo audio); se abre
  // tocando su centro.
  const [speechSheetOpen, setSpeechSheetOpen] = useState(false);
  // Sube al plegar la hoja: la pastilla muestra una vez «La lectura sigue».
  const [speechMinimizeTick, setSpeechMinimizeTick] = useState(0);
  const speechActive = speech.state !== "idle";
  useEffect(() => {
    // Al pasar solo al capítulo siguiente la lectura queda un instante en
    // "idle": ahí no se pliega la hoja.
    if (!speechActive && !awaitingAutoPlay.current) setSpeechSheetOpen(false);
  }, [speechActive]);

  // Reactivo a la clase .dark real (también cambios automáticos del sistema).
  const isDark = useIsDark();

  // Real page background, needed to pre-blend highlight colors into opaque
  // paint (see flattenOverBg). The body background transitions for 400ms on
  // theme/mode changes, so re-measure once it settles.
  const [pageBg, setPageBg] = useState<RGB | null>(null);
  useEffect(() => {
    const measure = () => {
      const rgb = measurePageBg();
      if (rgb) setPageBg(rgb);
    };
    measure();
    const t = setTimeout(measure, 450);
    return () => clearTimeout(t);
  }, [theme, mode, isDark]);

  // Visibilidad compartida con la barra inferior (FUENTE ÚNICA): la cabecera,
  // la pastilla y los botones se ocultan/aparecen SIEMPRE a la par que la barra
  // —no dos cálculos paralelos que se desincronizaban—. useReaderAutoHide activa
  // el auto-ocultado mientras el lector está montado. Ver useAutoHideNav.ts.
  const navVisible = useReaderAutoHide();
  // Música: en el lector no hay barra mini; la música vive en el riel.
  useMusicDock();
  const musicNow = useNowPlaying();
  // Al cambiar de capítulo, todo reaparece y se resincroniza.
  useEffect(() => {
    showNav();
  }, [book, chapterNum]);

  const canonOk = bookInVersionCanon(version, book);
  useEffect(() => {
    if (!canonOk) {
      const available = booksForVersion(version);
      const currentTestament = BOOKS_BY_SLUG[book]?.testament;
      const preferred = available.find((b) => b.testament === currentTestament) ?? available[0];
      if (preferred) {
        navigate({
          to: "/biblia/$book/$chapter",
          params: { book: preferred.slug, chapter: "1" },
          search: { verse: undefined, openNotes: false },
          replace: true,
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const vMeta = getVersion(version);
  const online = useOnline();
  const chQ = useQuery({
    // Fetch + retry + staleTime compartidos con compare y lectura paralela
    // (ver chapterQueryOptions): nunca reintenta —para no quemar cuota de
    // API.Bible— y cachea las respuestas de API indefinidamente.
    ...chapterQueryOptions(version, book, chapterNum),
    placeholderData: keepPreviousData,
  });
  // FUMS (API.Bible): cada capítulo de API que se muestra se reporta.
  useEffect(() => reportFums(chQ.data?.fums), [chQ.data?.fums]);

  // keepPreviousData deja el texto del capítulo ANTERIOR mientras carga el
  // nuevo (evita un parpadeo de esqueleto en cambios instantáneos). Pero el
  // título ya es el del capítulo nuevo y los subrayados/notas también: si la
  // carga tardaba o se colgaba (mala señal), se veía p. ej. «Salmos 121» con el
  // texto de Ezequiel 37 y subrayados de otro capítulo, sin fin. Ahora el texto
  // viejo solo se tolera un instante, sin marcas del capítulo nuevo, y luego
  // sale el esqueleto de carga.
  const showingPrevious = chQ.isPlaceholderData;
  const [previousExpired, setPreviousExpired] = useState(false);
  useEffect(() => {
    setPreviousExpired(false);
    if (!showingPrevious) return;
    const t = setTimeout(() => setPreviousExpired(true), 300);
    return () => clearTimeout(t);
  }, [showingPrevious, version, book, chapterNum]);
  const chLoading = chQ.isLoading || (showingPrevious && previousExpired);

  // Auto-recuperación tras un fallo de arranque en frío. Abrir la app desde una
  // notificación (o volver de segundo plano) a veces arranca con la red del SO
  // aún no lista: la query del capítulo falla UNA vez y, como no reintenta (para
  // no quemar cuota de API.Bible), el lector se quedaba mostrando "sin conexión"
  // aunque hubiera internet, sin nada que lo sanara (la página ya está visible y
  // enfocada, así que React Query no dispara refetch por foco/reconexión). Si
  // quedó en error y el navegador se cree online, reintentamos: una vez tras un
  // breve retardo y también al recuperar conexión o volver a primer plano. El
  // efecto solo se re-arma al ENTRAR en error, así que es como mucho un puñado
  // de reintentos, no una tormenta de llamadas.
  const chRefetch = chQ.refetch;
  const chIsError = chQ.isError;
  useEffect(() => {
    if (!chIsError) return;
    const retry = () => {
      if (navigator.onLine) void chRefetch();
    };
    const t = setTimeout(retry, 1500);
    window.addEventListener("online", retry);
    window.addEventListener("focus", retry);
    window.addEventListener("pageshow", retry);
    document.addEventListener("visibilitychange", retry);
    return () => {
      clearTimeout(t);
      window.removeEventListener("online", retry);
      window.removeEventListener("focus", retry);
      window.removeEventListener("pageshow", retry);
      document.removeEventListener("visibilitychange", retry);
    };
  }, [chIsError, chRefetch]);

  const hlQ = useQuery({
    queryKey: ["highlights", book, chapterNum, language, version],
    queryFn: () =>
      listChapterHighlights({ data: { book, chapter: chapterNum, language, version } }),
    retry: false,
    enabled: !!user,
    staleTime: 60 * 1000,
  });

  const notesQ = useQuery({
    queryKey: ["notes", book, chapterNum],
    queryFn: () => listChapterNotes({ data: { book, chapter: chapterNum } }),
    retry: false,
    enabled: !!user,
    staleTime: 60 * 1000,
  });

  const chapterFavsQ = useQuery({
    queryKey: ["chapterFavs", book, chapterNum, version],
    queryFn: () => listChapterFavorites({ data: { book, chapter: chapterNum, version } }),
    retry: false,
    enabled: !!user,
    staleTime: 30 * 1000,
  });
  const favoritedVerses = new Set(chQ.isPlaceholderData ? [] : (chapterFavsQ.data ?? []));

  const markRead = useServerFn(markChapterRead);
  const savePosition = useServerFn(saveReadingPosition);
  const registerActivity = useServerFn(registerDailyActivity);
  // Streak state for the header chip: lit flame = today's reading is done.
  const { streak: currentStreak, todayCompleted } = useDailyActivity();
  const tFav = useServerFn(toggleFavorite);

  // Progreso de lectura del libro actual: pinta en el selector de capítulos de
  // la pastilla los capítulos ya leídos (mismo criterio que la parrilla de
  // /biblia/$book). Comparte la query cacheada de reading-stats.
  const readingStatsQ = useQuery({
    queryKey: ["reading-stats"],
    queryFn: fetchReadingStats,
    enabled: !!user,
    retry: false,
    staleTime: READING_STATS_STALE_MS,
  });
  // Progreso por libro para el selector de libros (badge "leído"). Reusa la
  // misma query cacheada de reading-stats.
  const chaptersReadBySlug = useMemo(() => {
    const m: Record<string, number> = {};
    for (const bp of readingStatsQ.data?.booksProgress ?? []) m[bp.book] = bp.chaptersRead;
    return m;
  }, [readingStatsQ.data]);

  // Aviso "Cargando <versión>…" SOLO en versiones de API (una llamada de red por
  // capítulo) y solo si la carga se alarga: una llamada rápida ni lo muestra, y
  // en versiones locales (instantáneas) nunca aparece.
  const [slowApiHint, setSlowApiHint] = useState(false);
  useEffect(() => {
    setSlowApiHint(false);
    if (!chQ.isLoading || !vMeta?.apiSource) return;
    const t = setTimeout(() => setSlowApiHint(true), 2500);
    return () => clearTimeout(t);
  }, [chQ.isLoading, vMeta?.apiSource, book, chapterNum, version]);

  const [selectedVerses, setSelectedVerses] = useState<number[]>([]);
  const [share, setShare] = useState<{ verses: SharedVerse[]; ref: string } | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [notePopupVerse, setNotePopupVerse] = useState<number | null>(null);
  const [exploreOpen, setExploreOpen] = useState(false);
  const [exploreVerse, setExploreVerse] = useState<{ v: number; t: string } | null>(null);
  // Referencias cruzadas: data del libro actual + versículo del sheet abierto.
  const [bookXrefs, setBookXrefs] = useState<BookCrossRefs | null>(null);
  const [refsVerse, setRefsVerse] = useState<number | null>(null);
  // Nota al pie abierta (texto + número dentro del versículo) para el popup.
  const [footnotePopup, setFootnotePopup] = useState<{ number: number; text: string } | null>(null);
  // Se cargan una vez por libro y se cachean; no bloquean el texto.
  useEffect(() => {
    let active = true;
    setBookXrefs(null);
    setRefsVerse(null);
    loadCrossRefs(book).then((data) => {
      if (active) setBookXrefs(data);
    });
    return () => {
      active = false;
    };
  }, [book]);
  const chapterXrefs = bookXrefs?.[chapterNum];
  const [copyFeedback, setCopyFeedback] = useState(false);
  const sheetDragY = useRef<number | null>(null);
  const sheetDragT = useRef(0);
  // True while a chapter-boundary navigation triggered by speech playback is in flight.
  const awaitingAutoPlay = useRef(false);
  const articleRef = useRef<HTMLElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const sheetRefCallback = useCallback((el: HTMLDivElement | null) => {
    if (!el) {
      // cleanup cuando el elemento se desmonta — antes de soltar la referencia,
      // o el listener de visibilitychange quedaría huérfano.
      (sheetRef.current as any)?.__removeVisibility?.();
      sheetRef.current = null;
      return;
    }
    sheetRef.current = el;
    el.style.willChange = "transform";
    el.style.transform = "translateY(100%)";
    el.style.transition = "none";
    requestAnimationFrame(() => {
      el.style.transition = "transform 0.38s cubic-bezier(0.16,1,0.3,1)";
      el.style.transform = "translateY(0)";
    });

    // Al volver del segundo plano en PWA el viewport puede redimensionarse
    // momentáneamente y saltar el sheet; lo anclamos de vuelta a su posición.
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        el.style.transition = "none";
        el.style.transform = "translateY(0)";
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    (el as any).__removeVisibility = () =>
      document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const sheetOpen = selectedVerses.length > 0 && !compareOpen && !notesOpen;
  // Al seleccionar un versículo, precarga los paneles que se abren desde su
  // hoja de acciones (notas, compartir, explorar…), para que abran al instante.
  const hasSelection = selectedVerses.length > 0;
  useEffect(() => {
    if (hasSelection) prefetchVersePanels();
  }, [hasSelection]);
  useEffect(() => {
    if (!sheetOpen) return;
    // Se adjunta en el siguiente ciclo para ignorar el click que abrió el sheet.
    // "click" nunca se dispara durante un scroll, así el fondo sigue scrollable.
    let cleanup = () => {};
    const tid = setTimeout(() => {
      const onClick = (e: MouseEvent) => {
        const el = sheetRef.current;
        if (!el || el.contains(e.target as Node)) return;
        // Tocar otro versículo extiende/reduce la selección; no cierra el sheet.
        const t = e.target as Element | null;
        if (t?.closest?.("[data-verse]")) return;
        dismissSheet();
      };
      document.addEventListener("click", onClick, { capture: true });
      cleanup = () => document.removeEventListener("click", onClick, { capture: true });
    }, 0);
    return () => {
      clearTimeout(tid);
      cleanup();
    };
  }, [sheetOpen]);

  function dismissSheet() {
    const el = sheetRef.current;
    if (!el) {
      setSelectedVerses([]);
      return;
    }
    const h = el.offsetHeight;
    el.style.transition = "transform 0.28s cubic-bezier(0.32,0,0.67,0)";
    el.style.transform = `translateY(${h}px)`;
    setTimeout(() => setSelectedVerses([]), 280);
  }

  const [versionOpen, setVersionOpen] = useState(false);
  // Colores por versión (clave compartida con Lectura paralela y Comparar). Se
  // refresca al abrir la hoja para reflejar cambios hechos en otras superficies.
  const [versionColors, setVersionColors] = useState<Record<string, string>>(() =>
    loadVersionColors(),
  );
  useEffect(() => {
    if (versionOpen) setVersionColors(loadVersionColors());
  }, [versionOpen]);
  function setVersionColorPref(id: string, hex: string) {
    setVersionColors((prev) => {
      const next = { ...prev, [id]: hex };
      saveVersionColors(next);
      return next;
    });
  }
  // Preferencias de versiones (ocultas + orden), globales y compartidas. Modo
  // "gestionar" dentro de la hoja de versión: activar/desactivar y reordenar.
  const [versionPrefs, setVersionPrefsState] = useState<VersionPrefs>(() => loadVersionPrefs());
  const [versionManage, setVersionManage] = useState(false);
  useEffect(() => {
    if (versionOpen) {
      setVersionPrefsState(loadVersionPrefs());
    } else {
      setVersionManage(false);
    }
  }, [versionOpen]);
  function updateVersionPrefs(next: VersionPrefs) {
    setVersionPrefsState(next);
    saveVersionPrefs(next);
  }
  const [readerSettingsOpen, setReaderSettingsOpen] = useState(false);
  const [chapterPickerOpen, setChapterPickerOpen] = useState(false);
  const [bookPickerOpen, setBookPickerOpen] = useState(false);
  // Libro objetivo del selector de capítulos: null = el que se lee ahora
  // (pastilla inferior); un slug = el elegido en el selector de libros, para
  // reutilizar EL MISMO picker en ambos casos.
  const [chapterPickerBook, setChapterPickerBook] = useState<string | null>(null);
  // Conmutador de pestañas: su estado vive en reading-tabs (no en useState) para
  // que abrirlo/cerrarlo NO re-renderice el lector entero.
  const setSwitcherOpen = readingTabs.setSwitcherOpen;
  useEffect(() => () => readingTabs.setSwitcherOpen(false), []);
  const [parallelOpen, setParallelOpen] = useState(false);
  // Apertura desde Comparar: versiones comparadas + versículo (Intercalado).
  const [parallelFrom, setParallelFrom] = useState<{
    versions: BibleVersionId[];
    verse: number;
  } | null>(null);
  // Apertura desde el conmutador: una columna por pestaña elegida.
  const [parallelTabs, setParallelTabs] = useState<ParallelTabColumn[] | null>(null);
  // Menú del capítulo (⋯) como bottom sheet controlado.
  const [menuOpen, setMenuOpen] = useState(false);
  // Pantalla encendida mientras se lee (Perfil → Lectura / menú del capítulo).
  useKeepAwake();
  // Solo el número: suscribirse al estado entero re-renderizaba el lector con
  // cada posición guardada (el conmutador se suscribe por su cuenta).
  const readingTabCount = useReadingTabCount();
  const { availableVersions: allAvailableVersions } = useBibleVersionsConfig();
  const visibleVersions = allAvailableVersions.filter((v) => v.language === language);
  const fontStack = resolveReaderFontStack(readerFont, customFonts);
  // Brocha del subrayado igual en cualquier fuente (ver useFontMetrics).
  const fontMetrics = useFontMetrics(fontStack);
  const articleDir = getVersionDir(version);

  // Persist last reading locally so "continue where you left off" works
  // immediately and even when the user is signed out.
  useEffect(() => {
    writeLocalLastRead(book, chapterNum);
    // Pestañas de lectura: si el "+" del conmutador pidió una pestaña nueva la
    // abre aquí; si no, la pestaña activa "sigue" a este capítulo.
    const loc = { version, book, chapter: chapterNum, verse: targetVerse ?? null };
    if (readingTabs.consumePendingNewTab()) {
      readingTabs.openTab(loc);
      // Al llegar al tope (12) se descarta la pestaña menos reciente: avisar en
      // vez de perderla en silencio.
      announceCapacityDrop();
    } else if (readingTabs.consumeExternalEntry(loc)) {
      // Desde una notificación o un enlace: salto, como todo lo que te saca de
      // lo que lees (la lectura anterior sigue en su pestaña, con «Volver»).
      const res = preparePassage({ book, chapter: chapterNum, verse: targetVerse ?? null });
      if (res.kind === "same") readingTabs.syncActiveLocation(loc);
    } else if (!readingTabs.isNavigationInFlight(loc)) readingTabs.syncActiveLocation(loc);
    // Y en el servidor: la posición se guarda al ABRIR el capítulo, no al
    // completarlo, para que "Continuar leyendo"/"Tu lectura de hoy" apunten
    // aquí aunque la lectura quede a medias (y sincronice entre dispositivos).
    if (user) {
      // En orden (ver saveServerPositionInOrder); sin red queda la copia local.
      saveServerPositionInOrder(() =>
        savePosition({ data: { book, chapter: chapterNum } }).then(() =>
          qc.invalidateQueries({ queryKey: ["reading-stats"] }),
        ),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, chapterNum, user?.id, version]);

  // Enlace compartido (?hl=16-17&version=rvr1960): se abre en la versión con
  // la que se compartió (si existe) y los versículos quedan marcados con un velo
  // suave hasta que se toca uno o se cambia de capítulo. `version` se quita de
  // la URL tras aplicarla para que recargar no vuelva a imponerla.
  const [sharedMark, setSharedMark] = useState<{ key: string; verses: Set<number> } | null>(() =>
    sharedHl ? { key: `${book}/${chapterNum}`, verses: new Set(parseVerseRange(sharedHl)) } : null,
  );
  useEffect(() => {
    if (sharedHl)
      setSharedMark({ key: `${book}/${chapterNum}`, verses: new Set(parseVerseRange(sharedHl)) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedHl]);
  const sharedVerses =
    sharedMark && sharedMark.key === `${book}/${chapterNum}` ? sharedMark.verses : null;
  useEffect(() => {
    if (!sharedVersion) return;
    if (sharedVersion !== version && getVersion(sharedVersion as typeof version)) {
      setVersion(sharedVersion as typeof version);
    }
    void navigate({
      to: ".",
      search: (prev) => ({ ...prev, version: undefined }),
      replace: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedVersion]);

  // Scroll to target verse after chapter data loads. UNA vez por capítulo y
  // versículo (un refetch del capítulo no debe volver a mover el texto), y
  // luego `verse`/`openNotes` se quitan de la URL: son de un solo uso. Si se
  // quedaran, recargar la app o volver a esa pestaña deslizaba el texto otra
  // vez hasta ese versículo en vez de restaurar donde se iba leyendo.
  const targetAppliedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!chQ.data || chQ.isPlaceholderData || !targetVerse) return;
    const key = `${book}:${chapterNum}:${targetVerse}`;
    if (targetAppliedRef.current === key) return;
    targetAppliedRef.current = key;
    setTimeout(() => {
      const el = document.getElementById(`v-${targetVerse}`);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
      // Después del auto-abrir notas (500 ms), que ya capturó su versículo.
      setTimeout(() => {
        // Solo si se sigue en ese capítulo (no arrastrar de vuelta al usuario).
        if (window.location.pathname !== `/biblia/${book}/${chapterNum}`) return;
        void navigate({
          to: "/biblia/$book/$chapter",
          params: { book, chapter: String(chapterNum) },
          search: (prev) => ({ ...prev, verse: undefined, openNotes: false }),
          replace: true,
          resetScroll: false,
        });
      }, 200);
    }, 400);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chQ.data, chQ.isPlaceholderData, targetVerse]);

  // Auto-select and open notes when navigating from daily reflection
  useEffect(() => {
    if (!chQ.data || !targetVerse || !autoOpenNotes) return;
    setTimeout(() => {
      setSelectedVerses([targetVerse]);
      setNotesOpen(true);
    }, 500);
  }, [chQ.data, targetVerse, autoOpenNotes]);

  // ── Chapter completion ─────────────────────────────────────────────────────
  // A chapter counts as read the moment the user reaches its end (sentinel below
  // the text becomes visible, or audio plays through it). Changing chapter
  // without reaching the end does NOT count.
  // Completing the first chapter of the day advances the streak and triggers
  // the celebration; newly earned achievements queue behind it as their own
  // full-screen card (see useCelebrationQueue) instead of silently on the
  // logros page or in an easy-to-miss toast.
  const celebrations = useCelebrationQueue();
  const chapterKey = `${version}:${book}:${chapterNum}`;

  // Restaurar la posición de lectura EXACTA y sin salto visible. El lector
  // guarda un ancla por pestaña (versículo + desfase); sin restaurarla, al
  // reabrir la app (recarga por descarte de la PWA o por actualización del SW) o
  // al activar una pestaña, aparecía SIEMPRE al inicio del capítulo.
  //
  // Se hace en useIsoLayoutEffect: corre ANTES del primer pintado del capítulo,
  // así el usuario nunca llega a ver el tope y luego un salto — el texto aparece
  // (con su fundido de opacidad) ya en el sitio correcto. Se restaura UNA vez por
  // capítulo (no vuelve a moverse en cada foco si el lector sigue montado) y cede
  // ante un versículo objetivo. Se reaplica una sola vez cuando las fuentes web
  // terminan (pueden reflowar el texto), solo si el usuario no se ha movido.
  const scrollRestoredRef = useRef<string | null>(null);
  // Capítulo cuya posición se RESTAURÓ al abrir (ver la sentinela de fin): si
  // la lectura guardada estaba al final, ver el final al abrir no es leerlo.
  const restoredPositionKeyRef = useRef<string | null>(null);
  // Ancla de restauración "fijada" mientras el capítulo se asienta (ver abajo).
  const pinningRef = useRef(false);
  const pinStopRef = useRef<(() => void) | null>(null);
  useIsoLayoutEffect(() => {
    if (!chQ.data || chQ.isPlaceholderData) return;
    if (scrollRestoredRef.current === chapterKey) return;
    scrollRestoredRef.current = chapterKey;
    restoredPositionKeyRef.current = null;
    // El ancla del capítulo ANTERIOR se suelta siempre (también si este no
    // restaura nada): seguía viva unos segundos y recolocaba el capítulo nuevo
    // en el versículo de aquel (o deshacía el scroll al versículo pedido).
    pinStopRef.current?.();
    if (targetVerse) return; // el scroll al versículo objetivo tiene prioridad
    const snap = readingTabs.getSnapshot();
    const active = snap.tabs.find((t) => t.id === snap.activeId);
    if (
      !active ||
      active.book !== book ||
      active.chapter !== chapterNum ||
      active.version !== version
    ) {
      return;
    }
    const hasAnchor = typeof active.anchorV === "number" && active.anchorV !== null;
    if (!hasAnchor && !(active.scrollRatio > 0)) return;
    restoredPositionKeyRef.current = chapterKey;

    const applyOnce = (): number => {
      // Ancla exacta por versículo (preferida): sitúa el MISMO versículo a la
      // misma altura bajo la cabecera, inmune a cambios de altura del texto.
      if (typeof active.anchorV === "number" && active.anchorV !== null) {
        const el = document.getElementById(`v-${active.anchorV}`);
        if (el) {
          const delta =
            el.getBoundingClientRect().top - READER_ANCHOR_TOP - (active.anchorOffset ?? 0);
          const target = Math.max(0, Math.round(window.scrollY + delta));
          window.scrollTo({ top: target, behavior: "auto" });
          return target;
        }
      }
      // Respaldo: ratio (ancla ausente, p. ej. versión con otra numeración).
      const max = Math.max(document.documentElement.scrollHeight - window.innerHeight, 0);
      const target = max > 0 ? Math.round(active.scrollRatio * max) : 0;
      window.scrollTo({ top: target, behavior: "auto" });
      return target;
    };

    applyOnce();
    // Evita que el salto programático oculte los controles: showNav resincroniza
    // el scroll conocido de la fuente única (a la posición ya restaurada) y deja
    // todo visible.
    showNav();

    // Mantener el ancla FIJA mientras el capítulo termina de asentarse: lo que
    // llega después de restaurar (fuentes web, títulos de sección, mapa de
    // párrafos, iconos de referencias y notas) cambia la altura del texto de
    // ARRIBA y desplazaba la lectura unas líneas. Un ResizeObserver reaplica el
    // ancla en cada cambio de tamaño hasta que el usuario toca/desplaza o pasan
    // unos segundos. Barato: un solo observador, solo durante ese rato, y no
    // hace nada si no cambia nada.
    pinStopRef.current?.();
    const content = contentRef.current;
    if (!content || typeof ResizeObserver === "undefined") return;
    // Se corrige DENTRO del aviso del observador (tras maquetar y antes de
    // pintar): con un requestAnimationFrame de por medio se pintaba un cuadro
    // con el texto desplazado y luego volvía a su sitio (un tirón visible).
    let settledY = window.scrollY;
    const reapply = () => {
      applyOnce();
      settledY = window.scrollY;
      showNav();
    };
    const ro = new ResizeObserver(reapply);
    // Un desplazamiento que NO hizo el usuario (no hubo toque, rueda ni tecla:
    // esos sueltan el ancla) es de otro: la restauración del router, al llegar
    // con un enlace («Tu lectura de hoy») o con «Atrás», mandaba la página
    // arriba o a otra altura DESPUÉS de colocar la lectura, y se perdía el
    // sitio. Se vuelve al ancla en el mismo evento (antes de pintar).
    const onScroll = () => {
      if (Math.abs(window.scrollY - settledY) > 1) reapply();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    const stop = () => {
      ro.disconnect();
      window.removeEventListener("scroll", onScroll);
      clearTimeout(timer);
      for (const ev of USER_SCROLL_EVENTS) window.removeEventListener(ev, stop, true);
      pinningRef.current = false;
      if (pinStopRef.current === stop) pinStopRef.current = null;
    };
    const timer = setTimeout(stop, 4000);
    for (const ev of USER_SCROLL_EVENTS) {
      window.addEventListener(ev, stop, { capture: true, passive: true });
    }
    ro.observe(content);
    pinningRef.current = true;
    pinStopRef.current = stop;
  }, [chapterKey, chQ.data, chQ.isPlaceholderData, targetVerse]);
  // Al desmontar el lector, soltar el ancla en curso.
  useEffect(() => () => pinStopRef.current?.(), []);

  // Apertura fría: primer capítulo tras montar el lector (se llegó desde la
  // cuadrícula, inicio o búsqueda, sin capítulo previo en pantalla). El
  // crossfade solo cubre la navegación dentro del lector, así que este primer
  // texto entra con un fundido en vez de aparecer de golpe.
  const coldOpenKeyRef = useRef<string | null>(chapterKey);
  if (coldOpenKeyRef.current !== null && coldOpenKeyRef.current !== chapterKey) {
    coldOpenKeyRef.current = null;
  }
  const coldOpenFade = coldOpenKeyRef.current === chapterKey && !!chQ.data;
  const completionRef = useRef<{ key: string; done: boolean; ready: boolean }>({
    key: "",
    done: false,
    ready: false,
  });
  if (completionRef.current.key !== chapterKey) {
    completionRef.current = { key: chapterKey, done: false, ready: false };
  }
  useEffect(() => {
    if (chQ.data && !chQ.isPlaceholderData) completionRef.current.ready = true;
  }, [chQ.data, chQ.isPlaceholderData, chapterKey]);

  // Evita repetir el aviso "guardado sin conexión" en cada capítulo.
  const offlineReadNotifiedRef = useRef(false);
  const attemptCompleteRef = useRef<(opts?: { listened?: boolean }) => void>(() => {});
  attemptCompleteRef.current = (opts) => {
    const state = completionRef.current;
    // Escuchado entero (logros de «Escuchar»): se apunta aunque el capítulo ya
    // contara por llegar al final. Si aún no contaba, va dentro del flujo de
    // abajo, ANTES de sincronizar los logros, para celebrarlo a la vez.
    if (opts?.listened && (state.done || !state.ready)) {
      void recordListen(book, chapterNum);
    }
    // Sin sesión también cuenta: completar un capítulo es lo que crea al
    // invitado (abajo, ensureUser) para empezar su racha.
    if (state.done || !state.ready) return;
    // Capture the state object: after navigation completionRef.current is
    // replaced, and the in-flight async below must not touch the new chapter's
    // state.
    state.done = true;
    const target = { book, chapter: chapterNum };
    void (async () => {
      const day = localDayKey();
      try {
        await ensureUser();
        if (opts?.listened) await recordListen(target.book, target.chapter);
        await markRead({ data: { ...target, day } });
        const res = await registerActivity({ data: { day } });
        // Registered through the normal path — drop any queued duplicate.
        removePendingActivity(target.book, target.chapter, day);
        qc.invalidateQueries({ queryKey: ["reading-stats"] });
        qc.invalidateQueries({ queryKey: ["streak"] });
        const synced = await syncAchievements({
          data: { tzOffsetMin: -new Date().getTimezoneOffset() },
        });
        // Meta diaria (2–3 capítulos): se celebra el capítulo que la cumple.
        // Con meta 1 ya lo celebra el día completado.
        if (res.dailyGoal > 1 && res.chaptersToday === res.dailyGoal) {
          toast.success("¡Meta del día cumplida!", {
            description: `Leíste ${res.dailyGoal} capítulos hoy. Que su Palabra te acompañe.`,
            duration: 4500,
          });
        }
        celebrations.enqueue({
          dayCompleted: res.dayCompleted
            ? {
                ...res,
                readLabel: `${BOOKS_BY_SLUG[target.book]?.name ?? target.book} ${target.chapter}`,
              }
            : null,
          achievements: synced.newlyUnlocked,
        });
      } catch {
        state.done = false; // network error — allow a retry on the next trigger
        // Also queue it so the reading isn't lost if the user leaves the
        // reader before another trigger fires; retried on the next app open.
        enqueuePendingActivity({ book: target.book, chapter: target.chapter, day, dueAt: 0 });
        // Sin conexión: confirmar al usuario que la lectura NO se pierde (su
        // duda: "¿cómo sé que contó si la racha no aparece?"). Se sincroniza
        // al reconectar (flushPendingActivities). Un aviso por sesión offline.
        if (
          typeof navigator !== "undefined" &&
          !navigator.onLine &&
          !offlineReadNotifiedRef.current
        ) {
          offlineReadNotifiedRef.current = true;
          toast.success("Lectura guardada sin conexión", {
            description: "Tu racha se actualizará automáticamente al reconectar.",
            duration: 5000,
          });
        }
      }
    })();
  };

  const endSentinelRef = useRef<HTMLDivElement | null>(null);
  const ignoreEndUntilLeavesRef = useRef(false);
  useEffect(() => {
    const el = endSentinelRef.current;
    if (!el || !chQ.data || chQ.isPlaceholderData) return;
    // Si se abrió en la posición GUARDADA y esa posición ya deja ver el final
    // (se cerró la app al terminar el capítulo), eso no es leerlo: hasta que
    // el final salga de la pantalla y se vuelva a alcanzar, no cuenta. Sin
    // esto, abrir la app al día siguiente sumaba racha sin leer nada.
    // (También al pasar a otra pestaña del MISMO capítulo: ver
    // restoreSameChapterTab.)
    ignoreEndUntilLeavesRef.current = restoredPositionKeyRef.current === chapterKey;
    const obs = new IntersectionObserver((entries) => {
      const visible = entries.some((e) => e.isIntersecting);
      if (!visible) {
        ignoreEndUntilLeavesRef.current = false;
        return;
      }
      if (!ignoreEndUntilLeavesRef.current) attemptCompleteRef.current();
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [chQ.data, chQ.isPlaceholderData, chapterKey]);

  // Bloquear scroll solo cuando sheets modales están abiertos.
  // El sheet de acciones del versículo (selectedVerses) NO bloquea el fondo
  // para que el lector sea desplazable mientras el sheet está visible.
  // PC ancho: Comparar y Explorar van ACOPLADOS a la derecha (study-dock.ts) y
  // no tapan el texto: la página sigue desplazándose y las flechas cambian de
  // capítulo (al cambiar, los paneles se cierran: hablan de otro versículo).
  const studyDocked = useStudyDockMQ();
  const modalSheetOpen =
    (!studyDocked && (compareOpen || exploreOpen)) || notesOpen || notePopupVerse !== null;
  // Comparar sigue a la selección mientras está abierto (acoplado se puede
  // elegir otro versículo); si se deselecciona todo, se queda con lo último.
  const [compareSel, setCompareSel] = useState<number[]>([]);
  useEffect(() => {
    if (compareOpen && selectedVerses.length > 0) setCompareSel(selectedVerses);
  }, [compareOpen, selectedVerses]);
  const compareVerses = compareOpen && selectedVerses.length > 0 ? selectedVerses : compareSel;
  useEffect(() => {
    setCompareOpen(false);
    setExploreOpen(false);
    setExploreVerse(null);
    setRefsVerse(null);
  }, [book, chapterNum]);
  // Esc quita la selección (PC) cuando no hay ninguna hoja encima (las hojas
  // se cierran antes con su propio Esc).
  useEffect(() => {
    if (selectedVerses.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector(".sheet-scrim")) return;
      e.preventDefault();
      setSelectedVerses([]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedVerses.length]);
  useEffect(() => {
    if (modalSheetOpen) {
      const prev = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = prev;
      };
    }
  }, [modalSheetOpen]);

  // Con el texto del capítulo anterior aún en pantalla, nada del nuevo encima.
  const hlMap = new Map(showingPrevious ? [] : (hlQ.data ?? []).map((h) => [h.verse, h.color]));
  const notesSet = new Set(showingPrevious ? [] : (notesQ.data ?? []).map((n) => n.verse));

  // Si la query del capítulo FALLÓ (p. ej. sin conexión en una versión no
  // descargada), NO mostrar el texto anterior: keepPreviousData conserva los
  // datos de la versión previa y, sin este corte, al cambiar de versión offline
  // se veía el texto viejo (p. ej. inglés) bajo el encabezado de la nueva. Con
  // verses vacío se muestra el estado informativo ("no disponible sin conexión").
  const verses = chQ.isError || chLoading ? NO_VERSES : (chQ.data?.verses ?? NO_VERSES);
  const primaryVerse =
    selectedVerses.length > 0 ? verses.find((v) => v.v === selectedVerses[0]) : null;

  function refLabelMulti(vNums: number[]): string {
    if (vNums.length === 0) return "";
    if (vNums.length === 1) return refLabel(book, chapterNum, vNums[0]);
    const sorted = [...vNums].sort((a, b) => a - b);
    const bookName = BOOKS_BY_SLUG[book]?.name ?? book;
    // Comprime tramos consecutivos: [2,3,5] → "2-3,5"
    return `${bookName} ${chapterNum}:${formatVerseRange(vNums)}`;
  }

  // Versículos de una selección, en orden y con su número: el formato final
  // (números volados, "…" entre tramos, enlace) lo arma src/lib/share-verse.ts.
  function selectedSharedVerses(sorted: number[]): SharedVerse[] {
    return sorted.flatMap((vn) => {
      const t = verses.find((vv) => vv.v === vn)?.t;
      return t ? [{ v: vn, t }] : [];
    });
  }

  function toggleVerseSelection(vNum: number) {
    // Toque de «seleccionado» (como YouVersion). Aquí, en el clic: en iPhone
    // solo vibra dentro del gesto del usuario.
    haptic("light");
    if (sharedMark) setSharedMark(null);
    setSelectedVerses((prev) => {
      if (prev.includes(vNum)) {
        const next = prev.filter((n) => n !== vNum);
        return next;
      }
      return [...prev, vNum];
    });
  }

  // Subrayar: lógica compartida con la lectura paralela (useHighlightActions).
  const hl = useHighlightActions({
    book,
    chapter: chapterNum,
    language,
    version,
    verses: chQ.data?.verses,
    hlMap,
  });
  const swappingVerses = hl.swappingVerses;

  async function favoriteSelected() {
    if (selectedVerses.length === 0) return;
    // La vibración va YA, en el toque: tras los await (invitado, red) iOS ya
    // no la permite.
    haptic(selectedVerses.some((v) => !favoritedVerses.has(v)) ? "success" : "light");
    // Ver useHighlightActions: sin sesión se crea el invitado; offline se aplica
    // optimista y se encola (se sincroniza al reconectar).
    if (!user && online && !(await tryEnsureUser())) {
      toast.error("No se pudo guardar el favorito. Intenta de nuevo.");
      return;
    }
    const targets = selectedVerses
      .map((vNum) => {
        const v = verses.find((vv) => vv.v === vNum);
        return v ? { verse: v.v, text: v.t } : null;
      })
      .filter((x): x is { verse: number; text: string } => !!x);
    if (targets.length === 0) return;

    const favKey = ["chapterFavs", book, chapterNum, version];
    // Estado FINAL deseado por versículo (toggle sobre lo que hay ahora).
    const desiredMap = new Map(targets.map((t) => [t.verse, !favoritedVerses.has(t.verse)]));

    // Actualización optimista del corazón (se ve al instante; además persistida).
    await qc.cancelQueries({ queryKey: favKey });
    qc.setQueryData<number[]>(favKey, (old) => {
      const set = new Set(old ?? []);
      for (const [v, desired] of desiredMap) {
        if (desired) set.add(v);
        else set.delete(v);
      }
      return [...set];
    });

    const added = [...desiredMap.values()].filter(Boolean).length;
    const removed = [...desiredMap.values()].filter((d) => !d).length;
    const notifyResult = () => {
      if (added > 0)
        toast(added > 1 ? "Versículos guardados en favoritos" : "Versículo guardado en favoritos", {
          icon: toastIcon(ToastHeart, { filled: true }),
        });
      else if (removed > 0)
        toast(
          removed > 1 ? "Versículos eliminados de favoritos" : "Versículo eliminado de favoritos",
          { icon: toastIcon(ToastHeart) },
        );
    };
    const queueOffline = () => {
      for (const t of targets) {
        enqueueMutation({
          kind: "favorite",
          book,
          chapter: chapterNum,
          verse: t.verse,
          reference: refLabel(book, chapterNum, t.verse),
          text: t.text,
          version,
          desired: desiredMap.get(t.verse)!,
        });
      }
    };

    // Sin conexión: encolar y conservar el optimista (se sincroniza al reconectar).
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      queueOffline();
      setSelectedVerses([]);
      notifyResult();
      return;
    }

    try {
      await Promise.all(
        targets.map((t) =>
          tFav({
            data: {
              book,
              chapter: chapterNum,
              verse: t.verse,
              reference: refLabel(book, chapterNum, t.verse),
              text: t.text,
              version,
            },
          }),
        ),
      );
      qc.invalidateQueries({ queryKey: ["favorites"] });
      qc.invalidateQueries({ queryKey: favKey });
      setSelectedVerses([]);
      notifyResult();
    } catch (err) {
      // ¿Se cayó la red a mitad? Encolar y conservar el optimista.
      if (isNetworkError(err)) {
        queueOffline();
        setSelectedVerses([]);
        notifyResult();
        return;
      }
      console.error("toggleFavorite failed", err);
      qc.invalidateQueries({ queryKey: favKey }); // revertir el optimista
      toast.error("No se pudo guardar el favorito. Intenta de nuevo.");
    }
  }

  function copySelectedVerses() {
    if (selectedVerses.length === 0) return;
    const sorted = [...selectedVerses].sort((a, b) => a - b);
    const text = buildShareText({
      verses: selectedSharedVerses(sorted),
      reference: refLabelMulti(sorted),
      // Sin enlace: Copiar es solo el pasaje (Compartir texto sí lo lleva).
      version,
    });
    navigator.clipboard.writeText(text).catch(() => {});
    setCopyFeedback(true);
    setTimeout(() => setCopyFeedback(false), 1500);
  }

  const prevCh = chapterNum > 1 ? chapterNum - 1 : null;
  const nextCh = chapterNum < meta.chapters ? chapterNum + 1 : null;
  const sortedBooks = [...BOOKS].sort((a, b) => a.order - b.order);
  const bookIdx = sortedBooks.findIndex((b) => b.slug === book);
  const nextBook =
    bookIdx >= 0 && bookIdx < sortedBooks.length - 1 ? sortedBooks[bookIdx + 1] : null;
  const prevBook = bookIdx > 0 ? sortedBooks[bookIdx - 1] : null;

  // Reference to the reading column so we can snapshot it for the cross-dissolve.
  const contentRef = useRef<HTMLDivElement | null>(null);
  const reduceMotion =
    typeof window !== "undefined" &&
    !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  // Every chapter change cross-dissolves: the incoming chapter is shown instantly
  // at full opacity while a pinned snapshot of the outgoing one fades out over it.
  // No dim flash, no reload flicker — just a clean, soft fade.
  function crossfadeOutgoing() {
    const src = contentRef.current;
    const article = articleRef.current;
    if (!src || !article) return;
    const aRect = article.getBoundingClientRect();
    const cRect = src.getBoundingClientRect();
    const cs = getComputedStyle(article);
    const overlay = document.createElement("div");
    overlay.style.cssText =
      `position:fixed;top:${cRect.top}px;left:${aRect.left}px;width:${aRect.width}px;bottom:0;` +
      `z-index:9;overflow:hidden;pointer-events:none;` +
      `background:${readingTabs.pageBackgroundColor()};` +
      `opacity:1;transition:opacity 320ms ease;`;
    const box = document.createElement("div");
    box.style.paddingLeft = cs.paddingLeft;
    box.style.paddingRight = cs.paddingRight;
    box.style.fontFamily = cs.fontFamily;
    box.style.fontSize = cs.fontSize;
    box.style.lineHeight = cs.lineHeight;
    box.style.color = cs.color;
    box.style.direction = cs.direction;
    const clone = src.cloneNode(true) as HTMLElement;
    clone.style.transform = "";
    clone.style.transition = "";
    clone.style.animation = "none";
    box.appendChild(clone);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    requestAnimationFrame(() => {
      overlay.style.opacity = "0";
    });
    let done = false;
    const cleanup = () => {
      if (done) return;
      done = true;
      overlay.remove();
    };
    overlay.addEventListener("transitionend", cleanup, { once: true });
    setTimeout(cleanup, 480);
  }

  const goToChapter = useCallback(
    (bookSlug: string, ch: number) => {
      navigate({
        to: "/biblia/$book/$chapter",
        params: { book: bookSlug, chapter: String(ch) },
        search: { verse: undefined, openNotes: false },
      });
    },
    [navigate],
  );

  // Cross-dissolve wrapper used by every chapter navigation (swipe, arrows,
  // keyboard, picker): snapshots the current chapter to fade out, then navigates.
  function goToChapterFade(bookSlug: string, ch: number) {
    if (bookSlug === book && ch === chapterNum) return;
    if (!reduceMotion) crossfadeOutgoing();
    goToChapter(bookSlug, ch);
  }

  // ── Pestañas de lectura: snapshot + navegación ─────────────────────────────
  // La pestaña activa guarda DÓNDE quedó el usuario (scroll + referencia) y una
  // miniatura FIEL de la pantalla: el HTML ya renderizado de la columna de
  // lectura, con TODAS sus marcas (resaltados, favoritos, notas, notas al pie,
  // versalitas, poesía). Se pinta a escala en el conmutador sin volver a pedir
  // datos (las versiones API.Bible cobran cada llamada de capítulo).
  // Funciones planas (no useCallback): solo se guardan en refs y se invocan
  // desde efectos, así que no necesitan identidad estable ni memoizar `verses`.
  const computeTop = () => {
    const doc = document.documentElement;
    const max = Math.max(doc.scrollHeight - window.innerHeight, 0);
    const scrollRatio = max > 0 ? Math.min(Math.max(window.scrollY / max, 0), 1) : 0;
    // Primer versículo cuyo texto sigue visible bajo la cabecera fija, y el
    // desfase en px de su borde superior respecto a la línea de la cabecera
    // (READER_ANCHOR_TOP): juntos son el ancla EXACTA de restauración.
    let topV = verses[0]?.v ?? 1;
    let anchorOffset = 0;
    const els = articleRef.current?.querySelectorAll<HTMLElement>("[data-verse]");
    if (els) {
      for (const el of Array.from(els)) {
        const r = el.getBoundingClientRect();
        if (r.bottom > READER_ANCHOR_TOP) {
          topV = Number(el.dataset.verse);
          anchorOffset = r.top - READER_ANCHOR_TOP;
          break;
        }
      }
    }
    return { scrollRatio, topV, anchorOffset, ref: refLabel(book, chapterNum, topV) };
  };

  // Solo posición (ligero): se llama a menudo, en cada reposo de scroll.
  // No capturar mientras se ve el capítulo ANTERIOR (placeholder al cambiar de
  // capítulo/pestaña) ni antes de restaurar la posición del nuevo: se guardaría
  // en la pestaña recién activada la posición de la otra (al "Volver" o al
  // cambiar de pestaña caía en otro sitio).
  // Además: nunca mientras el conmutador de pestañas está abierto (el lector de
  // fondo no es lo que se mira), ni mientras se fija el ancla restaurada, ni si
  // la pestaña activa no es la que muestra el lector (al cambiar de pestaña hay
  // un instante en que la activa ya es la nueva y el texto aún el de la vieja:
  // se escribía la posición de una en la otra y su miniatura "se deslizaba").
  const captureReady = () => {
    if (chQ.isPlaceholderData || scrollRestoredRef.current !== chapterKey) return false;
    if (readingTabs.isSwitcherOpen() || pinningRef.current) return false;
    const snap = readingTabs.getSnapshot();
    const active = snap.tabs.find((t) => t.id === snap.activeId);
    return (
      !!active &&
      active.book === book &&
      active.chapter === chapterNum &&
      active.version === version
    );
  };
  // Posición + miniatura JUNTAS: la miniatura es solo la pantalla visible (unos
  // pocos bloques, barato) y debe corresponder EXACTAMENTE a la posición que se
  // restaurará, o la ampliación del conmutador no cuadraría con el lector.
  const captureScroll = () => {
    if (typeof window === "undefined" || verses.length === 0 || !captureReady()) return;
    // Sin el texto en la página no hay nada que medir: al salir del lector
    // (p. ej. a Inicio) se guardaba con la página ya desmontada y la pestaña
    // quedaba en el versículo 1 (al volver, al principio del capítulo, y la
    // miniatura —del sitio real— no cuadraba: un salto feo).
    if (!articleRef.current?.isConnected) return;
    if (contentRef.current && articleRef.current) {
      capturePreviewRef.current();
      return;
    }
    const { scrollRatio, topV, anchorOffset, ref } = computeTop();
    readingTabs.updateActiveSnapshot({ scrollRatio, ref, anchorV: topV, anchorOffset });
  };

  // Miniatura completa (pesado): captura el HTML renderizado + estilos del
  // lector. Se llama al asentarse el capítulo y cuando cambian las marcas.
  const capturePreview = () => {
    if (typeof window === "undefined" || verses.length === 0 || !captureReady()) return;
    const content = contentRef.current;
    const article = articleRef.current;
    if (!content || !article) return;
    const { scrollRatio, topV, anchorOffset, ref } = computeTop();
    const startIdx = Math.max(
      0,
      verses.findIndex((v) => v.v === topV),
    );
    const lines = verses
      .slice(startIdx, startIdx + readingTabs.MAX_PREVIEW_LINES)
      .map((v) => ({ v: v.v, t: v.t }));
    const cs = getComputedStyle(article);
    // Solo la PANTALLA que se ve (los bloques que cruzan el viewport), no el
    // capítulo entero: montar TODO el capítulo en cada tarjeta era lo que
    // trababa el conmutador (y llenaba localStorage). Se guarda además dónde
    // estaba cada cosa en el viewport (vw/vh, x/cw, y0): la tarjeta reproduce la
    // pantalla al píxel y la animación de ampliar cuadra exacta con el lector.
    const cRect = content.getBoundingClientRect();
    const cTop = cRect.top;
    const viewTop = -cTop;
    const viewBottom = viewTop + window.innerHeight;
    const blocks: string[] = [];
    let firstTop: number | null = null;
    for (const el of Array.from(content.children) as HTMLElement[]) {
      const r = el.getBoundingClientRect();
      const top = r.top - cTop;
      if (r.bottom - cTop <= viewTop || top >= viewBottom) continue;
      if (firstTop === null) firstTop = top;
      blocks.push(el.outerHTML);
    }
    // Quita los id="v-N" para no duplicar ids en el documento al pintar la copia.
    let html: string | null = blocks.join("").replace(/\sid="v-\d+"/g, "");
    if (!html || html.length > readingTabs.MAX_PREVIEW_HTML) html = null;
    const offsetY = firstTop === null ? 0 : Math.max(READER_ANCHOR_TOP - cTop - firstTop, 0);
    const ccs = getComputedStyle(content);
    readingTabs.updateActiveSnapshot({
      scrollRatio,
      ref,
      anchorV: topV,
      anchorOffset,
      preview: {
        html,
        // Ancho total del lector + su margen lateral: la miniatura reproduce el
        // mismo salto de línea que el HTML capturado (que se maquetó dentro).
        width: article.getBoundingClientRect().width,
        padX: parseFloat(cs.paddingLeft) || 0,
        fontSize: parseFloat(ccs.fontSize) || readerSize,
        fontFamily: ccs.fontFamily || fontStack,
        lineHeight: ccs.lineHeight,
        bg: readingTabs.pageBackgroundColor(),
        fg: ccs.color || cs.color,
        heading: effectiveHeadings?.[topV] ?? null,
        lines,
        offsetY,
        vw: window.innerWidth,
        vh: window.innerHeight,
        x: cRect.left,
        cw: cRect.width,
        y0: firstTop === null ? 0 : cTop + firstTop,
      },
    });
  };

  const captureScrollRef = useRef(captureScroll);
  captureScrollRef.current = captureScroll;
  const capturePreviewRef = useRef(capturePreview);
  capturePreviewRef.current = capturePreview;

  // Reposo de scroll → actualiza solo la posición; al salir del lector la vuelca.
  // También se VUELCA de inmediato al ocultar la app o antes de recargar
  // (pagehide): así, si la PWA se recarga (p. ej. al aplicar una actualización
  // del service worker) o el sistema la descarta, la posición guardada es la
  // exacta y al reabrir se restaura donde ibas, no 400 ms atrás.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      clearTimeout(t);
      t = setTimeout(() => captureScrollRef.current(), 400);
    };
    const flush = () => {
      clearTimeout(t);
      captureScrollRef.current();
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      clearTimeout(t);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, []);
  // Último guardado al salir del lector: en la limpieza de un efecto de
  // MAQUETACIÓN, que corre antes de quitar el texto de la página (la de un
  // useEffect corría ya sin él).
  useIsoLayoutEffect(() => () => captureScrollRef.current(), []);
  // Miniatura al asentarse el capítulo y cuando cambian las marcas (resaltados,
  // notas, favoritos) o los ajustes de texto: así el preview refleja siempre
  // los cambios del texto de esa pestaña.
  useEffect(() => {
    if (!chQ.data || chQ.isPlaceholderData) return;
    const id = setTimeout(() => capturePreviewRef.current(), 350);
    return () => clearTimeout(id);
  }, [
    chapterKey,
    chQ.data,
    chQ.isPlaceholderData,
    hlQ.data,
    notesQ.data,
    chapterFavsQ.data,
    readerSize,
    verseLayout,
    pageBg,
  ]);

  // Versión VIGENTE para activateReadingTab: la llaman callbacks de toasts
  // ("Volver", "Deshacer") creados en un render anterior, cuyo `version`
  // capturado ya no es el actual y haría que no se restaurara la versión.
  const { open: openPassage, prepare: preparePassage } = useOpenPassage();
  const versionRef = useRef(version);
  versionRef.current = version;

  function activateReadingTab(tab: readingTabs.ReadingTab, opts?: { keepSwitcher?: boolean }) {
    readingTabs.activateTab(tab.id);
    // keepSwitcher: al CERRAR la pestaña activa desde el conmutador navegamos por
    // debajo (para que al salir aterrices en la vecina, no en la cerrada) pero
    // dejamos el conmutador abierto — como iOS Safari, cerrar no te expulsa.
    if (!opts?.keepSwitcher) setSwitcherOpen(false);
    if (tab.book !== book || tab.chapter !== chapterNum) readingTabs.markNavigating(tab);
    else if (tab.version === versionRef.current) restoreSameChapterTab(tab);
    if (tab.version !== versionRef.current) setVersion(tab.version as typeof version);
    navigate({
      to: "/biblia/$book/$chapter",
      params: { book: tab.book, chapter: String(tab.chapter) },
      // Con un ancla guardada NO se pasa `verse`: tendría prioridad sobre ella y
      // el texto se deslizaba hasta el versículo del salto original.
      search: { verse: readingTabs.resumeVerse(tab), openNotes: false },
      // El router NO resetea el scroll al tope: la restauración por ancla del
      // lector coloca la pestaña justo donde quedó, sin salto intermedio. Una
      // pestaña SIN posición guardada (nunca capturada, o de otro dispositivo
      // sin ancla) va al principio: si no, abría a la altura de la anterior.
      resetScroll: !(
        tab.anchorV != null ||
        tab.scrollRatio > 0 ||
        readingTabs.resumeVerse(tab) !== undefined
      ),
    });
  }

  // Otra pestaña en el MISMO capítulo y versión (p. ej. una duplicada que se
  // desplazó a otro sitio): la ruta no cambia, así que la restauración por
  // capítulo no corre y el lector se quedaba donde estaba (y luego guardaba esa
  // posición encima de la de la pestaña elegida). Se coloca aquí su ancla.
  function restoreSameChapterTab(tab: readingTabs.ReadingTab) {
    if (readingTabs.resumeVerse(tab) !== undefined) return; // la lleva ?verse=
    pinStopRef.current?.();
    let top = 0;
    const el = tab.anchorV != null ? document.getElementById(`v-${tab.anchorV}`) : null;
    if (el) {
      top =
        window.scrollY +
        el.getBoundingClientRect().top -
        READER_ANCHOR_TOP -
        (tab.anchorOffset ?? 0);
    } else if (tab.scrollRatio > 0) {
      top =
        tab.scrollRatio * Math.max(document.documentElement.scrollHeight - window.innerHeight, 0);
    }
    window.scrollTo({ top: Math.max(0, Math.round(top)), behavior: "auto" });
    showNav();
    // Ver el final del capítulo al llegar a una posición guardada no es leerlo
    // (solo si de verdad queda a la vista: si no, el siguiente final real
    // tampoco contaría).
    const end = endSentinelRef.current?.getBoundingClientRect();
    ignoreEndUntilLeavesRef.current = !!end && end.top < window.innerHeight && end.bottom > 0;
  }

  function newReadingTab() {
    // Guarda la pantalla actual antes de irse a elegir el pasaje nuevo.
    capturePreviewRef.current();
    readingTabs.markPendingNewTab();
    // El conmutador ya cubrió la pantalla con la página nueva (crece desde el
    // "+"): fundido cruzado hacia la lista de libros, sin corte seco.
    navigate({ to: "/biblia", viewTransition: true }).finally(() => setSwitcherOpen(false));
  }

  // "Abrir en el lector" desde Lectura paralela: la columna (su versión en su
  // capítulo) se abre como SALTO — pestaña de consulta, la lectura sigue en la
  // suya y el aviso permite volver. Si ya es lo que está abierto, solo se cierra.
  function openFromParallel(target: { version: BibleVersionId; book: string; chapter: number }) {
    setParallelOpen(false);
    setParallelFrom(null);
    setParallelTabs(null);
    if (target.version === version && target.book === book && target.chapter === chapterNum) return;
    capturePreviewRef.current();
    openPassage(target);
  }

  function closeReadingTab(id: string) {
    const { wasActive, next } = readingTabs.closeTab(id);
    toast("Pestaña cerrada", {
      icon: toastIcon(ToastCopy),
      action: {
        label: "Deshacer",
        onClick: () => {
          const restored = readingTabs.restoreLastClosed();
          // Si era la activa, volver a ella (el lector navega); si era de fondo,
          // basta con reinsertarla (la lista se refresca sola).
          if (restored?.reactivate) activateReadingTab(restored.tab);
        },
      },
    });
    if (!wasActive) return; // solo se cerró una tarjeta de fondo; nada que navegar
    // Se cerró la ACTIVA: la vecina pasa a activa y navegamos por debajo, pero
    // SIN cerrar el conmutador (te quedas eligiendo; al salir caes en la vecina).
    if (next) activateReadingTab(next, { keepSwitcher: true });
    // Si no queda ninguna, la pestaña activa se recrea sola para el capítulo
    // actual en el próximo efecto de navegación; el lector no se mueve.
    else readingTabs.syncActiveLocation({ version, book, chapter: chapterNum, verse: null });
  }

  // Cerrar varias a la vez (selección del conmutador). Un lote no se deshace.
  function closeReadingTabs(ids: string[]) {
    const { next } = readingTabs.closeTabs(ids);
    toast(ids.length === 1 ? "Pestaña cerrada" : `${ids.length} pestañas cerradas`, {
      icon: toastIcon(ToastCopy),
    });
    if (next) activateReadingTab(next, { keepSwitcher: true });
  }

  // Varias pestañas lado a lado: Lectura paralela con una columna por pestaña
  // (cada una en su versión, libro y capítulo).
  function openTabsInParallel(picked: readingTabs.ReadingTab[]) {
    setSwitcherOpen(false);
    setParallelFrom(null);
    setParallelTabs(
      picked.map((t) => ({
        version: t.version as BibleVersionId,
        book: t.book,
        chapter: t.chapter,
        verse: t.anchorV ?? t.verse ?? null,
      })),
    );
    setParallelOpen(true);
  }

  // Unified prev/next targets that resolve chapter- and book-crossings, each
  // carrying a label so the UI can announce the next/previous book by name.
  const prevTarget = prevCh
    ? { book, chapter: prevCh, crossBook: false, label: null as string | null }
    : prevBook
      ? { book: prevBook.slug, chapter: prevBook.chapters, crossBook: true, label: prevBook.name }
      : null;
  const nextTarget = nextCh
    ? { book, chapter: nextCh, crossBook: false, label: null as string | null }
    : nextBook
      ? { book: nextBook.slug, chapter: 1, crossBook: true, label: nextBook.name }
      : null;

  // "paragraph" = modo Estudio (cada versículo en su renglón);
  // "flowing" = modo Lectura (prosa por párrafos, como un libro).
  const isParagraph = verseLayout === "paragraph";

  // ── Modo Lectura: estructura de párrafos ──────────────────────────────────
  // Fuentes, por prioridad: `paras` del propio capítulo (versiones API.Bible,
  // con párrafos y poesía reales del USFM), composición poética verso-a-línea
  // (libros poéticos en versiones locales), o el mapa canónico estático
  // (resto de versiones locales — ver scripts/build-paragraphs.mjs). Sin
  // ningún dato, el capítulo se compone como un único párrafo corrido.
  const chapterParas = chQ.data?.paras;
  // Notas al pie del capítulo (solo versiones de API.Bible con notas). verso → notas.
  const chapterFootnotes = chQ.data?.footnotes;
  // Estructura interna de cada versículo (solo API.Bible): estilos de
  // carácter, líneas poéticas, rótulos y cambios de estrofa.
  const chapterMarks = chQ.data?.marks;
  const chapterBreaks = chQ.data?.breaks;
  const chapterLabels = chQ.data?.labels;
  const chapterStanzas = chQ.data?.stanzas;
  const isPoeticLocal = !chapterParas && POETIC_BOOKS.has(book);
  // Títulos y mapa de párrafos se piden A LA VEZ que el capítulo (antes, solo
  // al llegar este): así el texto sale ya con su forma final y no crece por
  // arriba un instante después (desplazaba la lectura). Son JSON pequeños, de
  // una vez por sesión, y la query de abajo reutiliza la misma promesa.
  useEffect(() => {
    if (!vMeta?.dataDir || vMeta.apiSource) return;
    if (verseLayout !== "paragraph") loadParagraphMap().catch(() => {});
    if (vMeta.language === "es") loadHeadingsOverlay().catch(() => {});
  }, [vMeta, verseLayout]);
  const paraMapQ = useQuery({
    queryKey: ["paragraph-map"],
    queryFn: loadParagraphMap,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
    // Como el capítulo (ver chapter-query.ts): sin "always", offline React Query
    // PAUSA la query y nunca lee el JSON que el SW tiene en caché.
    networkMode: "always",
    enabled: !isParagraph && !!chQ.data && !chapterParas && !isPoeticLocal,
  });

  // Overlay de títulos de sección: las versiones locales en español que no traen
  // títulos propios (VBL, RVG, RV1909) reciben los de la PDT (CC BY 4.0),
  // anclados por referencia. Solo se pide cuando la versión califica y el
  // capítulo no trae `headings` embebidos.
  const overlayEligible =
    !!chQ.data &&
    !chQ.data.headings &&
    vMeta?.language === "es" &&
    !vMeta?.apiSource &&
    !!vMeta?.dataDir;
  const headingsOverlayQ = useQuery({
    queryKey: ["headings-overlay-es"],
    queryFn: loadHeadingsOverlay,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
    // Offline sin "always" la query se queda en pausa y no salen los títulos,
    // aunque headings-es.json esté descargado o en la caché del SW.
    networkMode: "always",
    enabled: overlayEligible,
  });
  const overlayHeadings = overlayEligible
    ? headingsOverlayQ.data?.[book]?.[String(chapterNum)]
    : undefined;
  const effectiveHeadings = chQ.data?.headings ?? overlayHeadings;

  // Avisar de que este capítulo ya está pintado, colocado y CON su forma final
  // (va después de la restauración): el conmutador de pestañas espera esto
  // para retirarse sobre la pestaña elegida sin que se vea ningún salto. Los
  // títulos de sección y el mapa de párrafos llegan aparte y cambian el alto
  // del texto de arriba: si el conmutador se retiraba antes, se veía cómo el
  // lector recolocaba la lectura. Si el capítulo falla, también se avisa (que
  // se vea el aviso de error, no la miniatura congelada).
  const paraMapPending = paraMapQ.isPending && paraMapQ.fetchStatus !== "idle";
  const headingsPending = headingsOverlayQ.isPending && headingsOverlayQ.fetchStatus !== "idle";
  const readerSettled =
    (!!chQ.data && !chQ.isPlaceholderData && !paraMapPending && !headingsPending) ||
    (chQ.isError && !chQ.isFetching);
  useIsoLayoutEffect(() => {
    if (!readerSettled) return;
    readingTabs.notifyReaderAt({ version, book, chapter: chapterNum });
  }, [chapterKey, readerSettled]);
  const usingOverlayHeadings = !chQ.data?.headings && !!overlayHeadings;

  const readerBlocks = useMemo<ReaderBlock[]>(() => {
    if (isParagraph || verses.length === 0) return [];
    return composeReaderBlocks({
      verses,
      headings: effectiveHeadings,
      chapterParas,
      book,
      chapter: chapterNum,
      paraMap: paraMapQ.data,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isParagraph,
    verses,
    chapterParas,
    isPoeticLocal,
    paraMapQ.data,
    effectiveHeadings,
    book,
    chapterNum,
  ]);

  function goPrev() {
    if (prevTarget) {
      haptic("light");
      goToChapterFade(prevTarget.book, prevTarget.chapter);
    }
  }
  function goNext() {
    if (nextTarget) {
      haptic("light");
      // Pasar de capítulo NO cuenta como terminarlo: solo llegar al final del
      // texto (sentinela) o escucharlo entero lo marca leído y mueve la racha.
      goToChapterFade(nextTarget.book, nextTarget.chapter);
    }
  }

  // Keyboard (desktop ← →) + swipe (touch) chapter navigation. A ref mirrors the
  // latest targets/guards so the window keydown listener can subscribe just once.
  const navGuardRef = useRef<{
    prev: (() => void) | null;
    next: (() => void) | null;
    blocked: boolean;
    rtl: boolean;
  }>({ prev: null, next: null, blocked: false, rtl: false });
  navGuardRef.current = {
    prev: prevTarget ? goPrev : null,
    next: nextTarget ? goNext : null,
    blocked:
      modalSheetOpen ||
      sheetOpen ||
      versionOpen ||
      readerSettingsOpen ||
      chapterPickerOpen ||
      bookPickerOpen,
    rtl: articleDir === "rtl",
  };

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable))
        return;
      const { prev, next, blocked, rtl } = navGuardRef.current;
      if (blocked || readingTabs.isSwitcherOpen()) return;
      const forwardKey = rtl ? "ArrowLeft" : "ArrowRight";
      const backKey = rtl ? "ArrowRight" : "ArrowLeft";
      if (e.key === forwardKey && next) {
        e.preventDefault();
        next();
      } else if (e.key === backKey && prev) {
        e.preventDefault();
        prev();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Swipe (touch) chapter navigation — a simple horizontal fling. Like the arrow
  // and keyboard controls it goes through goPrev/goNext, so the chapter change
  // gets the same soft cross-dissolve.
  const touchStartRef = useRef<{ x: number; y: number; t: number } | null>(null);
  // Pellizco (2 dedos) para abrir el conmutador de pestañas, estilo Safari. El
  // zoom nativo está desactivado (user-scalable=no en __root), así que los dos
  // toques llegan libres. `fired` evita disparar más de una vez por gesto.
  const pinchRef = useRef<{ startDist: number; fired: boolean } | null>(null);
  const dist2 = (e: React.TouchEvent) =>
    Math.hypot(
      e.touches[0].clientX - e.touches[1].clientX,
      e.touches[0].clientY - e.touches[1].clientY,
    );
  function handleArticleTouchStart(e: React.TouchEvent) {
    if (e.touches.length === 2) {
      // Dos dedos: es un pellizco, no un deslizar de capítulo.
      touchStartRef.current = null;
      pinchRef.current = { startDist: dist2(e), fired: false };
      return;
    }
    pinchRef.current = null;
    if (e.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY, t: Date.now() };
  }
  function handleArticleTouchMove(e: React.TouchEvent) {
    const p = pinchRef.current;
    if (!p || p.fired || e.touches.length < 2) return;
    // Pellizco HACIA DENTRO: los dedos se juntan por debajo del 65% de la
    // separación inicial → abre las pestañas (con la pantalla actual ya
    // capturada como miniatura fresca).
    if (p.startDist > 0 && dist2(e) / p.startDist < 0.65) {
      p.fired = true;
      if (!readingTabs.isSwitcherOpen()) {
        haptic("medium");
        capturePreviewRef.current();
        setSwitcherOpen(true);
      }
    }
  }
  function handleArticleTouchEnd(e: React.TouchEvent) {
    if (pinchRef.current) {
      // Terminó (o se soltó un dedo de) un pellizco: nunca cuenta como deslizar.
      pinchRef.current = null;
      touchStartRef.current = null;
      return;
    }
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const { prev, next, blocked, rtl } = navGuardRef.current;
    if (!start || blocked || readingTabs.isSwitcherOpen()) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Date.now() - start.t > 600) return;
    // Require a clearly horizontal fling so it never fights vertical scrolling.
    if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
    const forward = rtl ? dx > 0 : dx < 0; // swiping against reading order = next
    const action = forward ? next : prev;
    action?.();
  }

  // Prefetch the neighbouring chapters so a swipe/arrow lands on ready content.
  useEffect(() => {
    const prefetch = (b: string, ch: number) => {
      qc.prefetchQuery(chapterQueryOptions(version, b, ch));
    };
    // Solo vecinos del MISMO libro: prefetchear a través de la frontera de
    // libro gastaba cuota de API.Bible en capítulos que casi nunca se abren
    // (leer Cantares 1 cargaba Eclesiastés 12). Al cruzar de libro el capítulo
    // se carga al navegar, como cualquier apertura normal.
    if (nextTarget && !nextTarget.crossBook) prefetch(nextTarget.book, nextTarget.chapter);
    if (prevTarget && !prevTarget.crossBook) prefetch(prevTarget.book, prevTarget.chapter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, chapterNum, version]);

  // Continues reading into the next chapter/book when the current one finishes.
  function goToNextForSpeech() {
    // Listening through to the end of the chapter counts as finishing it, the
    // same as scrolling to the sentinel.
    attemptCompleteRef.current({ listened: true });
    if (nextCh) {
      awaitingAutoPlay.current = true;
      navigate({
        to: "/biblia/$book/$chapter",
        params: { book, chapter: String(nextCh) },
        search: { verse: undefined, openNotes: false },
      });
    } else if (nextBook) {
      awaitingAutoPlay.current = true;
      navigate({
        to: "/biblia/$book/$chapter",
        params: { book: nextBook.slug, chapter: "1" },
        search: { verse: undefined, openNotes: false },
      });
    }
  }

  function handleSpeechToggle() {
    if (!speechSupported) return;
    if (speech.state === "playing") {
      speech.pause();
      return;
    }
    if (speech.state === "paused") {
      requestMusicPause();
      speech.resume();
      return;
    }
    // Sin texto no hay nada que leer: antes el botón no hacía nada. La voz del
    // sistema funciona sin internet, pero el TEXTO solo está offline en las
    // versiones descargadas (Perfil → Sin conexión).
    if (verses.length === 0) {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        toast("Sin conexión: esta versión no está descargada", {
          icon: toastIcon(ToastCloudOff),
          description:
            "La lectura en voz alta funciona sin internet con las versiones descargadas (Perfil → Sin conexión).",
        });
      } else {
        toast.info("El capítulo aún se está cargando");
      }
      return;
    }
    const startFrom = selectedVerses.length === 1 ? selectedVerses[0] : undefined;
    requestMusicPause();
    speech.play(verses, startFrom, goToNextForSpeech, speechLayout, speechIntro);
  }

  // Estructura que usa la voz para sus pausas: títulos y versos que abren
  // párrafo (no las líneas poéticas: ahí basta la pausa entre versículos).
  const speechLayout = useMemo(() => {
    let paraStarts: Set<number> | null = null;
    if (readerBlocks.length > 0) {
      paraStarts = new Set(
        readerBlocks.filter((b) => !b.style.startsWith("q")).map((b) => b.verses[0].v),
      );
    } else if (chapterParas) {
      paraStarts = new Set(
        Object.entries(chapterParas)
          .filter(([, st]) => !st.startsWith("q"))
          .map(([v]) => Number(v)),
      );
    }
    return { headings: effectiveHeadings, paraStarts, study: isParagraph };
  }, [readerBlocks, chapterParas, effectiveHeadings, isParagraph]);
  // Si títulos o párrafos llegan después de empezar a escuchar (overlay, mapa).
  useEffect(() => {
    if (speechActive) speech.updateLayout(speechLayout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speechLayout, speechActive]);
  // Hoja de audio: dónde empiezan las secciones (cortes en la barra) y cuánto
  // queda (≈15 caracteres/s a velocidad 1 + las pausas entre versículos).
  const speechMarkers = useMemo(
    () => (effectiveHeadings ? verses.flatMap((v, i) => (effectiveHeadings[v.v] ? [i] : [])) : []),
    [verses, effectiveHeadings],
  );
  const speechRemainingSec = useMemo(() => {
    if (!speechSheetOpen || verses.length === 0) return undefined;
    const from = Math.max(speechCurrentIndexFor(verses, speech.currentVerse), 0);
    let chars = 0;
    for (let i = from; i < verses.length; i++) chars += verses[i].t.length;
    return (chars / 15 + (verses.length - from) * 0.5) / Math.max(speech.rate, 0.5);
  }, [speechSheetOpen, verses, speech.currentVerse, speech.rate]);
  // Anuncio al empezar el capítulo desde el principio, con su pausa.
  const speechIntro =
    language === "es"
      ? book === "salmos"
        ? `Salmo ${chapterNum}`
        : `${meta.name}, capítulo ${chapterNum}`
      : undefined;

  // Frase para probar una voz en el selector: Juan 3:16 en el idioma de la
  // versión; en otros idiomas, el primer versículo del capítulo abierto.
  const speechSample =
    language === "es"
      ? "Porque de tal manera amó Dios al mundo, que ha dado a su Hijo unigénito."
      : language === "en"
        ? "For God so loved the world, that he gave his only begotten Son."
        : (verses[0]?.t ?? "");

  const speechCurrentIndex =
    speech.currentVerse != null ? verses.findIndex((v) => v.v === speech.currentVerse) : -1;

  function speechScrubToIndex(index: number) {
    const target = verses[index];
    if (target) speech.play(verses, target.v, goToNextForSpeech, speechLayout);
  }
  function speechPrevVerse() {
    if (speechCurrentIndex > 0) speechScrubToIndex(speechCurrentIndex - 1);
  }
  function speechNextVerse() {
    if (speechCurrentIndex === -1) return;
    if (speechCurrentIndex + 1 < verses.length) speechScrubToIndex(speechCurrentIndex + 1);
    else goToNextForSpeech();
  }

  // Stops playback on manual navigation (prev/next chapter, version/book change),
  // but not when the chapter changed because speech itself advanced to it.
  useEffect(() => {
    if (awaitingAutoPlay.current) return;
    speech.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, chapterNum, version]);

  // Once the auto-advanced chapter's real data arrives, resume reading from verse 1.
  useEffect(() => {
    if (awaitingAutoPlay.current && chQ.data && !chQ.isPlaceholderData) {
      awaitingAutoPlay.current = false;
      speech.play(chQ.data.verses, undefined, goToNextForSpeech, speechLayout, speechIntro);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chQ.data, chQ.isPlaceholderData]);

  // Keep the verse being read in view — centered on the space actually visible
  // above the player sheet, not the full screen height (which would put it too
  // close to the sheet, since the sheet covers a good chunk of the bottom).
  useEffect(() => {
    if (speech.state === "idle" || speech.currentVerse == null) return;
    const el = document.getElementById(`v-${speech.currentVerse}`);
    if (!el) return;
    // (Antes buscaba `[data-vaul-drawer]`, que dejó de existir al quitar vaul:
    // la altura salía 0 y el versículo quedaba medio tapado por el panel.)
    const playerEl = document.querySelector("[data-speech-player]");
    const playerHeight = playerEl?.getBoundingClientRect().height ?? 0;
    const visibleHeight = window.innerHeight - playerHeight;
    const elRect = el.getBoundingClientRect();
    const delta = elRect.top + elRect.height / 2 - visibleHeight / 2;
    window.scrollBy({ top: delta, behavior: "smooth" });
  }, [speech.currentVerse, speech.state]);

  // Positions the left "now reading" bar as a single continuous overlay spanning
  // the active verse's full rendered height — measured from the DOM instead of a
  // per-line CSS border, so it's one solid bar (not fragmented across wrapped
  // lines) and never affects the text's own layout.
  const [readingBarRect, setReadingBarRect] = useState<{ top: number; height: number } | null>(
    null,
  );
  useEffect(() => {
    if (speech.state === "idle" || speech.currentVerse == null) {
      setReadingBarRect(null);
      return;
    }
    function measure() {
      const articleEl = articleRef.current;
      const verseEl = document.getElementById(`v-${speech.currentVerse}`);
      if (!articleEl || !verseEl) return;
      const articleRect = articleEl.getBoundingClientRect();
      const verseRect = verseEl.getBoundingClientRect();
      setReadingBarRect({ top: verseRect.top - articleRect.top, height: verseRect.height });
    }
    measure();
    const raf = requestAnimationFrame(measure); // fonts/layout can settle a frame late
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", measure);
    };
  }, [speech.currentVerse, speech.state, readerSize, readerFont, chQ.data]);

  // Encabezado de sección (compartido por ambos modos). El key lo pone el caller.
  const renderHeading = (text: string) => {
    // El parser combina un título con su rango de referencia en líneas
    // separadas ("Libro V\nSalmos 107–150"): la 1ª es el título, el resto va
    // más pequeño y tenue como subtítulo.
    const [main, ...rest] = text.split("\n");
    return (
      <h3
        className="block w-full mt-7 mb-1 text-primary/80 font-sans font-semibold tracking-wide"
        style={{
          fontSize: `${Math.max(readerSize - 3, 13)}px`,
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        {main}
        {rest.map((line, i) => (
          <span
            key={i}
            className="mt-0.5 block font-normal text-primary/50"
            style={{ fontSize: `${Math.max(readerSize - 6, 11)}px` }}
          >
            {line}
          </span>
        ))}
      </h3>
    );
  };

  // Número de capítulo grande al abrir (solo en modo Lectura), centrado y con
  // su propia línea para no recortar el primer versículo.
  // aria-hidden: el número ya está en la barra superior.
  // El color HEREDA (currentColor) en vez de usar `text-foreground`: este número
  // queda dentro del HTML capturado para la miniatura de la pestaña, y la
  // miniatura fija `color: preview.fg` (el color CONGELADO del momento de la
  // captura). Con `text-foreground/90` el número se re-resolvía contra el tema
  // VIVO mientras su fondo seguía congelado → en pestañas viejas de otra sesión
  // (otro tema/modo) el número se lavaba y se veía "transparente". La opacidad
  // 0.9 reproduce el mismo tono que daba el `/90`, ahora sobre el color heredado.
  const chapterNumeral = (
    <div
      aria-hidden="true"
      className="select-none text-center font-semibold mt-3 mb-5"
      style={{ fontSize: "2.6em", lineHeight: 1.1, textIndent: 0, color: "inherit", opacity: 0.9 }}
    >
      {chapterNum}
    </div>
  );

  // ── Render de un versículo, compartido por ambos modos ────────────────────
  // "study": modo Estudio, cada versículo en su renglón (envoltorio en bloque).
  // "prose": modo Lectura, el versículo corre inline dentro del bloque
  // (párrafo o línea poética) que arma readerBlocks.
  const renderVerse = (v: Verse, layout: "study" | "prose", blockStyle?: ReaderBlock["style"]) => {
    const stored = hlMap.get(v.v) as string | undefined;
    const { color, style: verseStyle } = stored
      ? parseHL(stored)
      : { color: undefined, style: "brush" as HighlightStyle };
    const hasNote = notesSet.has(v.v);
    const isSel = selectedVerses.includes(v.v);
    const pos = stored ? getGroupPos(v.v, hlMap) : "solo";
    // Legacy highlights stored a preset NAME ("sage") instead of a hex;
    // map them through PRESET_HEX so they render like any custom color.
    const hlStyle = color
      ? customHighlightStyle(
          isPresetColor(color) ? PRESET_HEX[color] : color,
          verseStyle,
          isDark,
          pos,
          pageBg ?? undefined,
          layout === "prose" ? blockIndentEm(blockStyle) : 0,
          true,
          fontMetrics,
        )
      : undefined;

    const isFav = favoritedVerses.has(v.v);
    const verseNum = hasNote ? (
      <button
        onClick={(e) => {
          e.stopPropagation();
          setNotePopupVerse(v.v);
        }}
        className="inline align-super select-none cursor-pointer mr-[3px] active:opacity-60 transition-opacity"
        style={{ background: "none", border: "none", padding: 0, lineHeight: 1 }}
        aria-label={`Ver nota del versículo ${v.v}`}
      >
        <sup
          className="text-caption font-sans font-bold text-primary/70"
          style={{ letterSpacing: "0.01em" }}
        >
          {v.v}
        </sup>
        {/* Cuando el versículo tiene nota Y favorito, el icono de la nota se
            sustituye por un corazón (mismo tamaño), que sigue abriendo la nota
            al tocarlo. Sin favorito, se muestra el lápiz. */}
        {isFav ? (
          <span className="inline-block align-middle ml-[2px]" style={{ lineHeight: 1 }}>
            <Heart
              strokeWidth={1.8}
              style={{ width: 15, height: 15, color: "#e05c6c", fill: "#e05c6c" }}
            />
          </span>
        ) : (
          <span
            className="inline-block align-middle ml-[2px] text-primary opacity-75"
            style={{ lineHeight: 1 }}
          >
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
            </svg>
          </span>
        )}
      </button>
    ) : (
      <sup
        className="text-caption font-sans font-bold mr-[4px] align-super select-none text-primary/70"
        style={{ letterSpacing: "0.01em" }}
      >
        {v.v}
        {isFav && (
          <span
            className="inline-block ml-[2px] text-micro leading-none align-middle"
            style={{ color: "#e05c6c" }}
            aria-label="En favoritos"
          >
            ♥
          </span>
        )}
      </sup>
    );

    // Icono de referencias cruzadas al final del versículo (estilo YouVersion).
    // Solo aparece si el versículo tiene alguna referencia fuerte (ver
    // CROSSREF_ICON_MIN_SCORE). Atrapa su propio toque para no seleccionar el
    // versículo, igual que el lápiz de notas del número.
    const refsIcon = verseHasStrongRefs(chapterXrefs?.[v.v]) ? (
      <button
        onClick={(e) => {
          e.stopPropagation();
          setCompareOpen(false);
          setExploreOpen(false);
          setRefsVerse(v.v);
        }}
        className="inline-flex items-center align-middle select-none cursor-pointer ml-[3px] mr-[1px] text-primary/55 hover:text-primary active:opacity-60 transition-colors"
        style={{ background: "none", border: "none", padding: 0, lineHeight: 1 }}
        aria-label={`Referencias cruzadas de ${refLabel(book, chapterNum, v.v)}`}
      >
        <Link2 style={{ width: 14, height: 14 }} strokeWidth={2.2} />
      </button>
    ) : null;

    const isBgStyle = verseStyle === "bg" && !!color;
    const isSwapping = !!color && swappingVerses.has(v.v);
    const swapTransition: React.CSSProperties = isSwapping
      ? {
          transition: "opacity 80ms ease, transform 80ms ease",
          opacity: 0,
          transform: "translateY(2px)",
        }
      : {};
    // While reading aloud, the active verse stays full-contrast and every
    // other verse dims to gray (YouVersion-style focus). Highlighted verses
    // still dim their text too — only their highlight background/border stays
    // — otherwise a highlighted verse looks just as "active" as the one
    // actually being read.
    const isReading = speech.state !== "idle";
    const isSpeaking = isReading && speech.currentVerse === v.v;
    const isDimmed = isReading && !isSpeaking;
    const speakingStyle: React.CSSProperties = {
      color: isDimmed ? "var(--muted-foreground)" : undefined,
      transition: "color 250ms ease",
    };

    // A trailing "(Selah)" renders as its own set-apart line OUTSIDE the
    // highlight so the verse's underline/background doesn't paint over the
    // empty space of that line.
    const { body, note } = splitTrailingNote(v.t);
    const verseFootnotes = chapterFootnotes?.[v.v];
    // Al leer en voz alta los demás versículos se atenúan: el rojo no debe
    // ganarle a ese gris.
    const verseTextProps = {
      marks: chapterMarks?.[v.v],
      redLetters: redLetters && !isDimmed,
      breaks: chapterBreaks?.[v.v],
      labels: chapterLabels?.[v.v],
      indent: {
        base: layout === "prose" ? blockIndentEm(blockStyle) : 0,
        prose: layout === "prose",
      },
    };
    const onFootnote = (number: number, fnText: string) =>
      setFootnotePopup({ number, text: fnText });

    if (isSel) {
      // Une la barra lateral entre versículos seleccionados contiguos: sin
      // hueco vertical, los bordes izquierdos se tocan y forman un solo tramo.
      const selPrev = selectedVerses.includes(v.v - 1);
      const selNext = selectedVerses.includes(v.v + 1);
      // En modo Lectura las líneas poéticas (q1/q2) viven dentro de un <div> con
      // `paddingInlineStart` (1.1em / 2.2em). Sin compensarlo, la barra lateral
      // de un versículo poético queda sangrada hacia la derecha respecto a los
      // versículos en prosa → la línea lateral se "corta"/escalona entre
      // versículos contiguos (se veía en Romanos NVI). Restamos ese sangrado al
      // margen izquierdo para clavar el borde SIEMPRE en el mismo borde del
      // artículo, y lo devolvemos como padding para que el TEXTO conserve la
      // sangría poética.
      // Con "Fondo" el padding/sangría poéticos ya los trae `hlStyle`; aquí
      // solo se desplaza la caja los 12px de la selección.
      const poetryIndentEm = layout === "prose" ? blockIndentEm(blockStyle) : 0;
      return (
        // <label> del interruptor oculto: en iPhone el TOQUE del usuario lo
        // cambia y el sistema vibra (HapticSwitch; pulsarlo por código ya no
        // vibra en iOS 26). Se comporta como un <span>.
        <label
          htmlFor={HAPTIC_SWITCH_ID}
          id={`v-${v.v}`}
          data-verse={v.v}
          onClick={() => toggleVerseSelection(v.v)}
          className={
            "block cursor-pointer py-[3px] border-l-[3px]" +
            (isBgStyle ? "" : " border-primary" + (poetryIndentEm ? "" : " pl-3"))
          }
          style={{
            ...(isBgStyle ? hlStyle : {}),
            marginLeft: poetryIndentEm ? `calc(-12px - ${poetryIndentEm}em)` : "-12px",
            ...(poetryIndentEm && !isBgStyle
              ? { paddingLeft: `calc(12px + ${poetryIndentEm}em)` }
              : {}),
            marginRight: "-2px",
            marginTop: selPrev ? 0 : 2,
            marginBottom: selNext ? 0 : 2,
            // Misma sangría francesa que el bloque poético: si no, la 1.ª línea
            // quedaba 1.1em más adentro que las líneas internas del versículo.
            ...(isBgStyle ? {} : { textIndent: poetryIndentEm ? "-1.1em" : 0 }),
            ...swapTransition,
          }}
        >
          {verseNum}
          <span style={isBgStyle ? speakingStyle : { ...hlStyle, ...speakingStyle }}>
            <VerseText
              text={body}
              footnotes={verseFootnotes}
              onFootnote={onFootnote}
              {...verseTextProps}
            />
          </span>
          {refsIcon} {/* Note stays inside the selection bracket but outside the highlight span */}
          {note && <MusicalNoteLine text={note} />}
        </label>
      );
    }

    // The highlight (brush/underline) must stay on an INLINE box so it hugs
    // the words across wrapped lines. Study mode drops each verse onto
    // its own line with a block wrapper AROUND that inline span — never by
    // turning the highlighted span itself into a block, which would paint
    // one big rectangle over the whole verse.
    const inner = (
      <label
        htmlFor={HAPTIC_SWITCH_ID}
        id={`v-${v.v}`}
        data-verse={v.v}
        onClick={() => toggleVerseSelection(v.v)}
        className={
          "cursor-pointer " +
          (isBgStyle ? "block" : "rounded-[4px] px-0.5 -mx-0.5") +
          (sharedVerses?.has(v.v) ? " shared-verse" : "")
        }
        style={{ ...hlStyle, ...swapTransition }}
      >
        {verseNum}
        <span style={speakingStyle}>
          <VerseText
            text={body}
            footnotes={verseFootnotes}
            onFootnote={onFootnote}
            {...verseTextProps}
          />
        </span>
        {refsIcon}{" "}
      </label>
    );

    return (
      <>
        {layout === "study" ? <span className="block mt-2">{inner}</span> : inner}
        {/* Sibling of the highlighted verse span, so it isn't highlighted */}
        {note && <MusicalNoteLine text={note} />}
      </>
    );
  };

  // Anterior — se ensancha con el nombre del libro al cruzar libros.
  const prevButton = (
    <button
      onClick={goPrev}
      disabled={!prevTarget}
      title={prevTarget?.crossBook ? (prevTarget.label ?? undefined) : "Capítulo anterior"}
      aria-label={prevTarget?.crossBook ? `Ir a ${prevTarget.label}` : "Capítulo anterior"}
      className={
        "flex items-center justify-center h-9 rounded-full text-foreground/60 transition-all active:scale-95 hover:bg-muted/70 hover:text-foreground disabled:opacity-30 disabled:pointer-events-none " +
        (prevTarget?.crossBook ? "gap-1 pl-2.5 pr-3 max-w-[9rem]" : "w-9")
      }
    >
      <ChevronLeft className="size-4 shrink-0" />
      {prevTarget?.crossBook && (
        <span className="text-label font-medium truncate">{prevTarget.label}</span>
      )}
    </button>
  );
  // Siguiente — teñido de primario: avanzar es la acción acentuada.
  const nextButton = (
    <button
      onClick={goNext}
      disabled={!nextTarget}
      title={nextTarget?.crossBook ? (nextTarget.label ?? undefined) : "Capítulo siguiente"}
      aria-label={nextTarget?.crossBook ? `Ir a ${nextTarget.label}` : "Capítulo siguiente"}
      className={
        "flex items-center justify-center h-9 rounded-full text-primary transition-all active:scale-95 hover:bg-primary/10 disabled:opacity-30 disabled:pointer-events-none " +
        (nextTarget?.crossBook ? "gap-1 pr-2.5 pl-3 max-w-[9rem]" : "w-9")
      }
    >
      {nextTarget?.crossBook && (
        <span className="text-label font-medium truncate">{nextTarget.label}</span>
      )}
      <ChevronRight className="size-4 shrink-0" />
    </button>
  );
  // Capítulo actual del riel — abre el selector rápido de capítulos.
  const chapterButton = (
    <button
      onClick={() => {
        setChapterPickerBook(null);
        setChapterPickerOpen(true);
      }}
      aria-label="Elegir capítulo"
      className="relative flex items-center gap-1 h-9 px-2.5 rounded-full text-footnote font-semibold tabular-nums text-foreground transition-all active:scale-95 hover:bg-muted/70"
    >
      <span>{chapterNum}</span>
      <span className="text-muted-foreground/60 font-normal">/ {meta.chapters}</span>
      {/* Progreso del capítulo: siempre aquí (el riel no se va al leer). */}
      <ChapterProgressBar />
    </button>
  );

  return (
    <AppShell showOfflineIndicator={false}>
      <ReaderHeader
        visible={navVisible}
        streak={currentStreak}
        todayCompleted={todayCompleted}
        bookName={meta.name}
        chapter={chapterNum}
        // Sin el año («RVG 2010» → «RVG»): deja sitio al libro.
        versionShort={getVersion(version)?.short.replace(/\s+\d{4}$/, "") ?? "—"}
        online={online}
        onStreak={() => navigate({ to: "/logros" })}
        onBook={() => setBookPickerOpen(true)}
        onVersion={() => setVersionOpen(true)}
        onMenu={() => setMenuOpen(true)}
      />

      <article
        ref={articleRef}
        dir={articleDir}
        // lang correcto por versión: pronunciación/selección correcta del navegador.
        lang={vMeta?.language ?? "es"}
        onTouchStart={handleArticleTouchStart}
        onTouchMove={handleArticleTouchMove}
        onTouchEnd={handleArticleTouchEnd}
        className={
          "relative px-6 md:px-12 text-foreground " +
          // Estudio conserva el interlineado aireado (mejor para tocar/marcar);
          // Lectura usa uno de página impresa.
          (isParagraph ? "leading-[2.1] " : "leading-[1.8] ") +
          (speechActive && speechSheetOpen ? "pb-[20rem] md:pb-64" : "pb-48 md:pb-16")
        }
        style={{
          fontFamily: fontStack,
          fontSize: `${readerSize}px`,
          // La cabecera es fixed y mide safe-area + ~48 px. Se reserva eso más
          // holgura para que no tape el número grande del capítulo.
          paddingTop: "calc(env(safe-area-inset-top, 0px) + 4.5rem)",
        }}
      >
        {readingBarRect && (
          <div
            aria-hidden="true"
            className="absolute pointer-events-none"
            style={{
              left: articleDir === "rtl" ? undefined : "6px",
              right: articleDir === "rtl" ? "6px" : undefined,
              top: readingBarRect.top,
              height: readingBarRect.height,
              width: "3px",
              borderRadius: "2px",
              background: "var(--primary)",
              transition: "top 220ms ease, height 220ms ease",
            }}
          />
        )}
        <div
          key={`${book}-${chapterNum}`}
          ref={contentRef}
          className={coldOpenFade ? "animate-chapter-in" : undefined}
        >
          {chLoading && <ChapterSkeleton isParagraph={isParagraph} />}
          {chLoading && slowApiHint && (
            <div className="mt-10 flex items-center justify-center gap-2 text-sm text-muted-foreground animate-skeleton-in">
              <span
                aria-hidden="true"
                className="inline-block size-4 shrink-0 rounded-full border-2 border-primary/30 border-t-primary animate-spin"
              />
              Cargando {vMeta?.short ?? "la versión"}…
            </div>
          )}
          {/* Estado vacío: NUNCA pantalla en blanco. Explica por qué el capítulo
              no se ve y qué hacer, según haya o no conexión y si la versión es
              de API (no descargable) o local (descargable). */}
          {!chLoading && verses.length === 0 && (
            <div className="mx-auto mt-12 max-w-xs rounded-2xl border border-border bg-card px-5 py-6 text-center">
              <WifiOff className="mx-auto size-6 text-muted-foreground" />
              {!online ? (
                vMeta?.apiSource ? (
                  <>
                    <p className="mt-3 text-sm font-medium text-foreground">
                      {vMeta.short} necesita conexión
                    </p>
                    <p className="mt-1.5 text-footnote leading-relaxed text-muted-foreground">
                      Sin conexión solo se guardan los últimos capítulos que leíste en esta versión
                      (unos {MAX_VERSES_PER_VERSION} versículos, durante {MAX_AGE_DAYS} días). Para
                      leer la Biblia completa sin conexión, descarga una versión local (VBL, RVG, RV
                      1909) desde Perfil.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-3 text-sm font-medium text-foreground">
                      Capítulo no disponible sin conexión
                    </p>
                    <p className="mt-1.5 text-footnote leading-relaxed text-muted-foreground">
                      Descarga {vMeta?.short ?? "esta versión"} desde Perfil → Versión bíblica para
                      leerla completa sin conexión.
                    </p>
                  </>
                )
              ) : (
                <>
                  <p className="mt-3 text-sm font-medium text-foreground">
                    No se pudo cargar el capítulo
                  </p>
                  <p className="mt-1.5 text-footnote leading-relaxed text-muted-foreground">
                    {rateLimitMessage(chQ.error) ?? "Revisa tu conexión e inténtalo de nuevo."}
                  </p>
                  <button
                    type="button"
                    onClick={() => chQ.refetch()}
                    className="btn-tint mt-4 rounded-full px-4 py-2 text-footnote font-semibold"
                  >
                    Reintentar
                  </button>
                </>
              )}
            </div>
          )}
          {isParagraph
            ? // ── Modo Estudio: cada versículo en su renglón ──────────────
              // Abre con el mismo número grande del capítulo que Lectura.
              [
                verses.length > 0 && (
                  <React.Fragment key="numeral">{chapterNumeral}</React.Fragment>
                ),
                ...verses.map((v) => {
                  const sectionHeading = effectiveHeadings?.[v.v];
                  return (
                    <React.Fragment key={v.v}>
                      {sectionHeading != null && renderHeading(sectionHeading)}
                      {renderVerse(v, "study")}
                    </React.Fragment>
                  );
                }),
              ]
            : // ── Modo Lectura: párrafos y líneas poéticas, como un libro ──
              // Sin justificar ni guionar: bandera derecha natural — el
              // justificado abría huecos entre palabras en pantallas angostas
              // y el guionado partía palabras y rompía la fluidez.
              [
                readerBlocks.length > 0 && (
                  <React.Fragment key="numeral">{chapterNumeral}</React.Fragment>
                ),
                ...readerBlocks.map((b, i) => (
                  <React.Fragment key={b.verses[0].v}>
                    {b.heading != null && renderHeading(b.heading)}
                    <div
                      style={{
                        ...(b.style === "p"
                          ? {
                              // Sangría de primera línea, estilo libro, en todos
                              // los párrafos menos el que abre capítulo o sección.
                              textIndent: i === 0 || b.heading != null ? undefined : "1.4em",
                            }
                          : {
                              // Línea poética con sangría francesa; q2 más adentro.
                              paddingInlineStart: `${blockIndentEm(b.style)}em`,
                              textIndent: "-1.1em",
                            }),
                        // Cambio de estrofa (API.Bible "b"): línea en blanco antes.
                        ...(b.heading == null && i > 0 && chapterStanzas?.includes(b.verses[0].v)
                          ? { marginTop: "0.9em" }
                          : {}),
                      }}
                    >
                      {b.verses.map((v) => (
                        <React.Fragment key={v.v}>
                          {renderVerse(v, "prose", b.style)}
                        </React.Fragment>
                      ))}
                    </div>
                  </React.Fragment>
                )),
              ]}
        </div>
        {/* Aviso de copyright: los términos de API.Bible lo exigen junto al texto */}
        {vMeta?.copyright && (
          <VersionCredit short={vMeta.copyright} full={chQ.data?.copyrightFull} />
        )}
        {/* Crédito CC BY de los títulos superpuestos (PDT) cuando se usan */}
        {usingOverlayHeadings && (
          <p className="mt-2 text-caption leading-relaxed text-muted-foreground/60">
            {HEADINGS_OVERLAY_CREDIT}
          </p>
        )}
        {/* End-of-chapter sentinel: reaching it (dwell-gated) marks the chapter read */}
        <div ref={endSentinelRef} aria-hidden="true" className="h-px" />
      </article>

      {celebrations.current?.kind === "streak" && (
        <StreakCelebration info={celebrations.current} onDone={celebrations.advance} />
      )}
      {celebrations.current?.kind === "achievement" && (
        <AchievementCelebration
          achievement={celebrations.current.achievement}
          onDone={celebrations.advance}
        />
      )}

      {/* Prev/Next — synced with bottom nav bar.
          STICKY (no fixed) por el mismo bug de WebKit que la barra de tabs:
          los elementos fixed a veces quedan "volando" a media pantalla en la
          PWA. La caja sticky mide 0 de alto y marca la línea a 7rem del borde
          inferior; la píldora se dibuja por encima con translateY(-100%). */}
      {/* --music-mini-h: alto de la barra mini de música cuando está visible
          (la pone GlobalMusicPlayer); así la píldora sube y no queda tapada. */}
      {/* SIN transición en `bottom`: en Safari con barra de direcciones,
          env(safe-area-inset-bottom) cambia al encogerse/crecer esa barra; la
          barra inferior se recoloca al instante y la pastilla, con 300 ms de
          transición, iba detrás (se separaban; en la PWA el valor no cambia).
          El alto de la mini de música va en el transform de abajo. */}
      <div
        data-reader-chrome
        className="sticky bottom-[calc(max(env(safe-area-inset-bottom)_-_6px,0.6rem)_+_4.75rem)] md:bottom-8 z-30 h-0 pointer-events-none"
      >
        <div
          className={
            "mx-auto max-w-[430px] md:max-w-[680px] px-6 flex justify-center md:[--rail-drop:0px] " +
            (navVisible ? "[--rail-drop:0px]" : "[--rail-drop:4.75rem]")
          }
          style={{
            // El -100% la coloca sobre la línea sticky de alto 0. Cuando la
            // barra de pestañas se oculta al leer, la pastilla BAJA a su sitio
            // (como la barra mini de música) en vez de quedarse flotando a
            // media altura: solo transform, con la misma curva y los mismos
            // 600 ms que la barra (compositor, sin repintar el vidrio). En
            // escritorio no hay barra inferior: no se mueve.
            transform: "translateY(calc(-100% + var(--rail-drop) - var(--music-mini-h, 0px)))",
            transition: "transform 600ms cubic-bezier(0.4,0,0.2,1)",
          }}
        >
          {/* RIEL ÚNICO — audio · ‹ · capítulo · › · pestañas, en un solo objeto
              de vidrio (mismo material que la barra inferior). Simétrico (audio
              izq / pestañas der flanquean la navegación central) y compacto. La
              opacidad se anima en el PROPIO riel (no en un ancestro), para que el
              backdrop-filter tome el fondo real y no parpadee al reaparecer. */}
          <div
            className={
              "reader-glass relative pointer-events-auto inline-flex items-center gap-0.5 rounded-full p-1 shadow-lg shadow-black/5" +
              (speechActive ? " ring-1 ring-primary/35" : "")
            }
          >
            {speechActive && speech.state !== "idle" ? (
              <SpeechRail
                state={speech.state}
                currentVerse={speech.currentVerse}
                currentIndex={Math.max(speechCurrentIndex, 0)}
                verseCount={verses.length}
                onPlayPause={handleSpeechToggle}
                onPrev={speechPrevVerse}
                onNext={speechNextVerse}
                onOpen={() => setSpeechSheetOpen(true)}
                onStop={() => speech.stop()}
                minimizeTick={speechMinimizeTick}
              />
            ) : (
              <>
                {/* Con música: su portada (aro de progreso) ocupa este hueco y
                    «Escuchar capítulo» pasa al menú del capítulo. */}
                {musicNow ? (
                  <>
                    <RailMusicCover np={musicNow} />
                    <span className="w-px h-5 bg-border/50 mx-0.5 shrink-0" aria-hidden="true" />
                  </>
                ) : (
                  /* Escuchar capítulo — se tiñe de primario mientras suena */
                  speech.supported && (
                    <>
                      <button
                        onClick={handleSpeechToggle}
                        aria-label={
                          speech.state === "playing" ? "Pausar lectura" : "Escuchar capítulo"
                        }
                        className={
                          "inline-flex items-center justify-center size-9 rounded-full transition-all active:scale-95 " +
                          (speech.state === "playing"
                            ? "bg-primary/15 text-primary"
                            : "text-foreground/60 hover:bg-muted/70 hover:text-foreground")
                        }
                      >
                        {speech.state === "playing" ? (
                          <Pause className="size-4" />
                        ) : (
                          <Play className="size-4" />
                        )}
                      </button>
                      <span className="w-px h-5 bg-border/50 mx-0.5 shrink-0" aria-hidden="true" />
                    </>
                  )
                )}

                {/* ‹ capítulo › — con música, el título de la canción ocupa
                    este MISMO hueco unos segundos (encima de las flechas): el
                    riel no cambia de ancho al aparecer ni al irse. */}
                {musicNow ? (
                  <RailCenter np={musicNow} shown={musicNow.playing}>
                    {prevButton}
                    {chapterButton}
                    {nextButton}
                  </RailCenter>
                ) : (
                  <>
                    {prevButton}
                    {chapterButton}
                    {nextButton}
                  </>
                )}

                <span className="w-px h-5 bg-border/50 mx-0.5 shrink-0" aria-hidden="true" />

                {/* Pestañas de lectura */}
                <button
                  onClick={() => {
                    haptic("light");
                    capturePreviewRef.current();
                    setSwitcherOpen(true);
                  }}
                  aria-label={`Pestañas de lectura (${readingTabCount})`}
                  className="relative inline-flex items-center justify-center size-9 rounded-full text-foreground/60 hover:bg-muted/70 hover:text-foreground transition-all active:scale-95"
                >
                  <Copy className="size-4" />
                  {readingTabCount > 1 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 grid place-items-center rounded-full bg-primary text-primary-foreground text-micro font-bold tabular-nums ring-2 ring-background">
                      {readingTabCount}
                    </span>
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Menú del capítulo — bottom sheet PREMIUM (antes un dropdown diminuto
          en la esquina). Fondo esmerilado como el panel de versículo; lista
          agrupada estilo iOS y "Ajustes de texto" destacado arriba (prioridad). */}
      {menuOpen && (
        <Sheet
          onClose={() => setMenuOpen(false)}
          label="Opciones del capítulo"
          className="rounded-t-[28px]"
          style={{
            // Opaco y SIN blur: al 94 % el desenfoque no se veía y se recalculaba
            // en cada cuadro del deslizamiento de la hoja (ver .sheet-solid).
            background: isDark ? "rgb(22,22,24)" : "rgb(255,255,255)",
            boxShadow: isDark ? "0 -8px 44px rgba(0,0,0,0.5)" : "0 -8px 44px rgba(0,0,0,0.12)",
          }}
        >
          {(dismiss) => (
            <>
              <SheetGrabber />
              <div
                className="mx-auto w-full max-w-[430px] px-4 pt-1"
                style={{ paddingBottom: "max(env(safe-area-inset-bottom), 1.1rem)" }}
              >
                <h2 className="pt-0.5 pb-3.5 text-center text-footnote font-semibold tracking-tight text-foreground/55">
                  Opciones del capítulo
                </h2>

                {/* Prioridad: Ajustes de texto, destacado y arriba del todo. */}
                <MenuRow
                  priority
                  icon={<span className="text-callout font-bold leading-none">Aa</span>}
                  title="Ajustes de texto"
                  desc="Tamaño, fuente e interlineado"
                  onClick={() =>
                    dismiss(() => {
                      setMenuOpen(false);
                      setReaderSettingsOpen(true);
                    })
                  }
                />

                {/* Resto de acciones — lista agrupada estilo iOS, con separadores
                finos e insertados (empiezan a la altura del texto). "Escuchar"
                es el botón de audio del riel; SOLO mientras suena música (su
                portada ocupa ese hueco) vive aquí. Al empezar pausa la música. */}
                <div className="mt-3 overflow-hidden rounded-2xl bg-foreground/[0.03] ring-1 ring-border/50">
                  {musicNow && speech.supported && (
                    <MenuRow
                      icon={<Headphones className="size-5" />}
                      title="Escuchar capítulo"
                      desc="Pausa la música y lee el capítulo en voz alta"
                      onClick={() => {
                        // La voz arranca EN el toque (iOS solo deja hablar
                        // con el gesto del usuario); el menú se cierra luego.
                        handleSpeechToggle();
                        dismiss(() => setMenuOpen(false));
                      }}
                    />
                  )}
                  <MenuRow
                    icon={<Search className="size-5" />}
                    title="Buscar versículos"
                    desc="Busca por palabra, frase o referencia"
                    onClick={() =>
                      dismiss(() => {
                        setMenuOpen(false);
                        navigate({ to: "/biblia/buscar" });
                      })
                    }
                  />
                  <MenuRow
                    icon={<Columns2 className="size-5" />}
                    title="Lectura paralela"
                    desc="Compara dos versiones lado a lado"
                    onClick={() =>
                      dismiss(() => {
                        setMenuOpen(false);
                        setParallelOpen(true);
                      })
                    }
                  />
                </div>
                <KeepAwakeRow />
              </div>
            </>
          )}
        </Sheet>
      )}

      {/* Bottom sheet — verse action panel */}
      {selectedVerses.length > 0 && !compareOpen && !notesOpen && (
        <>
          <div
            ref={sheetRefCallback}
            className="verse-sheet verse-float dock-shift fixed bottom-0 left-0 right-0 md:left-16 lg:left-60 md:mx-auto md:max-w-[560px] z-[90]"
            style={{ touchAction: "none" }}
            onTouchStart={(e) => {
              const el = sheetRef.current;
              if (el) {
                // Detener animación CSS antes de manipular transform manualmente
                el.style.animation = "none";
                el.style.transition = "none";
              }
              sheetDragY.current = e.touches[0].clientY;
              sheetDragT.current = performance.now();
            }}
            onTouchMove={(e) => {
              if (sheetDragY.current === null) return;
              e.stopPropagation();
              const delta = Math.max(0, e.touches[0].clientY - sheetDragY.current);
              const el = sheetRef.current;
              if (el) el.style.transform = `translateY(${delta}px)`;
            }}
            onTouchEnd={(e) => {
              if (sheetDragY.current === null) return;
              const delta = e.changedTouches[0].clientY - sheetDragY.current;
              sheetDragY.current = null;
              const el = sheetRef.current;
              // Cierra con 80 px o con un tirón rápido (como las hojas comunes).
              const speed = delta / Math.max(performance.now() - sheetDragT.current, 16);
              if (shouldClose(delta, speed)) {
                dismissSheet();
              } else {
                if (el) {
                  el.style.transition = "transform 0.3s cubic-bezier(0.34,1.56,0.64,1)";
                  el.style.transform = "translateY(0)";
                }
              }
            }}
          >
            {/* Drag handle */}
            <div className="flex justify-center pt-3 pb-1">
              <div
                className={`w-9 h-[3px] rounded-full ${isDark ? "bg-white/20" : "bg-black/10"}`}
              />
            </div>

            {/* Reference label */}
            <div className="flex items-center justify-center gap-1.5 pb-4 pt-1">
              <span
                className="text-caption font-semibold tracking-label uppercase"
                style={{
                  color: isDark ? "#f2f2f7" : "#1a1a1a",
                  fontFamily: "system-ui, -apple-system, sans-serif",
                }}
              >
                {refLabelMulti([...selectedVerses].sort((a, b) => a - b))}
              </span>
              {selectedVerses.length > 1 && (
                <span
                  className="text-caption"
                  style={{
                    color: isDark ? "rgba(255,255,255,0.3)" : "rgba(0,0,0,0.3)",
                    fontFamily: "system-ui, -apple-system, sans-serif",
                  }}
                >
                  · {selectedVerses.length} vers.
                </span>
              )}
            </div>

            {(() => {
              const subCol = isDark ? "#8e8e93" : "#999";
              const iconCol = isDark ? "#ababab" : "#555";
              const explorarDisabled = selectedVerses.length > 1;

              return (
                <>
                  <HighlightPicker
                    actions={hl}
                    selected={selectedVerses}
                    isDark={isDark}
                    onDone={dismissSheet}
                  />

                  {/* Separator */}
                  <div
                    style={{
                      height: 1,
                      background: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)",
                      margin: "0 20px 0",
                    }}
                  />

                  {/* Actions */}
                  <div
                    className="grid grid-cols-6"
                    style={{
                      padding: "4px 8px",
                      paddingBottom: `calc(8px + env(safe-area-inset-bottom, 0px))`,
                    }}
                  >
                    {[
                      {
                        icon: copyFeedback ? (
                          <Check
                            strokeWidth={1.8}
                            style={{ width: 18, height: 18, color: "#34c759" }}
                          />
                        ) : (
                          <Copy
                            strokeWidth={1.8}
                            style={{ width: 18, height: 18, color: iconCol }}
                          />
                        ),
                        label: copyFeedback ? "Copiado" : "Copiar",
                        onClick: copySelectedVerses,
                      },
                      {
                        icon: (
                          <Share2
                            strokeWidth={1.8}
                            style={{ width: 18, height: 18, color: iconCol }}
                          />
                        ),
                        label: "Compartir",
                        onClick: () => {
                          const sorted = [...selectedVerses].sort((a, b) => a - b);
                          setShare({
                            verses: selectedSharedVerses(sorted),
                            ref: refLabelMulti(sorted),
                          });
                          setSelectedVerses([]);
                        },
                      },
                      {
                        icon:
                          selectedVerses.length === 1 && favoritedVerses.has(selectedVerses[0]) ? (
                            <Heart
                              strokeWidth={1.8}
                              style={{ width: 18, height: 18, color: "#e05c6c", fill: "#e05c6c" }}
                            />
                          ) : (
                            <Heart
                              strokeWidth={1.8}
                              style={{ width: 18, height: 18, color: iconCol }}
                            />
                          ),
                        label: "Favorito",
                        onClick: favoriteSelected,
                      },
                      {
                        icon: (
                          <StickyNote
                            strokeWidth={1.8}
                            style={{ width: 18, height: 18, color: iconCol }}
                          />
                        ),
                        label: "Nota",
                        onClick: () => setNotesOpen(true),
                      },
                      {
                        icon: (
                          <GitCompare
                            strokeWidth={1.8}
                            style={{ width: 18, height: 18, color: iconCol }}
                          />
                        ),
                        label: "Comparar",
                        onClick: () => {
                          // Un panel de estudio a la vez (acoplados en PC no
                          // se apilan; en el teléfono ya se tapaban).
                          setExploreOpen(false);
                          setRefsVerse(null);
                          setCompareSel(selectedVerses);
                          setCompareOpen(true);
                        },
                      },
                      {
                        icon: (
                          <Star
                            strokeWidth={1.8}
                            style={{
                              width: 18,
                              height: 18,
                              color: iconCol,
                              opacity: explorarDisabled ? 0.4 : 1,
                            }}
                          />
                        ),
                        label: "Explorar",
                        dimmed: explorarDisabled,
                        onClick: () => {
                          if (explorarDisabled) {
                            toast.info("Explorar funciona con un versículo a la vez", {
                              description: "Selecciona solo uno para ver el análisis con IA.",
                            });
                            return;
                          }
                          const v = verses.find((vv) => vv.v === selectedVerses[0]);
                          if (v) {
                            setCompareOpen(false);
                            setRefsVerse(null);
                            setExploreVerse({ v: v.v, t: v.t });
                            setExploreOpen(true);
                            setSelectedVerses([]);
                          }
                        },
                      },
                    ].map(({ icon, label, onClick, dimmed }) => (
                      <button
                        key={label}
                        onClick={() => {
                          haptic("light");
                          onClick();
                        }}
                        className="press flex flex-col items-center gap-[6px] py-2.5"
                      >
                        <span
                          className="sheet-chip flex items-center justify-center size-11 rounded-full"
                          style={{ opacity: dimmed ? 0.6 : 1 }}
                        >
                          {icon}
                        </span>
                        <span
                          className="text-2xs font-medium"
                          style={{
                            color: subCol,
                            opacity: dimmed ? 0.6 : 1,
                            fontFamily: "system-ui, -apple-system, sans-serif",
                          }}
                        >
                          {label}
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              );
            })()}
          </div>
        </>
      )}

      {share && (
        <Suspense fallback={null}>
          <ShareVerseSheet
            open={!!share}
            onClose={() => setShare(null)}
            verses={share.verses}
            reference={share.ref}
            version={version}
            book={book}
            chapter={chapterNum}
          />
        </Suspense>
      )}

      {primaryVerse && compareOpen && (
        <Suspense fallback={null}>
          <VerseCompareSheet
            open={compareOpen}
            onClose={() => setCompareOpen(false)}
            book={book}
            chapter={chapterNum}
            verses={compareVerses}
            reference={refLabelMulti(compareVerses)}
            currentVersion={version}
            language={language}
            onSelectVersion={(id) => {
              setVersion(id);
              setCompareOpen(false);
            }}
            onOpenParallel={(versions) => {
              setCompareOpen(false);
              // Desde Comparar: Intercalado (versículo por versículo) con esas
              // mismas versiones y directo al versículo que se comparaba.
              setParallelFrom({ versions, verse: primaryVerse.v });
              setParallelOpen(true);
            }}
          />
        </Suspense>
      )}

      {/* Note popup — read mode when tapping verse circle */}
      {notePopupVerse !== null &&
        (() => {
          const popupV = verses.find((vv) => vv.v === notePopupVerse);
          if (!popupV) return null;
          return (
            <VerseNotePopup
              book={book}
              chapter={chapterNum}
              verse={notePopupVerse}
              reference={refLabel(book, chapterNum, notePopupVerse)}
              verseText={popupV.t}
              onClose={() => setNotePopupVerse(null)}
              onEdit={() => {
                setNotePopupVerse(null);
                setSelectedVerses([notePopupVerse]);
                setNotesOpen(true);
              }}
            />
          );
        })()}

      {primaryVerse && notesOpen && (
        <Suspense fallback={null}>
          <VerseNotesSheet
            open={notesOpen}
            onClose={() => {
              setNotesOpen(false);
              setSelectedVerses([]);
            }}
            book={book}
            chapter={chapterNum}
            verse={primaryVerse.v}
            reference={refLabel(book, chapterNum, primaryVerse.v)}
            excerpt={primaryVerse.t}
            isLoggedIn={!!user}
            version={version}
          />
        </Suspense>
      )}

      {exploreVerse && exploreOpen && (
        <Suspense fallback={null}>
          <VerseExploreSheet
            open={exploreOpen}
            onClose={() => {
              setExploreOpen(false);
              setExploreVerse(null);
            }}
            book={book}
            chapter={chapterNum}
            verse={exploreVerse.v}
            version={version}
            reference={refLabel(book, chapterNum, exploreVerse.v)}
            verseText={exploreVerse.t}
          />
        </Suspense>
      )}

      {refsVerse !== null && (
        <Suspense fallback={null}>
          <VerseRefsSheet
            open={refsVerse !== null}
            onClose={() => setRefsVerse(null)}
            reference={refLabel(book, chapterNum, refsVerse)}
            version={version}
            refs={(chapterXrefs?.[refsVerse] ?? []) as CrossRef[]}
            onOpenPassage={(slug, ch, vn) => {
              setRefsVerse(null);
              setSelectedVerses([]);
              // Referencia cruzada = salto: la lectura queda en su pestaña.
              capturePreviewRef.current();
              openPassage({ book: slug, chapter: ch, verse: vn });
            }}
          />
        </Suspense>
      )}

      {footnotePopup && (
        <FootnotePopup
          number={footnotePopup.number}
          text={footnotePopup.text}
          onClose={() => setFootnotePopup(null)}
        />
      )}

      {bookPickerOpen && (
        <BookPickerSheet
          currentBook={book}
          version={version}
          chaptersReadBySlug={chaptersReadBySlug}
          onClose={() => setBookPickerOpen(false)}
          onPick={(b) => {
            setBookPickerOpen(false);
            // Mismo libro: su parrilla de capítulos (p. ej. tras "volver a los
            // libros" desde ella), no cerrar sin más.
            if (b.slug === book) {
              setChapterPickerBook(null);
              setChapterPickerOpen(true);
              return;
            }
            // Libro de un solo capítulo: entra directo, sin paso extra.
            if (b.chapters === 1) {
              goToChapterFade(b.slug, 1);
              return;
            }
            // Multi-capítulo: reutiliza EL MISMO selector de capítulos de la
            // pastilla inferior, apuntándolo a este libro.
            setChapterPickerBook(b.slug);
            setChapterPickerOpen(true);
          }}
        />
      )}

      {chapterPickerOpen && (
        // Selector de capítulos REUTILIZADO: apunta al libro que se lee ahora
        // (pastilla inferior, chapterPickerBook === null) o al elegido en el
        // selector de libros. Solo hay capítulo "activo" en el libro que se lee.
        <ChapterPickerSheet
          book={chapterPickerBook ?? book}
          activeChapter={(chapterPickerBook ?? book) === book ? chapterNum : null}
          progress={readingStatsQ.data?.booksProgress?.find(
            (b) => b.book === (chapterPickerBook ?? book),
          )}
          books={sortedBooks}
          onPick={(slug, ch) => goToChapterFade(slug, ch)}
          onBack={() => {
            setChapterPickerOpen(false);
            setChapterPickerBook(null);
            setBookPickerOpen(true);
          }}
          onClose={() => {
            setChapterPickerOpen(false);
            setChapterPickerBook(null);
          }}
        />
      )}

      {versionOpen && (
        <Sheet
          onClose={() => setVersionOpen(false)}
          label="Idioma y versión"
          className="glass-surface verse-sheet sheet-solid px-5"
          style={{ paddingBottom: "max(env(safe-area-inset-bottom), 1.25rem)" }}
        >
          {(dismiss) => (
            <>
              <SheetGrabber className="-mx-5" />
              <div className="flex items-center justify-between mb-4">
                <span className="text-caption uppercase tracking-eyebrow text-primary">
                  {versionManage ? "Gestionar versiones" : "Idioma y versión"}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setVersionManage((m) => !m)}
                    aria-label="Gestionar versiones"
                    aria-pressed={versionManage}
                    className={
                      "chip size-8 grid place-items-center rounded-full " +
                      (versionManage ? "is-on" : "")
                    }
                  >
                    <SlidersHorizontal className="size-4" />
                  </button>
                  <SheetClose />
                </div>
              </div>
              {/* Language tabs */}
              <div className="flex gap-1.5 mb-3 overflow-x-auto -mx-1 px-1 py-1 no-scrollbar">
                {LANGUAGES.map((l) => {
                  const active = l.id === language;
                  const count = allAvailableVersions.filter((v) => v.language === l.id).length;
                  return (
                    <button
                      key={l.id}
                      onClick={() => setLanguage(l.id)}
                      aria-pressed={active}
                      className="chip shrink-0 inline-flex items-center gap-1.5 px-3 h-8 rounded-full text-caption font-semibold"
                    >
                      <span aria-hidden>{l.flag}</span>
                      <span>{l.label}</span>
                      {count === 0 && (
                        <span className="text-micro uppercase tracking-wider opacity-70">
                          próx.
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="space-y-2 max-h-[60dvh] overflow-y-auto overscroll-contain -mx-1 px-1 py-1">
                {versionManage ? (
                  <>
                    <p className="text-caption text-muted-foreground/70 px-1 mb-2 leading-snug">
                      Desactiva las versiones que no uses y arrastra para ordenarlas. También aplica
                      en lectura paralela y comparar.
                    </p>
                    <VersionManageList
                      versions={applyVersionPrefs(visibleVersions, versionPrefs, {
                        includeHidden: true,
                      })}
                      hiddenIds={versionPrefs.hidden}
                      userColors={versionColors}
                      onReorder={(orderedIds) => {
                        const langSet = new Set(visibleVersions.map((v) => v.id));
                        const merged = [
                          ...orderedIds,
                          ...versionPrefs.order.filter((id) => !langSet.has(id)),
                        ];
                        updateVersionPrefs({ ...versionPrefs, order: merged });
                      }}
                      onToggleHidden={(id) => updateVersionPrefs(toggleHidden(versionPrefs, id))}
                      onSetColor={setVersionColorPref}
                    />
                  </>
                ) : (
                  <>
                    {visibleVersions.length === 0 && (
                      <div className="p-4 text-center text-xs text-muted-foreground rounded-2xl bg-card glass-flat">
                        Aún no hay versiones disponibles para este idioma. Estamos preparando
                        contenido.
                      </div>
                    )}
                    {applyVersionPrefs(visibleVersions, versionPrefs).length === 0 &&
                      visibleVersions.length > 0 && (
                        <div className="p-4 text-center text-xs text-muted-foreground rounded-2xl bg-card glass-flat">
                          Ocultaste todas las versiones de este idioma. Actívalas en “Gestionar
                          versiones”.
                        </div>
                      )}
                    {/* Versions: favorites first, then rest */}
                    {(() => {
                      const available = applyVersionPrefs(visibleVersions, versionPrefs);
                      const favIds = versionFavorites;
                      const sorted = [
                        ...favIds
                          .filter((id) => available.some((v) => v.id === id))
                          .map((id) => available.find((v) => v.id === id)!),
                        ...available.filter((v) => !favIds.includes(v.id)),
                      ];
                      const firstNonFav = sorted.find((v) => !favIds.includes(v.id));
                      return sorted.map((v) => {
                        const active = v.id === version;
                        const isFav = favIds.includes(v.id);
                        const hex = versionColor(v.id, versionColors);
                        const showDivider =
                          !isFav &&
                          v.id === firstNonFav?.id &&
                          favIds.some((id) => available.find((av) => av.id === id));
                        return (
                          <div key={v.id}>
                            {showDivider && (
                              <div className="text-2xs uppercase tracking-label text-muted-foreground/70 px-1 pt-2 pb-1">
                                Todas
                              </div>
                            )}
                            <div
                              data-state={active ? "current" : undefined}
                              className="raised w-full py-2.5 px-3 rounded-2xl flex items-center gap-2.5"
                            >
                              {/* Punto de color EDITABLE (clave compartida con Lectura
                            paralela y Comparar → el color se conserva en todas). */}
                              <label
                                aria-label={`Color de ${v.short}`}
                                className="relative shrink-0 cursor-pointer active:scale-90 transition-transform"
                                style={{
                                  width: 16,
                                  height: 16,
                                  borderRadius: 9999,
                                  backgroundColor: hex,
                                  boxShadow: `0 0 0 2px ${hexToRgba(hex, 0.35)}`,
                                }}
                              >
                                <input
                                  type="color"
                                  value={hex}
                                  onChange={(e) => setVersionColorPref(v.id, e.target.value)}
                                  className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
                                />
                              </label>

                              <button
                                onClick={() => {
                                  setVersion(v.id);
                                  dismiss();
                                }}
                                className="flex-1 min-w-0 flex items-center gap-2.5 text-left"
                              >
                                <span
                                  className="text-micro uppercase tracking-label px-2 py-0.5 rounded-full font-bold shrink-0"
                                  style={badgeStyle(hex)}
                                >
                                  {v.short}
                                </span>
                                <span className="flex-1 min-w-0">
                                  <span className="block text-footnote font-medium text-foreground truncate">
                                    {v.label}
                                  </span>
                                  {v.sub && (
                                    <span className="block text-caption text-muted-foreground/60 truncate">
                                      {v.sub}
                                    </span>
                                  )}
                                </span>
                              </button>

                              <button
                                onClick={() => toggleVersionFav(v.id)}
                                className="p-1.5 rounded-full hover:bg-muted shrink-0"
                                aria-label="Versión favorita"
                              >
                                <Star
                                  className={
                                    "size-3.5 " +
                                    (isFav
                                      ? "fill-primary text-primary"
                                      : "text-muted-foreground/40")
                                  }
                                />
                              </button>
                              {active && <Check className="size-4 text-primary shrink-0" />}
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </>
                )}
              </div>
            </>
          )}
        </Sheet>
      )}

      {readerSettingsOpen && <ReaderSettingsSheet onClose={() => setReaderSettingsOpen(false)} />}

      {speechActive && speechSheetOpen && (
        <Suspense fallback={null}>
          <SpeechPlayerSheet
            state={speech.state}
            title={`${meta.name} ${chapterNum}`}
            currentVerse={speech.currentVerse}
            currentIndex={Math.max(speechCurrentIndex, 0)}
            verseCount={verses.length}
            markers={speechMarkers}
            remainingSec={speechRemainingSec}
            onPlayPause={handleSpeechToggle}
            onPrev={speechPrevVerse}
            onNext={speechNextVerse}
            onScrubToIndex={speechScrubToIndex}
            onStop={() => speech.stop()}
            onMinimize={() => {
              setSpeechSheetOpen(false);
              setSpeechMinimizeTick((t) => t + 1);
            }}
            rate={speech.rate}
            onRateChange={speech.setRate}
            voices={speech.voices}
            voiceURI={speech.voiceURI}
            onVoiceChange={speech.setVoiceURI}
            activeVoice={speech.effectiveVoice}
            hiddenVoiceURIs={speech.hiddenVoiceURIs}
            onVoiceHiddenChange={speech.setVoiceHidden}
            previewURI={speech.previewURI}
            onPreviewVoice={(v) => speech.previewVoice(v, speechSample)}
            onStopPreview={speech.stopPreview}
            autoNext={speech.autoNext}
            onAutoNextChange={speech.setAutoNext}
            sleepUntil={speech.sleepUntil}
            onSleepChange={speech.setSleepMinutes}
            isDark={isDark}
          />
        </Suspense>
      )}

      <ReadingTabsSwitcher
        fontStack={fontStack}
        onClose={() => setSwitcherOpen(false)}
        onActivate={activateReadingTab}
        onCloseTab={closeReadingTab}
        onCloseTabs={closeReadingTabs}
        onCloseOthers={readingTabs.closeOthers}
        onNewTab={newReadingTab}
        onParallel={openTabsInParallel}
      />

      {parallelOpen && (
        <Suspense fallback={null}>
          <ParallelReader
            book={book}
            chapter={chapterNum}
            language={language}
            primaryVersion={version}
            fontStack={fontStack}
            onClose={() => {
              setParallelOpen(false);
              setParallelFrom(null);
              setParallelTabs(null);
            }}
            onOpenInReader={openFromParallel}
            fromCompare={parallelFrom ?? undefined}
            fromTabs={parallelTabs ?? undefined}
          />
        </Suspense>
      )}
    </AppShell>
  );
}

// Fila del bottom sheet de opciones del capítulo: sello de icono + título +
// descripción + chevron, estilo lista iOS. `priority` la destaca (tarjeta
// propia con tinte primario) para dar prioridad a Ajustes de texto.
function MenuRow({
  icon,
  title,
  desc,
  onClick,
  priority = false,
}: {
  icon: React.ReactNode;
  title: string;
  desc: string;
  onClick: () => void;
  priority?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={
        "flex items-center gap-3.5 w-full text-left px-3.5 py-3 transition-colors " +
        (priority
          ? "rounded-2xl bg-primary/[0.07] ring-1 ring-primary/15 active:bg-primary/10"
          : // Separador fino INSERTADO (empieza a la altura del texto, no bajo el
            // icono) entre filas de la lista agrupada — el detalle iOS.
            "relative active:bg-foreground/[0.04] [&:not(:last-child)]:after:pointer-events-none [&:not(:last-child)]:after:absolute [&:not(:last-child)]:after:bottom-0 [&:not(:last-child)]:after:left-16 [&:not(:last-child)]:after:right-0 [&:not(:last-child)]:after:h-px [&:not(:last-child)]:after:bg-border/50")
      }
    >
      <span
        className={
          "grid place-items-center size-9 rounded-lg shrink-0 " +
          (priority ? "bg-primary/15 text-primary" : "bg-foreground/[0.06] text-foreground/70")
        }
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-callout font-semibold text-foreground leading-tight tracking-[-0.01em]">
          {title}
        </span>
        <span className="block text-footnote text-muted-foreground mt-[3px] leading-snug">
          {desc}
        </span>
      </span>
      <ChevronRight className="size-[18px] text-foreground/25 shrink-0" />
    </button>
  );
}
