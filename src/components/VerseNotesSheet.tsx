import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  Trash2,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  Highlighter,
  Share2,
  BookHeart,
} from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import {
  listVerseNotes,
  saveVerseNote,
  deleteVerseNote,
  getFreeNote,
  saveFreeNote,
} from "@/lib/bible.functions";
import { enqueueMutation } from "@/services/mutationQueue";
import { isNetworkError } from "@/lib/network";
import { tryEnsureUser } from "@/lib/guest";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import UnderlineExt from "@tiptap/extension-underline";
import Placeholder from "@tiptap/extension-placeholder";
import Highlight from "@tiptap/extension-highlight";
import { TextStyle } from "@tiptap/extension-text-style";
import { Color } from "@tiptap/extension-color";
import FontFamily from "@tiptap/extension-font-family";
import { ShareNoteSheet, noteBlocksFromDoc, type NoteBlock } from "@/components/ShareNoteSheet";
import { toastIcon } from "@/lib/toast-icon";
import { CloudOff as ToastCloudOff } from "lucide-react";
import { quoteScripture } from "@/lib/utils";

/** Nota SIN versículo (dic. 2026): libre (Guardados → «Nueva nota») o
 *  «Mi reflexión» de un devocional. Sin `id` ni `devotionalId` = nota nueva. */
export type FreeNoteTarget = {
  id?: string;
  devotionalId?: string;
  devotionalTitle?: string;
};

interface Props {
  open: boolean;
  onClose: () => void;
  book?: string;
  chapter?: number;
  verse?: number;
  reference?: string;
  excerpt?: string;
  isLoggedIn: boolean;
  version?: string;
  /** Si llega, el editor trabaja con una nota libre en vez de un versículo. */
  free?: FreeNoteTarget;
}

type NoteRow = {
  id: string;
  note: string;
  created_at: string;
  updated_at: string;
};

// 6 highlight colors: pastel background + readable dark text
const HIGHLIGHT_COLORS = [
  { id: "yellow", bg: "#FEF3A7", text: "#4A2D00", label: "Amarillo" },
  { id: "orange", bg: "#FDDCB5", text: "#5C1F00", label: "Naranja" },
  { id: "green", bg: "#C1F0C1", text: "#0A3D0A", label: "Verde" },
  { id: "blue", bg: "#BFD9FB", text: "#0A2560", label: "Azul" },
  { id: "pink", bg: "#FBCFE8", text: "#5C0A30", label: "Rosado" },
  { id: "purple", bg: "#E9D5FF", text: "#2D0A6B", label: "Morado" },
] as const;

// Character budget for a note's plain text (formatting markup is not counted).
const NOTE_MAX_CHARS = 5000;

/** «8 de diciembre de 2026, 14:32» (o la fecha de ahora en una nota nueva). */
function noteDateLabel(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  const date = d.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
  const time = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  return `${date}, ${time}`;
}

// Height of the in-flow format toolbar row (px), excluding safe-area padding.
const TOOLBAR_H = 52;

// 3 note fonts: Sistema (default), Serif, Kalam (manuscrita)
const NOTE_FONTS = [
  { id: "system", label: "Sistema", family: null as string | null, sample: "Aa" },
  { id: "serif", label: "Serif", family: '"Source Serif 4", Georgia, serif', sample: "Aa" },
  { id: "kalam", label: "Kalam", family: '"Kalam", cursive', sample: "Aa" },
] as const;

function FormatButton({
  active,
  onClick,
  children,
  label,
}: {
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  label: string;
}) {
  return (
    <button
      onPointerDown={(e) => {
        e.preventDefault();
        onClick();
      }}
      aria-label={label}
      className={
        "flex items-center justify-center size-9 rounded-xl transition-colors " +
        (active ? "chip is-on" : "chip")
      }
    >
      {children}
    </button>
  );
}

export function VerseNotesSheet({
  open,
  onClose,
  book = "",
  chapter = 0,
  verse = 0,
  reference = "",
  excerpt = "",
  isLoggedIn,
  version,
  free,
}: Props) {
  const [existingNote, setExistingNote] = useState<NoteRow | null>(null);
  // Título de una nota libre (opcional). La reflexión de un devocional usa el
  // título del devocional.
  const [title, setTitle] = useState("");
  const isFree = !!free;
  const freeKey = free ? `${free.id ?? ""}|${free.devotionalId ?? ""}` : "";
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const guestJustCreatedRef = useRef(false);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const [, tickEditor] = useState(0);
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const [headingPickerOpen, setHeadingPickerOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  // Compartir como imagen: bloques de la nota + selección al pulsar (si había).
  const [shareState, setShareState] = useState<{
    blocks: NoteBlock[];
    selection: NoteBlock[] | null;
  } | null>(null);
  const colorPickerRef = useRef<HTMLDivElement>(null);
  const headingPickerRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const qc = useQueryClient();

  // iOS overlays the keyboard on the layout viewport instead of resizing it —
  // in Safari AND in standalone PWA mode alike — so track the visual viewport
  // and pad the sheet's bottom to keep the in-flow toolbar above the keyboard.
  // The offsetTop term matters: with body scroll locked, iOS pans the visual
  // viewport (not the document) to reveal the caret, and without it the inset
  // overshoots and the toolbar floats above the keyboard. On platforms where
  // the layout viewport does resize with the keyboard this computes ~0 and
  // the in-flow toolbar already sits correctly.
  useEffect(() => {
    if (!open) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      setKeyboardInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    };
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    update();
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      setKeyboardInset(0);
    };
  }, [open]);

  // Close popovers on outside tap
  useEffect(() => {
    if (!colorPickerOpen && !headingPickerOpen) return;
    const handler = (e: PointerEvent) => {
      if (colorPickerRef.current && !colorPickerRef.current.contains(e.target as Node)) {
        setColorPickerOpen(false);
      }
      if (headingPickerRef.current && !headingPickerRef.current.contains(e.target as Node)) {
        setHeadingPickerOpen(false);
      }
    };
    document.addEventListener("pointerdown", handler);
    return () => document.removeEventListener("pointerdown", handler);
  }, [colorPickerOpen, headingPickerOpen]);

  const listFn = useServerFn(listVerseNotes);
  const saveFn = useServerFn(saveVerseNote);
  const deleteFn = useServerFn(deleteVerseNote);
  const getFreeFn = useServerFn(getFreeNote);
  const saveFreeFn = useServerFn(saveFreeNote);

  const editor = useEditor({
    extensions: [
      StarterKit,
      UnderlineExt,
      TextStyle,
      Color,
      FontFamily.configure({ types: ["textStyle"] }),
      Highlight.configure({ multicolor: true }),
      Placeholder.configure({
        placeholder: free
          ? free.devotionalId
            ? "¿Qué te dejó este devocional? Escribe tu reflexión…"
            : "Escribe lo que quieras: una idea, una oración, apuntes de una prédica…"
          : "Escribe tu reflexión, observación o comentario…",
      }),
    ],
    onTransaction: () => tickEditor((n) => n + 1),
    onSelectionUpdate: () => tickEditor((n) => n + 1),
    content: "",
    editorProps: {
      attributes: {
        class:
          "note-editor note-col flex-1 w-full px-5 pt-3 pb-4 focus:outline-none text-body leading-relaxed text-foreground",
      },
      // Strip fonts/colors/classes carried over from the source so pasted
      // text adopts the note's own typography instead of the clipboard's.
      transformPastedHTML(html) {
        return html.replace(/<\/?font[^>]*>/gi, "").replace(/\s(style|class|face)="[^"]*"/gi, "");
      },
    },
  });

  // Keep the caret visible above the toolbar/keyboard while typing,
  // mirroring the iOS Notes behavior of scrolling the content up.
  const scrollCaretIntoView = useCallback(() => {
    // Sin montar aún (p. ej. nota libre nueva: no hay carga previa) `view`
    // registra un error de TipTap: esperar a que esté montado.
    if (!editor || !editor.isInitialized || editor.isDestroyed) return;
    const editorView = editor.view;
    const container = scrollContainerRef.current;
    if (!editorView || !container || !editorView.hasFocus()) return;
    // Never touch scrollTop mid-composition: accented-key popups (á, é, í…)
    // and autocorrect on iOS go through IME composition, and nudging the
    // scroll container while WebKit has a composition open desyncs where it
    // thinks the caret is — the next keystrokes land in the wrong spot or
    // get dropped entirely. Once composition ends, the next transaction
    // re-triggers this and catches up.
    if (editorView.composing) return;
    const coords = editorView.coordsAtPos(editorView.state.selection.to);
    const containerRect = container.getBoundingClientRect();
    // The scroll area ends above the in-flow toolbar thanks to the outer
    // paddingBottom, but while the keyboard is still animating open React
    // state lags behind — so also clamp against the live visual viewport.
    let visibleBottom = containerRect.bottom;
    const vv = window.visualViewport;
    if (vv) visibleBottom = Math.min(visibleBottom, vv.offsetTop + vv.height - TOOLBAR_H);
    const margin = 16;
    if (coords.bottom > visibleBottom - margin) {
      container.scrollTop += coords.bottom - visibleBottom + margin;
    } else if (coords.top < containerRect.top + margin) {
      container.scrollTop -= containerRect.top + margin - coords.top;
    }
  }, [editor]);

  const scrollRafRef = useRef<number | null>(null);
  useEffect(() => {
    if (!editor) return;
    const handle = () => {
      // Cancel any not-yet-run frame so fast typing can't queue up several
      // stale adjustments that fight each other and jitter the viewport.
      if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = requestAnimationFrame(scrollCaretIntoView);
    };
    editor.on("transaction", handle);
    editor.on("focus", handle);
    return () => {
      editor.off("transaction", handle);
      editor.off("focus", handle);
      if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
    };
  }, [editor, scrollCaretIntoView]);

  // Re-check once the keyboard finishes opening/closing.
  useEffect(() => {
    requestAnimationFrame(scrollCaretIntoView);
  }, [keyboardInset, scrollCaretIntoView]);

  useEffect(() => {
    if (!open) {
      setConfirmDeleteOpen(false);
      return;
    }
    if (!isLoggedIn) return;
    // Recién creado el invitado al guardar: no hay nada que cargar y recargar
    // vaciaría el editor mientras se guarda la nota.
    if (guestJustCreatedRef.current) {
      guestJustCreatedRef.current = false;
      return;
    }
    if (isFree && !free?.id && !free?.devotionalId) {
      // Nota libre nueva: editor vacío.
      setExistingNote(null);
      setTitle("");
      editor?.commands.setContent("", { emitUpdate: false });
      return;
    }
    setLoading(true);
    const load: Promise<NoteRow[]> = isFree
      ? getFreeFn({ data: { id: free?.id, devotional_id: free?.devotionalId } }).then((row) => {
          setTitle(row?.title ?? "");
          return row ? [row as NoteRow] : [];
        })
      : listFn({ data: { book, chapter, verse } });
    load
      .then((rows) => {
        const first = rows[0] ?? null;
        setExistingNote(first);
        if (editor) {
          const content = first?.note ?? "";
          const html = content.startsWith("<")
            ? content
            : content
              ? `<p>${content.replace(/\n/g, "</p><p>")}</p>`
              : "";
          editor.commands.setContent(html, { emitUpdate: false });
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [open, book, chapter, verse, isLoggedIn, editor, freeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  function applyHighlight(bg: string, text: string) {
    if (!editor) return;
    const isActive = editor.isActive("highlight", { color: bg });
    if (isActive) {
      editor.chain().unsetHighlight().unsetColor().run();
    } else {
      editor.chain().setHighlight({ color: bg }).setColor(text).run();
    }
    setColorPickerOpen(false);
    setTimeout(() => editor?.commands.focus(), 80);
  }

  // Which highlight color is currently active (if any)
  const activeHighlight = HIGHLIGHT_COLORS.find((c) =>
    editor?.isActive("highlight", { color: c.bg }),
  );

  function applyFont(family: string | null) {
    if (!editor) return;
    if (family) editor.chain().setFontFamily(family).run();
    else editor.chain().unsetFontFamily().run();
    setHeadingPickerOpen(false);
    setTimeout(() => editor?.commands.focus(), 80);
  }

  // Which font is currently active (defaults to "system" when no fontFamily mark is set)
  const currentFontFamily = editor?.getAttributes("textStyle").fontFamily as string | undefined;
  const activeFont = NOTE_FONTS.find((f) => f.family === currentFontFamily) ?? NOTE_FONTS[0];

  const charCount = editor?.getText().length ?? 0;
  const overLimit = charCount > NOTE_MAX_CHARS;

  async function handleSave() {
    if (!editor) return;
    if (editor.isEmpty) return;
    if (overLimit) {
      toast.error(`La nota supera el límite de ${NOTE_MAX_CHARS.toLocaleString()} caracteres.`);
      return;
    }
    setSaving(true);
    const noteHtml = editor.getHTML();
    // Sin sesión: guardar la nota es lo que crea al invitado (src/lib/guest.ts).
    // Offline no se puede: la nota se encola abajo y OfflineMutationSync crea
    // el invitado y la sincroniza al reconectar.
    const online = typeof navigator === "undefined" || navigator.onLine;
    if (!isLoggedIn && online) guestJustCreatedRef.current = true;
    if (!isLoggedIn && online && !(await tryEnsureUser())) {
      guestJustCreatedRef.current = false;
      setSaving(false);
      toast.error("No se pudo guardar la nota. Intenta de nuevo.");
      return;
    }
    if (isFree) {
      try {
        const res = await saveFreeFn({
          data: {
            id: existingNote?.id,
            title: free?.devotionalId ? undefined : title.trim() || undefined,
            note: noteHtml,
            devotional_id: free?.devotionalId,
            devotional_title: free?.devotionalTitle?.slice(0, 200),
          },
        });
        if (res.id)
          setExistingNote(
            (n) => n ?? { id: res.id, note: noteHtml, created_at: "", updated_at: "" },
          );
        qc.invalidateQueries({ queryKey: ["all-notes"] });
        if (free?.devotionalId)
          qc.invalidateQueries({ queryKey: ["devo-note", free.devotionalId] });
        onClose();
      } catch (err) {
        // Sin cola offline para las notas libres: el editor se queda abierto
        // con lo escrito (cerrar lo perdería).
        toast.error(
          isNetworkError(err)
            ? "Sin conexión: tu nota sigue aquí. Guárdala cuando vuelva la red."
            : "No se pudo guardar la nota. Intenta de nuevo.",
        );
      } finally {
        setSaving(false);
      }
      return;
    }
    const noteData = {
      book,
      chapter,
      verse,
      reference,
      excerpt: excerpt.slice(0, 500),
      note: noteHtml,
      color: "aqua" as const,
      version,
    };
    // Marca optimista del versículo con nota (para el indicador del lector).
    const markNoteOptimistic = () =>
      qc.setQueryData<{ id: string; verse: number; color: string }[]>(
        ["notes", book, chapter],
        (old) => {
          const arr = old ?? [];
          if (arr.some((n) => n.verse === verse)) return arr;
          return [...arr, { id: existingNote?.id ?? `offline-${verse}`, verse, color: "aqua" }];
        },
      );
    // Sin conexión: encolar y conservar el optimista (se sincroniza al reconectar).
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      enqueueMutation({ kind: "note-save", ...noteData });
      markNoteOptimistic();
      setSaving(false);
      onClose();
      toast.success("Nota guardada sin conexión", {
        description: "Se sincronizará al reconectar.",
      });
      return;
    }
    try {
      await saveFn({ data: noteData });
      qc.invalidateQueries({ queryKey: ["notes", book, chapter] });
      qc.invalidateQueries({ queryKey: ["all-notes"] });
      onClose();
    } catch (err) {
      if (isNetworkError(err)) {
        enqueueMutation({ kind: "note-save", ...noteData });
        markNoteOptimistic();
        onClose();
        toast.success("Nota guardada sin conexión", {
          description: "Se sincronizará al reconectar.",
        });
      } else {
        toast.error("No se pudo guardar la nota. Intenta de nuevo.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!existingNote) return;
    setConfirmDeleteOpen(false);
    setSaving(true);
    if (isFree) {
      try {
        await deleteFn({ data: { id: existingNote.id } });
        qc.invalidateQueries({ queryKey: ["all-notes"] });
        if (free?.devotionalId)
          qc.invalidateQueries({ queryKey: ["devo-note", free.devotionalId] });
        onClose();
      } catch (err) {
        toast.error(
          isNetworkError(err)
            ? "Sin conexión: no se pudo eliminar la nota."
            : "No se pudo eliminar la nota. Intenta de nuevo.",
        );
      } finally {
        setSaving(false);
      }
      return;
    }
    const removeNoteOptimistic = () =>
      qc.setQueryData<{ id: string; verse: number; color: string }[]>(
        ["notes", book, chapter],
        (old) => (old ?? []).filter((n) => n.verse !== verse),
      );
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      enqueueMutation({ kind: "note-delete", book, chapter, verse, version, id: existingNote.id });
      removeNoteOptimistic();
      setSaving(false);
      onClose();
      toast("Nota eliminada sin conexión", {
        description: "Se sincronizará al reconectar.",
        icon: toastIcon(ToastCloudOff),
      });
      return;
    }
    try {
      await deleteFn({ data: { id: existingNote.id } });
      qc.invalidateQueries({ queryKey: ["notes", book, chapter] });
      qc.invalidateQueries({ queryKey: ["all-notes"] });
      onClose();
    } catch (err) {
      if (isNetworkError(err)) {
        enqueueMutation({
          kind: "note-delete",
          book,
          chapter,
          verse,
          version,
          id: existingNote.id,
        });
        removeNoteOptimistic();
        onClose();
        toast("Nota eliminada sin conexión", {
          description: "Se sincronizará al reconectar.",
          icon: toastIcon(ToastCloudOff),
        });
      } else {
        toast.error("No se pudo eliminar la nota. Intenta de nuevo.");
      }
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  // With the keyboard open its inset already covers the home-indicator zone;
  // when closed, the toolbar itself pads for the safe area.
  const popoverBottom =
    keyboardInset > 0
      ? `${keyboardInset + TOOLBAR_H + 8}px`
      : `calc(env(safe-area-inset-bottom) + ${TOOLBAR_H + 8}px)`;

  return (
    <div
      className="fixed inset-0 z-[100] bg-background flex flex-col animate-slide-in-right"
      style={{ paddingBottom: keyboardInset }}
    >
      {/* Cabecera estilo Notas de iOS: «‹ Notas» a la izquierda, «Guardar» en
          pastilla tintada a la derecha. Sin líneas: el contenido respira. */}
      <div
        className="note-col flex items-center gap-2 px-3 pb-2 flex-shrink-0"
        style={{ paddingTop: "max(14px, env(safe-area-inset-top))" }}
      >
        <button
          onClick={onClose}
          className="press inline-flex items-center gap-0.5 h-9 pr-2 rounded-full text-callout font-medium text-primary"
          aria-label="Volver"
        >
          <ChevronLeft className="size-6 -ml-1" strokeWidth={2} />
          {isFree && !free?.devotionalId ? "Notas" : "Volver"}
        </button>
        <span className="flex-1" />
        <button
          onClick={handleSave}
          disabled={saving || !editor || editor.isEmpty || overLimit}
          className="btn-tint press h-9 px-4 rounded-full text-body-sm font-semibold disabled:opacity-40 transition"
        >
          {saving ? "Guardando…" : "Guardar"}
        </button>
      </div>

      {/* Fecha pequeña y centrada (como Notas de iOS) + contexto de la nota. */}
      <div className="note-col px-5 pt-1 pb-1 flex-shrink-0">
        <p className="text-center text-caption text-muted-foreground/70">
          {noteDateLabel(existingNote?.updated_at)}
        </p>
        {isFree ? (
          free?.devotionalId ? (
            <div className="mt-3">
              <p className="inline-flex items-center gap-1.5 text-2xs font-bold uppercase tracking-eyebrow text-gold">
                <BookHeart className="size-3.5" strokeWidth={2} />
                Mi reflexión
              </p>
              <p className="mt-1 text-2xl font-bold leading-tight text-foreground line-clamp-2">
                {free.devotionalTitle}
              </p>
            </div>
          ) : (
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value.slice(0, 120))}
              placeholder="Título"
              aria-label="Título de la nota"
              className="mt-3 w-full bg-transparent text-2xl font-bold leading-tight text-foreground placeholder:text-muted-foreground/40 focus:outline-none"
            />
          )
        ) : (
          <figure className="mt-3 border-l-2 border-gold/60 pl-3.5">
            <figcaption className="text-label font-semibold text-primary">{reference}</figcaption>
            {loading ? (
              <div className="mt-1.5 h-3 bg-muted/50 rounded animate-pulse w-3/4" />
            ) : (
              <blockquote className="mt-1 font-serif italic text-footnote text-foreground/60 leading-snug line-clamp-3">
                {quoteScripture(excerpt)}
              </blockquote>
            )}
          </figure>
        )}
      </div>

      {/* Contador: solo cerca del límite (antes, siempre a la vista, era ruido). */}
      {!loading && charCount > NOTE_MAX_CHARS * 0.8 && (
        <div className="note-col px-5 pt-2 flex-shrink-0 text-right">
          <span
            className={
              "text-caption tabular-nums " +
              (overLimit ? "text-destructive font-medium" : "text-muted-foreground/70")
            }
          >
            {charCount.toLocaleString()} / {NOTE_MAX_CHARS.toLocaleString()}
          </span>
        </div>
      )}

      {/* Editor */}
      {loading ? (
        <div className="flex-1 px-5 py-4 space-y-3">
          <div className="h-4 bg-muted/40 rounded animate-pulse w-full" />
          <div className="h-4 bg-muted/40 rounded animate-pulse w-4/5" />
          <div className="h-4 bg-muted/40 rounded animate-pulse w-2/3" />
        </div>
      ) : (
        <div ref={scrollContainerRef} className="flex-1 overflow-y-auto">
          <EditorContent editor={editor} className="h-full" />
        </div>
      )}

      {/* Heading picker popover */}
      {headingPickerOpen && (
        <div
          ref={headingPickerRef}
          className="fixed left-4 right-4 md:left-1/2 md:right-auto md:w-[min(720px,calc(100%-2rem))] md:-translate-x-1/2 z-[103] bg-card rounded-2xl shadow-xl border border-border/40 overflow-y-auto"
          style={{ bottom: popoverBottom, maxHeight: "55vh" }}
        >
          {[
            {
              label: "Título",
              size: "text-[22px]",
              weight: "font-bold",
              action: () => editor?.chain().toggleHeading({ level: 1 }).run(),
              active: editor?.isActive("heading", { level: 1 }),
            },
            {
              label: "Encabezado",
              size: "text-[18px]",
              weight: "font-semibold",
              action: () => editor?.chain().toggleHeading({ level: 2 }).run(),
              active: editor?.isActive("heading", { level: 2 }),
            },
            {
              label: "Subtítulo",
              size: "text-callout",
              weight: "font-semibold",
              action: () => editor?.chain().toggleHeading({ level: 3 }).run(),
              active: editor?.isActive("heading", { level: 3 }),
            },
            {
              label: "Cuerpo",
              size: "text-callout",
              weight: "font-normal",
              action: () => editor?.chain().setParagraph().run(),
              active: editor?.isActive("paragraph"),
            },
          ].map(({ label, size, weight, action, active }, i, arr) => (
            <button
              key={label}
              onPointerDown={(e) => {
                e.preventDefault();
                action();
                setHeadingPickerOpen(false);
                setTimeout(() => editor?.commands.focus(), 80);
              }}
              className={
                "w-full flex items-center justify-between px-5 py-3 transition-colors active:bg-muted " +
                (active ? "bg-primary/8 text-primary" : "text-foreground") +
                (i < arr.length - 1 ? " border-b border-border/30" : "")
              }
            >
              <span className={`${size} ${weight}`}>{label}</span>
              {active && (
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              )}
            </button>
          ))}

          <p className="px-5 pt-3 pb-1.5 text-caption uppercase tracking-eyebrow text-muted-foreground font-medium border-t border-border/30">
            Tipografía
          </p>
          {NOTE_FONTS.map(({ id, label, family, sample }, i, arr) => {
            const active = activeFont.id === id;
            return (
              <button
                key={id}
                onPointerDown={(e) => {
                  e.preventDefault();
                  applyFont(family);
                }}
                className={
                  "w-full flex items-center gap-3 px-5 py-3 transition-colors active:bg-muted " +
                  (active ? "bg-primary/8 text-primary" : "text-foreground") +
                  (i < arr.length - 1 ? " border-b border-border/30" : "")
                }
              >
                <span
                  className="text-headline w-6 shrink-0"
                  style={{ fontFamily: family ?? undefined }}
                >
                  {sample}
                </span>
                <span className="text-callout flex-1 text-left">{label}</span>
                {active && (
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Color picker popover */}
      {colorPickerOpen && (
        <div
          ref={colorPickerRef}
          className="fixed left-4 right-4 md:left-1/2 md:right-auto md:w-[min(720px,calc(100%-2rem))] md:-translate-x-1/2 z-[103] bg-card rounded-2xl shadow-xl border border-border/40 p-4"
          style={{ bottom: popoverBottom }}
        >
          <p className="text-caption uppercase tracking-eyebrow text-muted-foreground font-medium mb-3">
            Color de marcador
          </p>
          <div className="flex items-center justify-between">
            {HIGHLIGHT_COLORS.map((c) => {
              const isActive = editor?.isActive("highlight", { color: c.bg });
              return (
                <button
                  key={c.id}
                  aria-label={c.label}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    applyHighlight(c.bg, c.text);
                  }}
                  className="flex flex-col items-center gap-1.5"
                >
                  <span
                    className={
                      "flex items-center justify-center size-10 rounded-full transition-transform " +
                      (isActive ? "ring-2 ring-offset-2 ring-foreground/40 scale-110" : "")
                    }
                    style={{ backgroundColor: c.bg }}
                  >
                    {isActive && (
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke={c.text}
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                  </span>
                  <span className="text-2xs text-muted-foreground">{c.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Format toolbar — single row, stays in flow so it never "floats" */}
      {!loading && (
        <div
          className="flex-shrink-0 border-t border-border/30 bg-background z-[102]"
          style={{ paddingBottom: keyboardInset > 0 ? 0 : "env(safe-area-inset-bottom)" }}
        >
          <div className="note-col flex items-center justify-between px-3 py-2">
            <div className="flex items-center gap-0.5">
              <FormatButton
                active={editor?.isActive("bold")}
                onClick={() => editor?.chain().toggleBold().run()}
                label="Negrita"
              >
                <Bold className="size-4" strokeWidth={2.5} />
              </FormatButton>
              <FormatButton
                active={editor?.isActive("italic")}
                onClick={() => editor?.chain().toggleItalic().run()}
                label="Cursiva"
              >
                <Italic className="size-4" />
              </FormatButton>
              <FormatButton
                active={editor?.isActive("underline")}
                onClick={() => editor?.chain().toggleUnderline().run()}
                label="Subrayado"
              >
                <Underline className="size-4" />
              </FormatButton>
              <FormatButton
                active={editor?.isActive("strike")}
                onClick={() => editor?.chain().toggleStrike().run()}
                label="Tachado"
              >
                <Strikethrough className="size-4" />
              </FormatButton>

              <div className="w-px h-5 bg-border mx-1" />

              <FormatButton
                active={editor?.isActive("bulletList")}
                onClick={() => editor?.chain().toggleBulletList().run()}
                label="Lista"
              >
                <List className="size-4" />
              </FormatButton>
              <FormatButton
                active={editor?.isActive("orderedList")}
                onClick={() => editor?.chain().toggleOrderedList().run()}
                label="Lista numerada"
              >
                <ListOrdered className="size-4" />
              </FormatButton>

              <div className="w-px h-5 bg-border mx-1" />

              {/* Aa — heading picker */}
              <button
                onPointerDown={(e) => {
                  e.preventDefault();
                  const next = !headingPickerOpen;
                  setHeadingPickerOpen(next);
                  setColorPickerOpen(false);
                  if (next) editor?.commands.blur();
                }}
                aria-label="Estilo de texto"
                className={
                  "flex items-center justify-center size-9 rounded-xl transition-colors text-footnote font-bold " +
                  (headingPickerOpen || editor?.isActive("heading") ? "chip is-on" : "chip")
                }
              >
                Aa
              </button>

              {/* Highlighter */}
              <button
                onPointerDown={(e) => {
                  e.preventDefault();
                  const next = !colorPickerOpen;
                  setColorPickerOpen(next);
                  setHeadingPickerOpen(false);
                  if (next) editor?.commands.blur();
                }}
                aria-label="Marcador de color"
                className={
                  "relative flex items-center justify-center size-9 rounded-xl transition-colors " +
                  (colorPickerOpen || activeHighlight ? "chip is-on" : "chip")
                }
              >
                <Highlighter className="size-4" />
                {activeHighlight && !colorPickerOpen && (
                  <span
                    className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full ring-1 ring-background"
                    style={{ backgroundColor: activeHighlight.bg }}
                  />
                )}
              </button>
            </div>

            <div className="flex items-center gap-0.5">
              <button
                onClick={() => {
                  if (!editor || editor.isEmpty) return;
                  const blocks = noteBlocksFromDoc(editor.getJSON());
                  if (blocks.length === 0) return;
                  // Si hay texto seleccionado, se ofrece compartir SOLO ese
                  // fragmento (con sus títulos/viñetas).
                  const { from, to, empty } = editor.state.selection;
                  const selection = empty
                    ? null
                    : noteBlocksFromDoc(editor.state.doc.cut(from, to).toJSON());
                  editor.commands.blur();
                  setColorPickerOpen(false);
                  setHeadingPickerOpen(false);
                  setShareState({
                    blocks,
                    selection: selection && selection.length > 0 ? selection : null,
                  });
                }}
                disabled={!editor || editor.isEmpty}
                className="p-2 rounded-full text-foreground/60 active:bg-muted disabled:opacity-30 transition"
                aria-label="Compartir nota"
              >
                <Share2 className="size-4" />
              </button>
              {existingNote && (
                <button
                  onClick={() => setConfirmDeleteOpen(true)}
                  disabled={saving}
                  className="p-2 rounded-full hover:bg-destructive/10 text-destructive/50 hover:text-destructive transition"
                  aria-label="Eliminar nota"
                >
                  <Trash2 className="size-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {shareState && (
        <ShareNoteSheet
          open
          onClose={() => setShareState(null)}
          blocks={shareState.blocks}
          selection={shareState.selection}
          reference={isFree ? (free?.devotionalTitle ?? (title.trim() || "Mi nota")) : reference}
          verseText={isFree ? "" : excerpt}
        />
      )}

      {confirmDeleteOpen && (
        <div className="sheet-scrim fixed inset-0 z-[110] flex items-end sm:items-center justify-center">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-delete-title"
            className="animate-sheet-up w-full sm:w-[340px] bg-card rounded-t-3xl sm:rounded-3xl p-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-xl border border-border/40"
          >
            <h2
              id="confirm-delete-title"
              className="text-headline font-semibold text-foreground mb-1"
            >
              ¿Eliminar nota?
            </h2>
            <p className="text-body-sm text-foreground/60 mb-5">
              Esta acción no se puede deshacer.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setConfirmDeleteOpen(false)}
                className="flex-1 h-11 rounded-2xl bg-muted text-foreground text-sm font-medium active:opacity-70 transition"
              >
                Cancelar
              </button>
              <button
                onClick={handleDelete}
                disabled={saving}
                className="flex-1 h-11 rounded-2xl bg-destructive text-destructive-foreground text-sm font-medium active:opacity-70 transition disabled:opacity-50"
              >
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
