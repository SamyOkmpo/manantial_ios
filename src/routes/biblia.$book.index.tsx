import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { AppShell } from "@/components/AppShell";
import { BackToBiblia } from "@/components/BackToBiblia";
import { BOOKS_BY_SLUG } from "@/lib/bible";
import { useQuery } from "@tanstack/react-query";
import { READING_STATS_STALE_MS, fetchReadingStats } from "@/hooks/useDailyActivity";
import { useSession } from "@/hooks/useSession";

export const Route = createFileRoute("/biblia/$book/")({
  head: ({ params }) => ({
    meta: [{ title: `${BOOKS_BY_SLUG[params.book]?.name ?? "Libro"} · Manantial` }],
  }),
  component: BookPage,
});

function BookPage() {
  const { book } = Route.useParams();
  const meta = BOOKS_BY_SLUG[book];
  if (!meta) throw notFound();

  const { user } = useSession();
  const statsQ = useQuery({
    queryKey: ["reading-stats"],
    queryFn: fetchReadingStats,
    retry: false,
    enabled: !!user,
    staleTime: READING_STATS_STALE_MS,
  });

  const bookProgress = statsQ.data?.booksProgress?.find((b) => b.book === book);
  const readChapters = new Set<number>(bookProgress?.readChaptersList ?? []);
  const pct = bookProgress ? Math.round((bookProgress.chaptersRead / meta.chapters) * 100) : 0;

  return (
    <AppShell wide>
      {/* Vidrio en la cuadrícula de capítulos (ver .glass-surface en styles.css). */}
      <div className="glass-surface contents">
        <header className="px-6 pt-12 pb-5 animate-float-up">
          <BackToBiblia className="mb-5" />

          <div className="flex items-end justify-between gap-3">
            <div>
              <span className="page-eyebrow mb-1">
                {meta.testament === "ot" ? "Antiguo Testamento" : "Nuevo Testamento"}
              </span>
              <h1 className="page-title">{meta.name}</h1>
              <p className="page-subtitle mt-1">{meta.chapters} capítulos</p>
            </div>

            {bookProgress && bookProgress.chaptersRead > 0 && (
              <div className="shrink-0 flex flex-col items-end gap-1 mb-1">
                <span className="text-caption font-semibold text-primary tabular-nums">{pct}%</span>
                <div className="w-16 h-[3px] rounded-full bg-primary/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-700"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="text-2xs text-muted-foreground">
                  {bookProgress.chaptersRead}/{meta.chapters} cap.
                </span>
              </div>
            )}
          </div>
        </header>

        <section className="px-5 mt-1 mb-8 animate-float-up">
          <div className="grid grid-cols-5 md:grid-cols-8 lg:grid-cols-10 xl:grid-cols-12 gap-2">
            {Array.from({ length: meta.chapters }).map((_, i) => {
              const n = i + 1;
              const isLastRead = bookProgress?.lastReadChapter === n;
              const isRead = !isLastRead && readChapters.has(n);
              return (
                <Link
                  key={n}
                  to="/biblia/$book/$chapter"
                  params={{ book, chapter: String(n) }}
                  search={{ verse: undefined, openNotes: false }}
                  className={
                    "aspect-square rounded-xl flex items-center justify-center font-sans font-semibold text-body tracking-tight transition-all " +
                    (isLastRead
                      ? "bg-primary/15 text-primary ring-2 ring-primary/50"
                      : isRead
                        ? "chapter-read"
                        : "bg-card glass-flat ring-1 ring-border/60 text-foreground hover:ring-primary/40 hover:text-primary")
                  }
                >
                  {n}
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
