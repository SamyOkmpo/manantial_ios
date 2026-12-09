import type { CSSProperties, ReactNode } from "react";
import { Check } from "lucide-react";
import type { BookMeta } from "@/lib/bible";
import type { BookSection } from "@/lib/book-sections";
import { SegIndicator } from "@/components/ui/segmented";

// Piezas COMPARTIDAS del selector de libros: la pestaña Biblia
// (src/routes/biblia.index.tsx) y la hoja del lector
// (src/components/reader/BookPickerSheet.tsx) se ven idénticas. Antes cada una
// tenía su copia (BookCard / BookRow, pestañas, chips, encabezados) y se
// desalineaban. El material («relieve»: superficie sólida con filo de luz y
// sombra en capas, SIN backdrop-filter) vive en styles.css → `.book-tile`,
// `.book-seal`, `.seg-track`, `.sec-chip`, `.field-sunken`.

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Nombre con el trozo buscado resaltado (sin tildes ni mayúsculas). */
function Highlighted({ text, query }: { text: string; query?: string }) {
  const q = query ? norm(query.trim()) : "";
  const i = q ? norm(text).indexOf(q) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded-[3px] bg-primary/20 text-inherit px-px">
        {text.slice(i, i + q.length)}
      </mark>
      {text.slice(i + q.length)}
    </>
  );
}

/** Contenido de la ficha: sello, nombre, capítulos y check de completo. */
export function BookTileContent({
  book,
  read,
  active,
  query,
}: {
  book: BookMeta;
  read: number;
  active?: boolean;
  query?: string;
}) {
  const done = read >= book.chapters;
  return (
    <>
      <span className="book-seal" data-done={done ? "" : undefined}>
        {book.abbr}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={
            "block text-body-sm font-semibold tracking-[-0.005em] truncate " +
            (active ? "text-primary" : "text-foreground")
          }
        >
          <Highlighted text={book.name} query={query} />
        </span>
        <span className="block text-caption text-muted-foreground/90 mt-px tabular-nums">
          {read > 0 ? `${read}/${book.chapters} cap.` : `${book.chapters} cap.`}
        </span>
      </span>
      {done && (
        <span className="done-badge" aria-label="Libro completo">
          <Check className="size-[11px]" strokeWidth={3.4} />
        </span>
      )}
    </>
  );
}

/** Encabezado de sección discreto: punto de color, nombre, conteo y filete.
 *  (Antes era un bloque tintado con barra y pastilla: con los chips y los
 *  sellos sumaba diez colores a la vez.) */
export function BookSectionHeader({ section, count }: { section: BookSection; count: number }) {
  return (
    <div className="flex items-center gap-2 mt-4 mb-2.5 px-0.5">
      <span className="size-[7px] rounded-full shrink-0" style={{ background: section.color }} />
      <p className="text-caption uppercase tracking-label font-bold text-foreground">
        {section.label}
      </p>
      <span className="text-caption text-muted-foreground font-medium">
        {count} {count === 1 ? "libro" : "libros"}
      </span>
      <span className="flex-1 h-px bg-border ml-1" />
    </div>
  );
}

/** Chip del índice de salto: texto sobrio, el color de la sección en el punto;
 *  el activo lleva velo + filo de SU color (nunca bloque sólido). */
export function SectionChip({
  section,
  active,
  onClick,
}: {
  section: BookSection;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      data-chip={section.id}
      onClick={onClick}
      aria-current={active ? "true" : undefined}
      className="sec-chip shrink-0 inline-flex items-center gap-[7px] h-8 pl-[11px] pr-[13px] rounded-full text-label font-semibold"
      style={{ "--c": section.color } as CSSProperties}
    >
      <span className="sec-chip-dot" />
      {section.short}
    </button>
  );
}

/** Pestañas Antiguo/Nuevo Testamento: carril hundido + pestaña en relieve. */
export function TestamentTabs({
  value,
  onChange,
  counts,
  size = "md",
}: {
  value: "ot" | "nt";
  onChange: (t: "ot" | "nt") => void;
  counts: { ot: number; nt: number };
  size?: "sm" | "md";
}) {
  return (
    <div className="seg-track flex gap-0.5 p-1 rounded-2xl" role="group" aria-label="Testamento">
      <SegIndicator index={value === "ot" ? 0 : 1} count={2} />
      {(["ot", "nt"] as const).map((t) => (
        <button
          key={t}
          onClick={() => onChange(t)}
          aria-pressed={value === t}
          className={
            "seg-btn flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold tracking-[0.005em] " +
            (size === "sm" ? "h-8 text-label" : "h-[34px] text-label")
          }
        >
          {t === "ot" ? "Antiguo Testamento" : "Nuevo Testamento"}
          <span className="seg-count">{counts[t]}</span>
        </button>
      ))}
    </div>
  );
}

/** Buscador hundido (sube a la superficie con aro primario al enfocarlo). */
export function BookSearchField({
  value,
  onChange,
  icon,
  size = "md",
}: {
  value: string;
  onChange: (v: string) => void;
  icon: ReactNode;
  size?: "sm" | "md";
}) {
  return (
    <div className="relative">
      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground/70 pointer-events-none">
        {icon}
      </span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Buscar libro…"
        enterKeyHint="search"
        className={
          "field-sunken w-full pl-10 pr-3.5 outline-none text-base placeholder:text-muted-foreground/60 " +
          (size === "sm" ? "h-10 rounded-xl" : "h-11 rounded-2xl")
        }
      />
    </div>
  );
}
