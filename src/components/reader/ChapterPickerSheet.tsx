import { ChevronLeft, ChevronRight } from "lucide-react";
import { BOOKS_BY_SLUG, type BookMeta } from "@/lib/bible";
import { useSheetExit } from "@/hooks/useSheetExit";
import { BottomSheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";

// Selector rápido de CAPÍTULOS: parrilla del libro + progreso de lectura +
// saltos al libro anterior/siguiente. Lo usan el lector (pastilla inferior y
// tras elegir libro) y la lectura paralela (cabecera de cada columna), así que
// no navega: avisa con `onPick` y cada sitio decide qué hacer.

type Props = {
  /** Slug del libro cuya parrilla se muestra. */
  book: string;
  /** Capítulo marcado como actual (null = ninguno, p. ej. otro libro). */
  activeChapter: number | null;
  /** Progreso del libro (de reading-stats), para marcar los capítulos leídos. */
  progress?: { chaptersRead: number; readChaptersList?: number[] };
  /** Libros en orden canónico (de la versión), para anterior/siguiente. */
  books: BookMeta[];
  onPick: (book: string, chapter: number) => void;
  /** Volver al selector de libros (flecha a la izquierda del título). */
  onBack?: () => void;
  onClose: () => void;
};

export function ChapterPickerSheet({
  book,
  activeChapter,
  progress,
  books,
  onPick,
  onBack,
  onClose,
}: Props) {
  // Cierre animado; al elegir, el lector navega YA y la hoja baja a la vez.
  const sheet = useSheetExit(onClose);
  const { dismiss } = sheet;
  const cpMeta = BOOKS_BY_SLUG[book];
  if (!cpMeta) return null;
  const cpReadSet = new Set<number>(progress?.readChaptersList ?? []);
  const cpReadCount = progress?.chaptersRead ?? 0;
  const cpPct = cpReadCount > 0 ? Math.round((cpReadCount / cpMeta.chapters) * 100) : 0;
  const cpIdx = books.findIndex((b) => b.slug === book);
  const cpNextBook = cpIdx >= 0 && cpIdx < books.length - 1 ? books[cpIdx + 1] : null;
  const cpPrevBook = cpIdx > 0 ? books[cpIdx - 1] : null;
  const pick = (slug: string, ch: number) => {
    onPick(slug, ch);
    dismiss();
  };

  return (
    <BottomSheet
      sheet={sheet}
      label={`${cpMeta.name} · capítulos`}
      className="bg-card rounded-t-3xl px-5 pt-0"
      style={{ paddingBottom: "max(env(safe-area-inset-bottom), 1.25rem)" }}
    >
      <SheetGrabber className="-mx-5" />
      <div className="mb-4">
        {/* Título centrado entre "volver a los libros" y cerrar. */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          {onBack ? (
            <button
              // A otra hoja: solo baja el panel, el velo se queda.
              onClick={() => dismiss(onBack, { keepScrim: true })}
              className="justify-self-start p-1.5 -ml-1.5 rounded-full hover:bg-muted"
              aria-label="Volver a los libros"
            >
              <ChevronLeft className="size-4" />
            </button>
          ) : (
            <span aria-hidden="true" />
          )}
          <span className="text-caption uppercase tracking-eyebrow text-primary text-center truncate">
            {cpMeta.name} · Capítulo
          </span>
          <SheetClose className="justify-self-end" />
        </div>
        {/* Progreso del libro (solo si hay lectura, para no recargar). */}
        {cpReadCount > 0 && (
          <div className="mt-2.5 flex items-center gap-2">
            <span className="text-caption font-semibold text-primary tabular-nums">{cpPct}%</span>
            <div className="flex-1 h-[3px] rounded-full bg-primary/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-primary transition-all duration-700"
                style={{ width: `${cpPct}%` }}
              />
            </div>
            <span className="text-2xs text-muted-foreground tabular-nums shrink-0">
              {cpReadCount}/{cpMeta.chapters} cap.
            </span>
          </div>
        )}
      </div>
      <div className="grid grid-cols-6 gap-2 max-h-[55dvh] overflow-y-auto overscroll-contain -mx-1 px-1 pt-1 pb-1">
        {Array.from({ length: cpMeta.chapters }, (_, i) => i + 1).map((n) => {
          const active = n === activeChapter;
          // Capítulo ya leído (y no el actual), INCLUIDO el último
          // completado: antes se excluía y, estando en otro capítulo, se
          // veía como no leído. Mismo estilo que /biblia/$book.
          const isRead = !active && cpReadSet.has(n);
          return (
            <button
              key={n}
              onClick={() => {
                if (active) dismiss();
                else pick(book, n);
              }}
              aria-current={active ? "true" : undefined}
              className={
                "aspect-square rounded-xl text-sm font-semibold tabular-nums ring-1 transition " +
                (active
                  ? "bg-primary/15 text-primary ring-2 ring-primary/55"
                  : isRead
                    ? "chapter-read ring-transparent"
                    : "bg-background text-foreground ring-border hover:ring-primary/50 hover:text-primary")
              }
            >
              {n}
            </button>
          );
        })}
      </div>
      {(cpPrevBook || cpNextBook) && (
        <div className="mt-4 flex items-center justify-between gap-2">
          {cpPrevBook ? (
            <button
              onClick={() => pick(cpPrevBook.slug, cpPrevBook.chapters)}
              className="inline-flex items-center gap-1 px-3 h-9 rounded-full text-xs font-medium ring-1 ring-border bg-background text-muted-foreground hover:text-foreground transition min-w-0"
            >
              <ChevronLeft className="size-3.5 shrink-0" />
              <span className="truncate">{cpPrevBook.name}</span>
            </button>
          ) : (
            <span />
          )}
          {cpNextBook ? (
            <button
              onClick={() => pick(cpNextBook.slug, 1)}
              className="inline-flex items-center gap-1 px-3 h-9 rounded-full text-xs font-medium ring-1 ring-primary/40 bg-primary/10 text-primary transition min-w-0"
            >
              <span className="truncate">{cpNextBook.name}</span>
              <ChevronRight className="size-3.5 shrink-0" />
            </button>
          ) : (
            <span />
          )}
        </div>
      )}
    </BottomSheet>
  );
}
