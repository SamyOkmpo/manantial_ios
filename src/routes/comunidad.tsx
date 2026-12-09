import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useState,
  useRef,
  useEffect,
  useCallback,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  Heart,
  MessageCircle,
  Megaphone,
  BookHeart,
  Library,
  Music2,
  Users,
  WifiOff,
  LayoutGrid,
  Mail,
  ChevronRight,
  ChevronLeft,
  Folder,
  PlayCircle,
  Play,
  Video,
  Search,
  X,
  ExternalLink,
  Bookmark,
} from "lucide-react";
import { useSheetExit } from "@/hooks/useSheetExit";
import { BottomSheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { EmptyState, PageHeader } from "@/components/PageParts";
import { ActivityBell } from "@/components/community/ActivityBell";
import { GuestNudge } from "@/components/GuestNudge";
import { CommentsSection, timeAgo } from "@/components/CommunityEngagement";
import { useIsGuest } from "@/hooks/useIsGuest";
import { useSession } from "@/hooks/useSession";
import { useAppConfig } from "@/hooks/useAppConfig";
import { supabase } from "@/integrations/supabase/client";
import { getMediaEmbed } from "@/lib/mediaEmbed";
import { useMusicPlayer } from "@/components/music-player-context";
import { localDayKey, toLocalDayKey } from "@/lib/day";
import { richTextToPlain, sanitizeRichHtml } from "@/lib/utils";
import { toastIcon } from "@/lib/toast-icon";
import { devoTextStyle, useDevoTextPrefs } from "@/lib/devo-text";
import { Bookmark as ToastBookmark } from "lucide-react";

const db = supabase as any;

export const Route = createFileRoute("/comunidad")({
  head: () => ({ meta: [{ title: "Contenido · Manantial" }] }),
  validateSearch: (s: Record<string, unknown>): { post: string | undefined; c?: string } => ({
    post: typeof s.post === "string" ? s.post : undefined,
    // Comentario al que lleva un aviso de Actividad (se resalta al abrir).
    ...(typeof s.c === "string" ? { c: s.c } : {}),
  }),
  component: ComunidadPage,
});

type PostType = "anuncio" | "devocional" | "plan" | "musica" | "predica" | "general";

type CommunityFolder = {
  id: string;
  parent_id: string | null;
  name: string;
  icon: string;
  sort_order: number;
};

type Post = {
  id: string;
  type: PostType;
  title: string;
  body: string;
  image_url: string | null;
  media_url: string | null;
  folder_id: string | null;
  created_at: string;
  devotional_id?: string | null;
  devotionals: { scripture_ref: string } | null;
  reading_plans: { duration_days: number; difficulty: string } | null;
};

const TYPE_META: Record<PostType, { label: string; Icon: typeof Megaphone; color: string }> = {
  anuncio: { label: "Anuncio", Icon: Megaphone, color: "text-primary" },
  devocional: { label: "Devocional", Icon: BookHeart, color: "text-gold" },
  plan: { label: "Plan de lectura", Icon: Library, color: "text-teal-500" },
  musica: { label: "Música", Icon: Music2, color: "text-violet-500" },
  predica: { label: "Prédica", Icon: Video, color: "text-rose-500" },
  general: { label: "General", Icon: Users, color: "text-sky-500" },
};

// Degradado de portada por tipo (cuando la publicación no trae imagen propia).
// Da vida a las tarjetas como en el diseño; el ícono va en blanco encima.
const TYPE_GRADIENT: Record<PostType, string> = {
  musica: "from-violet-500 to-fuchsia-600",
  devocional: "from-gold to-streak",
  plan: "from-teal-500 to-cyan-600",
  predica: "from-rose-500 to-pink-600",
  anuncio: "from-primary to-primary/60",
  general: "from-sky-500 to-blue-600",
};

// Desvanecido suave en los bordes del riel (deja "asomar" el contenido en vez
// de cortarlo en seco). El tramo opaco empieza a 20px = el gutter (px-5), así
// la primera tarjeta se ve completa en reposo y las demás entran con fundido.
const RAIL_FADE =
  "linear-gradient(to right, transparent, #000 20px, #000 calc(100% - 20px), transparent)";

// Tinte suave del color por tipo para el rectángulo de la carpeta (fondo tenue
// + aro del mismo color), al estilo de las insignias de versión / subrayados.
const TYPE_TINT: Record<PostType, string> = {
  musica: "bg-violet-500/[0.08] ring-violet-500/25",
  devocional: "bg-gold/[0.08] ring-gold/25",
  plan: "bg-teal-500/[0.08] ring-teal-500/25",
  predica: "bg-rose-500/[0.08] ring-rose-500/25",
  anuncio: "bg-primary/[0.07] ring-primary/25",
  general: "bg-sky-500/[0.08] ring-sky-500/25",
};

function ComunidadPage() {
  const isGuest = useIsGuest();
  const { user } = useSession();
  const { data: appConfig } = useAppConfig();
  const [openPost, setOpenPost] = useState<Post | null>(null);
  const [focusComment, setFocusComment] = useState<string | undefined>();
  const [folderStack, setFolderStack] = useState<CommunityFolder[]>([]);
  const [search, setSearch] = useState("");
  const routeSearch = Route.useSearch();
  const navigate = useNavigate();

  const foldersQ = useQuery({
    queryKey: ["community-folders"],
    queryFn: async () => {
      const { data, error } = await db
        .from("community_folders")
        .select("id, parent_id, name, icon, sort_order")
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true });
      if (error) throw error;
      return (data ?? []) as CommunityFolder[];
    },
  });

  const postsQ = useQuery({
    queryKey: ["community-posts"],
    queryFn: async () => {
      const { data, error } = await db
        .from("community_posts")
        .select(
          "id, type, title, body, image_url, media_url, folder_id, created_at, devotional_id, devotionals(scripture_ref), reading_plans(duration_days, difficulty)",
        )
        .eq("is_published", true)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Post[];
    },
  });

  const postIds = (postsQ.data ?? []).map((p) => p.id);

  // Conteos agregados en SQL (vista community_post_counts): antes se
  // descargaban TODAS las filas de reacciones y comentarios solo para
  // contarlas aquí — egress que crecía con cada interacción. Si la vista aún
  // no está migrada (preview, o deploy antes de que corra el workflow de
  // migraciones), se cuenta con el método antiguo en vez de mostrar ceros.
  const countsQ = useQuery({
    queryKey: ["community-counts", postIds],
    enabled: postIds.length > 0,
    queryFn: async () => {
      const { data, error } = await db
        .from("community_post_counts")
        .select("post_id, reactions, comments")
        .in("post_id", postIds);
      if (!error) {
        return (data ?? []) as { post_id: string; reactions: number; comments: number }[];
      }
      const [reactions, comments] = await Promise.all([
        db.from("community_post_reactions").select("post_id").in("post_id", postIds),
        db.from("community_post_comments").select("post_id").in("post_id", postIds),
      ]);
      const acc = new Map<string, { post_id: string; reactions: number; comments: number }>();
      const bump = (postId: string, key: "reactions" | "comments") => {
        const row = acc.get(postId) ?? { post_id: postId, reactions: 0, comments: 0 };
        row[key] += 1;
        acc.set(postId, row);
      };
      for (const r of reactions.data ?? []) bump(r.post_id, "reactions");
      for (const c of comments.data ?? []) bump(c.post_id, "comments");
      return Array.from(acc.values());
    },
  });

  // Solo las reacciones PROPIAS (para pintar el corazón activo) — unas pocas
  // filas en vez de las de todos los usuarios.
  const myReactionsQ = useQuery({
    queryKey: ["community-my-reactions", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await db
        .from("community_post_reactions")
        .select("post_id")
        .eq("user_id", user!.id);
      if (error) throw error;
      return (data ?? []) as { post_id: string }[];
    },
  });

  // Publicaciones que ESTE usuario ha guardado (para pintar el marcador activo).
  const mySavesQ = useQuery({
    queryKey: ["community-my-saves", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await db
        .from("community_post_saves")
        .select("post_id")
        .eq("user_id", user!.id);
      if (error) throw error;
      return (data ?? []) as { post_id: string }[];
    },
  });

  const reactionCountFor = (postId: string) =>
    (countsQ.data ?? []).find((c) => c.post_id === postId)?.reactions ?? 0;
  const iReactedTo = (postId: string) =>
    !!user && (myReactionsQ.data ?? []).some((r) => r.post_id === postId);
  const iSavedTo = (postId: string) =>
    !!user && (mySavesQ.data ?? []).some((r) => r.post_id === postId);
  const commentCountFor = (postId: string) =>
    (countsQ.data ?? []).find((c) => c.post_id === postId)?.comments ?? 0;

  const folders = foldersQ.data ?? [];
  const posts = postsQ.data ?? [];

  // Enlace profundo: /comunidad?post=<id> abre esa publicación (p. ej. al tocar
  // un guardado en "Guardados"). Se limpia el parámetro tras abrir.
  useEffect(() => {
    if (!routeSearch.post) return;
    const target = posts.find((p) => p.id === routeSearch.post);
    if (target) {
      if (target.devotional_id) {
        navigate({
          to: "/devocional/$id",
          params: { id: target.devotional_id },
          search: routeSearch.c ? { c: routeSearch.c } : {},
          replace: true,
        });
        return;
      }
      setFocusComment(routeSearch.c);
      setOpenPost(target);
      navigate({ to: "/comunidad", search: { post: undefined }, replace: true });
    }
  }, [routeSearch.post, postsQ.data]); // eslint-disable-line react-hooks/exhaustive-deps

  // Un devocional se LEE en su página completa (/devocional/$id: letra
  // ajustable, escuchar, Mi reflexión, comentarios), no en la hoja pequeña.
  const openAny = (post: Post, commentId?: string) => {
    if (post.devotional_id) {
      navigate({
        to: "/devocional/$id",
        params: { id: post.devotional_id },
        search: commentId ? { c: commentId } : {},
      });
      return;
    }
    setFocusComment(commentId);
    setOpenPost(post);
  };

  const currentFolder = folderStack[folderStack.length - 1] ?? null;
  const currentId = currentFolder?.id ?? null;

  const subfolders = folders.filter((f) => f.parent_id === currentId);
  const directPosts = posts.filter((p) => p.folder_id === currentId);
  const itemCount = (folderId: string) =>
    folders.filter((f) => f.parent_id === folderId).length +
    posts.filter((p) => p.folder_id === folderId).length;

  // IDs de la carpeta y todas sus subcarpetas (para leer su contenido completo).
  const descendantFolderIds = (rootId: string): string[] => {
    const out = [rootId];
    const stack = [rootId];
    while (stack.length) {
      const id = stack.pop()!;
      for (const f of folders)
        if (f.parent_id === id) {
          out.push(f.id);
          stack.push(f.id);
        }
    }
    return out;
  };

  // Tipo dominante dentro de una carpeta → define su color e ícono. Así una
  // carpeta "Música" se ve con la nota y su degradado, no el ícono genérico.
  const folderType = (folderId: string): PostType | null => {
    const ids = new Set(descendantFolderIds(folderId));
    const tally = new Map<PostType, number>();
    for (const p of posts)
      if (p.folder_id && ids.has(p.folder_id)) tally.set(p.type, (tally.get(p.type) ?? 0) + 1);
    let best: PostType | null = null;
    let bestN = 0;
    for (const [t, n] of tally)
      if (n > bestN) {
        best = t;
        bestN = n;
      }
    return best;
  };

  const isRoot = folderStack.length === 0;
  const q = search.trim().toLowerCase();
  const searching = isRoot && q.length > 0;

  // Búsqueda: título o cuerpo (texto plano) de cualquier publicación.
  const searchResults = searching
    ? posts.filter(
        (p) =>
          p.title.toLowerCase().includes(q) || richTextToPlain(p.body).toLowerCase().includes(q),
      )
    : [];

  // Inicio (raíz, sin buscar): un destacado + un riel POR CARPETA RAÍZ (en el
  // orden que administras), titulado con el nombre de la carpeta. Cada riel
  // muestra el contenido de esa carpeta y sus subcarpetas. Así el título del
  // bloque coincide con la carpeta (no con un tipo fijo).
  const featured = isRoot && !searching ? (posts[0] ?? null) : null;
  const rootFolders = folders.filter((f) => f.parent_id === null);
  const folderRails = rootFolders
    .map((folder) => {
      const ids = new Set(descendantFolderIds(folder.id));
      return { folder, items: posts.filter((p) => p.folder_id && ids.has(p.folder_id)) };
    })
    .filter((r) => r.items.length > 0);
  // Publicaciones sin carpeta → un riel "Otros" al final.
  const unfiledPosts = posts.filter((p) => !p.folder_id);

  const isLoading = foldersQ.isLoading || postsQ.isLoading;
  // Solo cuenta como fallo si no hay NADA que mostrar (ni copia guardada).
  const loadFailed =
    !isLoading && (foldersQ.isError || postsQ.isError) && !foldersQ.data && !postsQ.data;
  const isEmpty =
    !isLoading &&
    (isRoot
      ? posts.length === 0 && subfolders.length === 0
      : subfolders.length === 0 && directPosts.length === 0);

  return (
    <AppShell wide>
      {/* Vidrio en tarjetas y botones (ver .glass-surface en styles.css). */}
      <div className="glass-surface contents">
        {isGuest && <GuestNudge />}

        <PageHeader
          className="animate-float-up"
          eyebrow="Comunidad"
          title="Contenido"
          subtitle="Música, devocionales, planes y anuncios."
          action={<ActivityBell />}
        />

        {/* Migas de pan: solo dentro de una carpeta. */}
        {folderStack.length > 0 && (
          <div className="px-5 mt-5 flex items-center gap-1 flex-wrap animate-float-up">
            <button
              onClick={() => setFolderStack((s) => s.slice(0, -1))}
              className="flex items-center gap-1 pr-2 text-label font-medium text-primary shrink-0"
            >
              <ChevronLeft className="size-3.5" /> Atrás
            </button>
            <button
              onClick={() => setFolderStack([])}
              className="text-footnote shrink-0 text-muted-foreground hover:text-foreground"
            >
              Contenido
            </button>
            {folderStack.map((f, i) => (
              <span key={f.id} className="flex items-center gap-1">
                <ChevronRight className="size-3 text-muted-foreground/40 shrink-0" />
                <button
                  onClick={() => setFolderStack((s) => s.slice(0, i + 1))}
                  className={
                    "text-footnote truncate max-w-[140px] " +
                    (i === folderStack.length - 1
                      ? "font-semibold text-foreground"
                      : "text-muted-foreground hover:text-foreground")
                  }
                >
                  {f.name}
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Buscador: solo en el inicio y si hay contenido. */}
        {isRoot && !isLoading && posts.length > 0 && (
          <div className="px-5 mt-5 animate-float-up">
            <div className="flex items-center gap-2.5 rounded-2xl bg-card ring-1 ring-border/70 px-4 py-3 focus-within:ring-primary/40 transition">
              <Search className="size-4 text-muted-foreground/60 shrink-0" strokeWidth={1.8} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar en el contenido…"
                className="w-full bg-transparent outline-none text-body-sm text-foreground placeholder:text-muted-foreground/60"
              />
              {search && (
                <button
                  onClick={() => setSearch("")}
                  aria-label="Limpiar búsqueda"
                  className="text-muted-foreground/60 hover:text-foreground shrink-0"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
          </div>
        )}

        {isLoading && (
          <div className="px-5 mt-5 grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 rounded-2xl bg-muted/40 animate-pulse" />
            ))}
          </div>
        )}

        {/* Fallo al cargar ≠ «no hay nada»: antes, sin conexión o con un error,
            salía «Todavía no hay nada aquí» como si la sección estuviera vacía. */}
        {loadFailed && (
          <EmptyState
            Icon={WifiOff}
            title="No se pudo cargar"
            hint="Revisa tu conexión e inténtalo de nuevo."
            action={
              <button
                type="button"
                onClick={() => {
                  void foldersQ.refetch();
                  void postsQ.refetch();
                }}
                className="raised inline-flex h-10 items-center rounded-full px-5 text-label font-semibold text-primary"
              >
                Reintentar
              </button>
            }
          />
        )}

        {!isLoading && !loadFailed && isEmpty && (
          <EmptyState
            Icon={LayoutGrid}
            title="Aún no hay contenido"
            hint="Aquí aparecerán devocionales, planes, música y anuncios."
          />
        )}

        {/* ── INICIO · resultados de búsqueda ── */}
        {isRoot && searching && (
          <section className="px-5 mt-5 pb-8">
            {searchResults.length > 0 ? (
              <>
                <SectionLabel>
                  {searchResults.length} {searchResults.length === 1 ? "resultado" : "resultados"}
                </SectionLabel>
                <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                  {searchResults.map((post) => (
                    <PostThumb
                      key={post.id}
                      post={post}
                      reactionCount={reactionCountFor(post.id)}
                      iReacted={iReactedTo(post.id)}
                      commentCount={commentCountFor(post.id)}
                      onOpen={() => openAny(post)}
                    />
                  ))}
                </div>
              </>
            ) : (
              <div className="text-center py-12">
                <Search
                  className="size-7 text-muted-foreground/30 mx-auto mb-2"
                  strokeWidth={1.3}
                />
                <p className="text-footnote text-muted-foreground/60">
                  Sin resultados para “{search.trim()}”.
                </p>
              </div>
            )}
          </section>
        )}

        {/* ── INICIO · descubrir (destacado + rieles por tipo) ── */}
        {isRoot && !isLoading && !searching && !isEmpty && (
          <>
            {featured && (
              <section className="px-5 mt-5 animate-float-up">
                <FeatureCard post={featured} onOpen={() => openAny(featured)} />
              </section>
            )}

            {folderRails.map(({ folder, items }) => {
              const t = folderType(folder.id);
              const meta = t ? TYPE_META[t] : TYPE_META.general;
              return (
                <section key={folder.id} className="mt-7 animate-float-up">
                  <button
                    onClick={() => setFolderStack([folder])}
                    className="px-5 mb-3 w-full flex items-center gap-2 text-left"
                  >
                    <span className="size-6 rounded-lg bg-primary/8 flex items-center justify-center shrink-0">
                      <meta.Icon className={"size-3.5 " + meta.color} strokeWidth={1.9} />
                    </span>
                    <h2 className="text-callout font-semibold text-foreground truncate">
                      {folder.name}
                    </h2>
                    <ChevronRight className="size-4 text-muted-foreground/40 ml-auto shrink-0" />
                  </button>
                  <Rail>
                    {items.map((post) => (
                      <RailCard key={post.id} post={post} onOpen={() => openAny(post)} />
                    ))}
                  </Rail>
                </section>
              );
            })}

            {unfiledPosts.length > 0 && (
              <section className="mt-7 animate-float-up">
                <div className="px-5 mb-3 flex items-center gap-2">
                  <span className="size-6 rounded-lg bg-primary/8 flex items-center justify-center shrink-0">
                    <Folder className="size-3.5 text-primary" strokeWidth={1.9} />
                  </span>
                  <h2 className="text-callout font-semibold text-foreground">Otros</h2>
                </div>
                <Rail>
                  {unfiledPosts.map((post) => (
                    <RailCard key={post.id} post={post} onOpen={() => openAny(post)} />
                  ))}
                </Rail>
              </section>
            )}

            {appConfig?.community_contact_email && (
              <section className="px-5 mt-8">
                <a
                  href={`mailto:${appConfig.community_contact_email}?subject=${encodeURIComponent("Quiero compartir contenido en Manantial")}`}
                  className="raised flex items-center gap-3 px-4 py-3.5 rounded-2xl"
                >
                  <div className="glass-icon size-9 rounded-xl bg-primary/15 flex items-center justify-center shrink-0">
                    <Mail className="size-4 text-primary" strokeWidth={1.7} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-footnote font-semibold text-foreground">
                      ¿Tienes contenido para compartir?
                    </p>
                    <p className="text-caption text-muted-foreground">
                      Propón tu devocional, plan o música — escríbenos.
                    </p>
                  </div>
                  <ChevronRight className="size-4 text-primary/60 shrink-0" />
                </a>
              </section>
            )}

            <div className="pb-10" />
          </>
        )}

        {/* ── DENTRO DE UNA CARPETA ── */}
        {!isRoot && !isLoading && !isEmpty && (
          <>
            {subfolders.length > 0 && (
              <section className="px-5 mt-6">
                {directPosts.length > 0 && <SectionLabel>Carpetas</SectionLabel>}
                <div className="flex flex-col gap-2">
                  {subfolders.map((folder) => (
                    <FolderRow
                      key={folder.id}
                      folder={folder}
                      count={itemCount(folder.id)}
                      type={folderType(folder.id)}
                      onOpen={() => setFolderStack((s) => [...s, folder])}
                    />
                  ))}
                </div>
              </section>
            )}

            {directPosts.length > 0 && (
              <section className="px-5 mt-6">
                {subfolders.length > 0 && <SectionLabel>Contenido</SectionLabel>}
                <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                  {directPosts.map((post) => (
                    <PostThumb
                      key={post.id}
                      post={post}
                      reactionCount={reactionCountFor(post.id)}
                      iReacted={iReactedTo(post.id)}
                      commentCount={commentCountFor(post.id)}
                      onOpen={() => openAny(post)}
                    />
                  ))}
                </div>
              </section>
            )}

            <div className="pb-10" />
          </>
        )}

        {openPost && (
          <PostDetailSheet
            post={openPost}
            reactionCount={reactionCountFor(openPost.id)}
            iReacted={iReactedTo(openPost.id)}
            iSaved={iSavedTo(openPost.id)}
            canInteract={!isGuest && !!user}
            userId={user?.id ?? null}
            focusCommentId={focusComment}
            onClose={() => {
              setOpenPost(null);
              setFocusComment(undefined);
            }}
          />
        )}
      </div>
    </AppShell>
  );
}

// Riel horizontal universal: en móvil usa el scroll táctil nativo; con mouse se
// puede ARRASTRAR (click-drag) y aparecen FLECHAS al pasar el cursor en
// escritorio. Mantiene el snap y el desvanecido de bordes.
function Rail({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef({ active: false, startX: 0, scroll: 0, moved: false });
  const [dragging, setDragging] = useState(false);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    update();
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [update]);

  // Arrastre solo con MOUSE; el táctil conserva su scroll nativo (mejor en móvil).
  // El arrastre EMPIEZA al moverse más de 4 px (dic. 2026): antes capturaba el
  // puntero al pulsar y el clic iba a la fila, no a la tarjeta (en PC las
  // tarjetas no se abrían).
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const el = ref.current;
    if (!el) return;
    drag.current = { active: true, startX: e.clientX, scroll: el.scrollLeft, moved: false };
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || !drag.current.active) return;
    const dx = e.clientX - drag.current.startX;
    if (!drag.current.moved) {
      if (Math.abs(dx) <= 4) return;
      drag.current.moved = true;
      setDragging(true);
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* noop */
      }
    }
    el.scrollLeft = drag.current.scroll - dx;
  };
  const endDrag = () => {
    if (!drag.current.active) return;
    drag.current.active = false;
    setDragging(false);
  };
  // Evita que un arrastre termine "abriendo" la tarjeta bajo el cursor.
  const onClickCapture = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (drag.current.moved) {
      e.preventDefault();
      e.stopPropagation();
      drag.current.moved = false;
    }
  };
  const page = (dir: number) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: "smooth" });
  };

  const arrowBase =
    "hidden md:flex absolute top-[75px] lg:top-[calc((100cqw-96px)/10)] -translate-y-1/2 z-10 size-9 rounded-full bg-card ring-1 ring-border shadow-md items-center justify-center text-foreground/70 hover:text-foreground transition";

  return (
    // PC: cinco tarjetas llenan la fila exacta (sin hueco a la derecha); las
    // flechas se centran en la imagen con unidades del contenedor (cqw).
    <div className="relative group lg:@container">
      {/* overflow-y-hidden: con overflow-x:auto el eje vertical pasa a "auto"
          solo; las tarjetas entran subiendo (stagger) y esa sobra dejaba
          "jalar los bloques hacia arriba" dentro de la fila en vez de hacer
          scroll de la página. */}
      <div
        ref={ref}
        onScroll={update}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={onClickCapture}
        className={
          "stagger flex gap-3.5 overflow-x-auto overflow-y-hidden px-5 pb-1 scroll-px-5 overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden " +
          (dragging
            ? "cursor-grabbing select-none snap-none"
            : "snap-x snap-mandatory md:cursor-grab")
        }
        style={{
          WebkitMaskImage: RAIL_FADE,
          maskImage: RAIL_FADE,
          WebkitOverflowScrolling: "touch",
        }}
      >
        {children}
      </div>

      <button
        type="button"
        onClick={() => page(-1)}
        aria-label="Anterior"
        className={
          arrowBase +
          " left-1.5 " +
          (canLeft ? "opacity-0 group-hover:opacity-100" : "opacity-0 pointer-events-none")
        }
      >
        <ChevronLeft className="size-5" />
      </button>
      <button
        type="button"
        onClick={() => page(1)}
        aria-label="Siguiente"
        className={
          arrowBase +
          " right-1.5 " +
          (canRight ? "opacity-0 group-hover:opacity-100" : "opacity-0 pointer-events-none")
        }
      >
        <ChevronRight className="size-5" />
      </button>
    </div>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <h2 className="text-2xs font-semibold uppercase tracking-eyebrow text-muted-foreground/55 mb-2.5">
      {children}
    </h2>
  );
}

function FolderRow({
  folder,
  count,
  type,
  onOpen,
}: {
  folder: CommunityFolder;
  count: number;
  type: PostType | null;
  onOpen: () => void;
}) {
  const gradient = type ? TYPE_GRADIENT[type] : "from-primary to-primary/60";
  const tint = type ? TYPE_TINT[type] : "bg-card ring-border/70";
  const Icon = type ? TYPE_META[type].Icon : Folder;
  return (
    <button
      onClick={onOpen}
      className={
        "rounded-2xl ring-1 transition px-3.5 py-3 flex items-center gap-3 text-left active:scale-[0.99] hover:brightness-[1.03] " +
        tint
      }
    >
      <div
        className={
          "size-11 rounded-xl bg-gradient-to-br flex items-center justify-center shrink-0 shadow-sm " +
          gradient
        }
      >
        <Icon className="size-[19px] text-white/90" strokeWidth={1.7} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-body-sm font-semibold text-foreground leading-snug truncate">
          {folder.name}
        </p>
        <p className="text-caption text-muted-foreground/70 mt-0.5">
          {count} {count === 1 ? "elemento" : "elementos"}
        </p>
      </div>
      <ChevronRight className="size-4 text-muted-foreground/40 shrink-0" />
    </button>
  );
}

// Tarjeta de riel (inicio): portada cuadrada tipo "carátula" + título.
function RailCard({ post, onOpen }: { post: Post; onOpen: () => void }) {
  const meta = TYPE_META[post.type] ?? TYPE_META.general;
  const Icon = meta.Icon;
  const subtitle =
    post.devotionals?.scripture_ref ||
    (post.reading_plans ? `${post.reading_plans.duration_days} días` : meta.label);
  return (
    <button
      onClick={onOpen}
      className="shrink-0 w-[150px] lg:w-[calc((100%-56px)/5)] text-left snap-start transition-transform duration-200 ease-out active:scale-[0.96]"
    >
      <div className="w-[150px] h-[150px] lg:w-full lg:h-auto lg:aspect-square rounded-2xl overflow-hidden relative flex items-center justify-center shadow-sm ring-1 ring-black/5">
        {post.image_url ? (
          <img
            src={post.image_url}
            alt=""
            draggable={false}
            className="absolute inset-0 w-full h-full object-cover select-none"
          />
        ) : (
          <>
            <div className={"absolute inset-0 bg-gradient-to-br " + TYPE_GRADIENT[post.type]} />
            <div className="absolute inset-0 bg-gradient-to-t from-black/25 to-transparent" />
            <Icon className="relative size-10 text-white/90" strokeWidth={1.3} />
          </>
        )}
        {post.media_url && (
          <span className="absolute right-2 bottom-2 size-9 rounded-full bg-white/95 flex items-center justify-center shadow-md">
            <Play className="size-4 text-neutral-900 fill-current ml-0.5" strokeWidth={1.5} />
          </span>
        )}
      </div>
      <p className="text-footnote font-semibold text-foreground leading-snug mt-2 line-clamp-2 min-h-[2.75em]">
        {post.title}
      </p>
      <p className="text-caption text-muted-foreground/70 mt-0.5 truncate">{subtitle}</p>
    </button>
  );
}

// Destacado del inicio: la publicación más reciente, en grande.
function FeatureCard({ post, onOpen }: { post: Post; onOpen: () => void }) {
  const Icon = TYPE_META[post.type]?.Icon ?? Users;
  const excerpt = richTextToPlain(post.body).slice(0, 240);
  // "de hoy" solo si de verdad se publicó hoy (día local); si no, "Destacado".
  const isToday = toLocalDayKey(post.created_at) === localDayKey();
  return (
    <button
      onClick={onOpen}
      className="w-full text-left rounded-3xl overflow-hidden relative h-[190px] lg:h-[230px] flex flex-col justify-end shadow-md transition-transform duration-200 ease-out active:scale-[0.985]"
    >
      {post.image_url ? (
        <>
          <img
            src={post.image_url}
            alt=""
            draggable={false}
            className="absolute inset-0 w-full h-full object-cover select-none"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/5" />
        </>
      ) : (
        <>
          <div className={"absolute inset-0 bg-gradient-to-br " + TYPE_GRADIENT[post.type]} />
          <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-black/10 to-transparent" />
          <Icon
            className="absolute -right-3 -top-3 size-28 text-white/15 rotate-12"
            strokeWidth={1}
          />
        </>
      )}
      <div className="relative p-5">
        <span className="inline-flex items-center gap-1.5 text-2xs font-bold uppercase tracking-eyebrow text-white bg-white/25 backdrop-blur-sm px-2.5 py-1 rounded-full">
          {isToday ? "Destacado de hoy" : "Destacado"}
        </span>
        <p className="text-[19px] font-semibold text-white leading-snug mt-2.5 line-clamp-2">
          {post.title}
        </p>
        {excerpt && <p className="text-label text-white/85 mt-1 line-clamp-1">{excerpt}</p>}
      </div>
      {post.media_url && (
        <span className="absolute right-4 top-4 size-12 rounded-full bg-white flex items-center justify-center shadow-lg">
          <Play className="size-5 text-neutral-900 fill-current ml-0.5" strokeWidth={1.5} />
        </span>
      )}
    </button>
  );
}

function PostThumb({
  post,
  reactionCount,
  iReacted,
  commentCount,
  onOpen,
}: {
  post: Post;
  reactionCount: number;
  iReacted: boolean;
  commentCount: number;
  onOpen: () => void;
}) {
  const meta = TYPE_META[post.type] ?? TYPE_META.general;
  const Icon = meta.Icon;
  // El body puede ser HTML del editor (devocionales sincronizados): el
  // extracto de la tarjeta siempre se muestra como texto plano.
  const plainBody = richTextToPlain(post.body);
  const excerpt = plainBody.slice(0, 70).trimEnd() + (plainBody.length > 70 ? "…" : "");
  const isPlayable = !!post.media_url;

  return (
    <button
      onClick={onOpen}
      className="text-left rounded-2xl bg-card glass-flat ring-1 ring-border/70 overflow-hidden hover:ring-primary/30 transition flex flex-col"
    >
      <div className="w-full h-24 relative flex items-center justify-center">
        {post.image_url ? (
          <img
            src={post.image_url}
            alt=""
            className="w-full h-full object-cover absolute inset-0"
          />
        ) : (
          <>
            <div className={"absolute inset-0 bg-gradient-to-br " + TYPE_GRADIENT[post.type]} />
            <Icon className="relative size-7 text-white/90" strokeWidth={1.4} />
          </>
        )}
        {isPlayable && (
          <div className="absolute inset-0 bg-black/25 flex items-center justify-center">
            <PlayCircle className="size-8 text-white drop-shadow" strokeWidth={1.5} />
          </div>
        )}
      </div>
      <div className="px-3 py-2.5 flex-1 flex flex-col">
        <span className={"text-micro font-bold tracking-label uppercase mb-1 " + meta.color}>
          {post.devotionals?.scripture_ref || meta.label}
        </span>
        <p className="text-footnote font-semibold text-foreground leading-snug line-clamp-2">
          {post.title}
        </p>
        <p className="text-caption text-muted-foreground/80 leading-relaxed mt-1 line-clamp-2 flex-1">
          {excerpt}
        </p>
        <div className="flex items-center gap-2.5 mt-2 pt-1.5 border-t border-border/40">
          <span
            className={
              "flex items-center gap-1 text-caption " +
              (iReacted ? "text-rose-500 font-medium" : "text-muted-foreground")
            }
          >
            <Heart className={"size-3 " + (iReacted ? "fill-current" : "")} strokeWidth={1.7} />{" "}
            {reactionCount}
          </span>
          <span className="flex items-center gap-1 text-caption text-muted-foreground">
            <MessageCircle className="size-3" strokeWidth={1.7} /> {commentCount}
          </span>
          <span className="ml-auto text-2xs text-muted-foreground/60">
            {timeAgo(post.created_at)}
          </span>
        </div>
      </div>
    </button>
  );
}

function PostDetailSheet({
  post,
  reactionCount,
  iReacted,
  iSaved,
  canInteract,
  userId,
  focusCommentId,
  onClose,
}: {
  post: Post;
  reactionCount: number;
  iReacted: boolean;
  iSaved: boolean;
  canInteract: boolean;
  userId: string | null;
  focusCommentId?: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [composerSlot, setComposerSlot] = useState<HTMLElement | null>(null);
  const musicPlayer = useMusicPlayer();
  const textPrefs = useDevoTextPrefs();
  const meta = TYPE_META[post.type] ?? TYPE_META.general;
  const Icon = meta.Icon;
  const embed = getMediaEmbed(post.media_url);
  const yt = embed.provider === "youtube" ? embed.youtube : null;
  // "Guardar" aplica a contenido reutilizable, no a anuncios ni devocionales
  // (los devocionales se guardan con su propio sistema, en Guardados).
  const canSave = post.type !== "anuncio" && post.type !== "devocional";

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!userId) return;
      if (iSaved) {
        const { error } = await db
          .from("community_post_saves")
          .delete()
          .eq("post_id", post.id)
          .eq("user_id", userId);
        if (error) throw error;
      } else {
        const { error } = await db
          .from("community_post_saves")
          .insert({ post_id: post.id, user_id: userId });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["community-my-saves"] });
      qc.invalidateQueries({ queryKey: ["community-saved-posts"] });
      toast(iSaved ? "Quitado de Guardados" : "Guardado en Guardados", {
        icon: toastIcon(ToastBookmark, { filled: !iSaved }),
      });
    },
    onError: () => toast.error("No se pudo guardar. Inténtalo de nuevo."),
  });

  const reactMut = useMutation({
    mutationFn: async () => {
      if (!userId) return;
      if (iReacted) {
        const { error } = await db
          .from("community_post_reactions")
          .delete()
          .eq("post_id", post.id)
          .eq("user_id", userId);
        if (error) throw error;
      } else {
        const { error } = await db
          .from("community_post_reactions")
          .insert({ post_id: post.id, user_id: userId });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["community-counts"] });
      qc.invalidateQueries({ queryKey: ["community-my-reactions"] });
    },
  });

  // Hoja común: velo, asa arrastrable y salida animada.
  const sheet = useSheetExit(onClose);

  return (
    // Asa y cabecera FIJAS arriba; solo el contenido se desplaza (y sin
    // arrastrar la página de detrás: overscroll-contain). Antes se desplazaba
    // la hoja entera, asa incluida, con la cabecera «pegada» dentro: en Safari
    // (barra de direcciones) se veía y se movía raro.
    <BottomSheet
      sheet={sheet}
      zIndex="z-[100]"
      className="verse-sheet sheet-solid glass-surface rounded-t-3xl max-h-[90dvh] shadow-2xl"
    >
      <SheetGrabber />
      <div className="px-5 pt-0 pb-3 shrink-0 border-b border-border/40">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5">
            <Icon className={"size-3.5 " + meta.color} strokeWidth={1.8} />
            <span className={"text-2xs font-bold tracking-label uppercase " + meta.color}>
              {meta.label}
            </span>
          </div>
          <SheetClose />
        </div>
        <p className="text-headline font-semibold text-foreground leading-snug">{post.title}</p>
        {post.devotionals?.scripture_ref && (
          <p className="text-label font-semibold text-primary/70 mt-1">
            {post.devotionals.scripture_ref}
          </p>
        )}
        {post.reading_plans && (
          <p className="text-caption text-muted-foreground mt-1">
            {post.reading_plans.duration_days} días · {post.reading_plans.difficulty}
          </p>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
        <div className="px-5 py-4">
          {yt ? (
            <button
              onClick={() => {
                musicPlayer.play({
                  id: post.id,
                  title: post.title,
                  videoId: yt.videoId,
                  listId: yt.listId,
                  fallbackUrl: post.media_url,
                  hint: embed.issue?.level === "invalid" ? embed.issue.message : undefined,
                });
                sheet.dismiss();
              }}
              className={
                "mb-4 w-full rounded-2xl overflow-hidden relative aspect-video flex items-center justify-center bg-gradient-to-br ring-1 ring-border/40 " +
                TYPE_GRADIENT[post.type]
              }
            >
              <span className="absolute inset-0 bg-black/20" />
              <span className="relative size-16 rounded-full bg-white flex items-center justify-center shadow-lg">
                <Play className="size-7 text-neutral-900 fill-current ml-1" strokeWidth={1.5} />
              </span>
              <span className="absolute bottom-3 left-4 right-4 text-left">
                <span className="block text-body-sm font-semibold text-white">Reproducir</span>
                <span className="block text-caption text-white/85">
                  Sigue sonando mientras lees o navegas.
                </span>
              </span>
            </button>
          ) : embed.embedUrl ? (
            <div className="mb-4">
              <div className="w-full rounded-2xl overflow-hidden bg-black/5">
                <iframe
                  src={embed.embedUrl}
                  title={post.title}
                  className={
                    embed.layout === "video"
                      ? "w-full aspect-video"
                      : embed.layout === "tall"
                        ? "w-full h-[380px]"
                        : embed.provider === "applemusic"
                          ? "w-full h-[175px]"
                          : "w-full h-[152px]"
                  }
                  loading="lazy"
                  frameBorder="0"
                  allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                  allowFullScreen
                />
              </div>
              {embed.provider === "spotify" && post.media_url && (
                <a
                  href={post.media_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2.5 flex items-center gap-2 text-label text-muted-foreground hover:text-foreground transition"
                >
                  <ExternalLink className="size-3.5 shrink-0" strokeWidth={1.8} />
                  <span>
                    ¿Tienes Spotify? Ábrela para guardarla en tu biblioteca y, con Premium,
                    escucharla completa.
                  </span>
                </a>
              )}
            </div>
          ) : post.media_url ? (
            <a
              href={post.media_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 px-4 py-3 rounded-2xl mb-4 ring-1 bg-primary/8 ring-primary/20 hover:bg-primary/12 transition"
            >
              <PlayCircle className="size-5 shrink-0 text-primary" strokeWidth={1.6} />
              <span className="flex-1 min-w-0">
                <span className="block text-footnote font-medium text-foreground">
                  {post.type === "predica" ? "Ver en el navegador" : "Escuchar en el navegador"}
                </span>
                <span className="block text-caption text-muted-foreground truncate">
                  Este enlace se abre en una pestaña nueva.
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-primary/60" />
            </a>
          ) : post.image_url ? (
            <img
              src={post.image_url}
              alt=""
              className="w-full rounded-2xl object-cover max-h-64 mb-4"
            />
          ) : null}

          {post.body.startsWith("<") ? (
            // Contenido enriquecido del editor del admin (devocionales
            // sincronizados): mismas reglas tipográficas que las notas y que
            // la página del devocional (.note-content).
            // Tamaño de lectura: el mismo «Aa» del devocional (17 px por
            // defecto; antes 14 px, se leía pequeño en la hoja).
            <div
              className="note-content devo-body text-foreground/85"
              style={devoTextStyle(textPrefs)}
              dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(post.body) }}
            />
          ) : (
            <p className="text-foreground/85 whitespace-pre-line" style={devoTextStyle(textPrefs)}>
              {post.body}
            </p>
          )}

          <div className="flex items-center gap-4 mt-5 pt-4 border-t border-border/40">
            <button
              onClick={() => canInteract && reactMut.mutate()}
              disabled={!canInteract || reactMut.isPending}
              className={
                "flex items-center gap-1.5 text-footnote font-medium transition disabled:opacity-50 " +
                (iReacted ? "text-rose-500" : "text-muted-foreground hover:text-foreground")
              }
            >
              <Heart className={"size-4 " + (iReacted ? "fill-current" : "")} strokeWidth={1.7} />
              {reactionCount > 0 ? reactionCount : "Amén"}
            </button>

            {canSave && (
              <button
                onClick={() => canInteract && saveMut.mutate()}
                disabled={!canInteract || saveMut.isPending}
                className={
                  "flex items-center gap-1.5 text-footnote font-medium transition disabled:opacity-50 " +
                  (iSaved ? "text-primary" : "text-muted-foreground hover:text-foreground")
                }
              >
                <Bookmark
                  className={"size-4 " + (iSaved ? "fill-current" : "")}
                  strokeWidth={1.7}
                />
                {iSaved ? "Guardado" : "Guardar"}
              </button>
            )}
          </div>
        </div>

        <CommentsSection
          postId={post.id}
          canInteract={canInteract}
          userId={userId}
          focusCommentId={focusCommentId}
          composerSlot={composerSlot}
        />
      </div>
      {/* Caja de escribir: fija al pie de la hoja, fuera de lo que se desplaza. */}
      <div ref={setComposerSlot} className="shrink-0" />
    </BottomSheet>
  );
}
