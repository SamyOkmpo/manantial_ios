import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { haptic } from "@/lib/haptics";
import { readAnchor, restoreAnchor, type ScrollAnchor } from "@/lib/scroll-anchor";
import { useQueries, useQuery } from "@tanstack/react-query";
import { X, Columns2, Rows3, SlidersHorizontal, TriangleAlert } from "lucide-react";
import { loadParagraphMap } from "@/lib/paragraphs";
import { useSession } from "@/hooks/useSession";
import { useTheme } from "@/components/ThemeProvider";
import { listChapterHighlights } from "@/lib/bible.functions";
import { type RGB, measurePageBg, customHighlightStyle } from "@/lib/highlight-style";
import { useIsDark } from "@/hooks/useIsDark";
import {
  BOOKS_BY_SLUG,
  booksForVersion,
  getVersion,
  bookInVersionCanon,
  type BibleVersionId,
  type LanguageId,
} from "@/lib/bible";
import { useBibleVersionsConfig, type MergedVersion } from "@/hooks/useBibleVersionsConfig";
import { loadVersionPrefs, applyVersionPrefs } from "@/lib/version-prefs";
import { chapterQueryOptions } from "@/lib/chapter-query";
import { reportFums } from "@/lib/fums";
import {
  loadParallelVersions,
  saveParallelVersions,
  loadParallelMode,
  saveParallelMode,
  loadParallelFont,
  saveParallelFont,
  loadParallelCrossLang,
  saveParallelCrossLang,
  loadVersionColors,
  saveVersionColors,
  loadParallelRemember,
  saveParallelRemember,
  loadParallelSession,
  saveParallelSession,
  versionColor,
  canonEdges,
  PARALLEL_FONT_MIN,
  PARALLEL_FONT_MAX,
  type ParallelMode,
  type ParallelLoc,
  MAX_PARALLEL_COLUMNS,
  type ParallelColumn,
  type ParallelSessionData,
  type ParallelPosition,
} from "@/lib/parallel-reading";
import { BookPickerSheet } from "@/components/reader/BookPickerSheet";
import { ChapterPickerSheet } from "@/components/reader/ChapterPickerSheet";
import { fetchReadingStats, READING_STATS_STALE_MS } from "@/hooks/useDailyActivity";
import { VersionChooserSheet } from "@/components/parallel/VersionChooserSheet";
import { VersionColumn, Interlinear, ChapterNav } from "@/components/parallel/VersionColumn";
import { VersionChips, type VersionChipItem } from "@/components/parallel/VersionChips";
import { ParallelSettingsSheet } from "@/components/parallel/ParallelSettingsSheet";
import { ParallelVerseSheet } from "@/components/parallel/ParallelVerseSheet";

type Loc = ParallelLoc;
// Destino de los selectores y de ‹ ›: una columna, o la fila del Intercalado.
type Target = { kind: "col"; key: string } | { kind: "shared" };
// Una columna abierta: su clave propia (una versión puede repetirse) + versión.
type Column = ParallelColumn;

const NO_SELECTION: number[] = [];

// Máximo de columnas abiertas (con versiones repetidas ya no lo limita el pool).
const MAX_COLUMNS = MAX_PARALLEL_COLUMNS;
let columnSeq = 0;
function newColumn(id: BibleVersionId): Column {
  columnSeq += 1;
  return { key: `col-${columnSeq}`, id };
}

// Las claves de columna siguen la secuencia: al recuperar una sesión guardada en
// el dispositivo (tras recargar la app, columnSeq vuelve a 0) hay que saltar por
// encima de sus claves o una columna nueva repetiría la de otra.
function bumpColumnSeq(columns: Column[]) {
  for (const c of columns) {
    const n = Number(c.key.replace(/^col-/, ""));
    if (Number.isFinite(n) && n > columnSeq) columnSeq = n;
  }
}

// Última sesión de columnas (en memoria): al cerrar la lectura paralela y
// volver a abrirla desde el MISMO sitio del lector (misma versión, libro y
// capítulo) se recupera tal cual — columnas, dónde iba cada una y la columna
// visible — en vez de reiniciarse. Desde otro sitio arranca de cero, anclada ahí.
// "Abrir en el lector" añade su destino como sitio válido: volver a abrir la
// paralela desde ahí (o desde el original, tras "Volver") la recupera.
// Con "Recordar dónde iba cada columna" encendido manda la copia del
// dispositivo (`loadParallelSession`), desde cualquier sitio.
type ParallelSession = ParallelSessionData & { anchors: string[] };
let lastSession: ParallelSession | null = null;
function sessionAnchor(version: BibleVersionId, book: string, chapter: number) {
  return `${version}|${book}|${chapter}`;
}

/** Abierta desde el conmutador de pestañas: una columna por pestaña. */
export type ParallelTabColumn = {
  version: BibleVersionId;
  book: string;
  chapter: number;
  verse: number | null;
};

/** Destino de "Abrir en el lector": la versión de la columna y SU capítulo. */
export type ParallelOpenTarget = { version: BibleVersionId; book: string; chapter: number };

interface Props {
  book: string;
  chapter: number;
  language: LanguageId;
  /** Versión que se está leyendo en el lector normal (arranque + marca "actual"). */
  primaryVersion: BibleVersionId;
  /** Stack de fuente del lector, para que el texto se vea con la fuente elegida. */
  fontStack: string;
  onClose: () => void;
  /** Abrir una columna en el lector normal: su versión en SU libro y capítulo
   *  (cada columna navega por su cuenta, no tiene por qué ser el del lector). */
  onOpenInReader?: (target: ParallelOpenTarget) => void;
  /** Abierta desde Comparar: Intercalado con esas versiones y en ese versículo.
   *  No se guarda como selección de columnas (la de Lectura paralela se respeta). */
  fromCompare?: { versions: BibleVersionId[]; verse: number };
  /** Abierta desde el conmutador: cada pestaña elegida en su columna, en su
   *  sitio. Tampoco se guarda como selección de columnas. */
  fromTabs?: ParallelTabColumn[];
}

export function ParallelReader({
  book,
  chapter,
  language,
  primaryVersion,
  fontStack,
  onClose,
  onOpenInReader,
  fromCompare,
  fromTabs,
}: Props) {
  // Aperturas "de paso" (Comparar, pestañas): no tocan lo que se recuerda.
  const ephemeral = !!fromCompare || !!fromTabs?.length;
  // Sesión anterior recuperable (solo si se reabre desde el mismo sitio y no
  // viene de Comparar, que trae sus propias versiones).
  const anchor = sessionAnchor(primaryVersion, book, chapter);
  const [remember, setRemember] = useState(() => loadParallelRemember());
  const [restored] = useState<ParallelSessionData | null>(() => {
    if (fromTabs?.length) {
      const columns = fromTabs.slice(0, MAX_COLUMNS).map((t) => newColumn(t.version));
      const columnLoc: Record<string, ParallelLoc> = {};
      const positions: Record<string, ParallelPosition> = {};
      columns.forEach((c, i) => {
        const t = fromTabs[i];
        columnLoc[c.key] = { book: t.book, chapter: t.chapter };
        if (t.verse)
          positions[c.key] = { loc: `${t.version}|${t.book}|${t.chapter}`, v: t.verse, off: 0 };
      });
      return {
        columns,
        columnLoc,
        shared: { book: fromTabs[0].book, chapter: fromTabs[0].chapter },
        pageIdx: 0,
        positions,
      };
    }
    if (fromCompare) return null;
    const s =
      (loadParallelRemember() ? loadParallelSession() : null) ??
      (lastSession?.anchors.includes(anchor) ? lastSession : null);
    if (s) bumpColumnSeq(s.columns);
    return s;
  });
  // Destino de "Abrir en el lector" (se guarda como sitio válido al cerrar).
  const openedInReaderAnchor = useRef<string | null>(null);
  const { availableVersions } = useBibleVersionsConfig();
  const { user } = useSession();
  // Progreso de lectura (misma query cacheada que el lector) para los
  // selectores de libro y capítulo: "12/50 cap." y capítulos leídos.
  const readingStatsQ = useQuery({
    queryKey: ["reading-stats"],
    queryFn: fetchReadingStats,
    enabled: !!user,
    retry: false,
    staleTime: READING_STATS_STALE_MS,
  });
  const chaptersReadBySlug = useMemo(() => {
    const m: Record<string, number> = {};
    for (const bp of readingStatsQ.data?.booksProgress ?? []) m[bp.book] = bp.chaptersRead;
    return m;
  }, [readingStatsQ.data]);
  const { mode: colorMode, theme } = useTheme();

  // Reactivo a la clase .dark real (también cambios automáticos del sistema).
  const isDark = useIsDark();

  // Fondo real de la página, para pre-mezclar los resaltados a color opaco
  // (igual que el lector — ver customHighlightStyle). El fondo transiciona ~400ms
  // al cambiar de tema, así que se vuelve a medir cuando se asienta.
  const [pageBg, setPageBg] = useState<RGB | null>(null);
  useEffect(() => {
    const measure = () => {
      const rgb = measurePageBg();
      if (rgb) setPageBg(rgb);
    };
    measure();
    const t = setTimeout(measure, 450);
    return () => clearTimeout(t);
  }, [theme, colorMode, isDark]);

  // Mapa canónico de párrafos (versiones locales sin estructura propia). Cacheado
  // por sesión; se comparte con el lector.
  const paraMapQ = useQuery({
    queryKey: ["paragraph-map"],
    queryFn: loadParagraphMap,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
    // Offline: leer la copia del SW en vez de pausar la query.
    networkMode: "always",
  });

  // Ubicación compartida del Intercalado (empareja versículo por versículo, así
  // que todas las versiones van al mismo capítulo). Arranca donde está el lector.
  const [shared, setShared] = useState<Loc>(() => restored?.shared ?? { book, chapter });
  // Columnas e Intercalado son lecturas INDEPENDIENTES: cada una conserva su
  // capítulo y su posición. El Intercalado solo toma el capítulo de la columna
  // visible la primera vez que se abre; después sigue donde se dejó.
  const [interVisited, setInterVisited] = useState(() => restored?.interVisited ?? false);
  // Dónde se iba leyendo en cada columna y en el Intercalado ("inter"):
  // versículo + desfase, válido para su versión|libro|capítulo. En un ref: se
  // actualiza en cada reposo del scroll y no debe re-renderizar nada.
  const positionsRef = useRef<Record<string, ParallelPosition>>(restored?.positions ?? {});
  const prevReaderLoc = useRef(`${book}|${chapter}`);
  useEffect(() => {
    // El lector cambió de sitio: todo vuelve a esa ubicación. (No al montar:
    // borraría la sesión recuperada.)
    if (prevReaderLoc.current === `${book}|${chapter}`) return;
    prevReaderLoc.current = `${book}|${chapter}`;
    setShared({ book, chapter });
    setColumnLoc({});
    setInterVisited(false);
  }, [book, chapter]);

  // Tablet: columnas lado a lado. Móvil: las columnas se muestran como carrusel
  // (una versión a pantalla completa), así que ambos modos valen en cualquier ancho.
  const [isWide, setIsWide] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const onChange = () => setIsWide(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const [mode, setMode] = useState<ParallelMode>(() =>
    fromCompare ? "interlinear" : fromTabs?.length ? "columns" : loadParallelMode(),
  );
  const [crossLang, setCrossLang] = useState<boolean>(() => loadParallelCrossLang());
  // Ubicación propia de cada columna (siempre independiente): libro + capítulo,
  // por clave de columna. Sin override, cae a la ubicación del lector.
  const [columnLoc, setColumnLoc] = useState<Record<string, Loc>>(() => restored?.columnLoc ?? {});
  // Selectores de libro y de capítulo (los MISMOS del lector) de una columna o
  // de la fila del Intercalado: primero el libro y luego su parrilla.
  const [pickerFor, setPickerFor] = useState<Target | null>(null);
  const [chapterPickerFor, setChapterPickerFor] = useState<{
    target: Target;
    book: string;
  } | null>(null);
  // Selector de VERSIÓN: reemplazar la de una columna existente (`replace`) o
  // elegir la de una columna nueva (`add`). null = cerrado.
  const [chooserFor, setChooserFor] = useState<
    { mode: "replace"; key: string } | { mode: "add" } | null
  >(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Índice de la columna centrada en el carrusel móvil (chip activo).
  const [pageIdx, setPageIdx] = useState(() => restored?.pageIdx ?? 0);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [fontSize, setFontSize] = useState<number>(() => loadParallelFont());
  const [userColors, setUserColors] = useState<Record<string, string>>(() => loadVersionColors());
  // Aviso de columnas: se puede cerrar y no vuelve a molestar en esta sesión.
  const [hintDismissed, setHintDismissed] = useState(() => {
    try {
      return sessionStorage.getItem("manantial.parallelHintDismissed") === "1";
    } catch {
      return false;
    }
  });
  function dismissHint() {
    setHintDismissed(true);
    try {
      sessionStorage.setItem("manantial.parallelHintDismissed", "1");
    } catch {
      /* sin sessionStorage — se descarta solo en memoria */
    }
  }

  // Versiones disponibles según el modo de idiomas, respetando las preferencias
  // del usuario (ocultas + orden) — compartidas con el selector principal.
  const versionPrefs = useMemo(() => loadVersionPrefs(), []);
  const pool: MergedVersion[] = useMemo(
    () =>
      applyVersionPrefs(
        availableVersions.filter((v) => crossLang || v.language === language),
        versionPrefs,
      ),
    [availableVersions, crossLang, language, versionPrefs],
  );

  // Columnas abiertas. Cada una tiene su clave propia: una misma versión puede
  // ir en dos columnas (p. ej. RV 1909 en Génesis 1 y en Juan 1). Se guardan
  // solo las versiones, en orden.
  const [columns, setColumns] = useState<Column[]>(() => {
    if (fromCompare && fromCompare.versions.length > 0) {
      return fromCompare.versions.slice(0, MAX_COLUMNS).map(newColumn);
    }
    if (restored && restored.columns.length > 0) return restored.columns;
    const saved = loadParallelVersions();
    const base = saved && saved.length > 0 ? [...saved] : [primaryVersion];
    // Abre SIEMPRE anclado a la versión que se está leyendo: primera columna =
    // la actual. Las demás columnas se recuerdan de la última vez.
    const at = base.indexOf(primaryVersion);
    if (at >= 0) base.splice(at, 1);
    return [primaryVersion, ...base].slice(0, MAX_COLUMNS).map(newColumn);
  });
  const selectedIds = columns.map((c) => c.id);

  // Primera vez sin nada guardado: arranca con la versión del lector + la
  // siguiente disponible del idioma, para que se vea "en paralelo" de entrada.
  useEffect(() => {
    if (ephemeral || restored || loadParallelVersions()) return;
    const esVersions = pool.filter((v) => v.language === language);
    const second = esVersions.find((v) => v.id !== primaryVersion);
    const init = second ? [primaryVersion, second.id] : [primaryVersion];
    setColumns(init.map(newColumn));
    saveParallelVersions(init);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availableVersions.length]);

  // Columnas activas resueltas contra el pool actual (respeta el orden).
  const visibleCols: Array<{ key: string; meta: MergedVersion }> = useMemo(() => {
    const inPool = columns
      .map((c) => ({ key: c.key, meta: pool.find((v) => v.id === c.id) }))
      .filter((c): c is { key: string; meta: MergedVersion } => !!c.meta);
    if (inPool.length > 0) return inPool;
    const fallback = pool.find((v) => v.id === primaryVersion) ?? pool[0];
    return fallback ? [{ key: "fallback", meta: fallback }] : [];
  }, [columns, pool, primaryVersion]);

  // Intercalado: cada versión una sola vez (repetirla daría el mismo texto).
  const interCols = useMemo(() => {
    const seen = new Set<string>();
    return visibleCols.filter((c) => (seen.has(c.meta.id) ? false : (seen.add(c.meta.id), true)));
  }, [visibleCols]);

  const canAddMore = columns.length < MAX_COLUMNS && pool.length > 0;

  const inColumns = mode === "columns";

  // Guarda la sesión al cerrar (ver lastSession). Desde Comparar no: esas
  // versiones son de paso y no deben pisar las de Lectura paralela.
  const sessionRef = useRef<ParallelSessionData | null>(null);
  sessionRef.current = { columns, columnLoc, shared, pageIdx, interVisited };
  // Sesión completa con las posiciones (solo de columnas abiertas + Intercalado).
  function currentSession(): ParallelSessionData {
    const keep = new Set([...columns.map((c) => c.key), "inter"]);
    const positions: Record<string, ParallelPosition> = {};
    for (const [k, p] of Object.entries(positionsRef.current)) if (keep.has(k)) positions[k] = p;
    // Cada columna con su capítulo EXPLÍCITO: una columna que nunca se movió
    // "sigue al lector", y sin esto al reabrir desde otro sitio saltaba allí.
    const columnLocAll: Record<string, Loc> = {};
    for (const c of columns) columnLocAll[c.key] = colLoc(c.key);
    return { ...sessionRef.current!, columnLoc: columnLocAll, positions };
  }
  const currentSessionRef = useRef(currentSession);
  currentSessionRef.current = currentSession;
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;
  useEffect(
    () => () => {
      if (ephemeral || !sessionRef.current) return;
      const anchors = [anchorRef.current];
      if (openedInReaderAnchor.current) anchors.push(openedInReaderAnchor.current);
      lastSession = { ...currentSessionRef.current(), anchors };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  // "Recordar" encendido: copia en el dispositivo en cada cambio (no solo al
  // cerrar: si el sistema mata la app, el desmontaje nunca llega a correr).
  useEffect(() => {
    if (!remember || ephemeral) return;
    saveParallelSession(currentSessionRef.current());
  }, [remember, ephemeral, columns, columnLoc, shared, pageIdx, interVisited]);
  const rememberRef = useRef(remember);
  rememberRef.current = remember;
  // Guarda dónde se iba leyendo (reposo del scroll de una columna o del
  // Intercalado). Con "Recordar", también en el dispositivo.
  function savePosition(key: string, loc: string, a: ScrollAnchor) {
    positionsRef.current = { ...positionsRef.current, [key]: { loc, v: a.v, off: a.off } };
    if (rememberRef.current && !ephemeral) saveParallelSession(currentSessionRef.current());
  }
  function positionFor(key: string, loc: string): ScrollAnchor | null {
    const p = positionsRef.current[key];
    return p && p.loc === loc ? { v: p.v, off: p.off } : null;
  }
  function toggleRemember() {
    const next = !remember;
    setRemember(next);
    saveParallelRemember(next); // apagarlo borra la copia guardada
  }
  const shownCols = inColumns ? visibleCols : interCols;

  // Ubicación de una columna en modo Columnas (la suya o la del lector).
  function colLoc(key: string): Loc {
    return columnLoc[key] ?? { book, chapter };
  }
  // Ubicación efectiva: en Intercalado, la compartida.
  function locFor(key: string): Loc {
    return inColumns ? colLoc(key) : shared;
  }
  // Versión que manda en el canon de la fila del Intercalado: la primera.
  const sharedVersion = interCols[0]?.meta.id ?? primaryVersion;
  function targetVersion(t: Target): BibleVersionId {
    if (t.kind === "shared") return sharedVersion;
    return columns.find((c) => c.key === t.key)?.id ?? sharedVersion;
  }
  function targetLoc(t: Target): Loc {
    return t.kind === "shared" ? shared : colLoc(t.key);
  }
  function setTargetLoc(t: Target, next: Loc) {
    if (t.kind === "shared") setShared(next);
    else setColumnLoc((prev) => ({ ...prev, [t.key]: next }));
  }

  const results = useQueries({
    queries: shownCols.map((c) => {
      const l = locFor(c.key);
      return chapterQueryOptions(c.meta.id, l.book, l.chapter);
    }),
  });
  // FUMS (API.Bible): reportar cada columna de API que se muestra.
  const fumsTokens = results.map((r) => r.data?.fums ?? "").join(" ");
  useEffect(() => {
    for (const t of fumsTokens.split(" ")) reportFums(t);
  }, [fumsTokens]);

  // Desde Comparar: al cargar el Intercalado, ir directo al versículo que se
  // comparaba (una sola vez; luego el usuario navega libremente).
  const interRef = useRef<HTMLDivElement>(null);
  const scrolledToVerse = useRef(false);
  const interReady = !inColumns && results.length > 0 && results.every((r) => !r.isLoading);
  // Intercalado visible = ya visitado (desde ahora conserva su propio sitio).
  useEffect(() => {
    if (!inColumns && !interVisited) setInterVisited(true);
  }, [inColumns, interVisited]);
  // Posición propia del Intercalado: se restaura al abrirlo (o al cambiar de
  // capítulo, arriba si no consta) y se guarda en cada reposo del scroll.
  const interLoc = `${shared.book}|${shared.chapter}`;
  const interLocRef = useRef(interLoc);
  interLocRef.current = interLoc;
  const interRestoredFor = useRef<string | null>(null);
  useLayoutEffect(() => {
    const el = interRef.current;
    if (inColumns || !el) {
      interRestoredFor.current = null; // al volver, el scroller es otro
      return;
    }
    if (!interReady || interRestoredFor.current === interLoc) return;
    interRestoredFor.current = interLoc;
    if (fromCompare && !scrolledToVerse.current) return; // lo coloca Comparar
    const a = positionFor("inter", interLoc);
    if (a) return restoreAnchor(el, "data-verse", a);
    el.scrollTop = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inColumns, interReady, interLoc]);
  const savePositionRef = useRef(savePosition);
  savePositionRef.current = savePosition;
  useLayoutEffect(() => {
    const el = interRef.current;
    if (inColumns || !el) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      t = undefined;
      const a = readAnchor(el, "data-verse");
      if (a) savePositionRef.current("inter", interLocRef.current, a);
    };
    const onScroll = () => {
      clearTimeout(t);
      t = setTimeout(save, 250);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      // Cambio de modo justo tras desplazar: guardar ya (el texto sigue en el DOM).
      if (t) {
        clearTimeout(t);
        save();
      }
    };
  }, [inColumns]);
  useEffect(() => {
    if (!fromCompare || scrolledToVerse.current || !interReady) return;
    const el = interRef.current?.querySelector<HTMLElement>(`[data-verse="${fromCompare.verse}"]`);
    if (el) {
      el.scrollIntoView({ block: "start" });
      scrolledToVerse.current = true;
    }
  }, [fromCompare, interReady]);

  // Resaltados del usuario por columna (misma clave que el lector → caché
  // compartida). Solo en columnas (el intercalado NO muestra resaltados), con
  // sesión y si el libro existe en esa versión.
  const hlQueries = useQueries({
    queries: shownCols.map((c) => {
      const l = locFor(c.key);
      const m = c.meta;
      return {
        queryKey: ["highlights", l.book, l.chapter, m.language, m.id] as const,
        queryFn: () =>
          listChapterHighlights({
            data: { book: l.book, chapter: l.chapter, language: m.language, version: m.id },
          }),
        enabled: !!user && inColumns && bookInVersionCanon(m.id, l.book),
        staleTime: 60 * 1000,
        retry: false,
      };
    }),
  });
  const hlMaps: Array<Map<number, string>> = hlQueries.map(
    (q) =>
      new Map(
        ((q.data as { verse: number; color: string }[] | undefined) ?? []).map((h) => [
          h.verse,
          h.color,
        ]),
      ),
  );

  // Versículos seleccionados (hoja de subrayar y copiar). Solo en Columnas y en
  // UNA columna a la vez: tocar otra columna empieza una selección nueva. Va
  // atada a la versión, libro y capítulo de la columna: si cambian, se suelta.
  const [sel, setSel] = useState<{ key: string; loc: string; verses: number[] } | null>(null);
  const selIdx = sel ? shownCols.findIndex((c) => c.key === sel.key) : -1;
  const selCol = selIdx >= 0 ? shownCols[selIdx] : null;
  const selLoc = selCol ? locFor(selCol.key) : null;
  const selValid =
    !!sel &&
    inColumns &&
    !!selCol &&
    !!selLoc &&
    sel.loc === `${selCol.meta.id}|${selLoc.book}|${selLoc.chapter}`;
  useEffect(() => {
    if (sel && !selValid) setSel(null);
  }, [sel, selValid]);
  // Móvil: al deslizar a otra columna, la selección de la anterior se suelta
  // (la hoja hablaría de una columna que ya no se ve).
  useEffect(() => {
    setSel(null);
  }, [pageIdx]);
  function toggleVerse(key: string, verse: number) {
    const c = visibleCols.find((vc) => vc.key === key);
    if (!c) return;
    const l = colLoc(key);
    const loc = `${c.meta.id}|${l.book}|${l.chapter}`;
    haptic("light");
    setSel((prev) => {
      if (!prev || prev.key !== key || prev.loc !== loc) return { key, loc, verses: [verse] };
      const verses = prev.verses.includes(verse)
        ? prev.verses.filter((v) => v !== verse)
        : [...prev.verses, verse];
      return verses.length > 0 ? { ...prev, verses } : null;
    });
  }

  // Bloquea el scroll del lector de fondo mientras la superficie está abierta.
  // `overflow: hidden` no basta en iOS Safari (ignora el lock del body), así que
  // se fija el body con la posición conservada y se restaura al cerrar. Evita que
  // arrastrar/seleccionar entre columnas termine deslizando el capítulo de atrás.
  useEffect(() => {
    const body = document.body;
    const scrollY = window.scrollY;
    const prev = {
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      width: body.style.width,
      overscroll: body.style.overscrollBehavior,
    };
    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.width = "100%";
    body.style.overscrollBehavior = "none";
    return () => {
      body.style.overflow = prev.overflow;
      body.style.position = prev.position;
      body.style.top = prev.top;
      body.style.width = prev.width;
      body.style.overscrollBehavior = prev.overscroll;
      window.scrollTo(0, scrollY);
    };
  }, []);

  // Carrusel móvil: el snap nativo de iOS descentra cuando el ancho de cada
  // página no es un entero exacto (el % deja fracciones de píxel). Para que
  // encaje PERFECTO, medimos el ancho del carrusel y fijamos cada columna a ese
  // ancho entero; el snap del sistema hace el resto (una columna por gesto).
  const snapTimer = useRef<number | null>(null);
  const prevColCount = useRef<number>(visibleCols.length);
  const [slideW, setSlideW] = useState(0);
  // Solo saltar a la columna recién creada cuando el usuario la AÑADE a mano
  // (no al sembrar la 2ª versión la primera vez ni al anclar la actual). Sin
  // esto, abrir lectura paralela caía a veces en la 2ª columna.
  const goToNewColumn = useRef(false);

  // Mide el ancho del carrusel (y lo re-mide al rotar/cambiar de tamaño).
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el || isWide || !inColumns) return;
    const measure = () => setSlideW(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isWide, inColumns]);

  // Ancho real de una página (entero medido; cae a clientWidth si aún no se midió).
  function pageWidth(el: HTMLDivElement) {
    return slideW || Math.max(1, el.clientWidth);
  }

  // Lleva el carrusel a una columna concreta.
  function scrollToPage(idx: number, smooth: boolean) {
    const el = scrollerRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(idx, visibleCols.length - 1));
    el.scrollTo({ left: clamped * pageWidth(el), behavior: smooth ? "smooth" : "auto" });
    setPageIdx(clamped);
  }

  function onScrollerScroll() {
    const el = scrollerRef.current;
    if (!el || isWide) return;
    const w = pageWidth(el);
    const idx = Math.round(el.scrollLeft / w);
    setPageIdx((p) => (p === idx ? p : idx));
    // Red de seguridad: con el ancho exacto el snap ya asienta bien; esto solo
    // corrige un descuadre grande residual al detenerse el desplazamiento.
    if (snapTimer.current) window.clearTimeout(snapTimer.current);
    snapTimer.current = window.setTimeout(() => {
      const target = Math.round(el.scrollLeft / w) * w;
      if (Math.abs(el.scrollLeft - target) > 8) el.scrollTo({ left: target, behavior: "smooth" });
    }, 140);
  }

  // Cuando cambia el nº de columnas (o se vuelve a Columnas), reencuadra sin
  // animación de "salto": al AÑADIR muestra la nueva columna ya en su sitio; en
  // cualquier otro caso reencuadra la página vigente.
  useLayoutEffect(() => {
    const cur = visibleCols.length;
    const prev = prevColCount.current;
    prevColCount.current = cur;
    if (isWide || !inColumns) return;
    const el = scrollerRef.current;
    if (!el) return;
    const jumpToNew = cur > prev && goToNewColumn.current;
    goToNewColumn.current = false;
    const idx = jumpToNew ? cur - 1 : Math.max(0, Math.min(pageIdx, cur - 1));
    el.scrollTo({ left: idx * pageWidth(el), behavior: "auto" });
    setPageIdx(idx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleCols.length, isWide, slideW, inColumns]);

  function saveColumns(next: Column[]) {
    const safe = next.length > 0 ? next : [newColumn(primaryVersion)];
    setColumns(safe);
    // En una apertura de paso (pestañas, Comparar) los cambios de columnas
    // valen solo para esta vez: no pisan las columnas que el usuario recuerda.
    if (!ephemeral) saveParallelVersions(safe.map((c) => c.id));
  }

  // Añade una columna nueva con esta versión (al final) y el carrusel salta a
  // ella. Puede repetir una versión ya abierta (para leer otro capítulo).
  function addVersionColumn(id: BibleVersionId) {
    if (!canAddMore) return;
    goToNewColumn.current = true;
    saveColumns([...columns, newColumn(id)]);
  }

  // Quita una columna (siempre queda al menos una) y libera su ubicación.
  function removeColumn(key: string) {
    if (columns.length <= 1) return;
    saveColumns(columns.filter((c) => c.key !== key));
    setColumnLoc((prev) => {
      if (!prev[key]) return prev;
      const { [key]: _drop, ...rest } = prev;
      return rest;
    });
  }

  // Cambia la versión de una columna conservando su posición y su ubicación.
  function replaceColumnVersion(key: string, newId: BibleVersionId) {
    saveColumns(columns.map((c) => (c.key === key ? { ...c, id: newId } : c)));
  }

  function reorderColumns(keys: string[]) {
    const byKey = new Map(columns.map((c) => [c.key, c]));
    saveColumns(keys.map((k) => byKey.get(k)).filter((c): c is Column => !!c));
  }

  // Columna que se está viendo: la del carrusel en móvil, la primera en tablet.
  const visibleIdx = isWide ? 0 : Math.max(0, Math.min(pageIdx, visibleCols.length - 1));

  function changeMode(next: ParallelMode) {
    if (next === mode) return;
    const visible = visibleCols[visibleIdx];
    // La primera vez, el Intercalado abre en el capítulo de la columna que se
    // estaba leyendo; después conserva el suyo. Volver a Columnas no toca las
    // columnas: cada una sigue en su capítulo y en su versículo.
    if (visible && next === "interlinear" && !interVisited) setShared(colLoc(visible.key));
    setMode(next);
    saveParallelMode(next);
  }

  // Avanza/retrocede el capítulo de una columna (o de la fila del Intercalado),
  // saltando al libro contiguo (de los que existen en esa versión) en los bordes.
  function moveTarget(t: Target, delta: number) {
    const cur = targetLoc(t);
    const books = booksForVersion(targetVersion(t))
      .slice()
      .sort((a, b) => a.order - b.order);
    const bIdx = books.findIndex((b) => b.slug === cur.book);
    const maxCh = BOOKS_BY_SLUG[cur.book]?.chapters ?? 1;
    const nextCh = cur.chapter + delta;
    if (nextCh < 1) {
      const prevBook = books[bIdx - 1];
      if (!prevBook) return; // ya en el primer libro
      setTargetLoc(t, { book: prevBook.slug, chapter: prevBook.chapters });
      return;
    }
    if (nextCh > maxCh) {
      const nextBook = books[bIdx + 1];
      if (!nextBook) return; // ya en el último libro
      setTargetLoc(t, { book: nextBook.slug, chapter: 1 });
      return;
    }
    setTargetLoc(t, { book: cur.book, chapter: nextCh });
  }

  function changeFont(delta: number) {
    setFontSize((prev) => {
      const next = Math.min(PARALLEL_FONT_MAX, Math.max(PARALLEL_FONT_MIN, prev + delta));
      saveParallelFont(next);
      return next;
    });
  }

  function toggleCrossLang() {
    setCrossLang((prev) => {
      const next = !prev;
      saveParallelCrossLang(next);
      if (!next) {
        // Al apagar otros idiomas, quita de la selección lo que no sea del idioma.
        saveColumns(columns.filter((c) => getVersion(c.id)?.language === language));
      }
      return next;
    });
  }

  function setVersionColor(id: string, hex: string) {
    setUserColors((prev) => {
      const next = { ...prev, [id]: hex };
      saveVersionColors(next);
      return next;
    });
  }

  // Chips: en Columnas la columna visible va marcada, y las que van por otro
  // capítulo que la mayoría llevan su referencia corta ("Gn 1").
  const refCount = new Map<string, number>();
  if (inColumns) {
    for (const c of visibleCols) {
      const l = colLoc(c.key);
      const k = `${l.book}:${l.chapter}`;
      refCount.set(k, (refCount.get(k) ?? 0) + 1);
    }
  }
  // Referencia "mayoritaria". Si hay empate (p. ej. dos columnas en capítulos
  // distintos), no hay mayoría y todas muestran su referencia.
  const ranked = [...refCount.entries()].sort((a, b) => b[1] - a[1]);
  const mainRef = ranked.length > 1 && ranked[0][1] === ranked[1][1] ? undefined : ranked[0]?.[0];
  const chipItems: VersionChipItem[] = shownCols.map((c, i) => {
    const l = inColumns ? colLoc(c.key) : shared;
    const differs = inColumns && refCount.size > 1 && `${l.book}:${l.chapter}` !== mainRef;
    return {
      key: c.key,
      short: c.meta.short,
      hex: versionColor(c.meta.id, userColors),
      active: inColumns && !isWide && i === visibleIdx,
      sub: differs ? `${BOOKS_BY_SLUG[l.book]?.abbr ?? l.book} ${l.chapter}` : undefined,
    };
  });
  function onChipTap(i: number) {
    const c = shownCols[i];
    if (!c) return;
    // Columnas en móvil: un chip que no es el visible lleva a esa columna.
    if (inColumns && !isWide && i !== visibleIdx) {
      scrollToPage(i, true);
      return;
    }
    setChooserFor({ mode: "replace", key: c.key });
  }

  const mixedLangs = new Set(visibleCols.map((c) => c.meta.language)).size > 1;
  // En móvil las columnas van en carrusel (una a la vez), así que el aviso de
  // "se aprietan / se desalinean" solo aplica en tablet.
  const showColumnsHint =
    isWide && inColumns && !hintDismissed && (mixedLangs || visibleCols.length > 2);
  const sharedEdges = canonEdges(sharedVersion, shared.book, shared.chapter);

  return (
    <div
      className="fixed inset-0 z-[90] flex flex-col bg-background animate-tabs-in"
      role="dialog"
      aria-modal="true"
      aria-label="Lectura paralela"
    >
      {/* ── Cabecera: título + modo, y debajo las versiones (igual en los dos
          modos). El libro y el capítulo van SIEMPRE en la fila de debajo. ── */}
      <div
        className="shrink-0 border-b border-border/50"
        style={{ paddingTop: "max(env(safe-area-inset-top), 0.6rem)" }}
      >
        <div className="flex items-center gap-2 px-3 pb-2">
          <button
            onClick={onClose}
            aria-label="Cerrar lectura paralela"
            className="grid place-items-center size-9 rounded-full ring-1 ring-border/60 bg-card/70 text-foreground hover:bg-card transition-colors shrink-0"
          >
            <X className="size-[18px]" />
          </button>

          {/* Título + modo actual. Tocarlo abre los ajustes (donde se cambia). */}
          <div className="flex min-w-0 flex-1 justify-center">
            <button
              onClick={() => setSettingsOpen(true)}
              aria-label={`Lectura paralela, modo ${inColumns ? "Columnas" : "Intercalado"}. Abrir ajustes`}
              className="flex min-w-0 flex-col items-center rounded-xl px-2 py-0.5 active:opacity-70 transition"
            >
              <span className="text-callout font-semibold leading-tight truncate max-w-full">
                Lectura paralela
              </span>
              <span className="flex items-center gap-1 text-caption font-semibold leading-tight text-muted-foreground">
                {inColumns ? <Columns2 className="size-3" /> : <Rows3 className="size-3" />}
                {inColumns ? "Columnas" : "Intercalado"}
              </span>
            </button>
          </div>

          <button
            onClick={() => setSettingsOpen(true)}
            aria-label="Ajustes de la lectura paralela"
            className="grid place-items-center size-9 rounded-full text-foreground hover:bg-muted/60 transition-colors shrink-0"
          >
            <SlidersHorizontal className="size-[18px]" />
          </button>
        </div>

        <VersionChips
          items={chipItems}
          onTap={onChipTap}
          onAdd={canAddMore ? () => setChooserFor({ mode: "add" }) : undefined}
        />

        {showColumnsHint && (
          <div className="mx-3 mb-2 flex items-start gap-2 rounded-xl px-3 py-2 text-label leading-snug bg-gold/10 text-foreground ring-1 ring-gold/30">
            <TriangleAlert className="size-4 shrink-0 mt-0.5 text-gold" />
            <span className="flex-1">
              {mixedLangs
                ? "Cada columna se desplaza por su cuenta. Para comparar versículo por versículo, cambia a Intercalado."
                : "Con 3+ columnas el ancho se aprieta; el Intercalado se lee más cómodo."}
            </span>
            <button
              onClick={dismissHint}
              aria-label="Ocultar aviso"
              className="shrink-0 -mr-1 -mt-0.5 grid place-items-center size-6 rounded-full text-warning/70 hover:text-warning hover:bg-gold/20 transition-colors"
            >
              <X className="size-4" />
            </button>
          </div>
        )}
      </div>

      {/* ── Cuerpo ───────────────────────────────────────────────────────── */}
      {inColumns ? (
        // ── Columnas ──────────────────────────────────────────────────────────
        // Tablet: fila con scroll horizontal si hay 3+ (no se aprietan). Cada
        // columna es su propio scroller vertical y navega su libro/capítulo.
        // Móvil: carrusel con ajuste (scroll-snap) — una versión a pantalla
        // completa, se desliza al lado; los chips de arriba hacen de pestañas.
        <div
          ref={scrollerRef}
          onScroll={onScrollerScroll}
          style={{ overscrollBehaviorX: "contain" }}
          className={
            "flex-1 min-h-0 flex overscroll-contain " +
            (isWide
              ? "overflow-x-auto"
              : "overflow-x-auto snap-x snap-mandatory [scrollbar-width:none]")
          }
        >
          {/* Cada "slide" es un contenedor propio (ancho + ajuste), y DENTRO va
              el scroller vertical de la columna. Separar el ajuste horizontal
              (aquí) del scroll vertical (VersionColumn) hace que iOS asiente el
              deslizamiento justo en cada columna (sin descentrar) y no lo
              confunda con el gesto de "atrás" del navegador. */}
          {visibleCols.map(({ key, meta }, i) => {
            const l = colLoc(key);
            const target: Target = { kind: "col", key };
            return (
              <div
                key={key}
                style={!isWide && slideW ? { width: slideW } : undefined}
                className={
                  isWide
                    ? "flex-1 min-w-[20rem] flex border-s border-border/50 first:border-s-0"
                    : "w-full shrink-0 flex snap-start snap-always"
                }
              >
                <VersionColumn
                  meta={meta}
                  book={l.book}
                  chapter={l.chapter}
                  onChapterDelta={(d) => moveTarget(target, d)}
                  onOpenPicker={() => setPickerFor(target)}
                  onChooseVersion={() => setChooserFor({ mode: "replace", key })}
                  fontSize={fontSize}
                  fontStack={fontStack}
                  userColors={userColors}
                  result={results[i]}
                  hlMap={hlMaps[i]}
                  isDark={isDark}
                  pageBg={pageBg}
                  paraMap={paraMapQ.data}
                  isPrimary={meta.id === primaryVersion}
                  showVersion={isWide}
                  selected={selValid && sel?.key === key ? sel.verses : NO_SELECTION}
                  onToggleVerse={(v) => toggleVerse(key, v)}
                  anchor={positionFor(key, `${meta.id}|${l.book}|${l.chapter}`)}
                  onAnchor={(a) => savePosition(key, `${meta.id}|${l.book}|${l.chapter}`, a)}
                />
              </div>
            );
          })}
        </div>
      ) : (
        // ── Intercalado: agrupado por versículo (sin resaltados) ──
        // La fila "‹ Libro cap ›" va FUERA del scroller (no `sticky` dentro):
        // en iOS una cabecera sticky dentro de un scroller se queda unos px
        // por detrás durante el desplazamiento y el texto asoma por encima.
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Misma fila "‹ Libro cap ›" que la cabecera de cada columna. */}
          <div className="shrink-0 flex justify-center px-2 py-1.5 border-b border-border/40 bg-background">
            <ChapterNav
              book={shared.book}
              chapter={shared.chapter}
              atStart={sharedEdges.atStart}
              atEnd={sharedEdges.atEnd}
              onChapterDelta={(d) => moveTarget({ kind: "shared" }, d)}
              onOpenPicker={() => setPickerFor({ kind: "shared" })}
            />
          </div>
          <div ref={interRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
            <div className="px-4 pb-24">
              <Interlinear
                metas={interCols.map((c) => c.meta)}
                book={shared.book}
                fontSize={fontSize}
                fontStack={fontStack}
                userColors={userColors}
                results={results}
              />
            </div>
          </div>
        </div>
      )}

      {/* ── Hoja del versículo (Columnas): copiar + subrayar ──────────────── */}
      {selValid && sel && selCol && selLoc && (
        <ParallelVerseSheet
          key={sel.loc}
          meta={selCol.meta}
          book={selLoc.book}
          chapter={selLoc.chapter}
          chapterData={results[selIdx]?.data}
          hlMap={hlMaps[selIdx]}
          selected={sel.verses}
          isDark={isDark}
          onClose={() => setSel(null)}
        />
      )}

      {/* ── Ajustes: vista, tamaño de letra y "Recordar" ─────────────────────────────── */}
      {settingsOpen && (
        <ParallelSettingsSheet
          mode={mode}
          onChangeMode={changeMode}
          fontSize={fontSize}
          onChangeFont={changeFont}
          remember={remember}
          onToggleRemember={toggleRemember}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {/* ── Selector de VERSIÓN por columna (elegir / añadir) ─────────────────── */}
      {chooserFor &&
        (() => {
          const current =
            chooserFor.mode === "replace" ? columns.find((c) => c.key === chooserFor.key) : null;
          // Columna ya no presente (p. ej. tras apagar "otros idiomas"): cierra.
          if (chooserFor.mode === "replace" && !current) return null;
          const currentId = current?.id ?? null;
          return (
            <VersionChooserSheet
              pool={pool}
              language={language}
              crossLang={crossLang}
              onToggleCrossLang={toggleCrossLang}
              currentId={currentId}
              usedIds={columns.filter((c) => c.key !== current?.key).map((c) => c.id)}
              userColors={userColors}
              onSetColor={setVersionColor}
              primaryVersion={primaryVersion}
              columns={visibleCols}
              onReorder={reorderColumns}
              canRemove={!!current && columns.length > 1}
              onPick={(id) => {
                // En Intercalado cada versión sale una sola vez: añadir una ya
                // abierta no cambiaría nada.
                if (!current && !inColumns && selectedIds.includes(id)) {
                  setChooserFor(null);
                  return;
                }
                if (current) replaceColumnVersion(current.key, id);
                else addVersionColumn(id);
                setChooserFor(null);
              }}
              onRemove={
                current
                  ? () => {
                      removeColumn(current.key);
                      setChooserFor(null);
                    }
                  : undefined
              }
              onOpenInReader={
                currentId && current && onOpenInReader
                  ? () => {
                      const l = locFor(current.key);
                      openedInReaderAnchor.current = sessionAnchor(currentId, l.book, l.chapter);
                      onOpenInReader({ version: currentId, book: l.book, chapter: l.chapter });
                    }
                  : undefined
              }
              onClose={() => setChooserFor(null)}
            />
          );
        })()}

      {/* ── Selector de libro/capítulo (los del lector) ───────────────────────── */}
      {pickerFor && (
        <BookPickerSheet
          currentBook={targetLoc(pickerFor).book}
          version={targetVersion(pickerFor)}
          chaptersReadBySlug={chaptersReadBySlug}
          onClose={() => setPickerFor(null)}
          onPick={(b) => {
            const target = pickerFor;
            setPickerFor(null);
            // Libro de un solo capítulo: directo. Si no, su parrilla (también
            // si es el mismo libro: aquí es la forma de cambiar de capítulo).
            if (b.chapters === 1) setTargetLoc(target, { book: b.slug, chapter: 1 });
            else setChapterPickerFor({ target, book: b.slug });
          }}
        />
      )}
      {chapterPickerFor &&
        (() => {
          const { target, book: cpBook } = chapterPickerFor;
          const loc = targetLoc(target);
          return (
            <ChapterPickerSheet
              book={cpBook}
              activeChapter={loc.book === cpBook ? loc.chapter : null}
              progress={readingStatsQ.data?.booksProgress?.find((b) => b.book === cpBook)}
              books={booksForVersion(targetVersion(target))
                .slice()
                .sort((a, b) => a.order - b.order)}
              onPick={(slug, ch) => setTargetLoc(target, { book: slug, chapter: ch })}
              onBack={() => {
                setChapterPickerFor(null);
                setPickerFor(target);
              }}
              onClose={() => setChapterPickerFor(null)}
            />
          );
        })()}
    </div>
  );
}
