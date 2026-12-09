import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { useSheetExit } from "@/hooks/useSheetExit";
import { BottomSheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";
import { booksForVersion, type BibleVersionId, type BookMeta } from "@/lib/bible";
import { BOOK_SECTIONS, sectionForBook } from "@/lib/book-sections";
import {
  BookSearchField,
  BookSectionHeader,
  BookTileContent,
  SectionChip,
  TestamentTabs,
} from "@/components/books/BookPickerParts";
import { bookTileProps } from "@/lib/book-tile";

// Selector de libros DENTRO del lector: mismas secciones de color, vidrio y
// chips que la pestaña Biblia. Contiene TODA la Biblia (pestañas AT/NT + la
// búsqueda cruza ambos), así desde Génesis se llega al NT en un toque sin salir
// del capítulo que se lee. Se monta solo mientras está abierto.

type Props = {
  /** Slug del libro que se está leyendo. */
  currentBook: string;
  version: BibleVersionId;
  /** Capítulos leídos por libro (para "12/50 cap." y el check de completo). */
  chaptersReadBySlug: Record<string, number>;
  onClose: () => void;
  /** Libro elegido: el lector decide si va directo o abre el selector de capítulos. */
  onPick: (book: BookMeta) => void;
};

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const secAnchor = (id: string) => `book-sec-${id}`;

/** Alto de margen bajo el borde superior de la lista para el scroll-spy. */
const SPY_LINE = 16;

// Ficha estable (memo): el scroll-spy cambia el chip activo a menudo y no debe
// volver a pintar las 66 fichas. Mismas piezas que la pestaña Biblia.
const BookRow = memo(function BookRow({
  b,
  active,
  read,
  query,
  onPick,
}: {
  b: BookMeta;
  active: boolean;
  read: number;
  query: string;
  onPick: (book: BookMeta) => void;
}) {
  return (
    <button
      onClick={() => onPick(b)}
      aria-current={active ? "true" : undefined}
      {...bookTileProps(b, { active, read })}
    >
      <BookTileContent book={b} read={read} active={active} query={query} />
    </button>
  );
});

export function BookPickerSheet({
  currentBook,
  version,
  chaptersReadBySlug,
  onClose,
  onPick,
}: Props) {
  // Cierre animado. Si el libro lleva a la parrilla de capítulos, solo baja el
  // panel (el velo se queda: la hoja de capítulos trae el mismo); si entra
  // directo (libro de un capítulo), baja todo y se navega al terminar.
  const sheet = useSheetExit(onClose);
  const { dismiss } = sheet;
  const pick = useCallback(
    (b: BookMeta) =>
      dismiss(() => onPick(b), { keepScrim: b.slug === currentBook || b.chapters > 1 }),
    [dismiss, onPick, currentBook],
  );
  const available = booksForVersion(version);
  const currentTestament =
    available.find((b) => b.slug === currentBook)?.testament === "nt" ? "nt" : "ot";
  const [tab, setTab] = useState<"ot" | "nt">(currentTestament);
  const [query, setQuery] = useState("");
  // Sección activa del índice de chips (scroll-spy, como en la pestaña Biblia).
  const [sec, setSec] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const chipsRef = useRef<HTMLDivElement | null>(null);
  // Mientras dura el scroll suave de un salto, el scroll-spy no manda.
  const jumpLock = useRef<string | null>(null);
  const jumpTimer = useRef<number | undefined>(undefined);

  const q = norm(query.trim());
  const searching = q.length > 0;
  const matches = (b: BookMeta) => !q || norm(b.name).includes(q) || norm(b.abbr).includes(q);
  const searchResults = available.filter(matches);
  const tabSections = BOOK_SECTIONS.map((s) => ({
    section: s,
    books: available.filter(
      (b) => b.testament === tab && b.order >= s.min && b.order <= s.max && matches(b),
    ),
  })).filter((g) => g.books.length > 0);

  // Chip tocado: se marca al instante y se queda hasta que termina el salto.
  const jumpTo = (id: string) => {
    jumpLock.current = id;
    setSec(id);
    window.clearTimeout(jumpTimer.current);
    jumpTimer.current = window.setTimeout(() => (jumpLock.current = null), 1200);
    document.getElementById(secAnchor(id))?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Al abrir (o cambiar de pestaña) arranca en la sección del libro que se lee
  // si es de ese testamento; si no, arriba.
  useEffect(() => {
    const box = scrollRef.current;
    if (!box || searching) return;
    box.scrollTop = 0;
    if (tab !== currentTestament) return;
    const target = box.querySelector<HTMLElement>(
      `[data-book-sec="${sectionForBook(currentBook).id}"]`,
    );
    // getBoundingClientRect (no offsetTop: el offsetParent es la capa fija).
    if (target) {
      box.scrollTop = Math.max(
        0,
        target.getBoundingClientRect().top - box.getBoundingClientRect().top - 8,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  // Scroll-spy: activa la sección cuyo encabezado ya llegó arriba de la lista.
  useEffect(() => {
    if (searching) {
      setSec(null);
      return;
    }
    const box = scrollRef.current;
    if (!box) return;
    const compute = () => {
      if (jumpLock.current) return;
      const anchors = Array.from(box.querySelectorAll<HTMLElement>("[data-book-sec]"));
      if (anchors.length === 0) return;
      const line = box.getBoundingClientRect().top + SPY_LINE;
      let current = anchors[0].dataset.bookSec ?? null;
      for (const a of anchors) {
        if (a.getBoundingClientRect().top <= line) current = a.dataset.bookSec ?? current;
      }
      // Al fondo, las últimas secciones nunca suben hasta la línea.
      if (box.scrollTop + box.clientHeight >= box.scrollHeight - 4) {
        current = anchors[anchors.length - 1].dataset.bookSec ?? current;
      }
      setSec((prev) => (prev === current ? prev : current));
    };
    let raf = requestAnimationFrame(compute);
    const onScroll = () => {
      // Durante un salto, cada evento alarga el bloqueo: se suelta cuando el
      // scroll suave termina de verdad (300ms sin eventos).
      if (jumpLock.current) {
        window.clearTimeout(jumpTimer.current);
        jumpTimer.current = window.setTimeout(() => (jumpLock.current = null), 300);
        return;
      }
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(compute);
    };
    box.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      box.removeEventListener("scroll", onScroll);
    };
  }, [tab, searching]);

  // El chip activo siempre visible en la fila horizontal.
  useEffect(() => {
    const row = chipsRef.current;
    const chip = row?.querySelector<HTMLElement>(`[data-chip="${sec}"]`);
    if (!row || !chip) return;
    const left = chip.offsetLeft - row.clientWidth / 2 + chip.clientWidth / 2;
    row.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
  }, [sec]);

  useEffect(() => () => window.clearTimeout(jumpTimer.current), []);

  const renderRow = (b: BookMeta) => (
    <BookRow
      key={b.slug}
      b={b}
      active={b.slug === currentBook}
      read={chaptersReadBySlug[b.slug] ?? 0}
      query={searching ? query : ""}
      onPick={pick}
    />
  );

  return (
    // Hoja de VIDRIO (.verse-sheet) + .glass-surface: los bg-card de dentro
    // toman el mismo material que en la pestaña Biblia.
    <BottomSheet
      sheet={sheet}
      label="Elegir libro"
      className="glass-surface verse-sheet sheet-solid max-h-[85dvh]"
    >
      <SheetGrabber />
      <div className="px-5 pb-2 shrink-0">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-2 text-caption uppercase tracking-eyebrow-wide font-semibold text-primary">
            <span className="w-3.5 h-px bg-current opacity-60" />
            Elegir libro
          </span>
          <SheetClose />
        </div>
        <div className="mt-3">
          <BookSearchField
            value={query}
            onChange={setQuery}
            size="sm"
            icon={<Search className="size-4" />}
          />
        </div>
        {!searching && (
          <div className="mt-2.5">
            <TestamentTabs
              value={tab}
              onChange={setTab}
              size="sm"
              counts={{
                ot: available.filter((b) => b.testament === "ot").length,
                nt: available.filter((b) => b.testament === "nt").length,
              }}
            />
          </div>
        )}
        {/* Índice de salto: en la cabecera fija (como en la pestaña Biblia),
              no pegado dentro de la lista — ahí necesitaba un fondo propio que
              se veía como una franja plana sobre el vidrio. */}
        {!searching && (
          <div
            ref={chipsRef}
            className="-mx-5 px-5 pt-2.5 pb-1 flex gap-[7px] overflow-x-auto no-scrollbar"
          >
            {tabSections.map(({ section: s }) => (
              <SectionChip
                key={s.id}
                section={s}
                active={sec === s.id}
                onClick={() => jumpTo(s.id)}
              />
            ))}
          </div>
        )}
      </div>

      <div
        ref={scrollRef}
        className="overflow-y-auto overscroll-contain px-5 pt-1 pb-[max(env(safe-area-inset-bottom),1.25rem)]"
      >
        {searching ? (
          searchResults.length > 0 ? (
            <div className="grid grid-cols-2 gap-2 pt-1">{searchResults.map(renderRow)}</div>
          ) : (
            <p className="text-center text-footnote text-muted-foreground py-10">
              Sin resultados. Prueba con el nombre completo o la abreviatura.
            </p>
          )
        ) : (
          tabSections.map(({ section: s, books }) => (
            <div key={s.id} id={secAnchor(s.id)} data-book-sec={s.id} className="mb-2 scroll-mt-2">
              <BookSectionHeader section={s} count={books.length} />
              <div className="grid grid-cols-2 gap-2">{books.map(renderRow)}</div>
            </div>
          ))
        )}
      </div>
    </BottomSheet>
  );
}
