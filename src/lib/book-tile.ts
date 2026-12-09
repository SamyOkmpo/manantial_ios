import type { CSSProperties } from "react";
import type { BookMeta } from "@/lib/bible";
import { sectionForBook } from "@/lib/book-sections";

// Material de la ficha de libro (styles.css → .book-tile): mismas clases para
// la pestaña Biblia (<Link>) y la hoja del lector (<button>). El contenido es
// <BookTileContent> (src/components/books/BookPickerParts.tsx).

/** Clases + variables de la ficha (para <button> o <Link>). */
export function bookTileProps(book: BookMeta, opts: { active?: boolean; read: number }) {
  const done = opts.read >= book.chapters;
  return {
    className: "book-tile flex items-center gap-2.5 p-2 pr-2.5 rounded-2xl text-left min-w-0",
    "data-state": opts.active ? "current" : done ? "done" : undefined,
    style: { "--c": sectionForBook(book.slug).color } as CSSProperties,
  };
}
