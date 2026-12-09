import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { ChevronLeft, ArrowRight } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { CATEGORY_LABEL, DAILY_VERSES, type DailyCategory } from "@/data/daily-verses";
import {
  DEFAULT_VERSION,
  loadVerseByRef,
  refLabel,
  getVersion,
  type BibleVersionId,
} from "@/lib/bible";
import { useTheme } from "@/components/ThemeProvider";
import { useOpenPassage } from "@/hooks/useOpenPassage";
import { quoteScripture } from "@/lib/utils";

const VALID = new Set(Object.keys(CATEGORY_LABEL));

export const Route = createFileRoute("/temas/$cat")({
  head: ({ params }) => ({
    meta: [{ title: `${CATEGORY_LABEL[params.cat as DailyCategory] ?? "Tema"} · Manantial` }],
  }),
  component: TemaPage,
});

function TemaPage() {
  const { cat } = Route.useParams();
  if (!VALID.has(cat)) throw notFound();
  const { version } = useTheme();
  const { open: openPassage } = useOpenPassage();

  // Solo la lista elegida a mano (`DAILY_VERSES`). Hasta nov. 2026 se sumaban
  // los de `theme_verses`, que llenaba el panel al programar el versículo del
  // día con una categoría elegida deprisa: entraban versículos que no eran
  // del tema. El panel ya no pide categoría ni escribe en esa tabla.
  const entries = DAILY_VERSES.filter((v) => v.category === cat);

  return (
    <AppShell wide>
      {/* Vidrio en tarjetas y botones (ver .glass-surface en styles.css). */}
      <div className="glass-surface contents">
        <header className="px-6 pt-12 pb-3 animate-float-up">
          <Link
            to="/"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground mb-3 hover:text-foreground"
          >
            <ChevronLeft className="size-4" /> Inicio
          </Link>
          <h1 className="page-title">{CATEGORY_LABEL[cat as DailyCategory]}</h1>
          <p className="page-subtitle">{entries.length} versículos para meditar</p>
        </header>

        <section className="px-6 mt-4 mb-4 space-y-3 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-3 lg:items-start animate-float-up">
          {entries.map((e, i) => (
            <VerseCard
              key={`${e.slug}-${e.chapter}-${e.verse}`}
              version={version}
              entry={e}
              index={i}
              onOpen={() => openPassage({ book: e.slug, chapter: e.chapter, verse: e.verse })}
            />
          ))}
        </section>
      </div>
    </AppShell>
  );
}

function VerseCard({
  entry,
  version,
  index,
  onOpen,
}: {
  entry: (typeof DAILY_VERSES)[number];
  version: BibleVersionId;
  index: number;
  onOpen: () => void;
}) {
  // Cards quote the bundled JSON default when the user's version comes from
  // API.Bible: listing a theme used to fetch one FULL chapter per card against
  // the quota. Opening the verse still lands in the reader with the user's own
  // version.
  const cardVersion = getVersion(version)?.apiSource ? DEFAULT_VERSION : version;
  const q = useQuery({
    queryKey: ["verse", cardVersion, entry.slug, entry.chapter, entry.verse],
    queryFn: () => loadVerseByRef(cardVersion, entry.slug, entry.chapter, entry.verse),
    placeholderData: keepPreviousData,
    staleTime: 60 * 60 * 1000,
  });
  const reference = refLabel(entry.slug, entry.chapter, entry.verse);
  return (
    <button
      onClick={onOpen}
      style={{ animationDelay: `${index * 40}ms` }}
      className="w-full text-left p-5 rounded-3xl bg-card glass-flat ring-1 ring-border hover:ring-primary/40 transition group"
    >
      <div className="flex items-center justify-between mb-2">
        <span className="text-2xs uppercase tracking-eyebrow text-primary font-semibold">
          {reference}
        </span>
        <ArrowRight className="size-4 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition" />
      </div>
      <p className="font-serif italic text-callout leading-relaxed text-foreground/90 line-clamp-5">
        {q.data ? (
          quoteScripture(q.data.t)
        ) : (
          <span className="block h-16 rounded bg-muted/30 animate-pulse" />
        )}
      </p>
    </button>
  );
}
