/**
 * Single source of truth for streak milestones and reading achievements.
 * Pure data + predicates, shared by the client UI (home, constancia) and the
 * server function that persists unlocks (syncAchievements). Icons are string
 * keys — not React components — so this module stays renderer-agnostic and
 * safe to import from server code.
 */
import { BOOKS_BY_SLUG } from "@/lib/bible";

export type AchievementIconKey =
  | "sparkles"
  | "flame"
  | "trophy"
  | "book"
  | "library"
  | "droplets"
  | "highlighter"
  | "pen"
  | "star"
  | "heart"
  | "sunrise"
  | "moon"
  | "calendar"
  | "bookHeart"
  | "headphones"
  | "users"
  | "message";

export type StreakMilestone = {
  /** Stable id persisted in user_achievements — never rename. */
  id: string;
  /** Streak days required. */
  d: number;
  label: string;
  emoji: string;
  icon: AchievementIconKey;
  color: string;
};

export const MILESTONES: StreakMilestone[] = [
  {
    id: "racha-1",
    d: 1,
    label: "Primer paso",
    emoji: "🌱",
    icon: "sparkles",
    color: "text-violet-400",
  },
  {
    id: "racha-3",
    d: 3,
    label: "Raíz que brota",
    emoji: "🌿",
    icon: "sparkles",
    color: "text-violet-400",
  },
  {
    id: "racha-7",
    d: 7,
    label: "Llama viva",
    emoji: "🔥",
    icon: "flame",
    color: "text-orange-400",
  },
  {
    id: "racha-14",
    d: 14,
    label: "Río constante",
    emoji: "🌊",
    icon: "flame",
    color: "text-orange-400",
  },
  {
    id: "racha-21",
    d: 21,
    label: "Montaña firme",
    emoji: "⛰️",
    icon: "trophy",
    color: "text-amber-400",
  },
  {
    id: "racha-30",
    d: 30,
    label: "Mes sereno",
    emoji: "🌙",
    icon: "trophy",
    color: "text-amber-400",
  },
  {
    id: "racha-60",
    d: 60,
    label: "Caminar firme",
    emoji: "🚶",
    icon: "trophy",
    color: "text-amber-400",
  },
  {
    id: "racha-100",
    d: 100,
    label: "Cien días",
    emoji: "🌳",
    icon: "trophy",
    color: "text-amber-400",
  },
  {
    id: "racha-150",
    d: 150,
    label: "Arroyo perenne",
    emoji: "💧",
    icon: "droplets",
    color: "text-sky-400",
  },
  {
    id: "racha-200",
    d: 200,
    label: "Roble junto al río",
    emoji: "🌲",
    icon: "trophy",
    color: "text-emerald-500",
  },
  {
    id: "racha-300",
    d: 300,
    label: "Corazón perseverante",
    emoji: "💛",
    icon: "trophy",
    color: "text-amber-500",
  },
  {
    id: "racha-365",
    d: 365,
    label: "Año del Señor",
    emoji: "👑",
    icon: "trophy",
    color: "text-amber-500",
  },
  {
    id: "racha-730",
    d: 730,
    label: "Fiel en todo tiempo",
    emoji: "🌟",
    icon: "sparkles",
    color: "text-fuchsia-400",
  },
];

// ── Reading achievements ──────────────────────────────────────────────────────

export const NT_BOOKS = [
  "mateo",
  "marcos",
  "lucas",
  "juan",
  "hechos",
  "romanos",
  "1-corintios",
  "2-corintios",
  "galatas",
  "efesios",
  "filipenses",
  "colosenses",
  "1-tesalonicenses",
  "2-tesalonicenses",
  "1-timoteo",
  "2-timoteo",
  "tito",
  "filemon",
  "hebreos",
  "santiago",
  "1-pedro",
  "2-pedro",
  "1-juan",
  "2-juan",
  "3-juan",
  "judas",
  "apocalipsis",
] as const;

export const OT_BOOKS = [
  "genesis",
  "exodo",
  "levitico",
  "numeros",
  "deuteronomio",
  "josue",
  "jueces",
  "rut",
  "1-samuel",
  "2-samuel",
  "1-reyes",
  "2-reyes",
  "1-cronicas",
  "2-cronicas",
  "esdras",
  "nehemias",
  "ester",
  "job",
  "salmos",
  "proverbios",
  "eclesiastes",
  "cantares",
  "isaias",
  "jeremias",
  "lamentaciones",
  "ezequiel",
  "daniel",
  "oseas",
  "joel",
  "amos",
  "abdias",
  "jonas",
  "miqueas",
  "nahum",
  "habacuc",
  "sofonias",
  "hageo",
  "zacarias",
  "malaquias",
] as const;

export type ReadingStatsInput = {
  uniqueChapters: number;
  uniqueBooks: number;
  booksProgress: { book: string; chaptersRead: number; readChaptersList?: number[] }[];
  // Interacción y ritmo (get_engagement_stats). Opcionales: un stats parcial o
  // el fallback legacy los deja sin definir y los predicados caen a 0/false.
  highlights?: number;
  notes?: number;
  favorites?: number;
  favoriteBooks?: number;
  maxChaptersInDay?: number;
  readWeekend?: boolean;
  earlyBird?: boolean;
  nightOwl?: boolean;
  // Para el reto del mes (no lo usa ningún predicado de logro, solo la tarjeta
  // de reto): días con lectura y capítulos del mes en curso.
  readDayKeys?: string[];
  chaptersThisMonth?: number;
  // get_extra_stats (nov. 2026). Devocionales y escuchas cuentan desde que se
  // empezaron a guardar, no hacia atrás.
  devotionals?: number;
  /** Mayor número de días seguidos con devocional leído. */
  devotionalStreak?: number;
  /** Capítulos escuchados enteros con «Escuchar capítulo». */
  listened?: number;
  /** Días con 2 capítulos o más. */
  goalDays?: number;
  friends?: number;
  comments?: number;
};

export type AchievementProgress = { current: number; target: number };

export type ReadingAchievement = {
  /** Stable id persisted in user_achievements — never rename. */
  id: string;
  label: string;
  desc: string;
  icon: AchievementIconKey;
  color: string;
  unlocked: (stats: ReadingStatsInput | undefined) => boolean;
  /** Avance hacia el logro, para pintar "37/50" en la UI de constancia. */
  progress: (stats: ReadingStatsInput | undefined) => AchievementProgress;
};

const GOSPELS = ["mateo", "marcos", "lucas", "juan"] as const;

function completedGospels(s: ReadingStatsInput | undefined): number {
  if (!s) return 0;
  return GOSPELS.filter((slug) => {
    const meta = BOOKS_BY_SLUG[slug];
    const p = s.booksProgress.find((b) => b.book === slug);
    return !!p && !!meta && p.chaptersRead >= meta.chapters;
  }).length;
}

function startedBooks(s: ReadingStatsInput | undefined, slugs: readonly string[]): number {
  if (!s) return 0;
  return slugs.filter((slug) => s.booksProgress.some((b) => b.book === slug && b.chaptersRead > 0))
    .length;
}

/** Cuántos de estos libros están COMPLETOS (todos sus capítulos leídos). */
function completedBooks(s: ReadingStatsInput | undefined, slugs: readonly string[]): number {
  if (!s) return 0;
  return slugs.filter((slug) => {
    const meta = BOOKS_BY_SLUG[slug];
    const p = s.booksProgress.find((b) => b.book === slug);
    return !!p && !!meta && p.chaptersRead >= meta.chapters;
  }).length;
}

/** ¿Se ha leído un capítulo CONCRETO? (necesita readChaptersList de la RPC). */
function hasReadChapter(s: ReadingStatsInput | undefined, book: string, chapter: number): boolean {
  return !!s?.booksProgress.find((b) => b.book === book)?.readChaptersList?.includes(chapter);
}

// Colecciones temáticas de libros (slugs ya presentes en OT_BOOKS/NT_BOOKS).
const PENTATEUCH = ["genesis", "exodo", "levitico", "numeros", "deuteronomio"] as const;
const WISDOM = ["job", "proverbios", "eclesiastes", "cantares"] as const;
const MAJOR_PROPHETS = ["isaias", "jeremias", "lamentaciones", "ezequiel", "daniel"] as const;
const MINOR_PROPHETS = [
  "oseas",
  "joel",
  "amos",
  "abdias",
  "jonas",
  "miqueas",
  "nahum",
  "habacuc",
  "sofonias",
  "hageo",
  "zacarias",
  "malaquias",
] as const;
const PAULINE = [
  "romanos",
  "1-corintios",
  "2-corintios",
  "galatas",
  "efesios",
  "filipenses",
  "colosenses",
  "1-tesalonicenses",
  "2-tesalonicenses",
  "1-timoteo",
  "2-timoteo",
  "tito",
  "filemon",
] as const;
const ISRAEL_HISTORY = [
  "josue",
  "jueces",
  "rut",
  "1-samuel",
  "2-samuel",
  "1-reyes",
  "2-reyes",
] as const;

export const READING_ACHIEVEMENTS: ReadingAchievement[] = [
  {
    id: "primera-palabra",
    label: "Primera palabra",
    desc: "Lee tu primer capítulo",
    icon: "book",
    color: "text-violet-400",
    unlocked: (s) => (s?.uniqueChapters ?? 0) >= 1,
    progress: (s) => ({ current: Math.min(s?.uniqueChapters ?? 0, 1), target: 1 }),
  },
  {
    id: "avido-lector",
    label: "Ávido lector",
    desc: "Lee 10 capítulos únicos",
    icon: "book",
    color: "text-blue-400",
    unlocked: (s) => (s?.uniqueChapters ?? 0) >= 10,
    progress: (s) => ({ current: s?.uniqueChapters ?? 0, target: 10 }),
  },
  {
    id: "explorador",
    label: "Explorador",
    desc: "Lee 5 libros diferentes",
    icon: "library",
    color: "text-teal-400",
    unlocked: (s) => (s?.uniqueBooks ?? 0) >= 5,
    progress: (s) => ({ current: s?.uniqueBooks ?? 0, target: 5 }),
  },
  {
    id: "salterio",
    label: "Salterio",
    desc: "Lee 10 capítulos de Salmos",
    icon: "book",
    color: "text-indigo-400",
    unlocked: (s) => {
      const p = s?.booksProgress.find((b) => b.book === "salmos");
      return (p?.chaptersRead ?? 0) >= 10;
    },
    progress: (s) => ({
      current: s?.booksProgress.find((b) => b.book === "salmos")?.chaptersRead ?? 0,
      target: 10,
    }),
  },
  {
    id: "evangelios",
    label: "Evangelios",
    desc: "Lee los 4 Evangelios completos",
    icon: "trophy",
    color: "text-amber-400",
    unlocked: (s) => completedGospels(s) >= 4,
    progress: (s) => ({ current: completedGospels(s), target: 4 }),
  },
  {
    id: "maraton-de-fe",
    label: "Maratón de fe",
    desc: "Lee 50 capítulos en total",
    icon: "flame",
    color: "text-orange-400",
    unlocked: (s) => (s?.uniqueChapters ?? 0) >= 50,
    progress: (s) => ({ current: s?.uniqueChapters ?? 0, target: 50 }),
  },
  {
    id: "centenario",
    label: "Centenario",
    desc: "Lee 100 capítulos en total",
    icon: "flame",
    color: "text-orange-500",
    unlocked: (s) => (s?.uniqueChapters ?? 0) >= 100,
    progress: (s) => ({ current: s?.uniqueChapters ?? 0, target: 100 }),
  },
  {
    id: "pentateuco",
    label: "Pentateuco",
    desc: "Completa los 5 libros de Moisés",
    icon: "library",
    color: "text-amber-500",
    unlocked: (s) => completedBooks(s, PENTATEUCH) >= PENTATEUCH.length,
    progress: (s) => ({ current: completedBooks(s, PENTATEUCH), target: PENTATEUCH.length }),
  },
  {
    id: "sabiduria",
    label: "Sabiduría",
    desc: "Completa Job, Proverbios, Eclesiastés y Cantares",
    icon: "book",
    color: "text-teal-400",
    unlocked: (s) => completedBooks(s, WISDOM) >= WISDOM.length,
    progress: (s) => ({ current: completedBooks(s, WISDOM), target: WISDOM.length }),
  },
  {
    id: "historia-israel",
    label: "Historia de Israel",
    desc: "Completa de Josué a 2 Reyes",
    icon: "library",
    color: "text-amber-400",
    unlocked: (s) => completedBooks(s, ISRAEL_HISTORY) >= ISRAEL_HISTORY.length,
    progress: (s) => ({
      current: completedBooks(s, ISRAEL_HISTORY),
      target: ISRAEL_HISTORY.length,
    }),
  },
  {
    id: "profetas-menores",
    label: "Los doce",
    desc: "Completa los 12 profetas menores",
    icon: "library",
    color: "text-indigo-400",
    unlocked: (s) => completedBooks(s, MINOR_PROPHETS) >= MINOR_PROPHETS.length,
    progress: (s) => ({
      current: completedBooks(s, MINOR_PROPHETS),
      target: MINOR_PROPHETS.length,
    }),
  },
  {
    id: "profetas-mayores",
    label: "Profetas mayores",
    desc: "Completa Isaías, Jeremías, Lamentaciones, Ezequiel y Daniel",
    icon: "library",
    color: "text-sky-400",
    unlocked: (s) => completedBooks(s, MAJOR_PROPHETS) >= MAJOR_PROPHETS.length,
    progress: (s) => ({
      current: completedBooks(s, MAJOR_PROPHETS),
      target: MAJOR_PROPHETS.length,
    }),
  },
  {
    id: "cartas-pablo",
    label: "Cartas de Pablo",
    desc: "Completa las 13 epístolas paulinas",
    icon: "book",
    color: "text-primary",
    unlocked: (s) => completedBooks(s, PAULINE) >= PAULINE.length,
    progress: (s) => ({ current: completedBooks(s, PAULINE), target: PAULINE.length }),
  },
  {
    id: "salterio-completo",
    label: "El Salterio",
    desc: "Lee los 150 Salmos",
    icon: "book",
    color: "text-indigo-400",
    unlocked: (s) => (s?.booksProgress.find((b) => b.book === "salmos")?.chaptersRead ?? 0) >= 150,
    progress: (s) => ({
      current: s?.booksProgress.find((b) => b.book === "salmos")?.chaptersRead ?? 0,
      target: 150,
    }),
  },
  {
    id: "peregrino-250",
    label: "Peregrino",
    desc: "Lee 250 capítulos en total",
    icon: "flame",
    color: "text-orange-500",
    unlocked: (s) => (s?.uniqueChapters ?? 0) >= 250,
    progress: (s) => ({ current: s?.uniqueChapters ?? 0, target: 250 }),
  },
  {
    id: "explorador-at",
    label: "Explorador del AT",
    desc: "Lee 20 libros del Antiguo Testamento",
    icon: "library",
    color: "text-amber-500",
    unlocked: (s) => startedBooks(s, OT_BOOKS) >= 20,
    progress: (s) => ({ current: startedBooks(s, OT_BOOKS), target: 20 }),
  },
  {
    id: "explorador-nt",
    label: "Explorador del NT",
    desc: "Lee todos los libros del NT",
    icon: "library",
    color: "text-primary",
    unlocked: (s) => startedBooks(s, NT_BOOKS) >= NT_BOOKS.length,
    progress: (s) => ({ current: startedBooks(s, NT_BOOKS), target: NT_BOOKS.length }),
  },

  // ── Interacción con el texto (subrayados, notas, favoritos) ──
  {
    id: "primer-trazo",
    label: "Primer trazo",
    desc: "Subraya tu primer versículo",
    icon: "highlighter",
    color: "text-violet-400",
    unlocked: (s) => (s?.highlights ?? 0) >= 1,
    progress: (s) => ({ current: Math.min(s?.highlights ?? 0, 1), target: 1 }),
  },
  {
    id: "iluminado",
    label: "Iluminado",
    desc: "Reúne 50 versículos subrayados",
    icon: "highlighter",
    color: "text-orange-400",
    unlocked: (s) => (s?.highlights ?? 0) >= 50,
    progress: (s) => ({ current: s?.highlights ?? 0, target: 50 }),
  },
  {
    id: "escriba",
    label: "Escriba",
    desc: "Escribe tu primera nota",
    icon: "pen",
    color: "text-blue-400",
    unlocked: (s) => (s?.notes ?? 0) >= 1,
    progress: (s) => ({ current: Math.min(s?.notes ?? 0, 1), target: 1 }),
  },
  {
    id: "diario-del-alma",
    label: "Diario del alma",
    desc: "Escribe 25 notas",
    icon: "pen",
    color: "text-teal-400",
    unlocked: (s) => (s?.notes ?? 0) >= 25,
    progress: (s) => ({ current: s?.notes ?? 0, target: 25 }),
  },
  {
    id: "tesoro-guardado",
    label: "Tesoro guardado",
    desc: "Guarda 10 versículos favoritos",
    icon: "star",
    color: "text-amber-400",
    unlocked: (s) => (s?.favorites ?? 0) >= 10,
    progress: (s) => ({ current: s?.favorites ?? 0, target: 10 }),
  },
  {
    id: "coleccionista",
    label: "Coleccionista",
    desc: "Ten favoritos en 10 libros distintos",
    icon: "heart",
    color: "text-pink-400",
    unlocked: (s) => (s?.favoriteBooks ?? 0) >= 10,
    progress: (s) => ({ current: s?.favoriteBooks ?? 0, target: 10 }),
  },

  // Niveles superiores de subrayados/notas/favoritos — se muestran AGRUPADOS
  // en una sola tarjeta que evoluciona (ACHIEVEMENT_FAMILIES), pero cada nivel
  // sigue siendo un id estable que se persiste y celebra por separado.
  {
    id: "subrayados-10",
    label: "Marcando el camino",
    desc: "Subraya 10 versículos",
    icon: "highlighter",
    color: "text-blue-400",
    unlocked: (s) => (s?.highlights ?? 0) >= 10,
    progress: (s) => ({ current: s?.highlights ?? 0, target: 10 }),
  },
  {
    id: "subrayados-200",
    label: "Manos de estudioso",
    desc: "Subraya 200 versículos",
    icon: "highlighter",
    color: "text-violet-400",
    unlocked: (s) => (s?.highlights ?? 0) >= 200,
    progress: (s) => ({ current: s?.highlights ?? 0, target: 200 }),
  },
  {
    id: "subrayados-1000",
    label: "Biblia iluminada",
    desc: "Subraya 1000 versículos",
    icon: "highlighter",
    color: "text-amber-400",
    unlocked: (s) => (s?.highlights ?? 0) >= 1000,
    progress: (s) => ({ current: s?.highlights ?? 0, target: 1000 }),
  },
  {
    id: "notas-10",
    label: "Apuntes del corazón",
    desc: "Escribe 10 notas",
    icon: "pen",
    color: "text-blue-400",
    unlocked: (s) => (s?.notes ?? 0) >= 10,
    progress: (s) => ({ current: s?.notes ?? 0, target: 10 }),
  },
  {
    id: "notas-100",
    label: "Comentarista",
    desc: "Escribe 100 notas",
    icon: "pen",
    color: "text-violet-400",
    unlocked: (s) => (s?.notes ?? 0) >= 100,
    progress: (s) => ({ current: s?.notes ?? 0, target: 100 }),
  },
  {
    id: "notas-500",
    label: "Tu propio comentario",
    desc: "Escribe 500 notas",
    icon: "pen",
    color: "text-amber-400",
    unlocked: (s) => (s?.notes ?? 0) >= 500,
    progress: (s) => ({ current: s?.notes ?? 0, target: 500 }),
  },
  {
    id: "favoritos-1",
    label: "Primer tesoro",
    desc: "Guarda tu primer favorito",
    icon: "star",
    color: "text-violet-400",
    unlocked: (s) => (s?.favorites ?? 0) >= 1,
    progress: (s) => ({ current: Math.min(s?.favorites ?? 0, 1), target: 1 }),
  },
  {
    id: "favoritos-50",
    label: "Cofre lleno",
    desc: "Guarda 50 versículos favoritos",
    icon: "star",
    color: "text-violet-400",
    unlocked: (s) => (s?.favorites ?? 0) >= 50,
    progress: (s) => ({ current: s?.favorites ?? 0, target: 50 }),
  },
  {
    id: "favoritos-200",
    label: "Bóveda de oro",
    desc: "Guarda 200 versículos favoritos",
    icon: "star",
    color: "text-amber-400",
    unlocked: (s) => (s?.favorites ?? 0) >= 200,
    progress: (s) => ({ current: s?.favorites ?? 0, target: 200 }),
  },

  // ── Ritmo y hábito (hora y día de lectura) ──
  {
    id: "madrugador",
    label: "Madrugador",
    desc: "Completa un capítulo antes de las 7 de la mañana",
    icon: "sunrise",
    color: "text-orange-400",
    unlocked: (s) => !!s?.earlyBird,
    progress: (s) => ({ current: s?.earlyBird ? 1 : 0, target: 1 }),
  },
  {
    id: "antes-de-dormir",
    label: "Antes de dormir",
    desc: "Completa un capítulo después de las 10 de la noche",
    icon: "moon",
    color: "text-indigo-400",
    unlocked: (s) => !!s?.nightOwl,
    progress: (s) => ({ current: s?.nightOwl ? 1 : 0, target: 1 }),
  },
  {
    id: "dia-de-reposo",
    label: "Día de reposo",
    desc: "Lee un sábado o un domingo",
    icon: "calendar",
    color: "text-emerald-400",
    unlocked: (s) => !!s?.readWeekend,
    progress: (s) => ({ current: s?.readWeekend ? 1 : 0, target: 1 }),
  },
  {
    id: "doble-jornada",
    label: "Doble jornada",
    desc: "Completa 5 capítulos en un mismo día",
    icon: "flame",
    color: "text-orange-500",
    unlocked: (s) => (s?.maxChaptersInDay ?? 0) >= 5,
    progress: (s) => ({ current: s?.maxChaptersInDay ?? 0, target: 5 }),
  },

  {
    id: "medio-camino",
    label: "Medio camino",
    desc: "Lee 595 capítulos, la mitad de la Biblia",
    icon: "trophy",
    color: "text-amber-400",
    unlocked: (s) => (s?.uniqueChapters ?? 0) >= 595,
    progress: (s) => ({ current: s?.uniqueChapters ?? 0, target: 595 }),
  },
  {
    id: "alfa-omega",
    label: "Alfa y Omega",
    desc: "Lee Génesis 1 y Apocalipsis 22",
    icon: "sparkles",
    color: "text-violet-400",
    unlocked: (s) => hasReadChapter(s, "genesis", 1) && hasReadChapter(s, "apocalipsis", 22),
    progress: (s) => ({
      current:
        (hasReadChapter(s, "genesis", 1) ? 1 : 0) + (hasReadChapter(s, "apocalipsis", 22) ? 1 : 0),
      target: 2,
    }),
  },
  {
    id: "cumbre-salmo-119",
    label: "La cumbre",
    desc: "Lee el Salmo 119, el capítulo más largo",
    icon: "trophy",
    color: "text-sky-400",
    unlocked: (s) => hasReadChapter(s, "salmos", 119),
    progress: (s) => ({ current: hasReadChapter(s, "salmos", 119) ? 1 : 0, target: 1 }),
  },
  {
    id: "versiculo-mas-corto",
    label: "Jesús lloró",
    desc: "Lee Juan 11, donde está el versículo más corto",
    icon: "droplets",
    color: "text-sky-400",
    unlocked: (s) => hasReadChapter(s, "juan", 11),
    progress: (s) => ({ current: hasReadChapter(s, "juan", 11) ? 1 : 0, target: 1 }),
  },
  {
    id: "toda-la-palabra",
    label: "Toda la Palabra",
    desc: "Lee todos los 66 libros",
    icon: "trophy",
    color: "text-amber-500",
    unlocked: (s) => (s?.uniqueBooks ?? 0) >= 66,
    progress: (s) => ({ current: s?.uniqueBooks ?? 0, target: 66 }),
  },
  {
    id: "toda-la-biblia",
    label: "Toda la Biblia",
    desc: "Lee los 1189 capítulos de la Biblia",
    icon: "trophy",
    color: "text-amber-500",
    unlocked: (s) => (s?.uniqueChapters ?? 0) >= 1189,
    progress: (s) => ({ current: s?.uniqueChapters ?? 0, target: 1189 }),
  },

  // ── Devocional (nov. 2026) ──
  {
    id: "devocional-1",
    label: "Primer alimento",
    desc: "Lee tu primer devocional hasta el final",
    icon: "bookHeart",
    color: "text-gold",
    unlocked: (s) => (s?.devotionals ?? 0) >= 1,
    progress: (s) => ({ current: Math.min(s?.devotionals ?? 0, 1), target: 1 }),
  },
  {
    id: "devocional-7",
    label: "Pan de cada día",
    desc: "Lee 7 devocionales",
    icon: "bookHeart",
    color: "text-gold",
    unlocked: (s) => (s?.devotionals ?? 0) >= 7,
    progress: (s) => ({ current: s?.devotionals ?? 0, target: 7 }),
  },
  {
    id: "devocional-30",
    label: "Mes de reflexión",
    desc: "Lee 30 devocionales",
    icon: "bookHeart",
    color: "text-gold",
    unlocked: (s) => (s?.devotionals ?? 0) >= 30,
    progress: (s) => ({ current: s?.devotionals ?? 0, target: 30 }),
  },
  {
    id: "devocional-100",
    label: "Corazón que medita",
    desc: "Lee 100 devocionales",
    icon: "bookHeart",
    color: "text-gold",
    unlocked: (s) => (s?.devotionals ?? 0) >= 100,
    progress: (s) => ({ current: s?.devotionals ?? 0, target: 100 }),
  },
  {
    id: "semana-devocional",
    label: "Semana devocional",
    desc: "Lee el devocional 7 días seguidos",
    icon: "sunrise",
    color: "text-gold",
    unlocked: (s) => (s?.devotionalStreak ?? 0) >= 7,
    progress: (s) => ({ current: Math.min(s?.devotionalStreak ?? 0, 7), target: 7 }),
  },

  // ── Escuchar (nov. 2026) ──
  {
    id: "escuchar-1",
    label: "Oídos atentos",
    desc: "Escucha un capítulo entero",
    icon: "headphones",
    color: "text-sky-400",
    unlocked: (s) => (s?.listened ?? 0) >= 1,
    progress: (s) => ({ current: Math.min(s?.listened ?? 0, 1), target: 1 }),
  },
  {
    id: "escuchar-10",
    label: "Fe por el oír",
    desc: "Escucha 10 capítulos enteros",
    icon: "headphones",
    color: "text-sky-400",
    unlocked: (s) => (s?.listened ?? 0) >= 10,
    progress: (s) => ({ current: s?.listened ?? 0, target: 10 }),
  },
  {
    id: "escuchar-50",
    label: "Voz que alimenta",
    desc: "Escucha 50 capítulos enteros",
    icon: "headphones",
    color: "text-sky-400",
    unlocked: (s) => (s?.listened ?? 0) >= 50,
    progress: (s) => ({ current: s?.listened ?? 0, target: 50 }),
  },

  // ── Ritmo, amigos y comunidad (nov. 2026) ──
  {
    id: "doble-porcion",
    label: "Doble porción",
    desc: "Lee 2 capítulos o más en 7 días distintos",
    icon: "calendar",
    color: "text-orange-400",
    unlocked: (s) => (s?.goalDays ?? 0) >= 7,
    progress: (s) => ({ current: Math.min(s?.goalDays ?? 0, 7), target: 7 }),
  },
  {
    id: "primer-amigo",
    label: "Compañero de camino",
    desc: "Ten tu primer amigo en Manantial",
    icon: "users",
    color: "text-emerald-400",
    unlocked: (s) => (s?.friends ?? 0) >= 1,
    progress: (s) => ({ current: Math.min(s?.friends ?? 0, 1), target: 1 }),
  },
  {
    id: "primer-comentario",
    label: "Voz en la comunidad",
    desc: "Comenta un devocional o una publicación",
    icon: "message",
    color: "text-emerald-400",
    unlocked: (s) => (s?.comments ?? 0) >= 1,
    progress: (s) => ({ current: Math.min(s?.comments ?? 0, 1), target: 1 }),
  },
];

// ── Rareza (tiers) ────────────────────────────────────────────────────────────
// Da a cada logro un "peso" visible: los comunes se ganan pronto, los
// legendarios son la cima. El color/anillo del tier es lo que crea el "quiero
// el dorado". Se mapea por id (no por objeto) para no tocar cada definición.

export type AchievementTier = "comun" | "raro" | "epico" | "legendario" | "celestial";

export const TIER_META: Record<
  AchievementTier,
  {
    label: string;
    color: string;
    ring: string;
    glow: string;
    hex: string;
    /** Solo Celestial: degradado nacarado (celeste → lavanda → rosa) para su
     *  icono. `hex` sigue siendo su color «plano» (textos, barras, imagen). */
    stops?: [string, string, string];
  }
> = {
  // Verde y no gris (nov. 2026): un logro común GANADO en gris parecía
  // bloqueado. Escala de rareza: verde → azul → violeta → dorado.
  comun: {
    label: "Común",
    color: "text-emerald-500",
    ring: "ring-border/50",
    glow: "",
    hex: "#10b981", // emerald-500
  },
  raro: {
    label: "Raro",
    color: "text-sky-400",
    ring: "ring-sky-400/40",
    glow: "shadow-[0_0_18px_-6px_rgba(56,189,248,0.55)]",
    hex: "#38bdf8", // sky-400
  },
  epico: {
    label: "Épico",
    color: "text-violet-400",
    ring: "ring-violet-400/45",
    glow: "shadow-[0_0_20px_-5px_rgba(167,139,250,0.6)]",
    hex: "#a78bfa", // violet-400
  },
  legendario: {
    label: "Legendario",
    color: "text-amber-400",
    ring: "ring-amber-400/55",
    glow: "shadow-[0_0_24px_-4px_rgba(251,191,36,0.7)]",
    hex: "#fbbf24", // amber-400
  },
  // Por encima de Legendario (nov. 2026), para MUY pocos logros (la cima de
  // cada camino). No añadir más de 5–6: si abunda deja de ser especial.
  celestial: {
    label: "Celestial",
    color: "text-fuchsia-400",
    ring: "ring-fuchsia-400/55",
    glow: "shadow-[0_0_26px_-4px_rgba(232,121,249,0.7)]",
    hex: "#d946ef", // fuchsia-500
    stops: ["#38bdf8", "#a78bfa", "#f472b6"],
  },
};

const TIERS: Record<string, AchievementTier> = {
  // Hitos de racha
  "racha-1": "comun",
  "racha-3": "comun",
  "racha-7": "raro",
  "racha-14": "raro",
  "racha-21": "raro",
  "racha-30": "epico",
  "racha-60": "epico",
  "racha-100": "epico",
  "racha-150": "legendario",
  "racha-200": "legendario",
  "racha-300": "legendario",
  "racha-365": "celestial",
  "racha-730": "celestial",
  // Lectura, interacción y ritmo
  "primera-palabra": "comun",
  "avido-lector": "comun",
  explorador: "comun",
  salterio: "comun",
  "primer-trazo": "comun",
  escriba: "comun",
  madrugador: "comun",
  "antes-de-dormir": "comun",
  "dia-de-reposo": "comun",
  "maraton-de-fe": "raro",
  centenario: "raro",
  evangelios: "raro",
  pentateuco: "raro",
  sabiduria: "raro",
  "historia-israel": "raro",
  "tesoro-guardado": "raro",
  "doble-jornada": "raro",
  "diario-del-alma": "raro",
  iluminado: "raro",
  "versiculo-mas-corto": "raro",
  "profetas-menores": "epico",
  "profetas-mayores": "epico",
  "cartas-pablo": "epico",
  "salterio-completo": "epico",
  "peregrino-250": "epico",
  "explorador-at": "epico",
  "explorador-nt": "epico",
  coleccionista: "epico",
  // Niveles altos de las familias
  "subrayados-10": "comun",
  "subrayados-200": "epico",
  "subrayados-1000": "celestial",
  "notas-10": "comun",
  "notas-100": "epico",
  "notas-500": "celestial",
  "favoritos-1": "comun",
  "favoritos-50": "epico",
  "favoritos-200": "legendario",
  "alfa-omega": "epico",
  "cumbre-salmo-119": "epico",
  "medio-camino": "legendario",
  "toda-la-palabra": "legendario",
  "toda-la-biblia": "celestial",
  // Nov. 2026
  "devocional-1": "comun",
  "devocional-7": "raro",
  "devocional-30": "epico",
  "devocional-100": "legendario",
  "semana-devocional": "raro",
  "escuchar-1": "comun",
  "escuchar-10": "raro",
  "escuchar-50": "epico",
  "doble-porcion": "raro",
  "primer-amigo": "comun",
  "primer-comentario": "comun",
};

export function tierOf(id: string): AchievementTier {
  return TIERS[id] ?? "comun";
}

/** Color de un logro o hito: el de su rareza (insignias, hitos, compartir). */
export function tierHex(id: string): string {
  return TIER_META[tierOf(id)].hex;
}

// ── El Camino (niveles espirituales) ──────────────────────────────────────────
// "Niveles y experiencia" con el alma de Manantial: en vez de puntos y rangos,
// etapas de crecimiento (Salmo 1 / Jeremías 17 — el árbol junto a las aguas).
// La "profundidad" se deriva de lo que YA se mide: capítulos leídos, mejor
// racha y logros desbloqueados. Sin tabla nueva.

export type CaminoStage = { name: string; emoji: string; blurb: string; floor: number };

export const CAMINO_STAGES: CaminoStage[] = [
  { name: "Semilla", emoji: "🌱", blurb: "Todo empieza por sembrar", floor: 0 },
  { name: "Raíz que bebe", emoji: "🌿", blurb: "Buscas el agua cada día", floor: 40 },
  { name: "Brote verde", emoji: "🍃", blurb: "La Palabra ya da hojas", floor: 120 },
  { name: "Árbol joven", emoji: "🌳", blurb: "Firme, empiezas a dar fruto", floor: 280 },
  { name: "Árbol frondoso", emoji: "🌲", blurb: "Das sombra y sostén", floor: 600 },
  { name: "Roble junto al río", emoji: "🌊", blurb: "Plantado junto a las aguas", floor: 1000 },
];

export type CaminoInput = {
  uniqueChapters: number;
  longestStreak: number;
  achievementsUnlocked: number;
};

export function caminoScore(i: CaminoInput): number {
  return i.uniqueChapters + i.longestStreak * 2 + i.achievementsUnlocked * 4;
}

export type CaminoState = {
  stageIndex: number;
  stage: CaminoStage;
  next: CaminoStage | null;
  score: number;
  /** Avance 0-100 hacia la siguiente etapa (100 en la última). */
  progressPct: number;
  /** Puntos que faltan para la siguiente etapa (0 en la última). */
  toNext: number;
};

export function computeCamino(i: CaminoInput): CaminoState {
  const score = caminoScore(i);
  let idx = 0;
  for (let k = 0; k < CAMINO_STAGES.length; k++) {
    if (score >= CAMINO_STAGES[k].floor) idx = k;
  }
  const stage = CAMINO_STAGES[idx];
  const next = CAMINO_STAGES[idx + 1] ?? null;
  const progressPct = next
    ? Math.min(100, ((score - stage.floor) / (next.floor - stage.floor)) * 100)
    : 100;
  const toNext = next ? Math.max(0, next.floor - score) : 0;
  return { stageIndex: idx, stage, next, score, progressPct, toNext };
}

// ── Unified lookup / compute ──────────────────────────────────────────────────

export type AchievementMeta = {
  id: string;
  label: string;
  desc: string;
  emoji?: string;
  kind: "milestone" | "reading";
  tier: AchievementTier;
};

export const ACHIEVEMENTS_BY_ID: Record<string, AchievementMeta> = Object.fromEntries([
  ...MILESTONES.map((m) => [
    m.id,
    {
      id: m.id,
      label: m.label,
      desc: `${m.d} ${m.d === 1 ? "día" : "días seguidos"}`,
      emoji: m.emoji,
      kind: "milestone",
      tier: tierOf(m.id),
    },
  ]),
  ...READING_ACHIEVEMENTS.map((a) => [
    a.id,
    { id: a.id, label: a.label, desc: a.desc, kind: "reading", tier: tierOf(a.id) },
  ]),
]);

/** All achievement ids currently earned, given streak + reading stats. */
export function computeUnlockedIds(input: {
  longestStreak: number;
  stats: ReadingStatsInput;
}): string[] {
  const ids: string[] = [];
  for (const m of MILESTONES) {
    if (input.longestStreak >= m.d) ids.push(m.id);
  }
  for (const a of READING_ACHIEVEMENTS) {
    if (a.unlocked(input.stats)) ids.push(a.id);
  }
  return ids;
}

// ── Familias de logros (tarjetas que evolucionan) ─────────────────────────────
// Los logros numéricos secuenciales (capítulos, subrayados, notas, favoritos…)
// se agrupan en UNA tarjeta que sube de nivel, en vez de una fila por umbral.
// Cada nivel sigue siendo un id independiente (se persiste y se celebra); esto
// es solo la capa de PRESENTACIÓN.

export type AchievementFamily = {
  id: string;
  title: string;
  icon: AchievementIconKey;
  emoji: string;
  /** Unidad del valor medido [singular, plural], p. ej. para la imagen de
   *  compartir: "1.024 versículos subrayados". */
  unit: [string, string];
  /** ids miembros en orden ASCENDENTE de umbral. */
  memberIds: string[];
};

export const ACHIEVEMENT_FAMILIES: AchievementFamily[] = [
  {
    id: "fam-capitulos",
    title: "Capítulos leídos",
    icon: "book",
    emoji: "📖",
    unit: ["capítulo leído", "capítulos leídos"],
    memberIds: [
      "primera-palabra",
      "avido-lector",
      "maraton-de-fe",
      "centenario",
      "peregrino-250",
      "medio-camino",
      "toda-la-biblia",
    ],
  },
  {
    id: "fam-subrayados",
    title: "Subrayados",
    icon: "highlighter",
    emoji: "🖍️",
    unit: ["versículo subrayado", "versículos subrayados"],
    memberIds: ["primer-trazo", "subrayados-10", "iluminado", "subrayados-200", "subrayados-1000"],
  },
  {
    id: "fam-notas",
    title: "Notas",
    icon: "pen",
    emoji: "✍️",
    unit: ["nota escrita", "notas escritas"],
    memberIds: ["escriba", "notas-10", "diario-del-alma", "notas-100", "notas-500"],
  },
  {
    id: "fam-favoritos",
    title: "Favoritos",
    icon: "star",
    emoji: "⭐",
    unit: ["versículo favorito", "versículos favoritos"],
    memberIds: ["favoritos-1", "tesoro-guardado", "favoritos-50", "favoritos-200"],
  },
  {
    id: "fam-salmos",
    title: "Salmos",
    icon: "book",
    emoji: "🎶",
    unit: ["salmo leído", "salmos leídos"],
    memberIds: ["salterio", "salterio-completo"],
  },
  {
    id: "fam-libros",
    title: "Libros explorados",
    icon: "library",
    emoji: "📚",
    unit: ["libro explorado", "libros explorados"],
    memberIds: ["explorador", "toda-la-palabra"],
  },
  {
    id: "fam-devocionales",
    title: "Devocionales",
    icon: "bookHeart",
    emoji: "🙏",
    unit: ["devocional leído", "devocionales leídos"],
    memberIds: ["devocional-1", "devocional-7", "devocional-30", "devocional-100"],
  },
  {
    id: "fam-escuchar",
    title: "Capítulos escuchados",
    icon: "headphones",
    emoji: "🎶",
    unit: ["capítulo escuchado", "capítulos escuchados"],
    memberIds: ["escuchar-1", "escuchar-10", "escuchar-50"],
  },
];

// ── Secciones de «Lectura» en Constancia (nov. 2026) ──────────────────────────
// Antes era una sola lista larga sin orden. Cada entrada es el id de una
// FAMILIA (fam-…) o de un logro suelto. Logro nuevo → añadirlo a una sección.
export type AchievementSection = { id: string; title: string; items: string[] };

export const ACHIEVEMENT_SECTIONS: AchievementSection[] = [
  {
    id: "recorrer",
    title: "Recorrer la Biblia",
    items: ["fam-capitulos", "fam-libros", "explorador-at", "explorador-nt", "alfa-omega"],
  },
  {
    id: "libros",
    title: "Libros y secciones",
    items: [
      "pentateuco",
      "historia-israel",
      "sabiduria",
      "fam-salmos",
      "cumbre-salmo-119",
      "profetas-mayores",
      "profetas-menores",
      "evangelios",
      "versiculo-mas-corto",
      "cartas-pablo",
    ],
  },
  {
    id: "estudio",
    title: "Estudio",
    items: ["fam-subrayados", "fam-notas", "fam-favoritos", "coleccionista"],
  },
  {
    id: "devocional",
    title: "Devocional y comunidad",
    items: ["fam-devocionales", "semana-devocional", "primer-amigo", "primer-comentario"],
  },
  {
    id: "ritmo",
    title: "Ritmo y escucha",
    items: [
      "fam-escuchar",
      "doble-porcion",
      "doble-jornada",
      "madrugador",
      "antes-de-dormir",
      "dia-de-reposo",
    ],
  },
];

const READING_BY_ID: Record<string, ReadingAchievement> = Object.fromEntries(
  READING_ACHIEVEMENTS.map((a) => [a.id, a]),
);

/** ids que se muestran dentro de una familia (excluidos de la lista suelta). */
export const FAMILY_MEMBER_IDS = new Set<string>(ACHIEVEMENT_FAMILIES.flatMap((f) => f.memberIds));

export type FamilyLevelState = {
  id: string;
  target: number;
  label: string;
  tier: AchievementTier;
  reached: boolean;
};

export type FamilyState = {
  family: AchievementFamily;
  value: number;
  levels: FamilyLevelState[];
  reachedCount: number;
  /** Nivel más alto alcanzado (o null si ninguno). */
  current: FamilyLevelState | null;
  /** Próximo nivel sin alcanzar (o null si está al máximo). */
  next: FamilyLevelState | null;
  maxed: boolean;
  /** Avance 0-100 hacia el próximo nivel. */
  progressPct: number;
};

/**
 * Estado de una familia dado el stats y el conjunto de ids YA GANADOS
 * (persistidos). Un nivel cuenta como alcanzado si el valor actual llega al
 * umbral O si ya estaba ganado antes (aunque los datos hayan cambiado luego).
 */
export function computeFamilyState(
  family: AchievementFamily,
  stats: ReadingStatsInput | undefined,
  earned: ReadonlySet<string>,
): FamilyState {
  const members = family.memberIds
    .map((id) => READING_BY_ID[id])
    .filter((a): a is ReadingAchievement => !!a);
  // El valor real es el MÁXIMO de los miembros: el primer nivel suele limitar
  // su progreso a 1 (`Math.min(x, 1)`, "tu primer…"), y antes se leía solo de
  // él — la familia mostraba "1" siempre y la barra al siguiente nivel no
  // avanzaba nunca.
  const value = members.reduce((max, a) => Math.max(max, a.progress(stats).current), 0);
  const levels: FamilyLevelState[] = members.map((a) => ({
    id: a.id,
    target: a.progress(stats).target,
    label: a.label,
    tier: tierOf(a.id),
    reached: earned.has(a.id) || a.unlocked(stats),
  }));
  const reachedLevels = levels.filter((l) => l.reached);
  const current = reachedLevels.length ? reachedLevels[reachedLevels.length - 1] : null;
  const next = levels.find((l) => !l.reached) ?? null;
  const floor = current?.target ?? 0;
  const progressPct = next
    ? Math.min(100, Math.max(0, ((value - floor) / (next.target - floor)) * 100))
    : 100;
  return {
    family,
    value,
    levels,
    reachedCount: reachedLevels.length,
    current,
    next,
    maxed: !next,
    progressPct,
  };
}
