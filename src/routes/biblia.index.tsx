import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useIsoLayoutEffect } from "@/hooks/useIsoLayoutEffect";
import { useEntranceFloat } from "@/hooks/useEntranceFloat";
import { Search, BookOpen, ArrowRight } from "lucide-react";
import { useStuck } from "@/hooks/useStuck";
import { AppShell } from "@/components/AppShell";
import { PageHeader } from "@/components/PageParts";
import { BOOKS_BY_SLUG, booksForVersion, type BookMeta } from "@/lib/bible";
import { pickLastRead, readLocalLastRead } from "@/lib/last-read";
import { BOOK_SECTIONS, type BookSection } from "@/lib/book-sections";
import {
  BookSearchField,
  BookSectionHeader,
  BookTileContent,
  SectionChip,
  TestamentTabs,
} from "@/components/books/BookPickerParts";
import { bookTileProps } from "@/lib/book-tile";
import { useTheme } from "@/components/ThemeProvider";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { READING_STATS_STALE_MS, fetchReadingStats } from "@/hooks/useDailyActivity";
import { useSession } from "@/hooks/useSession";
import { haptic } from "@/lib/haptics";
import { hasPendingNewTab } from "@/lib/reading-tabs";

export const Route = createFileRoute("/biblia/")({
  head: () => ({ meta: [{ title: "Biblia · Manantial" }] }),
  component: BibliaIndex,
});

const LS_TAB = "manantial.biblia.tab";

// Marca la auto-reanudación como consumida en cuanto el usuario ELIGE algo a
// mano (un libro, o la tarjeta "Continuar leyendo"). Sin esto, la reanudación
// basada en el servidor (asíncrona) volvía a dispararse al REMONTAR /biblia
// —p. ej. al volver con el gesto de deslizar de iOS desde un libro ya abierto—.
function markBibliaResumed() {
  try {
    sessionStorage.setItem("manantial.lastRead.resumed", "1");
  } catch {
    /* almacenamiento no disponible */
  }
}

const sectionAnchorId = (id: string) => `sec-${id}`;

/** Secciones (color + rango canónico) con los libros de la versión que caen en
 *  cada una, para la pestaña indicada. Reutiliza BOOK_SECTIONS —la misma fuente
 *  de verdad que el selector del lector— para que colores y agrupación coincidan. */
function sectionsFor(
  testament: "ot" | "nt",
  versionBooks: BookMeta[],
): { section: BookSection; books: BookMeta[] }[] {
  return BOOK_SECTIONS.map((section) => ({
    section,
    books: versionBooks.filter(
      (b) => b.testament === testament && b.order >= section.min && b.order <= section.max,
    ),
  })).filter((g) => g.books.length > 0);
}

function BibliaIndex() {
  const [q, setQ] = useState("");
  const [tab, setTabState] = useState<"ot" | "nt">(() => {
    if (typeof window === "undefined") return "ot";
    return localStorage.getItem(LS_TAB) === "nt" ? "nt" : "ot";
  });
  const setTab = (t: "ot" | "nt") => {
    setTabState(t);
    try {
      localStorage.setItem(LS_TAB, t);
    } catch {
      /* ignore */
    }
  };
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const navigate = useNavigate();
  const { version } = useTheme();
  const { user } = useSession();
  const versionBooks = booksForVersion(version);
  const entranceFloat = useEntranceFloat("biblia");

  // Reanudación INSTANTÁNEA desde el respaldo local (el lector lo escribe al
  // abrir cualquier capítulo): el destino se conoce de forma síncrona y la lista
  // ni siquiera llega a pintarse.
  // ¿El "+" del conmutador dejó una pestaña nueva pendiente? Entonces NO se
  // auto-reanuda: el usuario vino aquí EXPRESAMENTE a elegir el pasaje de la
  // pestaña nueva, así que siempre debe ver la lista (no saltar al último
  // capítulo, que además se abriría como la pestaña nueva sin poder elegir).
  const [newTabPending] = useState(() => {
    if (typeof window === "undefined") return false;
    return hasPendingNewTab();
  });
  // Llegando desde el "+" de las pestañas, la lista entra flotando (también
  // donde no hay View Transitions): sin esto aparecía de golpe tras la página
  // en blanco que crece desde el botón.
  const float = entranceFloat || (newTabPending ? "animate-float-up" : "");

  const [resumeTarget] = useState(() => {
    if (typeof window === "undefined") return null;
    try {
      if (hasPendingNewTab()) return null;
      if (sessionStorage.getItem("manantial.lastRead.resumed") === "1") return null;
      const raw = localStorage.getItem("manantial.lastRead");
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { book?: string; chapter?: number };
      const meta = parsed.book ? BOOKS_BY_SLUG[parsed.book] : undefined;
      if (!meta || !parsed.chapter || parsed.chapter < 1 || parsed.chapter > meta.chapters) {
        return null;
      }
      return { book: parsed.book!, chapter: parsed.chapter };
    } catch {
      return null;
    }
  });
  // ¿Ya se reanudó en esta sesión? (para no volver a redirigir al remontar.)
  const [resumedFlag] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return sessionStorage.getItem("manantial.lastRead.resumed") === "1";
    } catch {
      return false;
    }
  });
  useIsoLayoutEffect(() => {
    if (!resumeTarget) return;
    sessionStorage.setItem("manantial.lastRead.resumed", "1");
    navigate({
      to: "/biblia/$book/$chapter",
      params: { book: resumeTarget.book, chapter: String(resumeTarget.chapter) },
      search: { verse: undefined, openNotes: false },
      replace: true,
    });
  }, []);

  const statsQ = useQuery({
    queryKey: ["reading-stats"],
    queryFn: fetchReadingStats,
    retry: false,
    enabled: !!user,
    staleTime: READING_STATS_STALE_MS,
  });

  const progressByBook = useMemo(() => {
    const map: Record<string, { chaptersRead: number }> = {};
    for (const bp of statsQ.data?.booksProgress ?? []) {
      map[bp.book] = { chaptersRead: bp.chaptersRead };
    }
    return map;
  }, [statsQ.data]);

  // Copia local (la escribe el lector al abrir cada capítulo) + la del
  // servidor: manda la local salvo lectura posterior en otro dispositivo (ver
  // src/lib/last-read.ts). Solo la del servidor podía ir atrasada.
  const [localLastRead, setLocalLastRead] = useState<ReturnType<typeof readLocalLastRead>>(null);
  useIsoLayoutEffect(() => {
    setLocalLastRead(readLocalLastRead());
  }, []);
  const lastRead = pickLastRead(statsQ.data?.lastRead ?? null, localLastRead);

  // Auto-resume (respaldo del servidor): en la primera visita lleva directo a
  // donde se quedó, aunque no hubiera copia local.
  useEffect(() => {
    if (newTabPending) return; // "+": mostrar la lista, no reanudar
    if (sessionStorage.getItem("manantial.lastRead.resumed") === "1") return;
    if (!lastRead?.book || !lastRead?.chapter) return;
    const meta = BOOKS_BY_SLUG[lastRead.book];
    if (!meta) return;
    if (lastRead.chapter < 1 || lastRead.chapter > meta.chapters) return;
    sessionStorage.setItem("manantial.lastRead.resumed", "1");
    navigate({
      to: "/biblia/$book/$chapter",
      params: { book: lastRead.book, chapter: String(lastRead.chapter) },
      search: { verse: undefined, openNotes: false },
      replace: true,
    });
  }, [lastRead, navigate, newTabPending]);

  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const query = norm(q.trim());
  const isSearching = query.length > 0;

  const allFiltered = useMemo(
    () =>
      versionBooks.filter(
        (b) => !query || norm(b.name).includes(query) || norm(b.abbr).includes(query),
      ),
    [query, versionBooks],
  );
  const filteredOT = allFiltered.filter((b) => b.testament === "ot");
  const filteredNT = allFiltered.filter((b) => b.testament === "nt");
  const totalOT = versionBooks.filter((b) => b.testament === "ot").length;
  const totalNT = versionBooks.filter((b) => b.testament === "nt").length;

  const lastReadMeta = lastRead?.book ? BOOKS_BY_SLUG[lastRead.book] : null;

  const activeSections = sectionsFor(tab, versionBooks);
  // Mientras dura el scroll suave de un salto, el scroll-spy no manda: el chip
  // tocado se marca al instante y se queda (antes, el encabezado aterrizaba
  // justo en la línea de corte —o no llegaba, en las últimas secciones— y se
  // quedaba marcada la sección anterior).
  const jumpLockRef = useRef<string | null>(null);
  const jumpTimerRef = useRef<number | undefined>(undefined);
  const jumpTo = (id: string) => {
    jumpLockRef.current = id;
    setActiveSection(id);
    window.clearTimeout(jumpTimerRef.current);
    jumpTimerRef.current = window.setTimeout(() => (jumpLockRef.current = null), 1200);
    document
      .getElementById(sectionAnchorId(id))
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Barra fija (buscador + pestañas): en aurora, transparente en reposo y
  // vidrio solo pegada arriba (ver useStuck y .aurora-sticky).
  const { sentinelRef: stickySentinelRef, stuck } = useStuck();

  // Scroll-spy: resalta en el índice la sección cuyo encabezado ya pasó bajo la
  // barra sticky (scroll a nivel de documento — ver AppShell).
  useEffect(() => {
    if (isSearching || activeSections.length === 0) {
      setActiveSection(null);
      return;
    }
    // = scroll-mt-[11rem] de las secciones + margen para los decimales del
    // scroll suave (si no, el encabezado quedaba a 176.4px y no contaba).
    const LINE = 176 + 12;
    const compute = () => {
      if (jumpLockRef.current) return;
      let current = activeSections[0]?.section.id ?? null;
      for (const { section } of activeSections) {
        const el = document.getElementById(sectionAnchorId(section.id));
        if (el && el.getBoundingClientRect().top <= LINE) current = section.id;
      }
      // Al fondo de la página las últimas secciones nunca suben hasta la línea:
      // si ya no se puede bajar más, la activa es la última.
      const doc = document.documentElement;
      if (window.innerHeight + window.scrollY >= doc.scrollHeight - 4) {
        current = activeSections[activeSections.length - 1]?.section.id ?? current;
      }
      setActiveSection((prev) => (prev === current ? prev : current));
    };
    compute();
    let raf = 0;
    const onScroll = () => {
      // Durante un salto, cada evento de scroll alarga el bloqueo: se suelta
      // cuando el scroll suave termina de verdad (300ms sin eventos).
      if (jumpLockRef.current) {
        window.clearTimeout(jumpTimerRef.current);
        jumpTimerRef.current = window.setTimeout(() => (jumpLockRef.current = null), 300);
        return;
      }
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(compute);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSearching, tab, version]);

  // No pintar la lista mientras aún puede dispararse una reanudación: si no hay
  // copia local pero el servidor podría tener última lectura (sesión sin
  // reanudar + usuario con stats cargando o ya con lastRead), esperamos en
  // blanco a que el efecto redirija — así se elimina el "aparece la lista y
  // luego salta al capítulo".
  const mightResume =
    !newTabPending &&
    !resumedFlag &&
    !!user &&
    (statsQ.isLoading || (!!lastRead?.book && !!lastRead?.chapter));
  if (resumeTarget || mightResume) {
    return (
      <AppShell>
        <div className="min-h-[70vh]" />
      </AppShell>
    );
  }

  return (
    <AppShell wide>
      {/* Vidrio en buscador, pestañas y libros (mismo material que el Inicio;
          ver .glass-surface en styles.css). display:contents: no cambia el layout. */}
      <div className="glass-surface contents">
        <PageHeader
          className={float}
          eyebrow="Sagrada Escritura"
          title="La Biblia"
          subtitle={
            versionBooks.length === 66
              ? "66 libros · Antiguo y Nuevo Testamento"
              : versionBooks.length === 39
                ? "39 libros · Antiguo Testamento"
                : versionBooks.length === 27
                  ? "27 libros · Nuevo Testamento"
                  : `${versionBooks.length} libros`
          }
        />

        {/* Continuar leyendo */}
        {lastRead?.book && lastRead?.chapter && lastReadMeta && (
          <div className={`px-5 mt-4 ${float}`}>
            <Link
              to="/biblia/$book/$chapter"
              params={{ book: lastRead.book, chapter: String(lastRead.chapter) }}
              search={{ verse: undefined, openNotes: false }}
              onClick={markBibliaResumed}
              data-state="current"
              className="raised flex items-center justify-between gap-3 px-4 py-3.5 rounded-2xl group"
            >
              <div className="flex items-center gap-3">
                <div className="icon-raised size-10 rounded-xl flex items-center justify-center shrink-0">
                  <BookOpen className="size-4.5 text-primary" strokeWidth={1.6} />
                </div>
                <div>
                  <p className="text-2xs uppercase tracking-eyebrow text-primary font-semibold mb-0.5">
                    Continuar leyendo
                  </p>
                  <p className="text-callout font-semibold text-foreground leading-snug">
                    {lastReadMeta.name} <span className="text-primary">{lastRead.chapter}</span>
                  </p>
                </div>
              </div>
              <span className="size-8 rounded-full grid place-items-center shrink-0 bg-primary/10 ring-1 ring-primary/20">
                <ArrowRight className="size-4 text-primary group-hover:translate-x-0.5 transition-transform" />
              </span>
            </Link>
          </div>
        )}

        {/* Sticky: buscador + pestañas + índice de secciones */}
        <div ref={stickySentinelRef} aria-hidden className="h-px -mb-px" />
        <div
          className={
            "aurora-sticky px-5 mt-4 sticky top-0 z-10 bg-background pb-3 pt-1" +
            (stuck ? " is-stuck" : "")
          }
        >
          <BookSearchField value={q} onChange={setQ} icon={<Search className="size-4" />} />

          {!isSearching && (
            <div className="mt-2.5">
              <TestamentTabs value={tab} onChange={setTab} counts={{ ot: totalOT, nt: totalNT }} />
            </div>
          )}

          {/* Índice de salto (colores de sección) */}
          {!isSearching && activeSections.length > 0 && (
            <div className="flex gap-[7px] overflow-x-auto no-scrollbar -mx-1 px-1 pt-0.5 pb-1 mt-2.5">
              {activeSections.map(({ section: s }) => (
                <SectionChip
                  key={s.id}
                  section={s}
                  active={activeSection === s.id}
                  onClick={() => jumpTo(s.id)}
                />
              ))}
            </div>
          )}
        </div>

        {/* Resultados de búsqueda (cruzan ambos testamentos) */}
        {isSearching && (
          <section className="mb-6 animate-float-up">
            {allFiltered.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-8 py-16 text-center">
                <Search className="size-8 text-muted-foreground/30" strokeWidth={1.2} />
                <p className="text-body-sm font-semibold text-foreground/70 mt-1">Sin resultados</p>
                <p className="text-label text-muted-foreground/50">
                  Intenta con el nombre completo o la abreviatura
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 px-5 pt-2">
                {[...filteredOT, ...filteredNT].map((b) => (
                  <BookCard key={b.slug} book={b} progress={progressByBook[b.slug]} query={q} />
                ))}
              </div>
            )}
          </section>
        )}

        {/* Vista por secciones (única) */}
        {!isSearching && (
          <section className="mb-6 animate-float-up">
            {activeSections.map(({ section: s, books }) => (
              <div key={s.id} id={sectionAnchorId(s.id)} className="mb-4 scroll-mt-[11rem]">
                <div className="mx-5">
                  <BookSectionHeader section={s} count={books.length} />
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 px-5">
                  {books.map((b) => (
                    <BookCard key={b.slug} book={b} progress={progressByBook[b.slug]} />
                  ))}
                </div>
              </div>
            ))}
          </section>
        )}
      </div>
    </AppShell>
  );
}

// ── Sub-componentes ───────────────────────────────────────────────────────────

// Ficha de libro: la MISMA que el selector del lector (BookPickerParts).
function BookCard({
  book,
  progress,
  query,
}: {
  book: BookMeta;
  progress?: { chaptersRead: number };
  query?: string;
}) {
  const read = progress?.chaptersRead ?? 0;
  return (
    <Link
      to="/biblia/$book"
      params={{ book: book.slug }}
      onClick={() => {
        haptic("light");
        markBibliaResumed();
      }}
      {...bookTileProps(book, { read })}
    >
      <BookTileContent book={book} read={read} query={query} />
    </Link>
  );
}
