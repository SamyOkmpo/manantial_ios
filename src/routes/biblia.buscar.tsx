import { createFileRoute } from "@tanstack/react-router";
import { rateLimitMessage } from "@/lib/rate-limit-message";
import { useEffect, useRef, useState } from "react";
import { Search, ChevronRight, BookOpen, Sparkles } from "lucide-react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useStuck } from "@/hooks/useStuck";
import { AppShell } from "@/components/AppShell";
import { BackToBiblia } from "@/components/BackToBiblia";
import { useTheme } from "@/components/ThemeProvider";
import { getVersion, parseReference, refLabel, type BibleVersionId } from "@/lib/bible";
import { searchByIdea } from "@/lib/explore.functions";
import { highlightTerms } from "@/lib/verse-search";
import { tryEnsureUser } from "@/lib/guest";
import { searchVerses, type VerseSearchResult } from "@/lib/bible.functions";
import { reportFums } from "@/lib/fums";
import { useOpenPassage } from "@/hooks/useOpenPassage";
import { useSession } from "@/hooks/useSession";

export const Route = createFileRoute("/biblia/buscar")({
  // `q` opcional: permite llegar aquí con la búsqueda ya escrita (p. ej. desde
  // la barra "Buscar en el texto" de la lista de libros).
  validateSearch: (s: Record<string, unknown>): { q?: string } => ({
    q: typeof s.q === "string" && s.q ? s.q : undefined,
  }),
  head: () => ({ meta: [{ title: "Buscar versículos · Manantial" }] }),
  component: BuscarPage,
});

// Resalta la FRASE si aparece entera; si no, cada palabra con contenido (sin
// las vacías como «los» o «de»), con las mismas reglas que la búsqueda.
function highlightMatch(text: string, query: string) {
  const terms = highlightTerms(text, query)
    .filter((w) => w.length >= 2)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (terms.length === 0) return text;
  // Sin acentos: «jehova» marca «Jehová».
  const fold = (w: string) =>
    w
      .replace(/[aá]/gi, "[aá]")
      .replace(/[eé]/gi, "[eé]")
      .replace(/[ií]/gi, "[ií]")
      .replace(/[oó]/gi, "[oó]")
      .replace(/[uúü]/gi, "[uúü]")
      .replace(/[nñ]/gi, "[nñ]");
  const re = new RegExp(`(${terms.map(fold).join("|")})`, "gi");
  const parts = text.split(re);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="bg-primary/20 text-foreground rounded-[3px] px-0.5">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

function ResultCard({
  r,
  query,
  onOpen,
  why,
  textVersion,
}: {
  r: { book: string; bookName: string; chapter: number; verse: number; text: string };
  query: string;
  onOpen: () => void;
  why?: string;
  textVersion?: string;
}) {
  return (
    <button
      onClick={onOpen}
      className="text-left p-3.5 rounded-2xl ring-1 ring-border/60 bg-card hover:ring-primary/30 transition-all"
      style={{ boxShadow: "0 2px 8px rgba(0,0,0,0.04)" }}
    >
      <div className="flex items-center gap-1.5 mb-1 text-caption font-semibold text-primary">
        <BookOpen className="size-3" strokeWidth={2} />
        {r.bookName} {r.chapter}:{r.verse}
        {textVersion && (
          <span className="ml-auto text-2xs font-medium text-muted-foreground">
            Texto: {textVersion}
          </span>
        )}
      </div>
      <p className="text-body-sm leading-snug text-foreground/85 line-clamp-3">
        {query ? highlightMatch(r.text, query) : r.text}
      </p>
      {why && (
        <p className="mt-1.5 flex items-start gap-1.5 text-caption text-muted-foreground">
          <Sparkles className="mt-0.5 size-3 shrink-0 text-gold" strokeWidth={2} />
          {why}
        </p>
      )}
    </button>
  );
}

function BuscarPage() {
  // Barra fija: en aurora, transparente en reposo (ver useStuck).
  const { sentinelRef: stickySentinelRef, stuck } = useStuck();
  const { open: openPassage } = useOpenPassage();
  const { version } = useTheme();
  const { user } = useSession();
  const { q: initialQ } = Route.useSearch();
  const [input, setInput] = useState(initialQ ?? "");
  const [query, setQuery] = useState(initialQ ?? "");
  const inputRef = useRef<HTMLInputElement>(null);

  // Las versiones de API.Bible (NVI, NBLA, NTV…) gastan cuota de nuestra clave
  // en CADA consulta nueva (ver CLAUDE.md / searchApiBibleVersion). Las locales
  // se buscan leyendo los JSON del propio origin, sin cuota. Por eso el disparo
  // de la búsqueda es distinto según la versión.
  const isApiVersion = getVersion(version)?.apiSource === "apibible";

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const trimmed = input.trim();
    // Vaciar el campo limpia los resultados al instante en cualquier versión.
    if (trimmed === "") {
      setQuery("");
      return;
    }
    // Versiones locales (sin cuota): búsqueda en vivo con debounce de 300 ms.
    // Versiones de API.Bible: NO auto-buscar; solo al pulsar Enter (submit del
    // formulario) para no gastar una llamada por cada pausa al escribir.
    if (isApiVersion) return;
    const t = setTimeout(() => setQuery(trimmed), 300);
    return () => clearTimeout(t);
  }, [input, isApiVersion]);

  const isSearching = query.length >= 2;

  // En versiones de API hay una consulta escrita aún no lanzada (Enter pendiente).
  const trimmedInput = input.trim();
  const pendingApiSearch = isApiVersion && trimmedInput.length >= 2 && trimmedInput !== query;

  function submitSearch() {
    setQuery(trimmedInput);
    // En móvil, cerrar el teclado tras lanzar la búsqueda.
    inputRef.current?.blur();
  }

  // Si el texto parece una referencia ("Juan 3:16", "salmo 23", "1 co 13"),
  // ofrecemos un salto directo además de la búsqueda por palabras. Se calcula
  // sobre lo escrito (no sobre `query`) porque es un parseo local sin coste:
  // así el atajo aparece en vivo también en versiones de API, donde la
  // búsqueda de texto espera al Enter.
  const ref = parseReference(trimmedInput);

  const resultsQ = useQuery({
    queryKey: ["verse-search", version, query],
    queryFn: () => searchVerses({ data: { query, version } }),
    enabled: isSearching,
    staleTime: 5 * 60 * 1000,
  });
  const mainResults = (resultsQ.data ?? []).filter((r) => !r.fromVersion);
  const fallbackResults = (resultsQ.data ?? []).filter((r) => r.fromVersion);
  const fallbackLabel = fallbackResults[0]?.fromVersion
    ? (getVersion(fallbackResults[0].fromVersion as BibleVersionId)?.label ?? "")
    : "";

  // «Buscar por idea» (IA): con el botón, o sola si no hubo resultados (abajo);
  // la IA propone las citas y el texto lo pone la app. Se olvida al cambiar
  // de búsqueda.
  const ideaM = useMutation({
    mutationFn: async (q: string) => {
      await tryEnsureUser();
      return searchByIdea({ data: { query: q, version } });
    },
  });
  const ideaFor = useRef<string>("");
  useEffect(() => {
    if (ideaFor.current && ideaFor.current !== query) {
      ideaFor.current = "";
      ideaM.reset();
    }
  }, [query]); // eslint-disable-line react-hooks/exhaustive-deps
  const canIdea = query.length >= 3 && !ref;
  function runIdea() {
    ideaFor.current = query;
    ideaM.mutate(query);
  }
  // Sin resultados por palabras → se busca SOLA por la idea (una vez por
  // búsqueda). Espera 1,2 s con lo escrito quieto: en las versiones locales la
  // búsqueda va en vivo y, si no, cada palabra a medio escribir («todo ayuda a
  // bi») gastaría una consulta de IA. Con resultados, solo con el botón.
  const noResults = isSearching && resultsQ.isSuccess && (resultsQ.data?.length ?? 0) === 0;
  const autoIdeaFor = useRef<string>("");
  useEffect(() => {
    // Solo con sesión (también de invitado): sin ella, buscar crearía un
    // invitado sin que nadie haya guardado nada; ahí queda el botón.
    if (!user || !noResults || !canIdea || trimmedInput !== query) return;
    if (autoIdeaFor.current === query || ideaFor.current === query) return;
    const t = setTimeout(() => {
      autoIdeaFor.current = query;
      runIdea();
    }, 1200);
    return () => clearTimeout(t);
  }, [user, noResults, canIdea, trimmedInput, query]); // eslint-disable-line react-hooks/exhaustive-deps
  // FUMS (API.Bible): resultados mostrados de una versión de API.
  useEffect(() => reportFums(resultsQ.data?.[0]?.fums), [resultsQ.data]);

  // Un resultado es un SALTO: se abre en una pestaña de consulta y la lectura
  // sigue en la suya (ver useOpenPassage).
  function goToVerse(r: VerseSearchResult) {
    openPassage({ book: r.book, chapter: r.chapter, verse: r.verse, replace: true });
  }

  function goToRef(r: NonNullable<typeof ref>) {
    openPassage({ book: r.slug, chapter: r.chapter, verse: r.verse, replace: true });
  }

  return (
    <AppShell>
      <header className="px-5 pt-12 pb-2 animate-float-up">
        <BackToBiblia className="mb-4" />
        <h1 className="page-title mb-1">Buscar versículos</h1>
        <p className="text-footnote text-muted-foreground">
          En {getVersion(version)?.label ?? version}
        </p>
      </header>

      <div ref={stickySentinelRef} aria-hidden className="h-px -mb-px" />
      <div
        className={
          "aurora-sticky px-5 mt-3 sticky top-0 z-10 bg-background pb-3 pt-1" +
          (stuck ? " is-stuck" : "")
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitSearch();
          }}
        >
          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground/60" />
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              type="search"
              enterKeyHint="search"
              placeholder={
                isApiVersion ? "Escribe y pulsa Enter para buscar…" : "Buscar una palabra o frase…"
              }
              className="w-full h-11 pl-11 pr-4 rounded-2xl bg-card ring-1 ring-border/60 outline-none focus:ring-primary/40 text-body transition placeholder:text-muted-foreground/50"
              style={{ boxShadow: "0 1px 4px rgba(0,0,0,0.05)" }}
            />
          </div>
        </form>
        {pendingApiSearch && (
          <p className="px-1 mt-2 text-label text-muted-foreground/60">
            Pulsa Enter para buscar “{trimmedInput}” en {getVersion(version)?.label ?? version}
          </p>
        )}
      </div>

      {ref && (
        <div className="px-5 pt-1 pb-1 animate-float-up">
          <button
            onClick={() => goToRef(ref)}
            className="w-full flex items-center gap-3 p-3.5 rounded-2xl ring-1 ring-primary/30 bg-primary/10 hover:bg-primary/15 transition-all text-left"
          >
            <div className="size-9 rounded-xl bg-primary/15 flex items-center justify-center shrink-0">
              <BookOpen className="size-4 text-primary" strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <div className="text-2xs uppercase tracking-eyebrow text-primary/70 font-semibold">
                Ir a la referencia
              </div>
              <div className="text-callout font-semibold text-foreground truncate">
                {refLabel(ref.slug, ref.chapter, ref.verse)}
              </div>
            </div>
            <ChevronRight className="size-4 text-primary ml-auto shrink-0" />
          </button>
        </div>
      )}

      {!isSearching && !ref && !pendingApiSearch && (
        <div className="flex flex-col items-center justify-center gap-2 px-8 py-16 text-center animate-float-up">
          <Search className="size-8 text-muted-foreground/30" strokeWidth={1.2} />
          <p className="text-footnote text-muted-foreground/50">
            Escribe al menos 2 letras para buscar, o una referencia como “Juan 3:16”
          </p>
        </div>
      )}

      {isSearching && resultsQ.isLoading && (
        <div className="flex flex-col items-center justify-center gap-2 px-8 py-16 text-center animate-float-up">
          <div className="size-6 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
        </div>
      )}

      {isSearching && resultsQ.isError && (
        <div className="flex flex-col items-center justify-center gap-2 px-8 py-16 text-center animate-float-up">
          <p className="text-footnote text-destructive/80">
            {rateLimitMessage(resultsQ.error) ??
              "No se pudo buscar en esta versión. Intenta con otra versión o vuelve a intentarlo."}
          </p>
        </div>
      )}

      {isSearching && !ref && resultsQ.data && resultsQ.data.length === 0 && (
        <div className="flex flex-col items-center justify-center gap-2 px-8 pt-10 pb-2 text-center animate-float-up">
          <Search className="size-8 text-muted-foreground/30" strokeWidth={1.2} />
          <p className="text-body-sm font-semibold text-foreground/70 mt-1">Sin resultados</p>
          <p className="text-label text-muted-foreground/50">
            {ideaM.isPending
              ? "Buscándolo por la idea…"
              : "Prueba con otra palabra, o búscalo por la idea"}
          </p>
        </div>
      )}

      {isSearching && mainResults.length > 0 && (
        <div className="px-5 flex flex-col gap-2 animate-float-up">
          <p className="text-2xs uppercase tracking-eyebrow-wide text-muted-foreground/60 font-semibold px-1 mb-1">
            {mainResults.length} resultado{mainResults.length === 1 ? "" : "s"}
          </p>
          {mainResults.map((r) => (
            <ResultCard
              key={`${r.book}-${r.chapter}-${r.verse}`}
              r={r}
              query={query}
              onOpen={() => goToVerse(r)}
            />
          ))}
        </div>
      )}

      {/* Respaldo: la versión de API.Bible no lo encontró; una local sí. Se
          abre en la versión que se está leyendo. */}
      {isSearching && fallbackResults.length > 0 && (
        <div className="px-5 mt-4 flex flex-col gap-2 animate-float-up">
          <p className="text-2xs uppercase tracking-eyebrow-wide text-muted-foreground/60 font-semibold px-1">
            Encontrado en {fallbackLabel}
          </p>
          <p className="px-1 -mt-1 mb-1 text-caption text-muted-foreground">
            Al abrirlo se lee en {getVersion(version)?.short ?? version}.
          </p>
          {fallbackResults.map((r) => (
            <ResultCard
              key={`fb-${r.book}-${r.chapter}-${r.verse}`}
              r={r}
              query={query}
              onOpen={() => goToVerse(r)}
            />
          ))}
        </div>
      )}

      {/* ── Buscar por idea (IA) ── */}
      {isSearching && canIdea && resultsQ.isFetched && (
        <div className="px-5 mt-5 pb-8 animate-float-up">
          {ideaM.data?.results && ideaM.data.results.length > 0 ? (
            <div className="flex flex-col gap-2">
              <p className="flex items-center gap-1.5 px-1 text-2xs uppercase tracking-eyebrow-wide text-muted-foreground/60 font-semibold">
                <Sparkles className="size-3 text-gold" strokeWidth={2} /> Por idea
              </p>
              <p className="px-1 -mt-1 mb-1 text-caption text-muted-foreground">
                La IA sugiere las citas; el texto es el de la Biblia.
              </p>
              {ideaM.data.results.map((r) => (
                <ResultCard
                  key={`idea-${r.book}-${r.chapter}-${r.verse}`}
                  r={r}
                  query=""
                  why={r.why}
                  textVersion={r.textVersion}
                  onOpen={() => goToVerse(r)}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-3xl bg-card ring-1 ring-border/60 px-4 py-4">
              <p className="text-footnote font-semibold text-foreground">
                {mainResults.length + fallbackResults.length > 0
                  ? "¿No es lo que buscas?"
                  : "Búscalo por la idea"}
              </p>
              <p className="mt-0.5 text-caption text-muted-foreground">
                Describe el versículo con tus palabras («el de que todo ayuda a bien») y la IA te
                sugiere cuáles pueden ser.
              </p>
              {ideaM.data?.limited ? (
                <p className="mt-3 text-caption font-medium text-warning">
                  Llegaste al límite de búsquedas por idea de hoy. Mañana puedes seguir.
                </p>
              ) : ideaM.data && ideaM.data.results.length === 0 ? (
                <p className="mt-3 text-caption text-muted-foreground">
                  No encontramos un versículo que encaje. Prueba a describirlo de otra forma.
                </p>
              ) : null}
              {ideaM.isError && (
                <p className="mt-3 text-caption text-destructive/80">
                  No se pudo buscar por idea ahora. Inténtalo en un momento.
                </p>
              )}
              {!ideaM.data?.limited && (
                <button
                  type="button"
                  onClick={runIdea}
                  disabled={ideaM.isPending}
                  className="btn-tint mt-3 inline-flex h-10 items-center gap-2 rounded-full px-4 text-footnote font-semibold disabled:opacity-60"
                >
                  {ideaM.isPending ? (
                    <span className="size-3.5 rounded-full border-2 border-current/30 border-t-current animate-spin" />
                  ) : (
                    <Sparkles className="size-4" strokeWidth={1.9} />
                  )}
                  {ideaM.isPending ? "Buscando…" : "Buscar por idea"}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}
