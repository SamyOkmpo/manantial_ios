import { publicUrl, shareText } from "@/lib/native-share";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Bookmark,
  BookMarked,
  Share2,
  Type,
  AudioLines,
  Pause,
  Play,
  X,
  PenLine,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { DevotionalEngagement } from "@/components/CommunityEngagement";
import { StreakCelebration } from "@/components/StreakCelebration";
import { AchievementCelebration } from "@/components/AchievementCelebration";
import { useCelebrationQueue } from "@/hooks/useCelebrationQueue";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { useIsGuest } from "@/hooks/useIsGuest";
import { toggleFavoritedDevotional } from "@/lib/bible.functions";
import { ensureUser } from "@/lib/guest";
import { haptic } from "@/lib/haptics";
import { registerDailyActivity } from "@/services/dailyEngine";
import { syncAchievements } from "@/lib/achievements.functions";
import { localDayKey } from "@/lib/day";
import { BOOKS } from "@/lib/bible";
import { quoteScripture, sanitizeRichHtml } from "@/lib/utils";
import { toast } from "sonner";
import { toastIcon } from "@/lib/toast-icon";
import { Bookmark as ToastBookmark } from "lucide-react";
import { useOpenPassage } from "@/hooks/useOpenPassage";
import { useChapterSpeech } from "@/hooks/useChapterSpeech";
import { useKeepAwake } from "@/lib/keep-awake";
import { devoTextStyle, readingMinutes, useDevoTextPrefs } from "@/lib/devo-text";
import { getFreeNote } from "@/lib/bible.functions";
import { richTextToPlain } from "@/lib/utils";

// Bajo demanda: solo al tocar «Aa» o «Mi reflexión» (TipTap pesa ~130 KB).
const DevoTextSheet = lazy(() =>
  import("@/components/devotional/DevoTextSheet").then((m) => ({ default: m.DevoTextSheet })),
);
const VerseNotesSheet = lazy(() =>
  import("@/components/VerseNotesSheet").then((m) => ({ default: m.VerseNotesSheet })),
);

const db = supabase as any;

export const Route = createFileRoute("/devocional/$id")({
  head: () => ({ meta: [{ title: "Devocional · Manantial" }] }),
  // `c`: comentario al que lleva un aviso de Actividad (se resalta).
  validateSearch: (s: Record<string, unknown>): { c?: string } =>
    typeof s.c === "string" ? { c: s.c } : {},
  component: DevotionalPage,
});

type DevotionalFull = {
  id: string;
  title: string;
  content: string;
  scripture_ref: string;
  scripture_text: string | null;
  prayer?: string | null;
  category: string;
  author_name: string | null;
  published_date: string | null;
};

/** "1 Corintios 13:4-7" → destino en el lector, o null si la referencia no se
 *  reconoce (el botón "Leer en la Biblia" simplemente no se muestra). */
function parseScriptureRef(ref: string): { book: string; chapter: number; verse?: number } | null {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();
  const m = ref.trim().match(/^(.+?)\s+(\d+)(?::(\d+))?/);
  if (!m) return null;
  const name = norm(m[1]);
  const book = BOOKS.find((b) => norm(b.name) === name || b.slug === name.replace(/\s+/g, "-"));
  if (!book) return null;
  const chapter = Number(m[2]);
  if (chapter < 1 || chapter > book.chapters) return null;
  return { book: book.slug, chapter, verse: m[3] ? Number(m[3]) : undefined };
}

function formatLongDate(iso: string): string {
  return new Date(iso + "T12:00:00").toLocaleDateString("es-ES", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function DevotionalPage() {
  const { id } = Route.useParams();
  const { c: focusCommentId } = Route.useSearch();
  const { user } = useSession();
  const isGuest = useIsGuest();
  const navigate = useNavigate();
  const { prepare: preparePassage } = useOpenPassage();
  const qc = useQueryClient();
  const toggleDevo = useServerFn(toggleFavoritedDevotional);
  const [saving, setSaving] = useState(false);
  // Misma tarjeta de "¡Día completado!" que el lector de la Biblia
  // (StreakCelebration), y los logros nuevos como su propia tarjeta detrás
  // (ver useCelebrationQueue) en vez de un toast fácil de pasar por alto.
  const celebrations = useCelebrationQueue();
  const textPrefs = useDevoTextPrefs();
  const [textSheetOpen, setTextSheetOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  // Pantalla encendida mientras se lee (misma preferencia que el lector).
  useKeepAwake(true);

  const devoQ = useQuery({
    queryKey: ["devotional", id],
    queryFn: async () => {
      // select("*") en vez de columnas explícitas: tolera que la columna
      // `prayer` aún no exista si la app se despliega antes que la migración.
      const { data, error } = await db.from("devotionals").select("*").eq("id", id).maybeSingle();
      if (error) throw error;
      return (data ?? null) as DevotionalFull | null;
    },
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  const { data: savedStatus } = useQuery({
    queryKey: ["devo-saved", user?.id, id],
    queryFn: async () => {
      const { data } = await db
        .from("favorite_devotionals")
        .select("id")
        .eq("user_id", user!.id)
        .eq("devotional_id", id)
        .maybeSingle();
      return !!data;
    },
    enabled: !!user,
    staleTime: 60 * 1000,
  });
  const saved = savedStatus ?? false;

  async function handleToggleSave() {
    if (saving) return;
    // Vibración en el toque (tras los await, iOS ya no la permite).
    haptic(saved ? "light" : "success");
    setSaving(true);
    try {
      // Sin sesión: guardar el devocional crea el invitado (src/lib/guest.ts).
      const u = user ?? (await ensureUser());
      const res = await toggleDevo({ data: { devotional_id: id } });
      qc.setQueryData(["devo-saved", u.id, id], res.saved);
      qc.invalidateQueries({ queryKey: ["favorited-devotionals"] });
      toast(res.saved ? "Devocional guardado" : "Devocional quitado de guardados", {
        icon: toastIcon(ToastBookmark, { filled: res.saved }),
      });
    } catch {
      toast.error("No se pudo guardar. Intenta de nuevo.");
    } finally {
      setSaving(false);
    }
  }

  async function handleShare() {
    const d = devoQ.data;
    if (!d) return;
    // La cita es opcional (nov. 2026): sin ella se comparte solo el título.
    const quote = d.scripture_text
      ? [quoteScripture(d.scripture_text), d.scripture_ref].filter(Boolean).join(" — ")
      : d.scripture_ref;
    const text = quote ? `${d.title}\n\n${quote}` : d.title;
    try {
      // En la app nativa la página es capacitor://localhost/…: se comparte el
      // enlace público.
      const url = publicUrl();
      if (!(await shareText({ title: d.title, text, url }))) {
        await navigator.clipboard.writeText(`${text}\n${url}`);
        toast.success("Copiado al portapapeles");
      }
    } catch {
      /* usuario canceló el share nativo — no es un error */
    }
  }

  function goBack() {
    if (window.history.length > 1) window.history.back();
    else navigate({ to: "/" });
  }

  const d = devoQ.data;
  const refTarget = d ? parseScriptureRef(d.scripture_ref) : null;
  const minutes = useMemo(
    () => (d ? readingMinutes(d.scripture_text, d.content, d.prayer) : 0),
    [d],
  );
  // Párrafos del texto plano (sin editor): uno por bloque, para poder
  // resaltar el que se escucha.
  const plainParas = useMemo(
    () =>
      d && !d.content.startsWith("<")
        ? d.content
            .split(/\n\s*\n/)
            .map((t) => t.trim())
            .filter(Boolean)
        : [],
    [d],
  );

  // ── Devocional anterior / siguiente (solo los ya emitidos) ────────────────
  const navQ = useQuery({
    queryKey: ["devo-neighbors", id, d?.published_date ?? null],
    enabled: !!d?.published_date,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const date = d!.published_date!;
      const today = localDayKey();
      const [prev, next] = await Promise.all([
        db
          .from("devotionals")
          .select("id,title,published_date")
          .lt("published_date", date)
          .order("published_date", { ascending: false })
          .limit(1),
        db
          .from("devotionals")
          .select("id,title,published_date")
          .gt("published_date", date)
          .lte("published_date", today)
          .order("published_date", { ascending: true })
          .limit(1),
      ]);
      type N = { id: string; title: string } | null;
      return {
        prev: (prev.data?.[0] ?? null) as N,
        next: (next.data?.[0] ?? null) as N,
      };
    },
  });

  // ── Mi reflexión (nota propia enlazada al devocional) ────────────────────
  const myNoteQ = useQuery({
    queryKey: ["devo-note", id],
    enabled: !!user,
    staleTime: 60 * 1000,
    queryFn: () => getFreeNote({ data: { devotional_id: id } }),
  });
  const myNotePlain = myNoteQ.data ? richTextToPlain(myNoteQ.data.note) : "";

  // ── Escuchar ─────────────────────────────────────────────────────────────
  // Misma voz y ajustes que «Escuchar capítulo». Cada bloque leíble lleva
  // `data-speak` (o es hijo directo de `[data-speak-body]`): se leen en orden y
  // el que suena se resalta. Pausar = cancelar y recordar el bloque (en iPhone
  // pause()/resume() se quedan mudos).
  const speech = useChapterSpeech("es");
  const articleRef = useRef<HTMLElement | null>(null);
  const speakBlocks = useCallback(
    () =>
      Array.from(
        articleRef.current?.querySelectorAll<HTMLElement>("[data-speak], [data-speak-body] > *") ??
          [],
      ).filter((el) => (el.textContent ?? "").trim().length > 0),
    [],
  );
  const startListening = () => {
    if (!d) return;
    const blocks = speakBlocks();
    const verses = blocks.map((el, i) => ({ v: i + 1, t: (el.textContent ?? "").trim() }));
    speech.play(verses, 1, undefined, undefined, d.title);
  };
  useEffect(() => {
    const blocks = speakBlocks();
    blocks.forEach((el) => el.classList.remove("devo-speaking"));
    if (speech.state === "idle" || speech.currentVerse == null) return;
    const el = blocks[speech.currentVerse - 1];
    if (!el) return;
    el.classList.add("devo-speaking");
    if (speech.state !== "playing") return;
    const r = el.getBoundingClientRect();
    if (r.top < 80 || r.bottom > window.innerHeight - 140) {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [speech.currentVerse, speech.state, speakBlocks]);
  // Al cambiar de devocional (anterior/siguiente) se calla.
  const { stop: stopSpeech } = speech;
  useEffect(() => () => stopSpeech(), [id, stopSpeech]);

  // ── El devocional también enciende la racha ────────────────────────────────
  // Misma regla que un capítulo en el lector: llegar al FINAL del contenido
  // (centinela visible) tras un mínimo de 5 s desde que cargó — lectura real,
  // no una apertura accidental. Solo avanza la racha y el calendario
  // (registerDailyActivity); no toca reading_progress porque no es un capítulo.
  const endSentinelRef = useRef<HTMLDivElement | null>(null);
  const devoDoneRef = useRef<string | null>(null);
  const devoReadyAtRef = useRef(0);
  useEffect(() => {
    devoReadyAtRef.current = 0;
    devoDoneRef.current = null;
  }, [id]);
  useEffect(() => {
    if (d && devoReadyAtRef.current === 0) devoReadyAtRef.current = Date.now();
  }, [d]);
  useEffect(() => {
    // Sin sesión también cuenta: terminar el devocional crea el invitado
    // (ensureUser, abajo) para empezar su racha — igual que un capítulo.
    if (!d) return;
    const el = endSentinelRef.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const complete = async () => {
      if (devoDoneRef.current === id) return;
      devoDoneRef.current = id;
      try {
        await ensureUser();
        const day = localDayKey();
        // Qué devocional se leyó (logros de devocionales). Sin la migración o
        // sin red falla en silencio: la racha va aparte y no se bloquea.
        await (supabase as any)
          .rpc("record_devotional_read", { p_devotional: id, p_day: day })
          .then(
            () => {},
            () => {},
          );
        const res = await registerDailyActivity({ data: { day } });
        qc.invalidateQueries({ queryKey: ["streak"] });
        qc.invalidateQueries({ queryKey: ["reading-stats"] });
        const synced = await syncAchievements({
          data: { tzOffsetMin: -new Date().getTimezoneOffset() },
        });
        celebrations.enqueue({
          dayCompleted: res.dayCompleted ? { ...res, readLabel: "el devocional" } : null,
          achievements: synced.newlyUnlocked,
        });
      } catch {
        devoDoneRef.current = null; // fallo de red — se reintenta si vuelve a llegar al final
      }
    };

    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      const remaining = devoReadyAtRef.current + 5_000 - Date.now();
      if (remaining > 0) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => void complete(), remaining + 100);
      } else {
        void complete();
      }
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [d, id, qc, celebrations.enqueue]);

  const bodyStyle = devoTextStyle(textPrefs);
  const speaking = speech.state !== "idle";

  return (
    <AppShell wide>
      {/* Vidrio en tarjetas y botones (ver .glass-surface en styles.css). */}
      <div className="glass-surface contents">
        {/* En PC ancho (xl) los comentarios van a la derecha; el texto se queda
            en una columna de lectura de ~680 px. */}
        <div className="xl:grid xl:grid-cols-[minmax(0,680px)_minmax(0,340px)] xl:gap-10 xl:justify-center xl:items-start xl:[&:has(>aside:empty)]:grid-cols-[minmax(0,680px)]">
          <div className="max-w-[680px] w-full mx-auto xl:mx-0 min-w-0">
            <header className="vt-devo px-6 pt-10 pb-2 animate-float-up">
              {/* Barra de herramientas estilo iOS: atrás a la izquierda; texto,
                  guardar y compartir a la derecha (redondos, en relieve). */}
              <div className="flex items-center gap-2 mb-7">
                <button
                  type="button"
                  onClick={goBack}
                  aria-label="Volver"
                  className="icon-raised press size-9 grid place-items-center rounded-full text-foreground/80 mr-auto"
                >
                  <ChevronLeft className="size-5" strokeWidth={2} />
                </button>
                {d && (
                  <>
                    <button
                      type="button"
                      onClick={() => setTextSheetOpen(true)}
                      aria-label="Tamaño y tipo de letra"
                      className="icon-raised press size-9 grid place-items-center rounded-full text-foreground/80"
                    >
                      <Type className="size-4" strokeWidth={2} />
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleSave}
                      disabled={saving}
                      aria-pressed={saved}
                      aria-label={saved ? "Quitar de guardados" : "Guardar devocional"}
                      className={
                        "icon-raised press size-9 grid place-items-center rounded-full " +
                        (saved ? "text-gold" : "text-foreground/80")
                      }
                    >
                      {saved ? (
                        <BookMarked className="size-4" strokeWidth={2} fill="currentColor" />
                      ) : (
                        <Bookmark className="size-4" strokeWidth={2} />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleShare}
                      aria-label="Compartir devocional"
                      className="icon-raised press size-9 grid place-items-center rounded-full text-foreground/80"
                    >
                      <Share2 className="size-4" strokeWidth={2} />
                    </button>
                  </>
                )}
              </div>

              {devoQ.isLoading && (
                <div className="space-y-3">
                  <div className="h-4 w-32 bg-muted/50 rounded-full animate-pulse" />
                  <div className="h-8 bg-muted/50 rounded-xl animate-pulse" />
                  <div className="h-8 w-3/4 bg-muted/50 rounded-xl animate-pulse" />
                </div>
              )}

              {!devoQ.isLoading && !d && (
                <div className="py-16 text-center">
                  {/* Un fallo de red no es "no existe": decía «No encontramos este
                      devocional» estando sin conexión. */}
                  <p className="text-sm font-medium text-foreground/80">
                    {devoQ.isError
                      ? "No se pudo cargar el devocional."
                      : "No encontramos este devocional."}
                  </p>
                  <p className="text-sm text-muted-foreground mt-1">
                    {devoQ.isError
                      ? "Revisa tu conexión e inténtalo de nuevo."
                      : "Puede que ya no esté publicado."}
                  </p>
                  {devoQ.isError && (
                    <button
                      type="button"
                      onClick={() => void devoQ.refetch()}
                      className="btn-tint inline-flex items-center gap-1.5 mt-5 mr-2 h-9 px-4 rounded-xl text-footnote font-medium"
                    >
                      Reintentar
                    </button>
                  )}
                  <Link
                    to="/"
                    className="btn-tint inline-flex items-center gap-1.5 mt-5 h-9 px-4 rounded-xl text-footnote font-medium"
                  >
                    Ir al inicio
                  </Link>
                </div>
              )}

              {d && (
                <>
                  <p className="text-2xs font-bold tracking-label uppercase text-gold">
                    Devocional
                    {d.published_date && (
                      <span className="text-muted-foreground/70 font-semibold">
                        {" · "}
                        {formatLongDate(d.published_date)}
                      </span>
                    )}
                  </p>
                  <h1 className="page-title-sm mt-2">{d.title}</h1>
                  <p className="mt-2.5 text-label text-muted-foreground">
                    {d.author_name ? `${d.author_name} · ` : ""}
                    {minutes} min de lectura
                  </p>
                  {speech.supported && (
                    <button
                      type="button"
                      onClick={() =>
                        speaking
                          ? speech.state === "playing"
                            ? speech.pause()
                            : speech.resume()
                          : startListening()
                      }
                      aria-pressed={speaking}
                      className="btn-tint press mt-5 inline-flex items-center gap-2 h-10 pl-3 pr-4 rounded-full text-body-sm font-semibold"
                    >
                      <span className="grid place-items-center size-6 rounded-full bg-primary/15">
                        {speech.state === "playing" ? (
                          <Pause className="size-3" strokeWidth={2.5} fill="currentColor" />
                        ) : (
                          <Play className="size-3 ml-px" strokeWidth={2.5} fill="currentColor" />
                        )}
                      </span>
                      {speech.state === "playing"
                        ? "Pausar"
                        : speech.state === "paused"
                          ? "Seguir escuchando"
                          : "Escuchar"}
                    </button>
                  )}
                </>
              )}
            </header>

            {d && (
              <article
                ref={articleRef}
                className="px-6 pb-4 animate-float-up"
                style={{ animationDelay: "60ms" }}
              >
                {/* ── Versículo: cita con filo dorado, sin caja (como Libros) ── */}
                {d.scripture_text && (
                  <figure className="mt-8 border-l-2 border-gold/60 pl-5">
                    <blockquote
                      data-speak
                      className="font-serif italic text-foreground/95 devo-block"
                      style={{ fontSize: bodyStyle.fontSize, lineHeight: 1.7 }}
                    >
                      {quoteScripture(d.scripture_text)}
                    </blockquote>
                    <figcaption className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-label font-semibold text-foreground/70">
                        {d.scripture_ref}
                      </span>
                      {refTarget && (
                        <Link
                          to="/biblia/$book/$chapter"
                          params={{ book: refTarget.book, chapter: String(refTarget.chapter) }}
                          search={{ verse: refTarget.verse, openNotes: false }}
                          onClick={() =>
                            preparePassage({
                              book: refTarget.book,
                              chapter: refTarget.chapter,
                              verse: refTarget.verse,
                            })
                          }
                          className="inline-flex items-center gap-0.5 text-label font-semibold text-primary active:opacity-60 transition-opacity"
                        >
                          Leer en la Biblia
                          <ChevronRight className="size-3.5" strokeWidth={2.2} />
                        </Link>
                      )}
                    </figcaption>
                  </figure>
                )}

                {/* ── Reflexión ── */}
                <div className={d.scripture_text ? "mt-8" : "mt-6"}>
                  {d.content.startsWith("<") ? (
                    // Contenido enriquecido del editor del admin: se renderiza con
                    // las mismas reglas tipográficas que las notas (.note-content).
                    <div
                      data-speak-body
                      className="note-content devo-body text-foreground/90"
                      style={bodyStyle}
                      dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(d.content) }}
                    />
                  ) : (
                    <div data-speak-body className="devo-body text-foreground/90" style={bodyStyle}>
                      {plainParas.map((t, i) => (
                        <p key={i} className="whitespace-pre-line [&+p]:mt-[0.9em]">
                          {t}
                        </p>
                      ))}
                    </div>
                  )}
                </div>

                {/* ── Oración ── */}
                {d.prayer && (
                  <section className="mt-9 rounded-3xl bg-gold/[0.07] ring-1 ring-gold/20 px-5 py-5">
                    <p className="text-2xs font-bold uppercase tracking-eyebrow text-gold">
                      Oración
                    </p>
                    <p
                      data-speak
                      className="mt-2.5 font-serif text-foreground/90 whitespace-pre-line devo-block"
                      style={{ fontSize: bodyStyle.fontSize, lineHeight: 1.8 }}
                    >
                      {d.prayer}
                    </p>
                    <p className="mt-3 font-serif italic text-body-sm text-gold">Amén.</p>
                  </section>
                )}

                {/* Fin del texto: adorno discreto. */}
                <div aria-hidden className="mt-10 flex justify-center gap-2">
                  <span className="size-1 rounded-full bg-muted-foreground/30" />
                  <span className="size-1 rounded-full bg-muted-foreground/30" />
                  <span className="size-1 rounded-full bg-muted-foreground/30" />
                </div>

                {/* Centinela de fin de lectura: al hacerse visible (tras el dwell
                  mínimo) el devocional cuenta para la racha del día. Va ANTES de
                  la reflexión y los comentarios para que la racha no dependa de
                  bajar hasta ellos. */}
                <div ref={endSentinelRef} aria-hidden className="h-px" />

                {/* ── Al terminar: UNA lista agrupada estilo iOS (Mi reflexión +
                    devocionales vecinos). Filas a todo el ancho: con uno o dos
                    vecinos queda igual de pareja. ── */}
                <div className="mt-8 rounded-3xl bg-card ring-1 ring-border/60 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setNoteOpen(true)}
                    className="w-full flex items-center gap-3.5 pl-4 pr-3.5 py-3.5 text-left active:bg-foreground/[0.04] transition-colors"
                  >
                    <span className="grid place-items-center size-9 rounded-xl bg-gold/15 text-gold shrink-0">
                      <PenLine className="size-[18px]" strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-body-sm font-semibold text-foreground">
                        {myNoteQ.data ? "Mi reflexión" : "Escribir mi reflexión"}
                      </span>
                      <span className="block text-label text-muted-foreground line-clamp-2 leading-snug mt-0.5">
                        {myNoteQ.data
                          ? myNotePlain || "Sin texto"
                          : "¿Qué te dejó este devocional? Se guarda en tus notas."}
                      </span>
                    </span>
                    <ChevronRight className="size-4 text-muted-foreground/60 shrink-0" />
                  </button>
                  {[
                    { label: "Anterior", n: navQ.data?.prev },
                    { label: "Siguiente", n: navQ.data?.next },
                  ]
                    .filter((x) => !!x.n)
                    .map(({ label, n }) => (
                      <Link
                        key={label}
                        to="/devocional/$id"
                        params={{ id: n!.id }}
                        className="flex items-center gap-3.5 pl-4 pr-3.5 active:bg-foreground/[0.04] transition-colors"
                      >
                        <span className="grid place-items-center size-9 rounded-xl bg-primary/10 text-primary shrink-0">
                          {label === "Anterior" ? (
                            <ChevronLeft className="size-[18px]" strokeWidth={2} />
                          ) : (
                            <ChevronRight className="size-[18px]" strokeWidth={2} />
                          )}
                        </span>
                        {/* Separador con sangría (empieza tras el icono, como iOS). */}
                        <span className="min-w-0 flex-1 flex items-center gap-3 py-3.5 border-t border-border/60 self-stretch">
                          <span className="min-w-0 flex-1">
                            <span className="block text-caption text-muted-foreground">
                              {label === "Anterior"
                                ? "Devocional anterior"
                                : "Devocional siguiente"}
                            </span>
                            <span className="block text-body-sm font-semibold text-foreground truncate mt-0.5">
                              {n!.title}
                            </span>
                          </span>
                          <ChevronRight className="size-4 text-muted-foreground/60 shrink-0" />
                        </span>
                      </Link>
                    ))}
                </div>
              </article>
            )}
          </div>

          {/* ── Amén y comentarios (mismo post que en Contenido) ── */}
          {d && (
            <aside className="max-w-[680px] w-full mx-auto px-6 pb-10 xl:mx-0 xl:px-0 xl:pt-12 xl:sticky xl:top-0 xl:max-h-dvh xl:overflow-y-auto xl:overscroll-contain xl:[&>section]:mt-0">
              <DevotionalEngagement
                devotionalId={id}
                userId={user?.id ?? null}
                canInteract={!!user && !isGuest}
                focusCommentId={focusCommentId}
              />
            </aside>
          )}
        </div>

        {/* Mientras suena: control flotante (el botón de arriba ya no se ve). */}
        {speaking && (
          <div
            className="fixed z-40 left-1/2 -translate-x-1/2 md:ml-8 lg:ml-[120px] bottom-[calc(env(safe-area-inset-bottom)+92px)] md:bottom-6 flex items-center gap-1 rounded-full bg-neutral-900/85 text-white pl-4 pr-1.5 py-1.5 shadow-lg backdrop-blur-md"
            role="group"
            aria-label="Lectura en voz alta"
          >
            <AudioLines className="size-4 shrink-0 opacity-80" />
            <span className="text-label font-medium mx-2 whitespace-nowrap">
              {speech.state === "playing" ? "Escuchando" : "En pausa"}
            </span>
            <button
              type="button"
              onClick={() => (speech.state === "playing" ? speech.pause() : speech.resume())}
              aria-label={speech.state === "playing" ? "Pausar" : "Seguir"}
              className="size-9 grid place-items-center rounded-full bg-white/15"
            >
              {speech.state === "playing" ? (
                <Pause className="size-4" />
              ) : (
                <Play className="size-4 ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => speech.stop()}
              aria-label="Detener"
              className="size-9 grid place-items-center rounded-full"
            >
              <X className="size-4" />
            </button>
          </div>
        )}

        {textSheetOpen && (
          <Suspense fallback={null}>
            <DevoTextSheet onClose={() => setTextSheetOpen(false)} />
          </Suspense>
        )}
        {noteOpen && d && (
          <Suspense fallback={null}>
            <VerseNotesSheet
              open
              isLoggedIn={!!user}
              free={{
                id: myNoteQ.data?.id,
                devotionalId: id,
                devotionalTitle: d.title,
              }}
              onClose={() => setNoteOpen(false)}
            />
          </Suspense>
        )}

        {celebrations.current?.kind === "streak" && (
          <StreakCelebration info={celebrations.current} onDone={celebrations.advance} />
        )}
        {celebrations.current?.kind === "achievement" && (
          <AchievementCelebration
            achievement={celebrations.current.achievement}
            onDone={celebrations.advance}
          />
        )}
      </div>
    </AppShell>
  );
}
