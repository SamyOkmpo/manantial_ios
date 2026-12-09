import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  Highlighter,
} from "lucide-react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import UnderlineExt from "@tiptap/extension-underline";
import Placeholder from "@tiptap/extension-placeholder";
import Highlight from "@tiptap/extension-highlight";
import { TextStyle } from "@tiptap/extension-text-style";
import { Color } from "@tiptap/extension-color";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ScheduleCalendar, type OccupiedDay } from "@/components/ScheduleCalendar";
import { useVerseLookup } from "@/lib/verse-lookup";
import { localDayKey } from "@/lib/day";

// Copia local del devocional NUEVO mientras se escribe: si la hoja se cierra o
// se va la conexión al guardar, al volver a «Nuevo» sigue ahí.
const DRAFT_KEY = "manantial.admin.devotionalDraft";
function readLocalDraft(): DevotionalDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? (JSON.parse(raw) as DevotionalDraft) : null;
  } catch {
    return null;
  }
}
export function clearLocalDevotionalDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {}
}

export type DevotionalDraft = {
  title: string;
  content: string;
  scripture_ref: string;
  scripture_text: string | null;
  prayer: string | null;
  author_name: string;
  /** Ya no se elige (nov. 2026): se conserva el valor que tuviera. */
  category?: string;
  published_date: string | null;
  is_published: boolean;
  /** Fuera de Contenido. Ausente = no se envía (bases sin la migración). */
  hidden_in_community?: boolean;
};

// Same palette as the verse-notes editor so devotionals and notes read alike.
const HIGHLIGHT_COLORS = [
  { id: "yellow", bg: "#FEF3A7", text: "#4A2D00", label: "Amarillo" },
  { id: "orange", bg: "#FDDCB5", text: "#5C1F00", label: "Naranja" },
  { id: "green", bg: "#C1F0C1", text: "#0A3D0A", label: "Verde" },
  { id: "blue", bg: "#BFD9FB", text: "#0A2560", label: "Azul" },
  { id: "pink", bg: "#FBCFE8", text: "#5C0A30", label: "Rosado" },
  { id: "purple", bg: "#E9D5FF", text: "#2D0A6B", label: "Morado" },
] as const;

// Height of the in-flow format toolbar row (px), excluding safe-area padding.
const TOOLBAR_H = 52;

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
      type="button"
      // onPointerDown + preventDefault keeps the editor focused (and the
      // mobile keyboard open) while tapping toolbar buttons.
      onPointerDown={(e) => {
        e.preventDefault();
        onClick();
      }}
      aria-label={label}
      className={
        "flex items-center justify-center size-9 shrink-0 rounded-xl transition-colors " +
        (active ? "chip is-on" : "chip")
      }
    >
      {children}
    </button>
  );
}

/**
 * Full-screen create/edit form for devotionals, modeled after the verse-notes
 * editor: header with back + save, vertically scrollable form, and a format
 * toolbar that sits in flow at the bottom — pinned right above the keyboard
 * while the reflection field is focused (visualViewport inset, iOS-safe).
 */
export function DevotionalEditorSheet({
  editing,
  initial,
  saving,
  saveError = false,
  occupiedDays = [],
  onClose,
  onSave,
  onDelete,
}: {
  /** Solo al editar uno existente: «Eliminar» al final del formulario. */
  onDelete?: () => void;
  editing: boolean;
  initial: DevotionalDraft;
  saving: boolean;
  saveError?: boolean;
  /** Days already taken by OTHER devotionals, to mark on the schedule calendar. */
  occupiedDays?: OccupiedDay[];
  onClose: () => void;
  onSave: (draft: DevotionalDraft) => void;
}) {
  // Uno nuevo retoma el borrador local si lo hay (solo si tiene algo escrito).
  const [restored] = useState(() => {
    if (editing) return null;
    const d = readLocalDraft();
    // La fecha la manda quien abre (p. ej. el día del Calendario).
    return d && (d.title.trim() || d.content.trim())
      ? { ...d, published_date: initial.published_date ?? d.published_date }
      : null;
  });
  const [form, setForm] = useState<DevotionalDraft>(restored ?? initial);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(restored ? Date.now() : null);
  useEffect(() => {
    if (editing) return;
    if (!form.title.trim() && !form.content.trim()) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(form));
        setDraftSavedAt(Date.now());
      } catch {}
    }, 600);
    return () => clearTimeout(t);
  }, [form, editing]);

  // La cita trae el texto del versículo (versión local) mientras el campo de
  // texto esté vacío o siga con lo que puso la propia cita.
  const lookup = useVerseLookup(form.scripture_ref);
  const autoText = useRef<string | null>(null);
  const lookupText = lookup.state === "ok" ? lookup.text : null;
  useEffect(() => {
    if (lookupText === null) return;
    setForm((f) => {
      const current = (f.scripture_text ?? "").trim();
      if (current && current !== autoText.current) return f;
      autoText.current = lookupText;
      return { ...f, scripture_text: lookupText };
    });
  }, [lookupText]);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const [editorFocused, setEditorFocused] = useState(false);
  const [, tick] = useState(0);
  const [colorsOpen, setColorsOpen] = useState(false);
  const [headingsOpen, setHeadingsOpen] = useState(false);
  const colorsRef = useRef<HTMLDivElement>(null);
  const headingsRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // The full-screen editor must not let the list behind it scroll.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // iOS overlays the keyboard on the layout viewport instead of resizing it —
  // in Safari AND in standalone PWA mode alike — so track the visual viewport
  // and pad the sheet's bottom to keep the in-flow toolbar above the keyboard.
  // The offsetTop term matters: with body scroll locked, iOS pans the visual
  // viewport (not the document) to reveal the caret, and without it the inset
  // overshoots and the toolbar floats above the keyboard.
  useEffect(() => {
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
    };
  }, []);

  // Close popovers on outside tap
  useEffect(() => {
    if (!colorsOpen && !headingsOpen) return;
    const handler = (e: PointerEvent) => {
      if (colorsRef.current && !colorsRef.current.contains(e.target as Node)) {
        setColorsOpen(false);
      }
      if (headingsRef.current && !headingsRef.current.contains(e.target as Node)) {
        setHeadingsOpen(false);
      }
    };
    document.addEventListener("pointerdown", handler);
    return () => document.removeEventListener("pointerdown", handler);
  }, [colorsOpen, headingsOpen]);

  const editor = useEditor({
    extensions: [
      StarterKit,
      UnderlineExt,
      TextStyle,
      Color,
      Highlight.configure({ multicolor: true }),
      Placeholder.configure({ placeholder: "Escribe la reflexión…" }),
    ],
    content: (restored ?? initial).content.startsWith("<")
      ? (restored ?? initial).content
      : (restored ?? initial).content
        ? `<p>${(restored ?? initial).content.replace(/\n\n/g, "</p><p>").replace(/\n/g, "<br>")}</p>`
        : "",
    onTransaction: () => tick((n) => n + 1),
    onSelectionUpdate: () => tick((n) => n + 1),
    onUpdate: ({ editor }) => {
      const html = editor.isEmpty ? "" : editor.getHTML();
      setForm((f) => ({ ...f, content: html }));
    },
    onFocus: () => setEditorFocused(true),
    onBlur: () => setEditorFocused(false),
    editorProps: {
      attributes: {
        class:
          "note-editor w-full px-4 py-3 focus:outline-none text-body leading-relaxed text-foreground break-words",
        style: "min-height:240px",
      },
      // Strip fonts/colors/classes carried over from the source so pasted
      // text adopts the devotional's own typography instead of the clipboard's.
      transformPastedHTML(html) {
        return html.replace(/<\/?font[^>]*>/gi, "").replace(/\s(style|class|face)="[^"]*"/gi, "");
      },
    },
  });

  // Keep the caret visible above the toolbar/keyboard while typing,
  // mirroring the iOS Notes behavior of scrolling the content up.
  const scrollCaretIntoView = useCallback(() => {
    const editorView = editor?.view;
    const container = scrollContainerRef.current;
    if (!editorView || !container || !editorView.hasFocus()) return;
    // Never touch scrollTop mid-composition: accented-key popups (á, é, í…)
    // and autocorrect on iOS go through IME composition, and nudging the
    // scroll container while WebKit has a composition open desyncs where it
    // thinks the caret is.
    if (editorView.composing) return;
    const coords = editorView.coordsAtPos(editorView.state.selection.to);
    const containerRect = container.getBoundingClientRect();
    // The scroll area ends above the in-flow toolbar, but while the keyboard
    // is still animating open React state lags behind — so also clamp
    // against the live visual viewport.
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

  const activeHighlight = HIGHLIGHT_COLORS.find((c) =>
    editor?.isActive("highlight", { color: c.bg }),
  );

  // La cita es opcional: sin ella el devocional no muestra el bloque del
  // versículo ni el botón para abrirlo en la Biblia.
  const canSave = !!form.title.trim() && !!(editor?.getText() ?? "").trim();

  function handleSave() {
    if (!canSave || saving) return;
    onSave(form);
  }

  // The toolbar stays while a picker is open even though opening it blurs
  // the editor (to close the keyboard under the popover).
  const showToolbar = editorFocused || colorsOpen || headingsOpen;

  // With the keyboard open its inset already covers the home-indicator zone;
  // when closed, the toolbar itself pads for the safe area.
  const popoverBottom =
    keyboardInset > 0
      ? `${keyboardInset + TOOLBAR_H + 8}px`
      : `calc(env(safe-area-inset-bottom) + ${TOOLBAR_H + 8}px)`;

  return (
    <div
      className="fixed inset-0 z-[100] bg-background flex flex-col overflow-hidden animate-slide-in-right"
      style={{ paddingBottom: keyboardInset }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-4 pb-3 border-b border-border/40 flex-shrink-0"
        style={{ paddingTop: "max(20px, env(safe-area-inset-top))" }}
      >
        <button
          onClick={onClose}
          className="p-2 -ml-2 rounded-full hover:bg-muted transition"
          aria-label="Volver"
        >
          <ChevronLeft className="size-5 text-foreground/70" />
        </button>
        <span className="text-caption uppercase tracking-eyebrow text-primary font-medium">
          {editing ? "Editar devocional" : "Nuevo devocional"}
        </span>
        <button
          onClick={handleSave}
          disabled={saving || !canSave}
          className="text-callout font-semibold text-primary disabled:opacity-35 transition px-1"
        >
          {saving ? "Guardando…" : "Guardar"}
        </button>
      </div>

      {/* Form — vertical scroll only; sideways panning is locked so the
          screen can't drift while the keyboard is open. */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y"
      >
        <div
          className="max-w-lg mx-auto w-full min-w-0 px-5 py-5 flex flex-col gap-5"
          style={{ paddingBottom: "max(32px, env(safe-area-inset-bottom))" }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="title">Título</Label>
            <Input
              id="title"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Ej: La paz que sobrepasa"
              className="h-11 text-base rounded-xl"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="scripture_ref">
              Versículo <span className="text-muted-foreground font-normal">(opcional)</span>
            </Label>
            <Input
              id="scripture_ref"
              value={form.scripture_ref}
              onChange={(e) => setForm({ ...form, scripture_ref: e.target.value })}
              placeholder="Ej: Filipenses 4:7"
              className="h-11 text-base rounded-xl"
            />
            {lookup.state === "invalid" && (
              <p className="text-caption text-destructive">{lookup.message}</p>
            )}
            {lookup.state === "ok" && autoText.current === (form.scripture_text ?? "").trim() && (
              <p className="text-caption text-success">
                Texto de {lookup.label} ({lookup.versionShort}) puesto abajo.
              </p>
            )}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="scripture_text">Texto del versículo</Label>
            <Textarea
              id="scripture_text"
              value={form.scripture_text ?? ""}
              onChange={(e) => setForm({ ...form, scripture_text: e.target.value })}
              rows={3}
              placeholder="Texto del versículo…"
              className="text-base rounded-xl"
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Reflexión</Label>
            <div className="rounded-2xl ring-1 ring-border bg-background overflow-hidden focus-within:ring-primary/40 transition">
              <EditorContent editor={editor} />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="prayer">Oración (opcional)</Label>
            <Textarea
              id="prayer"
              value={form.prayer ?? ""}
              onChange={(e) => setForm({ ...form, prayer: e.target.value })}
              rows={3}
              placeholder="Oración con la que cierra el devocional…"
              className="text-base rounded-xl"
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Fecha de publicación</Label>
            <ScheduleCalendar
              value={form.published_date}
              occupied={occupiedDays}
              // Quitar la fecha = volver a borrador. Si no, un programado
              // (is_published) pasaba a publicado SIN fecha y salía en Inicio
              // ya mismo, archivando el de hoy.
              onChange={(day) =>
                setForm({ ...form, published_date: day, ...(day ? {} : { is_published: false }) })
              }
            />
          </div>
          {form.published_date && (
            <p className="text-xs text-muted-foreground -mt-2">Sale en Inicio ese día.</p>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="author">Autor</Label>
            <Input
              id="author"
              value={form.author_name}
              onChange={(e) => setForm({ ...form, author_name: e.target.value })}
              className="h-11 text-base rounded-xl"
            />
          </div>
          {/* Con fecha, la fecha decide cuándo sale (esta casilla no hacía
              nada y salía marcada en los programados). Sin fecha, publicarlo
              ya = ponerle la fecha de hoy. */}
          {!form.published_date && (
            <label className="flex items-center gap-3 py-1">
              <input
                type="checkbox"
                checked={false}
                onChange={(e) =>
                  e.target.checked &&
                  setForm({ ...form, published_date: localDayKey(), is_published: true })
                }
                className="size-5 accent-primary"
              />
              <span className="text-sm text-foreground">Publicar hoy en Inicio</span>
            </label>
          )}
          <label className="flex items-start gap-3 py-1">
            <input
              type="checkbox"
              checked={form.hidden_in_community ?? false}
              onChange={(e) => setForm({ ...form, hidden_in_community: e.target.checked })}
              className="size-5 accent-primary mt-0.5"
            />
            <span className="text-sm text-foreground">
              Ocultar de Contenido
              <span className="block text-caption text-muted-foreground">
                Sigue saliendo en Inicio en su día; no aparece en Contenido.
              </span>
            </span>
          </label>
          {saveError && (
            <p className="text-sm text-destructive">
              No se pudo guardar. Tu texto sigue aquí: inténtalo de nuevo.
            </p>
          )}
          {!editing && draftSavedAt && (
            <p className="text-caption text-muted-foreground -mt-2">
              Borrador guardado en este dispositivo.
            </p>
          )}
          <Button onClick={handleSave} disabled={saving || !canSave} className="h-11 rounded-xl">
            {saving ? "Guardando…" : editing ? "Guardar cambios" : "Crear devocional"}
          </Button>
          {onDelete && (
            <button
              type="button"
              onClick={onDelete}
              className="py-2 text-center text-label font-medium text-destructive/90"
            >
              Eliminar devocional…
            </button>
          )}
        </div>
      </div>

      {/* Heading picker popover */}
      {headingsOpen && (
        <div
          ref={headingsRef}
          className="fixed left-4 right-4 z-[103] bg-card rounded-2xl shadow-xl border border-border/40 overflow-y-auto"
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
                setHeadingsOpen(false);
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
        </div>
      )}

      {/* Color picker popover */}
      {colorsOpen && (
        <div
          ref={colorsRef}
          className="fixed left-4 right-4 z-[103] bg-card rounded-2xl shadow-xl border border-border/40 p-4"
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
                    if (isActive) editor?.chain().unsetHighlight().unsetColor().run();
                    else editor?.chain().setHighlight({ color: c.bg }).setColor(c.text).run();
                    setColorsOpen(false);
                    setTimeout(() => editor?.commands.focus(), 80);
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

      {/* Format toolbar — in flow at the bottom, so with the keyboard open it
          sits right on top of it (like the Notes editor). Only shown while
          the reflection field is being edited. */}
      {showToolbar && (
        <div
          className="flex-shrink-0 border-t border-border/30 bg-background z-[102]"
          style={{ paddingBottom: keyboardInset > 0 ? 0 : "env(safe-area-inset-bottom)" }}
        >
          <div className="flex items-center gap-0.5 px-3 py-2 overflow-x-auto no-scrollbar">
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

            <div className="w-px h-5 bg-border mx-1 shrink-0" />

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

            <div className="w-px h-5 bg-border mx-1 shrink-0" />

            {/* Aa — heading picker */}
            <button
              onPointerDown={(e) => {
                e.preventDefault();
                const next = !headingsOpen;
                setHeadingsOpen(next);
                setColorsOpen(false);
                if (next) editor?.commands.blur();
              }}
              aria-label="Estilo de texto"
              className={
                "flex items-center justify-center size-9 shrink-0 rounded-xl transition-colors text-footnote font-bold " +
                (headingsOpen || editor?.isActive("heading") ? "chip is-on" : "chip")
              }
            >
              Aa
            </button>

            {/* Highlighter */}
            <button
              onPointerDown={(e) => {
                e.preventDefault();
                const next = !colorsOpen;
                setColorsOpen(next);
                setHeadingsOpen(false);
                if (next) editor?.commands.blur();
              }}
              aria-label="Marcador de color"
              className={
                "relative flex items-center justify-center size-9 shrink-0 rounded-xl transition-colors " +
                (colorsOpen || activeHighlight ? "chip is-on" : "chip")
              }
            >
              <Highlighter className="size-4" />
              {activeHighlight && !colorsOpen && (
                <span
                  className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full ring-1 ring-background"
                  style={{ backgroundColor: activeHighlight.bg }}
                />
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
