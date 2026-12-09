import { useQuery } from "@tanstack/react-query";
import {
  BOOKS_BY_SLUG,
  getVersion,
  parseReference,
  refLabel,
  type BibleVersionId,
} from "@/lib/bible";
import { chapterQueryOptions } from "@/lib/chapter-query";
import { useTheme } from "@/components/ThemeProvider";

// Panel: escribir una cita («Juan 3:16», «1 Co 13:4-7») y obtener su texto
// para revisarla (vista previa del versículo del día) o rellenar el texto del
// devocional. SOLO versiones LOCALES: el texto de API.Bible no se guarda en la
// base ni se redistribuye (términos de API.Bible).

const FALLBACK_LOCAL: BibleVersionId = "rvg";

export type VerseLookup =
  | { state: "empty" }
  | { state: "invalid"; message: string }
  | { state: "loading"; label: string }
  | {
      state: "ok";
      label: string;
      slug: string;
      chapter: number;
      verse: number;
      verseEnd?: number;
      text: string;
      versionShort: string;
    };

/** «Juan 3:16», «Juan 3:16-18» → partes. Sin versículo no sirve aquí. */
export function parseVerseRef(input: string) {
  const raw = input.trim();
  if (!raw) return { error: null as string | null, ref: null };
  const range = raw.match(/^(.*?\d+\s*[:.,]\s*\d+)\s*[-–]\s*(\d+)\s*$/);
  const head = range ? range[1] : raw;
  const r = parseReference(head);
  if (!r) {
    const looksDone = /\d+\s*[:.,]\s*\d+\s*$/.test(raw);
    return {
      error: looksDone ? "No reconozco esa cita. Ejemplo: Juan 3:16" : null,
      ref: null,
    };
  }
  if (!r.verse) return { error: null, ref: null };
  const verseEnd = range ? Number(range[2]) : undefined;
  if (verseEnd !== undefined && verseEnd < r.verse)
    return { error: "El rango termina antes de empezar.", ref: null };
  return { error: null, ref: { slug: r.slug, chapter: r.chapter, verse: r.verse, verseEnd } };
}

/** Versión local con la que se busca el texto: la que lee el admin si es
 *  local y en español; si no, RVG. */
export function useLocalLookupVersion(): BibleVersionId {
  const { version } = useTheme();
  const meta = getVersion(version);
  return meta && !meta.apiSource && meta.language === "es" ? version : FALLBACK_LOCAL;
}

export function useVerseLookup(input: string): VerseLookup {
  const version = useLocalLookupVersion();
  const { error, ref } = parseVerseRef(input);
  const q = useQuery({
    ...chapterQueryOptions(version, ref?.slug ?? "", ref?.chapter ?? 0),
    enabled: !!ref,
    networkMode: "always",
    staleTime: Infinity,
  });
  if (error) return { state: "invalid", message: error };
  if (!ref) return { state: "empty" };
  const label = refLabel(ref.slug, ref.chapter, ref.verse, ref.verseEnd);
  if (q.isLoading) return { state: "loading", label };
  const verses = q.data?.verses ?? [];
  if (q.isError || verses.length === 0)
    return { state: "invalid", message: "No se pudo cargar el texto. Revisa la conexión." };
  const last = verses[verses.length - 1]?.v ?? 0;
  const end = ref.verseEnd ?? ref.verse;
  const bookName = BOOKS_BY_SLUG[ref.slug]?.name ?? ref.slug;
  if (ref.verse > last || end > last)
    return {
      state: "invalid",
      message: `${bookName} ${ref.chapter} tiene ${last} versículos.`,
    };
  const text = verses
    .filter((v) => v.v >= ref.verse && v.v <= end)
    .map((v) => v.t.trim())
    .join(" ");
  return {
    state: "ok",
    label,
    slug: ref.slug,
    chapter: ref.chapter,
    verse: ref.verse,
    verseEnd: ref.verseEnd,
    text,
    versionShort: getVersion(version)?.short ?? "",
  };
}
