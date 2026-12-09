import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  GripVertical,
  SlidersHorizontal,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useSheetExit } from "@/hooks/useSheetExit";
import { BottomSheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";
import { useTheme } from "@/components/ThemeProvider";
import { VerseText } from "@/components/reader/VerseText";
import type { VerseMark } from "@/lib/bible";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  TouchSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  MeasuringStrategy,
  type DragEndEvent,
  type Modifier,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  defaultAnimateLayoutChanges,
  arrayMove,
  type AnimateLayoutChanges,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

// Reordenar solo en vertical: la fila no se desvía a los lados → se siente
// controlado y premium (sin depender de @dnd-kit/modifiers).
const restrictToVerticalAxis: Modifier = ({ transform }) => ({ ...transform, x: 0 });

// Anima también a los vecinos al soltar, no solo al item arrastrado.
const animateLayoutChanges: AnimateLayoutChanges = (args) =>
  defaultAnimateLayoutChanges({ ...args, wasDragging: true });
import { type BibleVersionId, type LanguageId } from "@/lib/bible";
import { chapterQueryOptions } from "@/lib/chapter-query";
import { reportFums } from "@/lib/fums";
import { badgeStyle } from "@/lib/version-colors";
import { versionColor } from "@/lib/parallel-reading";
import { loadVersionPrefs, applyVersionPrefs } from "@/lib/version-prefs";
import { useBibleVersionsConfig } from "@/hooks/useBibleVersionsConfig";
import type { MergedVersion } from "@/hooks/useBibleVersionsConfig";

// ─── Storage keys ─────────────────────────────────────────────────────────────
const LS_COMPARE_VERSIONS = "manantial.compareVersions";
const LS_VERSION_COLORS = "manantial.versionColors";

// Tamaño fijo del versículo: "Comparar" es el vistazo rápido, el tamaño de
// texto se ajusta en "Ajustes de texto" del lector (o en Lectura paralela).
const VERSE_FONT = 15;

// ─── Color helpers ────────────────────────────────────────────────────────────
// Fuente de verdad compartida (`manantial.versionColors`): el color propio del
// usuario si lo eligió en "Idioma y versión" o en Lectura paralela, o el de la
// paleta estable por versión. Aquí solo se LEE.
function getVersionHex(versionId: string, userColors: Record<string, string>): string {
  return versionColor(versionId, userColors);
}

// ─── Persistence helpers ──────────────────────────────────────────────────────
// Una lista POR IDIOMA (`manantial.compareVersions.<lang>`): con una sola
// lista, al leer en otro idioma no había ninguna versión suya elegida y
// ordenar en uno borraba lo elegido en los demás.
function readIds(key: string): BibleVersionId[] | null {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : null;
  } catch {
    return null;
  }
}
function loadCompareVersions(
  language: LanguageId,
  langVersions: MergedVersion[],
  currentVersion: BibleVersionId,
): BibleVersionId[] {
  const own = readIds(`${LS_COMPARE_VERSIONS}.${language}`);
  if (own) return own;
  // La lista única de antes: vale si tiene versiones de este idioma.
  const legacy = readIds(LS_COMPARE_VERSIONS);
  if (legacy?.some((id) => id !== currentVersion && langVersions.some((v) => v.id === id))) {
    return legacy.filter((id) => langVersions.some((v) => v.id === id));
  }
  return defaultCompareSelection(langVersions, currentVersion);
}
// First time (nothing saved): compare only a handful of versions instead of
// every version of the language — each API.Bible version selected costs one
// chapter call, so defaulting to "all" burned ~6 calls per sheet open.
function defaultCompareSelection(
  langVersions: MergedVersion[],
  currentVersion: BibleVersionId,
): BibleVersionId[] {
  const ids = langVersions.map((v) => v.id);
  const ordered = ids.includes(currentVersion)
    ? [currentVersion, ...ids.filter((id) => id !== currentVersion)]
    : ids;
  return ordered.slice(0, 3);
}

function saveCompareVersions(language: LanguageId, ids: BibleVersionId[]) {
  try {
    localStorage.setItem(`${LS_COMPARE_VERSIONS}.${language}`, JSON.stringify(ids));
  } catch {}
}
function loadPref<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v !== null ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}

// ─── Props & types ────────────────────────────────────────────────────────────
interface Props {
  open: boolean;
  onClose: () => void;
  book: string;
  chapter: number;
  /** Versículos elegidos (uno o varios); se comparan TODOS, en orden. */
  verses: number[];
  reference: string;
  currentVersion: BibleVersionId;
  language: LanguageId;
  onSelectVersion: (id: BibleVersionId) => void;
  /** Abre Lectura paralela (en Intercalado) con las versiones que se comparan. */
  onOpenParallel: (versions: BibleVersionId[]) => void;
}

type VersePart = {
  v: number;
  text: string;
  /** Estilos de carácter del versículo (letra roja, cursivas…; solo API). */
  marks?: VerseMark[];
};

type VersionResult = {
  versionId: BibleVersionId;
  short: string;
  label: string;
  /** Los versículos elegidos que tiene esta versión (vacío = no disponible). */
  parts: VersePart[];
  loading: boolean;
};

// ─── Fetch ────────────────────────────────────────────────────────────────────
// Goes through the shared ["chapter", ...] React Query cache (same key as the
// reader and its prefetches), so comparing a verse in the chapter being read —
// or reopening the sheet — never re-hits API.Bible.
async function fetchVerses(
  qc: QueryClient,
  versionId: BibleVersionId,
  book: string,
  chapter: number,
  verses: number[],
): Promise<VersePart[]> {
  try {
    const ch = await qc.fetchQuery(chapterQueryOptions(versionId, book, chapter));
    reportFums(ch?.fums);
    if (!ch) return [];
    return verses.flatMap((n) => {
      const t = ch.verses.find((v) => v.v === n)?.t;
      return t ? [{ v: n, text: t, marks: ch.marks?.[n] }] : [];
    });
  } catch {
    return [];
  }
}

// ─── Dense verse row content (barra de color + versículo) ─────────────────────
function RowContent({
  result,
  hex,
  isCurrent,
}: {
  result: VersionResult;
  hex: string;
  isCurrent: boolean;
}) {
  const { redLetters } = useTheme();
  return (
    <>
      {/* Barra de color a la izquierda */}
      <span
        className="w-[3px] rounded-full self-stretch shrink-0"
        style={{ backgroundColor: hex }}
      />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <span
            className="text-micro uppercase tracking-label px-1.5 py-0.5 rounded-full font-bold shrink-0"
            style={badgeStyle(hex)}
          >
            {result.short}
          </span>
          <span className="text-2xs text-muted-foreground truncate flex-1">{result.label}</span>
          {isCurrent && (
            <span className="flex items-center gap-0.5 text-micro text-primary shrink-0">
              <Check className="size-3" /> actual
            </span>
          )}
        </div>
        {result.loading ? (
          <div className="space-y-1.5 py-0.5">
            <div className="h-2.5 bg-muted/50 rounded animate-pulse w-full" />
            <div className="h-2.5 bg-muted/50 rounded animate-pulse w-3/4" />
          </div>
        ) : result.parts.length > 0 ? (
          <p
            style={{ fontSize: VERSE_FONT }}
            className="text-foreground leading-[1.62] tracking-[0.01em]"
          >
            "
            {result.parts.map((part, i) => (
              <span key={part.v}>
                {i > 0 && " "}
                {/* Con varios versículos, cada uno lleva su número (como en el lector). */}
                {result.parts.length > 1 && (
                  <sup className="mr-0.5 text-micro font-semibold text-muted-foreground tabular-nums">
                    {part.v}
                  </sup>
                )}
                <VerseText text={part.text} marks={part.marks} redLetters={redLetters} />
              </span>
            ))}
            "
          </p>
        ) : (
          <p className="text-xs text-muted-foreground italic">No disponible</p>
        )}
      </div>
    </>
  );
}

// Fila de versículo: toda la fila abre esa versión. Sin asas: ordenar y
// elegir versiones vive en la vista «Versiones» (botón de ajustes).
function VerseRow({
  result,
  hex,
  isCurrent,
  onSelect,
}: {
  result: VersionResult;
  hex: string;
  isCurrent: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      onClick={onSelect}
      className="w-full flex gap-2.5 text-left px-2 py-2 rounded-xl hover:bg-muted/25 active:opacity-60 transition"
    >
      <RowContent result={result} hex={hex} isCurrent={isCurrent} />
    </button>
  );
}

// ─── Vista «Versiones» (ajustes dentro de la misma hoja) ──────────────────────
const SET_ROW = "relative flex items-center gap-2.5 h-12 pl-3 pr-1.5 bg-muted/40";
const SET_DIVIDER =
  "[&+&]:before:content-[''] [&+&]:before:absolute [&+&]:before:top-0 [&+&]:before:left-3 [&+&]:before:right-0 [&+&]:before:h-px [&+&]:before:bg-border/70";

function VersionBadge({ short, hex }: { short: string; hex: string }) {
  return (
    <span
      className="text-micro uppercase tracking-label px-1.5 py-0.5 rounded-full font-bold shrink-0"
      style={badgeStyle(hex)}
    >
      {short}
    </span>
  );
}

function SettingsGroupTitle({ children }: { children: ReactNode }) {
  return (
    <p className="px-1 pt-3 pb-1.5 text-caption uppercase tracking-label text-muted-foreground">
      {children}
    </p>
  );
}

// Fila activa: interruptor + asa para ordenar (solo el asa arrastra).
function SortableSettingRow({
  v,
  hex,
  onToggle,
}: {
  v: MergedVersion;
  hex: string;
  onToggle: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: v.id,
    animateLayoutChanges,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={
        SET_ROW +
        " " +
        SET_DIVIDER +
        (isDragging ? " z-20 rounded-xl shadow-[0_10px_24px_-8px_rgba(0,0,0,0.35)]" : "")
      }
    >
      <VersionBadge short={v.short} hex={hex} />
      <span className="flex-1 min-w-0 truncate text-footnote text-foreground">{v.label}</span>
      <Switch checked onCheckedChange={onToggle} aria-label={`Comparar ${v.short}`} />
      <span
        {...attributes}
        {...listeners}
        role="button"
        tabIndex={0}
        data-no-sheet-drag
        aria-label={`Ordenar ${v.short}`}
        style={{ touchAction: "none" }}
        className="grid place-items-center w-8 h-full shrink-0 cursor-grab active:cursor-grabbing text-muted-foreground/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-lg"
      >
        <GripVertical className="size-4" />
      </span>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────
export function VerseCompareSheet({
  open,
  onClose,
  book,
  chapter,
  verses,
  reference,
  currentVersion,
  language,
  onSelectVersion,
  onOpenParallel,
}: Props) {
  const qc = useQueryClient();
  const { availableVersions: rawAvailable } = useBibleVersionsConfig();
  // Respeta las preferencias del usuario (ocultas + orden), compartidas con el
  // selector principal y Lectura paralela.
  const versionPrefs = useMemo(() => loadVersionPrefs(), []);
  const availableVersions = useMemo(
    () => applyVersionPrefs(rawAvailable, versionPrefs),
    [rawAvailable, versionPrefs],
  );
  // Solo el idioma del usuario. Comparar es el vistazo rápido; para leer en
  // varios idiomas a la vez está Lectura paralela.
  const langVersions = useMemo(
    () => availableVersions.filter((v) => v.language === language),
    [availableVersions, language],
  );

  // Colores por versión: se leen (fuente de verdad compartida con "Idioma y
  // versión" y Lectura paralela) pero ya no se editan desde aquí.
  const userColors = useMemo<Record<string, string>>(() => loadPref(LS_VERSION_COLORS, {}), []);

  const [selectedIds, setSelectedIds] = useState<BibleVersionId[]>(() =>
    loadCompareVersions(language, langVersions, currentVersion),
  );

  const [results, setResults] = useState<VersionResult[]>([]);

  // El arrastre parte del asa (grip), así que puede activarse de inmediato con
  // un pequeño umbral de movimiento — sin long-press, se siente responsivo.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 80, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Activas (en el orden guardado por el usuario), acotadas a su idioma.
  // La versión que se lee va SIEMPRE (fija arriba, no se puede quitar).
  const activeIds = useMemo(() => {
    const inLang = selectedIds.filter((id) => langVersions.some((v) => v.id === id));
    const curInLang = langVersions.some((v) => v.id === currentVersion);
    return curInLang && !inLang.includes(currentVersion) ? [currentVersion, ...inLang] : inLang;
  }, [selectedIds, langVersions, currentVersion]);
  const hasCurrent = activeIds.includes(currentVersion);
  // La versión actual va fija arriba; el resto es lo reordenable.
  const restIds = useMemo(
    () => activeIds.filter((id) => id !== currentVersion),
    [activeIds, currentVersion],
  );
  const displayIds = hasCurrent ? [currentVersion, ...restIds] : restIds;
  // Las apagadas, en el orden de siempre (van debajo en «Versiones»).
  const offVersions = langVersions.filter(
    (v) => v.id !== currentVersion && !activeIds.includes(v.id),
  );
  const currentMeta = langVersions.find((v) => v.id === currentVersion);

  // Vista de la hoja: los textos o «Versiones» (elegir y ordenar). Se cambia
  // dentro de la MISMA hoja (sin abrir otra), deslizando como en Ajustes de iOS.
  const [view, setView] = useState<"compare" | "settings">("compare");
  const bodyRef = useRef<HTMLDivElement>(null);
  // Alto fijado mientras se está en «Versiones»: la hoja no crece ni encoge al
  // cambiar de vista ni al encender/apagar versiones.
  const [lockedH, setLockedH] = useState<number | null>(null);
  const firstView = useRef(true);
  useLayoutEffect(() => {
    if (firstView.current) {
      firstView.current = false;
      return;
    }
    const el = bodyRef.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const from = view === "settings" ? "28%" : "-28%";
    el.animate(
      [
        { transform: `translateX(${from})`, opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 300, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
    );
  }, [view]);
  function goTo(next: "compare" | "settings") {
    if (next === "settings") setLockedH(bodyRef.current?.offsetHeight ?? null);
    else setLockedH(null);
    setView(next);
  }

  // Clave por MEMBRESÍA (no por orden): reordenar no vuelve a pedir versículos.
  const activeKey = useMemo(() => [...activeIds].sort().join(","), [activeIds]);

  const resultOf = (id: BibleVersionId) => results.find((r) => r.versionId === id);

  // Al llegar la lista de versiones (o cambiar de idioma), relee lo elegido.
  useEffect(() => {
    if (langVersions.length === 0) return;
    setSelectedIds(loadCompareVersions(language, langVersions, currentVersion));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availableVersions.length, language]);

  const versesKey = [...verses].sort((a, b) => a - b).join(",");

  // Pide los versículos elegidos en cada versión activa.
  useEffect(() => {
    if (!open) return;
    const toLoad = activeIds
      .map((id) => langVersions.find((v) => v.id === id))
      .filter((v): v is MergedVersion => !!v);

    if (toLoad.length === 0) {
      setResults([]);
      return;
    }

    setResults(
      toLoad.map((v) => ({
        versionId: v.id,
        short: v.short,
        label: v.label,
        parts: [],
        loading: true,
      })),
    );

    toLoad.forEach((v) => {
      const nums = versesKey.split(",").map(Number);
      fetchVerses(qc, v.id, book, chapter, nums).then((parts) => {
        setResults((prev) =>
          prev.map((r) => (r.versionId === v.id ? { ...r, parts, loading: false } : r)),
        );
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, book, chapter, versesKey, activeKey]);

  function toggleVersion(id: BibleVersionId) {
    if (id === currentVersion) return; // la que se lee no se quita
    setSelectedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id];
      saveCompareVersions(language, next);
      return next;
    });
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oi = restIds.indexOf(active.id as BibleVersionId);
    const ni = restIds.indexOf(over.id as BibleVersionId);
    if (oi < 0 || ni < 0) return;
    const newRest = arrayMove(restIds, oi, ni);
    // Reconstruye el orden guardado: actual primero (si está), luego el resto.
    // De paso limpia ids de otros idiomas que hubieran quedado de antes.
    const next = hasCurrent ? [currentVersion, ...newRest] : newRest;
    saveCompareVersions(language, next);
    setSelectedIds(next);
  }

  // Hoja común: velo, asa arrastrable y salida animada.
  const sheet = useSheetExit(onClose);

  if (!open) return null;

  return (
    <BottomSheet
      sheet={sheet}
      zIndex="z-[100]"
      label="Comparar versiones"
      dock
      className="bg-card rounded-t-3xl overflow-hidden max-h-[86dvh]"
    >
      <SheetGrabber />
      <div
        ref={bodyRef}
        data-dock-body
        className="flex-1 min-h-0 flex flex-col"
        style={lockedH ? { height: `max(${lockedH}px, min(30rem, 78dvh))` } : undefined}
      >
        {view === "settings" ? (
          <>
            {/* ── Versiones: elegir y ordenar ─────────────────────────────── */}
            <div className="relative flex items-center justify-center h-10 px-3 shrink-0">
              <button
                onClick={() => goTo("compare")}
                className="absolute left-2 flex items-center gap-0.5 px-1.5 py-1 rounded-lg text-callout text-primary active:opacity-60 transition"
              >
                <ChevronLeft className="size-5" strokeWidth={2.4} />
                Atrás
              </button>
              <p className="text-callout font-semibold text-foreground">Versiones</p>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
              {hasCurrent && currentMeta && (
                <>
                  <SettingsGroupTitle>La que lees</SettingsGroupTitle>
                  <div className="rounded-2xl overflow-hidden">
                    <div className={SET_ROW + " pr-3"}>
                      <VersionBadge
                        short={currentMeta.short}
                        hex={getVersionHex(currentMeta.id, userColors)}
                      />
                      <span className="flex-1 min-w-0 truncate text-footnote text-foreground">
                        {currentMeta.label}
                      </span>
                      <span className="text-caption text-muted-foreground">Siempre</span>
                    </div>
                  </div>
                </>
              )}

              <SettingsGroupTitle>
                Comparar con{restIds.length > 0 ? ` · ${restIds.length}` : ""}
              </SettingsGroupTitle>
              {restIds.length === 0 ? (
                <p className="px-3 py-3 rounded-2xl bg-muted/40 text-footnote text-muted-foreground">
                  Enciende una versión de abajo para compararla.
                </p>
              ) : (
                <div className="rounded-2xl overflow-hidden">
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleDragEnd}
                    modifiers={[restrictToVerticalAxis]}
                    measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
                  >
                    <SortableContext items={restIds} strategy={verticalListSortingStrategy}>
                      {restIds.map((id) => {
                        const v = langVersions.find((x) => x.id === id);
                        if (!v) return null;
                        return (
                          <SortableSettingRow
                            key={id}
                            v={v}
                            hex={getVersionHex(id, userColors)}
                            onToggle={() => toggleVersion(id)}
                          />
                        );
                      })}
                    </SortableContext>
                  </DndContext>
                </div>
              )}
              {restIds.length > 1 && (
                <p className="px-1 pt-1.5 text-caption text-muted-foreground">
                  Arrastra para cambiar el orden en que salen.
                </p>
              )}

              {offVersions.length > 0 && (
                <>
                  <SettingsGroupTitle>Otras versiones</SettingsGroupTitle>
                  <div className="rounded-2xl overflow-hidden">
                    {offVersions.map((v) => (
                      <label
                        key={v.id}
                        className={SET_ROW + " " + SET_DIVIDER + " pr-3 cursor-pointer"}
                      >
                        <span className="opacity-60 shrink-0">
                          <VersionBadge short={v.short} hex={getVersionHex(v.id, userColors)} />
                        </span>
                        <span className="flex-1 min-w-0 truncate text-footnote text-muted-foreground">
                          {v.label}
                        </span>
                        <Switch
                          checked={false}
                          onCheckedChange={() => toggleVersion(v.id)}
                          aria-label={`Comparar ${v.short}`}
                        />
                      </label>
                    ))}
                  </div>
                </>
              )}
            </div>
          </>
        ) : (
          <>
            {/* ── Cabecera ────────────────────────────────────────────────── */}
            <div className="px-5 shrink-0 flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <span className="text-caption uppercase tracking-eyebrow text-primary font-medium">
                  Comparar versiones
                </span>
                <p className="text-footnote text-foreground font-medium mt-0.5 truncate">
                  {reference}
                </p>
              </div>
              <button
                type="button"
                onClick={() => goTo("settings")}
                aria-label="Elegir y ordenar versiones"
                className="icon-raised size-8 shrink-0 grid place-items-center rounded-full text-muted-foreground"
              >
                <SlidersHorizontal className="size-[15px]" strokeWidth={2.2} />
              </button>
              <SheetClose />
            </div>

            {/* ── Textos (actual arriba, luego en el orden elegido) ──────── */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pt-3 pb-2">
              {displayIds.length === 0 ? (
                <div className="mx-2 p-4 text-center text-label text-muted-foreground rounded-2xl bg-muted/20 ring-1 ring-border/50">
                  Elige versiones con el botón de ajustes para compararlas aquí.
                </div>
              ) : (
                displayIds.map((id) => {
                  const r = resultOf(id);
                  if (!r) return null;
                  return (
                    <VerseRow
                      key={id}
                      result={r}
                      hex={getVersionHex(id, userColors)}
                      isCurrent={id === currentVersion}
                      onSelect={() => {
                        onSelectVersion(id);
                        sheet.dismiss();
                      }}
                    />
                  );
                })
              )}
            </div>

            {/* ── Acceso a Lectura paralela (el modo amplio) ─────────────── */}
            <div className="px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2 shrink-0 border-t border-border/50">
              <button
                onClick={() => {
                  sheet.dismiss();
                  onOpenParallel(displayIds);
                }}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl bg-primary/10 ring-1 ring-primary/20 hover:bg-primary/15 active:scale-[0.99] transition text-left"
              >
                <div className="p-2 rounded-xl bg-primary/15 shrink-0">
                  <Columns2 className="size-4 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-footnote font-semibold text-foreground">Lectura paralela</p>
                  <p className="text-caption text-muted-foreground leading-tight">
                    Lee capítulos completos lado a lado
                  </p>
                </div>
                <ChevronRight className="size-4 text-primary shrink-0" />
              </button>
            </div>
          </>
        )}
      </div>
    </BottomSheet>
  );
}
