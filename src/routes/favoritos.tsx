import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Heart,
  Highlighter,
  StickyNote,
  BookOpen,
  Trash2,
  ChevronRight,
  LayoutGrid,
  Music2,
  Video,
  Library,
  CloudOff,
  Search,
  SquarePen,
  X,
  BookHeart,
  PenLine,
} from "lucide-react";
import { Segmented } from "@/components/ui/segmented";
import { toast } from "sonner";
import { useEntranceFloat } from "@/hooks/useEntranceFloat";
import { AppShell } from "@/components/AppShell";
import { EmptyState, PageHeader } from "@/components/PageParts";
import { loadErrorHint } from "@/lib/activity";
import { GuestNudge } from "@/components/GuestNudge";
import { useIsGuest } from "@/hooks/useIsGuest";
import { useSession } from "@/hooks/useSession";
import {
  listFavorites,
  listAllHighlights,
  listAllNotes,
  listFavoritedDevotionals,
  toggleFavoritedDevotional,
} from "@/lib/bible.functions";
import { supabase } from "@/integrations/supabase/client";
import { refLabel } from "@/lib/bible";
import { quoteScripture, richTextToPlain } from "@/lib/utils";
import { lazy, Suspense, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useTheme } from "@/components/ThemeProvider";
import { toastIcon } from "@/lib/toast-icon";
import { Bookmark as ToastBookmark } from "lucide-react";
import { useOpenPassage } from "@/hooks/useOpenPassage";
import type { FreeNoteTarget } from "@/components/VerseNotesSheet";

// El editor de notas (TipTap, ~130 KB) solo se descarga al abrir una nota.
const VerseNotesSheet = lazy(() =>
  import("@/components/VerseNotesSheet").then((m) => ({ default: m.VerseNotesSheet })),
);
type FavSearch = { tab?: "favoritos" | "subrayados" | "notas" | "contenido" };

export const Route = createFileRoute("/favoritos")({
  head: () => ({ meta: [{ title: "Guardados · Manantial" }] }),
  // `?tab=notas`: entrar directo a una pestaña (p. ej. desde un devocional).
  validateSearch: (s: Record<string, unknown>): FavSearch =>
    s.tab === "favoritos" || s.tab === "subrayados" || s.tab === "notas" || s.tab === "contenido"
      ? { tab: s.tab }
      : {},
  component: FavPage,
});

const PRESET_HEX: Record<string, string> = {
  aqua: "#a5dff5",
  blue: "#93b8e8",
  mint: "#a8e8d0",
  sage: "#b9e3bc",
  lavender: "#d4c2ee",
  pink: "#f6c2d2",
  coral: "#ffb5b0",
  vanilla: "#f6e596",
  peach: "#f9c9a8",
  red: "#ffaaaa",
  gray: "#c8c8d8",
};

function resolveHLColor(stored: string): string | null {
  if (!stored) return null;
  const color = stored.includes("|") ? stored.slice(0, stored.lastIndexOf("|")) : stored;
  if (PRESET_HEX[color]) return PRESET_HEX[color];
  if (color.startsWith("#")) return color;
  return null;
}

function hexToRgba(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

type Tab = "favoritos" | "subrayados" | "notas" | "contenido";

const TABS: { id: Tab; label: string; Icon: React.ElementType }[] = [
  { id: "favoritos", label: "Favoritos", Icon: Heart },
  { id: "subrayados", label: "Subrayados", Icon: Highlighter },
  { id: "notas", label: "Notas", Icon: StickyNote },
  { id: "contenido", label: "Contenido", Icon: LayoutGrid },
];

// Grupos (con su propio encabezado) dentro de la pestaña "Contenido".
const CONTENT_GROUPS: { type: string; label: string }[] = [
  { type: "musica", label: "Música" },
  { type: "predica", label: "Prédicas" },
  { type: "plan", label: "Planes" },
  { type: "general", label: "General" },
];

function GroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-caption font-bold uppercase tracking-eyebrow text-muted-foreground/55 mb-2 mt-1">
      {children}
    </h3>
  );
}

type SavedPost = {
  id: string;
  type: string;
  title: string;
  body: string;
  media_url: string | null;
};
const SAVED_META: Record<string, { label: string; Icon: React.ElementType; grad: string }> = {
  musica: { label: "Música", Icon: Music2, grad: "from-violet-500 to-fuchsia-600" },
  predica: { label: "Prédica", Icon: Video, grad: "from-rose-500 to-pink-600" },
  plan: { label: "Plan de lectura", Icon: Library, grad: "from-teal-500 to-cyan-600" },
  general: { label: "General", Icon: LayoutGrid, grad: "from-sky-500 to-blue-600" },
};

function FavPage() {
  // Entrada solo la 1.ª visita de la sesión (ver useEntranceFloat).
  const float = useEntranceFloat("favoritos");
  const { tab: initialTab } = Route.useSearch();
  const [tab, setTab] = useState<Tab>(initialTab ?? "favoritos");
  // Nota libre abierta en el editor (nueva o existente).
  const [freeNote, setFreeNote] = useState<FreeNoteTarget | null>(null);
  // Abrir un guardado es un SALTO: la lectura actual sigue en su pestaña.
  const { open: openPassage, prepare: preparePassage } = useOpenPassage();
  const isGuest = useIsGuest();
  // Sin sesión (aún no guardó nada) no hay nada que pedir: cada pestaña muestra
  // su estado vacío, que explica cómo guardar (y guardar crea el invitado).
  const { user, loading } = useSession();
  const noUser = !loading && !user;
  const { language } = useTheme();

  const qc = useQueryClient();
  const toggleDevo = useServerFn(toggleFavoritedDevotional);

  const favQ = useQuery({
    queryKey: ["favorites"],
    queryFn: () => listFavorites(),
    enabled: !!user,
  });
  const hlQ = useQuery({
    queryKey: ["all-highlights", language],
    queryFn: () => listAllHighlights({ data: { language } }),
    enabled: !!user && tab === "subrayados",
  });
  const notesQ = useQuery({
    queryKey: ["all-notes"],
    queryFn: () => listAllNotes(),
    enabled: !!user && tab === "notas",
  });
  const devosQ = useQuery({
    queryKey: ["favorited-devotionals"],
    queryFn: () => listFavoritedDevotionals(),
    enabled: !!user && tab === "contenido",
  });
  const savedQ = useQuery({
    queryKey: ["community-saved-posts"],
    enabled: !!user && tab === "contenido",
    queryFn: async () => {
      const db = supabase as any;
      const { data, error } = await db
        .from("community_post_saves")
        .select("post_id, created_at, community_posts(id, type, title, body, media_url)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []).map((r: any) => r.community_posts).filter(Boolean) as SavedPost[];
    },
  });
  const unsave = async (postId: string) => {
    const db = supabase as any;
    await db.from("community_post_saves").delete().eq("post_id", postId);
    qc.invalidateQueries({ queryKey: ["community-saved-posts"] });
    qc.invalidateQueries({ queryKey: ["community-my-saves"] });
    toast("Quitado de guardados", { icon: toastIcon(ToastBookmark) });
  };

  return (
    <AppShell wide>
      {/* Vidrio en tarjetas y botones (ver .glass-surface en styles.css). */}
      <div className="glass-surface contents">
        {isGuest && <GuestNudge />}
        <PageHeader
          className={`pb-4 ${float}`}
          eyebrow="Tu biblioteca"
          title="Guardados"
          subtitle="Tus versículos, subrayados, notas y contenido."
        />

        {/* ── Pestañas: las cuatro a lo ancho, repartidas por igual. Activa =
             velo suave del color del tema (nunca un bloque sólido). ── */}
        <div className="px-5 mb-5 lg:max-w-[600px]">
          <Segmented
            size="tall"
            label="Guardados"
            value={tab}
            onChange={setTab}
            options={TABS.map(({ id, label, Icon }) => ({
              id,
              label,
              icon: <Icon className="size-4" strokeWidth={1.7} />,
            }))}
          />
        </div>

        {/* ── Favoritos ── */}
        {tab === "favoritos" && (
          <section className="px-5 mb-8 space-y-2 stagger lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-2 lg:items-start lg:[&>*:only-child]:col-span-2">
            {favQ.isLoading && <Skeleton />}
            {favQ.isError && <LoadError onRetry={() => favQ.refetch()} error={favQ.error} />}
            {(noUser || favQ.data?.length === 0) && (
              <Empty
                Icon={Heart}
                title="Aún no guardas versículos"
                hint="Toca el corazón en cualquier versículo para guardarlo."
              />
            )}
            {favQ.data?.map((f) => (
              <Link
                key={f.id}
                to="/biblia/$book/$chapter"
                params={{ book: f.book, chapter: String(f.chapter) }}
                search={{ verse: f.verse, openNotes: false }}
                onClick={() => preparePassage({ book: f.book, chapter: f.chapter, verse: f.verse })}
                className="block p-4 rounded-2xl bg-card glass-flat ring-1 ring-border hover:ring-primary/40 transition"
              >
                <div className="flex items-baseline gap-2">
                  <span className="text-caption uppercase tracking-eyebrow text-primary font-semibold">
                    {f.reference}
                  </span>
                  {(f as any).version && (
                    <span className="text-2xs uppercase tracking-label text-foreground/40 font-medium">
                      {(f as any).version}
                    </span>
                  )}
                </div>
                <p
                  className="text-callout text-foreground leading-[1.72] mt-1.5 line-clamp-3"
                  style={{ fontFamily: "var(--reader-font, Georgia, serif)" }}
                >
                  "{f.text_snapshot}"
                </p>
              </Link>
            ))}
          </section>
        )}

        {/* ── Subrayados ── */}
        {tab === "subrayados" && (
          <section className="px-5 mb-8 space-y-2 stagger lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-2 lg:items-start lg:[&>*:only-child]:col-span-2">
            {hlQ.isLoading && <Skeleton />}
            {hlQ.isError && <LoadError onRetry={() => hlQ.refetch()} error={hlQ.error} />}
            {(noUser || hlQ.data?.length === 0) && (
              <Empty
                Icon={Highlighter}
                title="Aún no tienes subrayados"
                hint="Toca un versículo y elige un color para subrayarlo."
              />
            )}
            {hlQ.data?.map((h) => {
              const ref = refLabel(h.book, h.chapter, h.verse);
              const hex = resolveHLColor(h.color) ?? "#94a3b8";
              const cardStyle: React.CSSProperties = {
                backgroundColor: hexToRgba(hex, 0.08),
                boxShadow: `0 0 0 1px ${hexToRgba(hex, 0.22)}`,
              };
              const badgeStyle: React.CSSProperties = {
                backgroundColor: hexToRgba(hex, 0.18),
                color: hex,
                filter: "brightness(0.75)",
              };
              return (
                <Link
                  key={h.id}
                  to="/biblia/$book/$chapter"
                  params={{ book: h.book, chapter: String(h.chapter) }}
                  search={{ verse: h.verse, openNotes: false }}
                  onClick={() =>
                    preparePassage({ book: h.book, chapter: h.chapter, verse: h.verse })
                  }
                  className="flex gap-3 p-4 rounded-2xl transition hover:brightness-95 overflow-hidden"
                  style={cardStyle}
                >
                  {/* Barra izquierda de color */}
                  <div
                    className="w-[3px] shrink-0 rounded-full self-stretch"
                    style={{ backgroundColor: hex }}
                  />

                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-2 mb-1.5">
                      <span className="text-caption uppercase tracking-eyebrow text-foreground/70 font-semibold">
                        {ref}
                      </span>
                      {(h as any).version && (
                        <span
                          className="text-micro uppercase tracking-label font-bold px-1.5 py-0.5 rounded-full shrink-0"
                          style={badgeStyle}
                        >
                          {(h as any).version}
                        </span>
                      )}
                    </div>
                    {(h as any).text_snapshot && (
                      <p
                        className="text-callout text-foreground leading-[1.72] line-clamp-3"
                        style={{ fontFamily: "var(--reader-font, Georgia, serif)" }}
                      >
                        "{(h as any).text_snapshot}"
                      </p>
                    )}
                  </div>
                </Link>
              );
            })}
          </section>
        )}

        {/* ── Notas (estilo Notas de iOS: buscar, agrupar por fecha) ── */}
        {tab === "notas" && (
          <NotesTab
            q={notesQ}
            noUser={noUser}
            onNew={() => setFreeNote({})}
            onOpenFree={setFreeNote}
            onOpenVerse={(n) =>
              openPassage({ book: n.book, chapter: n.chapter, verse: n.verse, openNotes: true })
            }
          />
        )}
        {freeNote && (
          <Suspense fallback={null}>
            <VerseNotesSheet
              open
              free={freeNote}
              isLoggedIn={!!user}
              onClose={() => setFreeNote(null)}
            />
          </Suspense>
        )}
        {/* ── Devocionales guardados ── */}
        {/* ── Contenido guardado: devocionales + música + prédicas + planes,
             cada sección con su propio encabezado ── */}
        {tab === "contenido" && (
          <section className={`px-5 mb-8 space-y-6 ${float}`}>
            {(devosQ.isLoading || savedQ.isLoading) && <Skeleton />}
            {(devosQ.isError || savedQ.isError) && (
              <LoadError
                error={devosQ.error ?? savedQ.error}
                onRetry={() => {
                  if (devosQ.isError) devosQ.refetch();
                  if (savedQ.isError) savedQ.refetch();
                }}
              />
            )}

            {!devosQ.isLoading &&
              !savedQ.isLoading &&
              !devosQ.isError &&
              !savedQ.isError &&
              (devosQ.data?.length ?? 0) === 0 &&
              (savedQ.data?.length ?? 0) === 0 && (
                <Empty
                  Icon={LayoutGrid}
                  title="Sin contenido guardado"
                  hint="Abre un devocional, música o prédica y toca Guardar para verlo aquí."
                />
              )}

            {/* Devocionales */}
            {(devosQ.data?.length ?? 0) > 0 && (
              <div className="space-y-2 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-2 lg:items-start lg:[&>:first-child]:col-span-2">
                <GroupLabel>Devocionales</GroupLabel>
                {devosQ.data!.map((item) => {
                  const d = item.devotionals;
                  // Defensa extra (caché persistida de antes del arreglo).
                  if (!d) return null;
                  return (
                    <Link
                      key={item.id}
                      to="/devocional/$id"
                      params={{ id: d.id }}
                      className="block rounded-2xl bg-card glass-flat ring-1 ring-border overflow-hidden hover:ring-primary/25 transition"
                    >
                      <div className="flex items-stretch">
                        <div className="w-[3px] shrink-0 bg-gradient-to-b from-gold to-gold/20" />
                        <div className="flex-1 p-4 min-w-0">
                          <div className="flex items-start justify-between gap-2 mb-1">
                            <p className="text-body-sm font-semibold text-foreground leading-snug">
                              {d.title}
                            </p>
                            <button
                              onClick={async (e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                await toggleDevo({ data: { devotional_id: d.id } });
                                qc.invalidateQueries({ queryKey: ["favorited-devotionals"] });
                                qc.invalidateQueries({ queryKey: ["devo-saved"] });
                                toast("Devocional quitado de guardados", {
                                  icon: toastIcon(ToastBookmark),
                                });
                              }}
                              className="shrink-0 p-1.5 -m-1 rounded-lg hover:bg-destructive/10 text-destructive/70 hover:text-destructive transition"
                              title="Quitar de guardados"
                              aria-label="Quitar de guardados"
                            >
                              <Trash2 className="size-4" strokeWidth={1.7} />
                            </button>
                          </div>
                          {d.scripture_ref && (
                            <p className="text-caption font-semibold text-primary/70 mb-2">
                              {d.scripture_ref}
                            </p>
                          )}
                          {d.scripture_text && (
                            <p className="text-footnote font-serif text-foreground/70 leading-snug line-clamp-2 mb-2">
                              {quoteScripture(d.scripture_text)}
                            </p>
                          )}
                          <p className="text-footnote text-muted-foreground line-clamp-2 leading-relaxed">
                            {richTextToPlain(d.content)}
                          </p>
                          <div className="flex items-center gap-2 mt-3">
                            <span className="inline-flex items-center gap-0.5 text-caption font-medium text-primary">
                              Leer
                              <ChevronRight className="size-3" strokeWidth={2} />
                            </span>
                            {d.published_date && (
                              <span className="text-2xs text-muted-foreground/50 ml-auto">
                                {new Date(d.published_date + "T12:00:00").toLocaleDateString(
                                  "es-ES",
                                  {
                                    day: "numeric",
                                    month: "short",
                                  },
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}

            {/* Música · Prédicas · Planes · General */}
            {CONTENT_GROUPS.map(({ type, label }) => {
              const items = (savedQ.data ?? []).filter((p) => p.type === type);
              if (items.length === 0) return null;
              return (
                <div
                  key={type}
                  className="space-y-2 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-2 lg:items-start lg:[&>:first-child]:col-span-2"
                >
                  <GroupLabel>{label}</GroupLabel>
                  {items.map((p) => {
                    const m = SAVED_META[p.type] ?? SAVED_META.general;
                    const excerpt = richTextToPlain(p.body).slice(0, 90);
                    return (
                      <Link
                        key={p.id}
                        to="/comunidad"
                        search={{ post: p.id }}
                        className="flex items-center gap-3 rounded-2xl bg-card glass-flat ring-1 ring-border hover:ring-primary/40 transition p-2.5"
                      >
                        <span
                          className={
                            "size-12 rounded-xl shrink-0 bg-gradient-to-br flex items-center justify-center " +
                            m.grad
                          }
                        >
                          <m.Icon className="size-5 text-white/90" strokeWidth={1.5} />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-body-sm font-semibold text-foreground leading-snug truncate">
                            {p.title}
                          </span>
                          {excerpt && (
                            <span className="block text-label text-muted-foreground line-clamp-1">
                              {excerpt}
                            </span>
                          )}
                        </span>
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            unsave(p.id);
                          }}
                          className="shrink-0 p-2 rounded-lg text-destructive/70 hover:text-destructive hover:bg-destructive/10 transition"
                          title="Quitar de guardados"
                          aria-label="Quitar de guardados"
                        >
                          <Trash2 className="size-4" strokeWidth={1.7} />
                        </button>
                      </Link>
                    );
                  })}
                </div>
              );
            })}
          </section>
        )}
      </div>
    </AppShell>
  );
}

function Skeleton() {
  return (
    <div className="space-y-2">
      <div className="h-20 bg-muted/40 rounded-2xl animate-pulse" />
      <div className="h-20 bg-muted/40 rounded-2xl animate-pulse" />
    </div>
  );
}

/** Un fallo de carga NO se muestra como «vacío» (ver CLAUDE.md). */
function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <EmptyState
      Icon={CloudOff}
      title="No se pudo cargar"
      hint={loadErrorHint(error)}
      action={
        <button
          type="button"
          onClick={onRetry}
          className="btn-tint h-10 rounded-full px-4 text-footnote font-semibold"
        >
          Reintentar
        </button>
      }
    />
  );
}

function Empty({ Icon, title, hint }: { Icon: React.ElementType; title: string; hint: string }) {
  return <EmptyState Icon={Icon} title={title} hint={hint} />;
}

// ── Notas ──────────────────────────────────────────────────────────────────
type NoteItem = Awaited<ReturnType<typeof listAllNotes>>[number];
type NoteKind = "all" | "verse" | "free" | "devo";

function noteKind(n: NoteItem): Exclude<NoteKind, "all"> {
  if (n.book && n.chapter) return "verse";
  return n.devotional_id ? "devo" : "free";
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Grupo de fecha (como Notas de iOS): Hoy · Ayer · 7 días · 30 días · mes. */
function noteGroup(iso: string, now: Date): string {
  const d = new Date(iso);
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (days <= 0) return "Hoy";
  if (days === 1) return "Ayer";
  if (days < 7) return "Últimos 7 días";
  if (days < 30) return "Últimos 30 días";
  const label = d.toLocaleDateString("es-ES", {
    month: "long",
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Fecha corta de la fila: hora (hoy), día de la semana (esta semana) o d/m/aa. */
function noteShortDate(iso: string, now: Date): string {
  const d = new Date(iso);
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (days <= 0) return d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  if (days === 1) return "Ayer";
  if (days < 7) return d.toLocaleDateString("es-ES", { weekday: "long" });
  return d.toLocaleDateString("es-ES", { day: "numeric", month: "numeric", year: "2-digit" });
}

const KIND_FILTERS: { id: NoteKind; label: string }[] = [
  { id: "all", label: "Todas" },
  { id: "verse", label: "Versículos" },
  { id: "free", label: "Libres" },
  { id: "devo", label: "Reflexiones" },
];

function NotesTab({
  q,
  noUser,
  onNew,
  onOpenFree,
  onOpenVerse,
}: {
  q: {
    data?: NoteItem[];
    isLoading: boolean;
    isError: boolean;
    error: unknown;
    refetch: () => void;
  };
  noUser: boolean;
  onNew: () => void;
  onOpenFree: (t: FreeNoteTarget) => void;
  onOpenVerse: (n: NoteItem & { book: string; chapter: number }) => void;
}) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<NoteKind>("all");

  const rows = useMemo(() => {
    return (q.data ?? []).map((n) => {
      const plain = (n.note.startsWith("<") ? richTextToPlain(n.note) : n.note).trim();
      const k = noteKind(n);
      let title: string;
      let preview = plain;
      if (k === "verse") title = n.reference ?? "";
      else if (k === "devo") title = n.reference ?? "Mi reflexión";
      else if (n.title) title = n.title;
      else {
        // Sin título: la primera línea hace de título (como Notas de iOS).
        // Se corta por párrafos del HTML (richTextToPlain los junta).
        const lines = n.note
          .replace(/<\/(p|h[1-6]|li|div|blockquote)>|<br\s*\/?>/gi, "\n")
          .split(/\n+/)
          .map((l) => richTextToPlain(l.startsWith("<") ? l : `<p>${l}</p>`))
          .filter(Boolean);
        title = lines[0] || "Nota sin título";
        preview = lines.slice(1).join(" ");
      }
      return { n, k, title, preview: preview.replace(/\s+/g, " ") };
    });
  }, [q.data]);

  const kindsPresent = useMemo(() => new Set(rows.map((r) => r.k)), [rows]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    return rows.filter((r) => {
      if (kind !== "all" && r.k !== kind) return false;
      if (!needle) return true;
      return `${r.title} ${r.preview}`
        .toLowerCase()
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .includes(needle);
    });
  }, [rows, kind, query]);

  const groups = useMemo(() => {
    const now = new Date();
    const out: { label: string; items: typeof filtered }[] = [];
    for (const r of filtered) {
      const label = noteGroup(r.n.updated_at, now);
      const last = out[out.length - 1];
      if (last && last.label === label) last.items.push(r);
      else out.push({ label, items: [r] });
    }
    return out;
  }, [filtered]);

  const open = (r: (typeof rows)[number]) => {
    const n = r.n;
    if (r.k === "verse") onOpenVerse(n as NoteItem & { book: string; chapter: number });
    else if (r.k === "devo")
      onOpenFree({
        id: n.id,
        devotionalId: n.devotional_id!,
        devotionalTitle: n.reference ?? undefined,
      });
    else onOpenFree({ id: n.id });
  };

  const hasNotes = rows.length > 0;
  const now = new Date();

  return (
    <div className="px-5 mb-8 lg:max-w-[720px]">
      {/* Buscar + nueva nota */}
      <div className="flex items-center gap-2">
        {hasNotes && (
          <label className="field-sunken flex-1 min-w-0 h-10 rounded-xl flex items-center gap-2 px-3">
            <Search className="size-4 text-muted-foreground shrink-0" strokeWidth={2} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar en tus notas"
              aria-label="Buscar en tus notas"
              className="flex-1 min-w-0 bg-transparent text-body-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Borrar búsqueda"
                className="grid place-items-center size-5 rounded-full bg-muted-foreground/30 text-background"
              >
                <X className="size-3" strokeWidth={3} />
              </button>
            )}
          </label>
        )}
        <button
          type="button"
          onClick={onNew}
          className={
            "btn-tint press h-10 rounded-xl inline-flex items-center justify-center gap-1.5 text-body-sm font-semibold shrink-0 " +
            (hasNotes ? "px-3.5" : "flex-1")
          }
        >
          <SquarePen className="size-4" strokeWidth={2} />
          Nueva nota
        </button>
      </div>

      {/* Filtros por tipo: solo si hay más de un tipo de nota. */}
      {kindsPresent.size > 1 && (
        <div className="mt-3 flex gap-1.5 overflow-x-auto no-scrollbar -mx-5 px-5">
          {KIND_FILTERS.filter((f) => f.id === "all" || kindsPresent.has(f.id)).map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={kind === f.id}
              onClick={() => setKind(f.id)}
              className={
                "chip press h-8 px-3.5 rounded-full text-label font-semibold shrink-0 " +
                (kind === f.id ? "is-on" : "")
              }
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      <div className="mt-5 space-y-6 stagger">
        {q.isLoading && <Skeleton />}
        {q.isError && <LoadError onRetry={() => q.refetch()} error={q.error} />}
        {!hasNotes && (noUser || q.data?.length === 0) && (
          <Empty
            Icon={StickyNote}
            title="Aún no tienes notas"
            hint="Escribe una nota libre, o toca un versículo para anotar sobre él."
          />
        )}
        {hasNotes && filtered.length === 0 && (
          <p className="py-10 text-center text-body-sm text-muted-foreground">
            {query ? `Nada coincide con «${query.trim()}».` : "No hay notas de este tipo."}
          </p>
        )}
        {groups.map((g) => (
          <section key={g.label}>
            <h3 className="px-1 mb-2 text-headline font-bold text-foreground">{g.label}</h3>
            <div className="rounded-3xl bg-card glass-flat ring-1 ring-border/60 overflow-hidden">
              {g.items.map((r, i) => {
                const KIcon = r.k === "verse" ? BookOpen : r.k === "devo" ? BookHeart : PenLine;
                const source =
                  r.k === "verse"
                    ? ["Versículo", r.n.version?.toUpperCase()].filter(Boolean).join(" · ")
                    : r.k === "devo"
                      ? "Reflexión del devocional"
                      : "Nota libre";
                return (
                  <button
                    key={r.n.id}
                    type="button"
                    onClick={() => open(r)}
                    className="relative w-full text-left px-4 py-3 active:bg-foreground/[0.04] hover:bg-foreground/[0.02] transition-colors"
                  >
                    {/* Separador con sangría (iOS). */}
                    {i > 0 && (
                      <span
                        aria-hidden
                        className="absolute top-0 left-4 right-0 h-px bg-border/60"
                      />
                    )}
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 block text-body-sm font-semibold text-foreground truncate">
                        {r.title}
                      </span>
                      <ChevronRight className="size-4 text-muted-foreground/40 shrink-0" />
                    </span>
                    <span className="mt-0.5 flex gap-2 text-label leading-snug">
                      <span className="text-foreground/65 shrink-0 tabular-nums">
                        {noteShortDate(r.n.updated_at, now)}
                      </span>
                      <span className="min-w-0 truncate text-muted-foreground">
                        {r.preview || "Sin texto"}
                      </span>
                    </span>
                    <span
                      className={
                        "mt-1 flex items-center gap-1 text-caption font-medium " +
                        (r.k === "devo"
                          ? "text-gold"
                          : r.k === "verse"
                            ? "text-primary"
                            : "text-muted-foreground")
                      }
                    >
                      <KIcon className="size-3" strokeWidth={2.2} />
                      {source}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
