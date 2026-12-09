// Lectura paralela: una columna (o fila) con el capítulo en una versión,
// incluidos subrayados e interlineal.
import { useFontMetrics } from "@/hooks/useFontMetrics";
import { HAPTIC_SWITCH_ID } from "@/lib/haptics";
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import { readAnchor, restoreAnchor, type ScrollAnchor } from "@/lib/scroll-anchor";
import { ChevronLeft, ChevronRight, ChevronDown, BookOpen } from "lucide-react";
import { blockIndentEm, composeReaderBlocks, type ParagraphMap } from "@/lib/paragraphs";
import { badgeStyle } from "@/lib/version-colors";
import {
  type RGB,
  PRESET_HEX,
  isPresetColor,
  parseHL,
  getGroupPos,
  customHighlightStyle,
} from "@/lib/highlight-style";
import {
  BOOKS_BY_SLUG,
  getVersion,
  getVersionDir,
  bookInVersionCanon,
  type BibleVersionId,
  type Chapter,
} from "@/lib/bible";
import { type MergedVersion } from "@/hooks/useBibleVersionsConfig";
import { versionColor, canonEdges } from "@/lib/parallel-reading";
import { useTheme } from "@/components/ThemeProvider";
import { FootnotePopup, VerseText } from "@/components/reader/VerseText";

// Encabezado de sección: el parser combina un título con su rango/pasaje
// paralelo en líneas separadas ("Libro V\nSalmos 107–150"); la 2.ª en
// adelante va más pequeña y tenue, como en el lector.
function HeadingLines({ text }: { text: string }) {
  const [main, ...rest] = text.split("\n");
  return (
    <>
      {main}
      {rest.map((line, i) => (
        <span key={i} className="block font-normal text-[0.86em] opacity-75">
          {line}
        </span>
      ))}
    </>
  );
}

// ── Columna de una versión (modo columnas) ───────────────────────────────────
// Cada columna es su PROPIO scroller: las versiones se deslizan de forma
// independiente (no van atadas entre sí).
export function VersionColumn({
  meta,
  book,
  chapter,
  onChapterDelta,
  onOpenPicker,
  onChooseVersion,
  fontSize,
  fontStack,
  userColors,
  result,
  hlMap,
  isDark,
  pageBg,
  paraMap,
  isPrimary,
  showVersion,
  selected,
  onToggleVerse,
  anchor,
  onAnchor,
}: {
  meta: MergedVersion;
  book: string;
  chapter: number;
  /** Avanza/retrocede capítulo en esta columna (salta de libro en los bordes). */
  onChapterDelta: (delta: number) => void;
  /** Abre el selector de libro/capítulo de esta columna. */
  onOpenPicker: () => void;
  /** Abre el selector de VERSIÓN de esta columna (elegir/añadir/quitar/mover). */
  onChooseVersion: () => void;
  fontSize: number;
  fontStack: string;
  userColors: Record<string, string>;
  result: { data?: Chapter | null; isLoading: boolean; isError: boolean };
  hlMap: Map<number, string>;
  isDark: boolean;
  pageBg: RGB | null;
  paraMap: ParagraphMap | undefined;
  isPrimary: boolean;
  /** Etiqueta de versión en la cabecera: solo en tablet (columnas lado a lado).
   *  En móvil la versión ya la dicen los chips de arriba. */
  showVersion: boolean;
  /** Versículos seleccionados en esta columna (abren la hoja de subrayar). */
  selected: number[];
  onToggleVerse: (verse: number) => void;
  /** Dónde iba esta columna en ESTE capítulo (versículo + desfase), si consta. */
  anchor: ScrollAnchor | null;
  /** Al reposar el scroll: el versículo que queda arriba. */
  onAnchor: (a: ScrollAnchor) => void;
}) {
  // Posición propia de la columna: se restaura al montarse (p. ej. al volver
  // de Intercalado, o al reabrir con "Recordar") y al cambiar de capítulo sin
  // posición guardada empieza arriba. Se guarda en cada reposo del scroll.
  const scrollerRef = useRef<HTMLDivElement>(null);
  const locKey = `${meta.id}|${book}|${chapter}`;
  const ready = !!result.data && !result.isLoading;
  const restoredFor = useRef<string | null>(null);
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el || !ready || restoredFor.current === locKey) return;
    restoredFor.current = locKey;
    const a = anchorRef.current;
    if (a) return restoreAnchor(el, "data-pverse", a);
    el.scrollTop = 0;
  }, [locKey, ready]);
  const onAnchorRef = useRef(onAnchor);
  onAnchorRef.current = onAnchor;
  // Layout effect: su limpieza corre con el texto aún en el DOM, así un cambio
  // de modo justo tras desplazar guarda la posición (no se pierde el reposo).
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      t = undefined;
      const a = readAnchor(el, "data-pverse");
      if (a) onAnchorRef.current(a);
    };
    const onScroll = () => {
      clearTimeout(t);
      t = setTimeout(save, 250);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (t) {
        clearTimeout(t);
        save();
      }
    };
  }, []);

  const hex = versionColor(meta.id, userColors);
  const dir = getVersionDir(meta.id);
  const { atStart, atEnd } = canonEdges(meta.id, book, chapter);

  return (
    <div className="h-full w-full flex flex-col">
      {/* Cabecera de columna en 3 zonas balanceadas (grid 1fr·auto·1fr): la
          navegación "‹ Génesis 1 ›" queda SIEMPRE centrada y el selector de
          versión, compacto, a la derecha. Zonas de toque amplias y separadas.
          Va FUERA del scroller (no `sticky` dentro): en iOS una cabecera sticky
          dentro de un scroller se queda unos px por detrás al desplazar y el
          texto asoma por encima como una franja. */}
      <div
        // Sin barra de acento: la versión del lector ya va siempre en la
        // primera columna y la hoja de versiones la marca con "· actual".
        className="shrink-0 grid grid-cols-[1fr_auto_1fr] items-center gap-1 px-2 py-1.5 border-b border-border/40 bg-background"
      >
        {/* Selector de versión (izquierda, compacto). Solo en tablet. */}
        {showVersion ? (
          <button
            onClick={onChooseVersion}
            aria-label={
              isPrimary
                ? `Elegir versión (actual: ${meta.short})`
                : `Elegir versión (${meta.short})`
            }
            title="Elegir versión de esta columna"
            className="justify-self-start flex items-center gap-0.5 rounded-full active:opacity-60 transition-opacity shrink-0"
          >
            <span
              className="text-micro uppercase tracking-label px-2 py-0.5 rounded-full font-bold"
              style={badgeStyle(hex)}
            >
              {meta.short}
            </span>
            <ChevronDown className="size-3 text-muted-foreground" />
          </button>
        ) : (
          <span aria-hidden="true" />
        )}

        <ChapterNav
          book={book}
          chapter={chapter}
          atStart={atStart}
          atEnd={atEnd}
          onChapterDelta={onChapterDelta}
          onOpenPicker={onOpenPicker}
        />

        {/* Espaciador derecho (equilibra para centrar la navegación). */}
        <span aria-hidden="true" />
      </div>
      {/* max-w para una medida de línea cómoda en tablets anchas. */}
      <div ref={scrollerRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
        <div className="px-5 pt-4 pb-28 mx-auto w-full max-w-[40rem]">
          <ChapterBody
            versionId={meta.id}
            book={book}
            chapter={chapter}
            fontSize={fontSize}
            fontStack={fontStack}
            dir={dir}
            result={result}
            hlMap={hlMap}
            isDark={isDark}
            pageBg={pageBg}
            paraMap={paraMap}
            selected={selected}
            onToggleVerse={onToggleVerse}
          />
        </div>
      </div>
    </div>
  );
}

// ── Navegación "‹ Libro cap ›" ──────────────────────────────────────────────
// La misma en la cabecera de cada columna y en la fila del Intercalado, para
// que el libro y el capítulo estén siempre en el mismo sitio y se vean igual.
export function ChapterNav({
  book,
  chapter,
  atStart,
  atEnd,
  onChapterDelta,
  onOpenPicker,
}: {
  book: string;
  chapter: number;
  atStart: boolean;
  atEnd: boolean;
  onChapterDelta: (delta: number) => void;
  /** Abre el selector de libro (y luego capítulo). */
  onOpenPicker: () => void;
}) {
  const bookMeta = BOOKS_BY_SLUG[book];
  return (
    <div className="flex items-center justify-center gap-1 min-w-0">
      <button
        onClick={() => onChapterDelta(-1)}
        disabled={atStart}
        aria-label="Capítulo anterior"
        className="grid place-items-center size-8 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60 disabled:opacity-30 disabled:pointer-events-none transition-colors shrink-0"
      >
        <ChevronLeft className="size-5" />
      </button>
      <button
        onClick={onOpenPicker}
        className="min-w-0 flex items-center justify-center px-2.5 py-1.5 rounded-lg hover:bg-muted/50 active:opacity-70 transition"
        title="Elegir libro y capítulo"
      >
        <span className="text-footnote font-semibold truncate">
          {bookMeta?.name ?? book} <span className="text-primary">{chapter}</span>
        </span>
      </button>
      <button
        onClick={() => onChapterDelta(1)}
        disabled={atEnd}
        aria-label="Capítulo siguiente"
        className="grid place-items-center size-8 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60 disabled:opacity-30 disabled:pointer-events-none transition-colors shrink-0"
      >
        <ChevronRight className="size-5" />
      </button>
    </div>
  );
}

// ── Texto de un capítulo con su estructura real (párrafos + poesía) ───────────
// Reusa `composeReaderBlocks`, la misma composición que el lector: párrafos con
// sangría de primera línea, líneas poéticas con sangría francesa y encabezados
// de sección. Bandera derecha (sin justificar), igual que el modo Lectura.
function ChapterBody({
  versionId,
  book,
  chapter,
  fontSize,
  fontStack,
  dir,
  result,
  hlMap,
  isDark,
  pageBg,
  paraMap,
  selected,
  onToggleVerse,
}: {
  versionId: BibleVersionId;
  book: string;
  chapter: number;
  fontSize: number;
  fontStack: string;
  dir: "ltr" | "rtl";
  result: { data?: Chapter | null; isLoading: boolean; isError: boolean };
  hlMap: Map<number, string>;
  isDark: boolean;
  pageBg: RGB | null;
  paraMap: ParagraphMap | undefined;
  selected: number[];
  onToggleVerse: (verse: number) => void;
}) {
  const { redLetters } = useTheme();
  const fontMetrics = useFontMetrics(fontStack);
  const [footnote, setFootnote] = useState<{ number: number; text: string } | null>(null);
  if (!bookInVersionCanon(versionId, book)) {
    return <Unavailable text="Este libro no está en esta versión." />;
  }
  if (result.isLoading) {
    return <ColumnSkeleton />;
  }
  if (result.isError || !result.data || result.data.verses.length === 0) {
    return <Unavailable text="No se pudo cargar esta versión." />;
  }

  const chap = result.data;
  const lang = getVersion(versionId)?.language ?? "es";
  const blocks = composeReaderBlocks({
    verses: chap.verses,
    headings: chap.headings,
    chapterParas: chap.paras,
    book,
    chapter,
    paraMap,
  });

  return (
    <div
      dir={dir}
      lang={lang}
      style={{
        fontFamily: fontStack,
        fontSize: `${fontSize}px`,
        lineHeight: 1.85,
        textAlign: dir === "rtl" ? "right" : "start",
      }}
      className="text-foreground"
    >
      {blocks.map((b, i) => (
        <Fragment key={b.verses[0].v}>
          {b.heading != null && (
            <div className="text-center text-[0.82em] font-semibold text-muted-foreground/70 mt-[1.1em] mb-[0.5em]">
              <HeadingLines text={b.heading} />
            </div>
          )}
          <div
            style={{
              ...(b.style === "p"
                ? { textIndent: i === 0 || b.heading != null ? undefined : "1.4em" }
                : {
                    paddingInlineStart: `${blockIndentEm(b.style)}em`,
                    textIndent: "-1.1em",
                  }),
              // Cambio de estrofa: línea en blanco antes, como en el lector.
              ...(b.heading == null && i > 0 && chap.stanzas?.includes(b.verses[0].v)
                ? { marginTop: "0.9em" }
                : {}),
            }}
          >
            {b.verses.map((v) => {
              const stored = hlMap.get(v.v);
              const hl = stored ? parseHL(stored) : null;
              const hlStyle = hl
                ? customHighlightStyle(
                    isPresetColor(hl.color) ? PRESET_HEX[hl.color] : hl.color,
                    hl.style,
                    isDark,
                    getGroupPos(v.v, hlMap),
                    pageBg ?? undefined,
                    blockIndentEm(b.style),
                    false,
                    fontMetrics,
                  )
                : undefined;
              const isSel = selected.includes(v.v);
              const isBg = hl?.style === "bg";
              // Tocar un versículo lo selecciona (hoja de subrayar). Seleccionado:
              // subrayado punteado, en línea, sin mover el texto.
              return (
                <Fragment key={v.v}>
                  <label
                    htmlFor={HAPTIC_SWITCH_ID}
                    data-pverse={v.v}
                    onClick={() => onToggleVerse(v.v)}
                    className="cursor-pointer"
                    style={{
                      // «Bloque»: la caja va en el versículo ENTERO, con su
                      // número dentro. En el span interior el número quedaba
                      // suelto encima de la caja, con una línea en blanco.
                      ...(isBg ? hlStyle : {}),
                      ...(isSel
                        ? {
                            textDecorationLine: "underline",
                            textDecorationStyle: "dotted",
                            textDecorationColor: "var(--primary)",
                            textDecorationThickness: "2px",
                            textUnderlineOffset: "0.28em",
                          }
                        : {}),
                    }}
                  >
                    <sup className="text-[0.62em] font-sans font-bold text-primary align-super select-none me-[2px]">
                      {v.v}
                    </sup>
                    <span style={isBg ? undefined : hlStyle}>
                      <VerseText
                        text={v.t}
                        footnotes={chap.footnotes?.[v.v]}
                        onFootnote={(number, text) => setFootnote({ number, text })}
                        marks={chap.marks?.[v.v]}
                        redLetters={redLetters}
                        breaks={chap.breaks?.[v.v]}
                        labels={chap.labels?.[v.v]}
                        indent={{ base: blockIndentEm(b.style), prose: true }}
                      />
                    </span>
                  </label>{" "}
                </Fragment>
              );
            })}
          </div>
        </Fragment>
      ))}
      {footnote && (
        <FootnotePopup
          number={footnote.number}
          text={footnote.text}
          onClose={() => setFootnote(null)}
        />
      )}
    </div>
  );
}

// ── Intercalado por versículo ────────────────────────────────────────────────
export function Interlinear({
  metas,
  book,
  fontSize,
  fontStack,
  userColors,
  results,
}: {
  metas: MergedVersion[];
  book: string;
  fontSize: number;
  fontStack: string;
  userColors: Record<string, string>;
  results: Array<{ data?: Chapter | null; isLoading: boolean; isError: boolean }>;
}) {
  const { redLetters } = useTheme();
  const [footnote, setFootnote] = useState<{ number: number; text: string } | null>(null);
  // Unión de números de versículo presentes en cualquiera de las versiones.
  const verseNums = useMemo(() => {
    const set = new Set<number>();
    results.forEach((r) => r.data?.verses.forEach((v) => set.add(v.v)));
    return [...set].sort((a, b) => a - b);
  }, [results]);

  const anyLoading = results.some((r) => r.isLoading);
  if (verseNums.length === 0 && anyLoading) {
    return (
      <div className="pt-4 space-y-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="space-y-2">
            <div className="h-3 w-8 rounded bg-muted/50 animate-pulse" />
            <div className="h-4 rounded bg-muted/40 animate-pulse" />
            <div className="h-4 w-4/5 rounded bg-muted/40 animate-pulse" />
          </div>
        ))}
      </div>
    );
  }

  // Encabezado de sección tomado de la primera versión que lo tenga en ese verso.
  function headingFor(n: number): string | null {
    for (const r of results) {
      const h = r.data?.headings?.[n];
      if (h) return h;
    }
    return null;
  }

  return (
    <div className="pt-1">
      {verseNums.map((n) => {
        const heading = headingFor(n);
        return (
          <div
            key={n}
            data-verse={n}
            className="py-3 border-b border-border/40 last:border-b-0 scroll-mt-14"
          >
            {heading && (
              <div
                className="text-center text-footnote font-semibold text-muted-foreground/70 mb-2"
                style={{ fontFamily: fontStack }}
              >
                <HeadingLines text={heading} />
              </div>
            )}
            <div className="flex items-center gap-2 mb-2">
              <span className="grid place-items-center min-w-[20px] h-5 px-1.5 rounded-md bg-muted text-foreground text-label font-bold tabular-nums">
                {n}
              </span>
            </div>
            <div className="space-y-2.5">
              {metas.map((meta, i) => {
                const hex = versionColor(meta.id, userColors);
                const dir = getVersionDir(meta.id);
                const lang = meta.language;
                const inCanon = bookInVersionCanon(meta.id, book);
                const verse = results[i]?.data?.verses.find((v) => v.v === n);
                return (
                  <div key={meta.id} className="grid grid-cols-[52px_1fr] gap-2.5 items-start">
                    <span
                      className="justify-self-start mt-[3px] text-micro uppercase tracking-label px-1.5 py-1 rounded-md font-extrabold"
                      style={badgeStyle(hex)}
                    >
                      {meta.short}
                    </span>
                    {inCanon && verse ? (
                      <span
                        dir={dir}
                        lang={lang}
                        className="ps-3 border-s-2 text-foreground"
                        style={{
                          fontFamily: fontStack,
                          borderInlineStartColor: hex,
                          fontSize: `${dir === "rtl" ? fontSize + 2 : fontSize - 1}px`,
                          lineHeight: dir === "rtl" ? 1.9 : 1.7,
                          textAlign: dir === "rtl" ? "right" : "start",
                        }}
                      >
                        <VerseText
                          text={verse.t}
                          footnotes={results[i]?.data?.footnotes?.[n]}
                          onFootnote={(number, text) => setFootnote({ number, text })}
                          marks={results[i]?.data?.marks?.[n]}
                          redLetters={redLetters}
                          breaks={results[i]?.data?.breaks?.[n]}
                          labels={results[i]?.data?.labels?.[n]}
                        />
                      </span>
                    ) : (
                      <span className="ps-3 border-s-2 border-dashed border-border text-footnote italic text-muted-foreground">
                        {inCanon ? "— no disponible —" : "— no está en esta versión —"}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      {footnote && (
        <FootnotePopup
          number={footnote.number}
          text={footnote.text}
          onClose={() => setFootnote(null)}
        />
      )}
    </div>
  );
}

function Unavailable({ text }: { text: string }) {
  return (
    <div className="mt-8 mx-auto max-w-[16rem] rounded-2xl border border-border bg-card px-4 py-5 text-center">
      <BookOpen className="mx-auto size-5 text-muted-foreground" />
      <p className="mt-2 text-footnote text-muted-foreground">{text}</p>
    </div>
  );
}

function ColumnSkeleton() {
  const bar = "rounded bg-muted/40 animate-pulse";
  return (
    <div aria-hidden="true" className="space-y-[0.6em]">
      {["100%", "92%", "70%", "100%", "85%", "60%", "96%", "78%"].map((w, i) => (
        <div key={i} className={`${bar} h-[0.85em]`} style={{ width: w }} />
      ))}
    </div>
  );
}
