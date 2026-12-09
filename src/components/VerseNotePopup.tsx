import { useEffect, useRef, useState, type ReactNode, type MouseEvent } from "react";
import { useOpenPassage } from "@/hooks/useOpenPassage";
import { X, Pencil, ArrowRight } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { listVerseNotes, fetchApiChapter } from "@/lib/bible.functions";
import { reportFums } from "@/lib/fums";
import { findBibleRefs, linkifyBibleRefsInDom, BIBLE_REF_LINK_CLASS } from "@/lib/bible-refs";
import { loadChapter, refLabel, getVersion, BOOKS_BY_SLUG } from "@/lib/bible";
import { useTheme } from "@/components/ThemeProvider";
import { quoteScripture } from "@/lib/utils";

interface Props {
  book: string;
  chapter: number;
  verse: number;
  reference: string;
  verseText: string;
  onClose: () => void;
  onEdit: () => void;
}

/** Renders plain-text note content, turning detected Bible references into tappable buttons. */
function renderTextWithRefs(text: string) {
  const matches = findBibleRefs(text);
  if (matches.length === 0) return text;

  const nodes: ReactNode[] = [];
  let cursor = 0;
  matches.forEach((m, i) => {
    if (m.index > cursor) nodes.push(text.slice(cursor, m.index));
    nodes.push(
      <button
        key={i}
        type="button"
        data-bible-ref="1"
        data-book={m.book}
        data-chapter={m.chapter}
        data-verse={m.verse ?? ""}
        data-verse-end={m.verseEnd ?? ""}
        className={BIBLE_REF_LINK_CLASS}
      >
        {m.text}
      </button>,
    );
    cursor = m.index + m.text.length;
  });
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

export function VerseNotePopup({
  book,
  chapter,
  verse,
  reference,
  verseText,
  onClose,
  onEdit,
}: Props) {
  const [note, setNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const listFn = useServerFn(listVerseNotes);
  const fetchApiChapterFn = useServerFn(fetchApiChapter);
  const { open: openPassage } = useOpenPassage();
  const htmlRef = useRef<HTMLDivElement>(null);
  const { version } = useTheme();

  const [previewRef, setPreviewRef] = useState<{
    book: string;
    chapter: number;
    verse?: number;
    verseEnd?: number;
  } | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    setPreviewRef(null);
    listFn({ data: { book, chapter, verse } })
      .then((rows) => setNote(rows[0]?.note ?? null))
      .catch(() => setNote(null))
      .finally(() => setLoading(false));
  }, [book, chapter, verse]);

  // Turn any "Juan 3:16"-style references inside the saved HTML note into
  // tappable links once it's rendered into the DOM. Runs after every render
  // (no dep array) because React re-applies dangerouslySetInnerHTML — wiping
  // our injected <button> elements — whenever this component re-renders for
  // an unrelated reason (e.g. the preview card's own state changing).
  // linkifyBibleRefsInDom no-ops once links already exist, so this is cheap.
  useEffect(() => {
    if (loading || !note || !note.startsWith("<") || !htmlRef.current) return;
    linkifyBibleRefsInDom(htmlRef.current);
  });

  // Load the referenced verse(s)' text for the preview card whenever a
  // reference is tapped (chapter-only refs preview verse 1 as a sample; a
  // range like "3:3-4" pulls every verse in the range and joins them).
  // `stale` guards against an older, still-in-flight request overwriting the
  // preview after the user has already closed it or tapped a newer reference.
  useEffect(() => {
    if (!previewRef) {
      setPreviewText(null);
      return;
    }
    let stale = false;
    setPreviewLoading(true);
    setPreviewText(null);

    const startVerse = previewRef.verse ?? 1;
    const endVerse = previewRef.verseEnd ?? startVerse;
    const vMeta = getVersion(version);
    const versesPromise =
      vMeta?.apiSource === "apibible" && vMeta.apiBibleId
        ? fetchApiChapterFn({
            data: {
              bibleId: vMeta.apiBibleId,
              bookOrder: BOOKS_BY_SLUG[previewRef.book]?.order ?? 0,
              chapter: previewRef.chapter,
            },
          }).then((ch) => {
            reportFums(ch.fums);
            return ch.verses;
          })
        : loadChapter(version, previewRef.book, previewRef.chapter).then((ch) => ch?.verses ?? []);

    versesPromise
      .then((verses) => {
        const picked = verses.filter((v) => v.v >= startVerse && v.v <= endVerse);
        if (!stale) setPreviewText(picked.length > 0 ? picked.map((v) => v.t).join(" ") : null);
      })
      .catch(() => {
        if (!stale) setPreviewText(null);
      })
      .finally(() => {
        if (!stale) setPreviewLoading(false);
      });

    return () => {
      stale = true;
    };
  }, [previewRef, version]);

  function handleRefTap(e: MouseEvent) {
    const target = (e.target as HTMLElement).closest<HTMLElement>("[data-bible-ref]");
    if (!target) return;
    const {
      book: refBook,
      chapter: refChapter,
      verse: refVerse,
      verseEnd: refVerseEnd,
    } = target.dataset;
    if (!refBook || !refChapter) return;
    setPreviewRef({
      book: refBook,
      chapter: Number(refChapter),
      verse: refVerse ? Number(refVerse) : undefined,
      verseEnd: refVerseEnd ? Number(refVerseEnd) : undefined,
    });
  }

  function confirmGoToRef() {
    if (!previewRef) return;
    onClose();
    // Enlace dentro de una nota = salto: la lectura queda en su pestaña.
    openPassage({ book: previewRef.book, chapter: previewRef.chapter, verse: previewRef.verse });
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center px-4" onClick={onClose}>
      {/* Backdrop */}
      <div className="sheet-scrim absolute inset-0" />

      {/* Card */}
      <div
        className="relative w-full max-w-[390px] bg-card rounded-2xl shadow-xl p-5 animate-float-up flex flex-col"
        style={{ maxHeight: "72vh" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-2 flex-shrink-0">
          <span className="text-caption uppercase tracking-eyebrow font-medium text-primary">
            {reference}
          </span>
          <button onClick={onClose} className="p-1 rounded-full hover:bg-muted transition">
            <X className="size-4 text-muted-foreground" />
          </button>
        </div>

        {/* Verse text */}
        <p className="text-footnote italic text-foreground/70 leading-snug mb-3 line-clamp-3 flex-shrink-0">
          {quoteScripture(verseText)}
        </p>

        {/* Separator */}
        <div className="h-px bg-border mb-3 flex-shrink-0" />

        {/* Note content — scrollable */}
        <div className="overflow-y-auto flex-1 min-h-0">
          {loading ? (
            <div className="space-y-2">
              <div className="h-3 bg-muted/60 rounded animate-pulse w-full" />
              <div className="h-3 bg-muted/60 rounded animate-pulse w-4/5" />
              <div className="h-3 bg-muted/60 rounded animate-pulse w-3/5" />
            </div>
          ) : note ? (
            note.startsWith("<") ? (
              <div
                ref={htmlRef}
                onClick={handleRefTap}
                className="note-content text-body-sm text-foreground leading-relaxed"
                dangerouslySetInnerHTML={{ __html: note }}
              />
            ) : (
              <p
                onClick={handleRefTap}
                className="text-body-sm text-foreground leading-relaxed whitespace-pre-wrap"
              >
                {renderTextWithRefs(note)}
              </p>
            )
          ) : (
            <p className="text-footnote text-muted-foreground italic">Sin nota guardada.</p>
          )}
        </div>

        {/* Edit button */}
        <div className="flex justify-end mt-4 flex-shrink-0">
          <button
            onClick={() => {
              onEdit();
            }}
            className="flex items-center gap-1.5 text-footnote font-medium text-primary transition"
          >
            <Pencil className="size-3.5" />
            Editar
          </button>
        </div>

        {/* Cross-reference preview — overlays the card without leaving the note */}
        {previewRef && (
          <div
            className="absolute inset-0 z-10 flex items-end sm:items-center justify-center bg-black/25 rounded-2xl"
            onClick={() => setPreviewRef(null)}
          >
            <div
              className="w-full sm:w-[320px] bg-card rounded-2xl shadow-xl p-4 m-3 animate-float-up"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-caption uppercase tracking-eyebrow font-medium text-primary">
                  {refLabel(
                    previewRef.book,
                    previewRef.chapter,
                    previewRef.verse,
                    previewRef.verseEnd,
                  )}
                </span>
                <button
                  onClick={() => setPreviewRef(null)}
                  className="p-1 rounded-full hover:bg-muted transition"
                  aria-label="Cerrar vista previa"
                >
                  <X className="size-4 text-muted-foreground" />
                </button>
              </div>

              {previewLoading ? (
                <div className="space-y-2 mb-3">
                  <div className="h-3 bg-muted/60 rounded animate-pulse w-full" />
                  <div className="h-3 bg-muted/60 rounded animate-pulse w-3/5" />
                </div>
              ) : previewText ? (
                <p className="text-body-sm italic text-foreground/80 leading-snug mb-3">
                  {quoteScripture(previewText)}
                </p>
              ) : (
                <p className="text-footnote text-muted-foreground italic mb-3">
                  No se pudo cargar el versículo.
                </p>
              )}

              <button
                onClick={confirmGoToRef}
                className="btn-tint w-full h-10 rounded-xl text-footnote font-semibold flex items-center justify-center gap-1.5"
              >
                Ir al versículo
                <ArrowRight className="size-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
