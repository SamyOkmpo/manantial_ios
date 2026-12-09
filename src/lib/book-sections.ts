// ── Secciones canónicas de la Biblia (por tipo de texto) ─────────────────────
// Agrupa los libros por su género/sección (Pentateuco, Históricos, …) y les
// asigna un color con propósito, tipo "tabla periódica". Los rangos usan el
// orden canónico 1..66 (BookMeta.order), verificado contra src/data/bibles.
//
// Colores elegidos para que cada sección se distinga y "signifique" algo, y
// para leerse bien como chip suave (badgeStyle: fondo tenue + texto del color)
// tanto en claro como en oscuro:
//   Pentateuco  → dorado  (la Ley, el fundamento)
//   Históricos  → ámbar/tierra (relato, la historia del pueblo)
//   Poéticos    → violeta (sabiduría y poesía)
//   Prof. mayores → azul  (peso profético)
//   Prof. menores → cian  (profecía, más ligera)
//   Evangelios  → verde   (vida, buena noticia)
//   Hechos      → teal    (la iglesia en marcha)
//   Cartas Pablo → rosa/rojo (las epístolas paulinas)
//   Cartas grales → fucsia (epístolas generales)
//   Apocalipsis → rojo profundo (lo apocalíptico)
import { BOOKS_BY_SLUG } from "./bible";

export type BookSection = {
  id: string;
  label: string;
  /** Etiqueta corta para leyendas estrechas. */
  short: string;
  color: string;
  /** Rango de orden canónico (1-based, inclusivo). */
  min: number;
  max: number;
};

export const BOOK_SECTIONS: BookSection[] = [
  { id: "ley", label: "Pentateuco", short: "Ley", color: "#CA8A04", min: 1, max: 5 },
  { id: "historia", label: "Históricos", short: "Historia", color: "#B45309", min: 6, max: 17 },
  {
    id: "sabiduria",
    label: "Poéticos y sabiduría",
    short: "Sabiduría",
    color: "#7C3AED",
    min: 18,
    max: 22,
  },
  {
    id: "profMayores",
    label: "Profetas mayores",
    short: "P. mayores",
    color: "#2563EB",
    min: 23,
    max: 27,
  },
  {
    id: "profMenores",
    label: "Profetas menores",
    short: "P. menores",
    color: "#0891B2",
    min: 28,
    max: 39,
  },
  {
    id: "evangelios",
    label: "Evangelios",
    short: "Evangelios",
    color: "#16A34A",
    min: 40,
    max: 43,
  },
  { id: "hechos", label: "Hechos", short: "Hechos", color: "#0D9488", min: 44, max: 44 },
  { id: "pablo", label: "Cartas de Pablo", short: "Pablo", color: "#E11D48", min: 45, max: 57 },
  {
    id: "generales",
    label: "Cartas generales",
    short: "Generales",
    color: "#C026D3",
    min: 58,
    max: 65,
  },
  {
    id: "apocalipsis",
    label: "Apocalipsis",
    short: "Apocalipsis",
    color: "#B91C1C",
    min: 66,
    max: 66,
  },
];

export function sectionForOrder(order: number): BookSection {
  return BOOK_SECTIONS.find((s) => order >= s.min && order <= s.max) ?? BOOK_SECTIONS[0];
}

export function sectionForBook(slug: string): BookSection {
  const order = BOOKS_BY_SLUG[slug]?.order ?? 1;
  return sectionForOrder(order);
}
