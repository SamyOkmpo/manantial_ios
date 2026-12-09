import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CornerDownRight, Heart, Loader2, MessageCircle, MoreHorizontal, Send } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { haptic } from "@/lib/haptics";
import { syncAndToastAchievements } from "@/lib/achievement-toast";
import { loadErrorHint } from "@/lib/activity";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { PublicProfileSheet } from "@/components/community/LazyProfileSheet";
import { CommentActionsSheet, CommunityTermsSheet } from "@/components/community/ModerationSheets";
import { commentErrorMessage, isTermsRequired } from "@/lib/moderation";

const db = supabase as any;

export function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return "ahora";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d} d`;
  return new Date(iso).toLocaleDateString("es", { day: "numeric", month: "short" });
}

type Comment = {
  id: string;
  post_id: string;
  parent_id: string | null;
  user_id: string;
  body: string;
  created_at: string;
  profiles: { display_name: string | null; avatar_url: string | null } | null;
};

type CommentLike = { comment_id: string; user_id: string };

/** Comentarios (con respuestas y «me gusta») de un post de comunidad.
 *  Compartido entre el feed de Comunidad y el pie del devocional diario.
 *  `focusCommentId`: comentario al que lleva un aviso de Actividad — se
 *  desplaza hasta él y lo resalta un momento. */
export function CommentsSection({
  postId,
  canInteract,
  userId,
  focusCommentId,
  composerSlot,
}: {
  postId: string;
  canInteract: boolean;
  userId: string | null;
  focusCommentId?: string;
  /** Pie fijo de la hoja donde pintar la caja de escribir (ver abajo). */
  composerSlot?: HTMLElement | null;
}) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  // `id` = hilo (comentario de primer nivel); `to` = a quién se contesta.
  const [replyTo, setReplyTo] = useState<{ id: string; to: string; name: string } | null>(null);
  const [profileOf, setProfileOf] = useState<Comment | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  // «⋯» de un comentario ajeno (denunciar / bloquear).
  const [actionsOf, setActionsOf] = useState<Comment | null>(null);
  // El servidor pidió aceptar los términos: se guarda lo escrito y, al
  // aceptarlos, se envía solo.
  const [termsFor, setTermsFor] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const commentsQ = useQuery({
    queryKey: ["community-comments", postId],
    queryFn: async () => {
      const { data, error } = await db
        .from("community_post_comments")
        .select(
          // Relación EXPLÍCITA: con `community_comment_likes` y `notifications`
          // (apuntan a comentarios y a perfiles) hay más de un camino
          // comentario → perfil y PostgREST rechaza `profiles(...)` a secas
          // (PGRST201): la lista salía vacía aunque los comentarios existieran.
          "id, post_id, parent_id, user_id, body, created_at, profiles!community_post_comments_user_id_fkey(display_name, avatar_url)",
        )
        .eq("post_id", postId)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as Comment[];
    },
  });

  const likesKey = ["community-comment-likes", postId];
  const likesQ = useQuery({
    queryKey: likesKey,
    queryFn: async () => {
      const { data, error } = await db
        .from("community_comment_likes")
        .select("comment_id, user_id")
        .eq("post_id", postId);
      if (error) throw error;
      return (data ?? []) as CommentLike[];
    },
  });
  const likes = likesQ.data ?? [];
  const likeCount = (id: string) => likes.reduce((n, l) => n + (l.comment_id === id ? 1 : 0), 0);
  const iLike = (id: string) =>
    !!userId && likes.some((l) => l.comment_id === id && l.user_id === userId);

  // Me gusta OPTIMISTA: el corazón responde al toque y, si el servidor lo
  // rechaza, vuelve a como estaba.
  const likeMut = useMutation({
    mutationFn: async ({ commentId, liked }: { commentId: string; liked: boolean }) => {
      if (!userId) return;
      if (liked) {
        const { error } = await db
          .from("community_comment_likes")
          .delete()
          .eq("comment_id", commentId)
          .eq("user_id", userId);
        if (error) throw error;
      } else {
        const { error } = await db
          .from("community_comment_likes")
          .insert({ comment_id: commentId, post_id: postId, user_id: userId });
        // 23505 = ya estaba (doble toque): no es un fallo.
        if (error && error.code !== "23505") throw error;
      }
    },
    onMutate: async ({ commentId, liked }) => {
      await qc.cancelQueries({ queryKey: likesKey });
      const prev = qc.getQueryData<CommentLike[]>(likesKey);
      qc.setQueryData<CommentLike[]>(likesKey, (old = []) =>
        liked
          ? old.filter((l) => !(l.comment_id === commentId && l.user_id === userId))
          : [...old, { comment_id: commentId, user_id: userId! }],
      );
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      qc.setQueryData(likesKey, ctx?.prev);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: likesKey });
    },
  });

  function toggleLike(commentId: string) {
    if (!canInteract || !userId) return;
    const liked = iLike(commentId);
    haptic(liked ? "light" : "success");
    likeMut.mutate({ commentId, liked });
  }

  const addMut = useMutation({
    mutationFn: async (body: string) => {
      if (!userId) return;
      const { error } = await db.from("community_post_comments").insert({
        post_id: postId,
        user_id: userId,
        body,
        parent_id: replyTo?.id ?? null,
        // Solo al contestar a una respuesta (para avisar a esa persona).
        ...(replyTo && replyTo.to !== replyTo.id ? { reply_to_id: replyTo.to } : {}),
      });
      if (error) throw error;
    },
    onError: (err, body) => {
      if (isTermsRequired(err)) {
        setTermsFor(body);
        return;
      }
      toast.error(commentErrorMessage(err));
    },
    onSuccess: () => {
      setText("");
      setReplyTo(null);
      // El primer comentario da «Voz en la comunidad».
      void syncAndToastAchievements();
      qc.invalidateQueries({ queryKey: ["community-comments", postId] });
      qc.invalidateQueries({ queryKey: ["community-counts"] });
    },
  });

  // Moderación: el admin puede borrar cualquier comentario (política
  // «Admins moderate comments»); el resto, solo los suyos. Misma clave que el
  // panel de admin, así se comparte la respuesta.
  const adminQ = useQuery({
    queryKey: ["admin-check", userId],
    enabled: !!userId && canInteract,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const { data } = await db.from("profiles").select("role").eq("id", userId!).maybeSingle();
      return data?.role === "admin";
    },
  });
  const isAdmin = adminQ.data === true;

  // Borrar: sus respuestas, «me gusta» y avisos se van en cascada (FK).
  const delMut = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await db
        .from("community_post_comments")
        .delete()
        .eq("id", id)
        .select("id");
      if (error) throw error;
      // Sin permiso, RLS no da error: simplemente no borra nada.
      if (!data?.length) throw new Error("not allowed");
    },
    onSuccess: (_d, id) => {
      haptic("success");
      if (replyTo && (replyTo.id === id || replyTo.to === id)) setReplyTo(null);
      qc.setQueryData<Comment[]>(["community-comments", postId], (old) =>
        old?.filter((c) => c.id !== id && c.parent_id !== id),
      );
      qc.invalidateQueries({ queryKey: ["community-comments", postId] });
      qc.invalidateQueries({ queryKey: likesKey });
      qc.invalidateQueries({ queryKey: ["community-counts"] });
    },
  });

  function submit() {
    const trimmed = text.trim();
    if (!trimmed || addMut.isPending) return;
    addMut.mutate(trimmed);
  }

  const all = commentsQ.data ?? [];
  const topLevel = all.filter((c) => !c.parent_id);
  const repliesOf = (id: string) => all.filter((c) => c.parent_id === id);

  // Llegada desde Actividad: ir al comentario y resaltarlo.
  const loaded = commentsQ.isSuccess;
  useEffect(() => {
    if (!focusCommentId || !loaded) return;
    const el = listRef.current?.querySelector<HTMLElement>(
      `[data-comment-id="${CSS.escape(focusCommentId)}"]`,
    );
    if (!el) return;
    // Tras el montaje (la hoja de Comunidad aún está entrando).
    const t1 = window.setTimeout(() => {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      setFlash(focusCommentId);
    }, 350);
    const t2 = window.setTimeout(() => setFlash(null), 3200);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [focusCommentId, loaded]);

  const row = (c: Comment, threadId: string) => (
    <CommentRow
      key={c.id}
      comment={c}
      likes={likeCount(c.id)}
      liked={iLike(c.id)}
      canLike={canInteract}
      flash={flash === c.id}
      onLike={() => toggleLike(c.id)}
      onProfile={c.profiles ? () => setProfileOf(c) : undefined}
      replies={c.parent_id ? 0 : repliesOf(c.id).length}
      onMore={c.user_id !== userId ? () => setActionsOf(c) : undefined}
      onDelete={
        canInteract && (c.user_id === userId || isAdmin)
          ? () => delMut.mutateAsync(c.id)
          : undefined
      }
      onReply={
        canInteract
          ? () =>
              setReplyTo({ id: threadId, to: c.id, name: c.profiles?.display_name || "alguien" })
          : undefined
      }
    />
  );

  const composer = canInteract ? (
    <div
      className={
        composerSlot
          ? "px-5 pt-2.5 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] border-t border-border/40"
          : "mt-3 pt-3 border-t border-border/30"
      }
    >
      {replyTo && (
        <div className="flex items-center justify-between text-caption text-muted-foreground mb-1.5 px-1">
          <span className="flex items-center gap-1">
            <CornerDownRight className="size-3" /> Respondiendo a {replyTo.name}
          </span>
          <button onClick={() => setReplyTo(null)} className="text-primary font-medium">
            Cancelar
          </button>
        </div>
      )}
      <div className="flex items-center gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder={replyTo ? "Escribe tu respuesta…" : "Escribe un comentario…"}
          className="flex-1 h-10 px-3.5 rounded-full bg-card ring-1 ring-border/60 text-footnote text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-primary/40 transition"
        />
        <button
          onClick={submit}
          disabled={!text.trim() || addMut.isPending}
          className="btn-tint size-10 rounded-full flex items-center justify-center shrink-0 disabled:opacity-40"
          aria-label="Enviar"
        >
          <Send className="size-4" strokeWidth={2} />
        </button>
      </div>
    </div>
  ) : null;

  return (
    <div className="px-5 pb-5 pt-1 bg-muted/20 border-t border-border/40">
      <p className="text-2xs uppercase tracking-eyebrow text-muted-foreground/60 font-semibold pt-3 mb-2">
        Comentarios
      </p>

      {commentsQ.isLoading && (
        <div className="py-4 flex justify-center">
          <Loader2 className="size-4 animate-spin text-muted-foreground/50" />
        </div>
      )}

      {commentsQ.isError && (
        <div className="py-3 flex flex-col items-center gap-2 text-center">
          <p className="text-label text-muted-foreground">
            No se pudieron cargar los comentarios. {loadErrorHint(commentsQ.error)}
          </p>
          <button
            type="button"
            onClick={() => commentsQ.refetch()}
            className="btn-tint rounded-full px-3 py-1 text-label font-medium"
          >
            Reintentar
          </button>
        </div>
      )}

      {commentsQ.isSuccess && topLevel.length === 0 && (
        <p className="text-label text-muted-foreground/60 text-center py-4">
          Sé el primero en comentar.
        </p>
      )}

      <div ref={listRef} className="flex flex-col gap-3 pt-1">
        {topLevel.map((c) => (
          <div key={c.id} className="flex flex-col gap-2">
            {row(c, c.id)}
            {repliesOf(c.id).length > 0 && (
              <div className="pl-8 flex flex-col gap-2">
                {repliesOf(c.id).map((r) => row(r, c.id))}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Con hueco propio (hoja de Contenido) va FIJO al pie de la hoja; si no,
          al final de la lista. Antes era `sticky` con fondo translúcido y se
          veía encima de los comentarios que pasaban por debajo. */}
      {composer && (composerSlot ? createPortal(composer, composerSlot) : composer)}

      {actionsOf && (
        <CommentActionsSheet
          commentId={actionsOf.id}
          authorId={actionsOf.user_id}
          authorName={actionsOf.profiles?.display_name || "esta persona"}
          onProfile={actionsOf.profiles ? () => setProfileOf(actionsOf) : undefined}
          onClose={() => setActionsOf(null)}
        />
      )}

      {termsFor !== null && (
        <CommunityTermsSheet
          onClose={() => setTermsFor(null)}
          onAccepted={() => {
            const body = termsFor;
            setTermsFor(null);
            if (body) addMut.mutate(body);
          }}
        />
      )}

      {profileOf && (
        <PublicProfileSheet
          userId={profileOf.user_id}
          fallbackName={profileOf.profiles?.display_name || "Miembro de Manantial"}
          fallbackAvatar={profileOf.profiles?.avatar_url ?? null}
          onClose={() => setProfileOf(null)}
        />
      )}
    </div>
  );
}

function CommentRow({
  comment,
  likes,
  liked,
  canLike,
  flash,
  onLike,
  onReply,
  onProfile,
  onDelete,
  onMore,
  replies,
}: {
  comment: Comment;
  likes: number;
  liked: boolean;
  canLike: boolean;
  flash: boolean;
  onLike: () => void;
  onReply?: () => void;
  /** Sin perfil visible (sin sesión) el nombre no se puede tocar. */
  onProfile?: () => void;
  /** Solo en los propios (o para el admin). */
  onDelete?: () => Promise<void>;
  /** Respuestas que se borrarían con él. */
  replies: number;
  /** Comentario ajeno: «⋯» con denunciar y bloquear. */
  onMore?: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [delError, setDelError] = useState(false);
  async function confirmDelete() {
    if (!onDelete || deleting) return;
    setDeleting(true);
    setDelError(false);
    try {
      await onDelete();
    } catch {
      setDelError(true);
      setDeleting(false);
    }
  }
  const name = comment.profiles?.display_name || "Miembro de Manantial";
  const initials = (name[0] || "?").toUpperCase();
  const avatar = (
    <Avatar className="size-7 shrink-0">
      <AvatarImage src={comment.profiles?.avatar_url ?? undefined} alt={name} />
      <AvatarFallback className="text-2xs bg-primary/10 text-primary">{initials}</AvatarFallback>
    </Avatar>
  );
  return (
    <div className="flex items-start gap-2.5" data-comment-id={comment.id}>
      {onProfile ? (
        <button
          type="button"
          onClick={onProfile}
          aria-label={`Ver el perfil de ${name}`}
          className="shrink-0 rounded-full"
        >
          {avatar}
        </button>
      ) : (
        avatar
      )}
      <div className="flex-1 min-w-0">
        <div
          className={
            "rounded-2xl bg-card px-3 py-2 ring-1 ring-border/50 outline-2 outline-offset-1 transition-[outline-color] duration-500 " +
            (flash ? "outline outline-primary/70" : "outline outline-transparent")
          }
        >
          {onProfile ? (
            <button
              type="button"
              onClick={onProfile}
              className="text-label font-semibold text-foreground text-left"
            >
              {name}
            </button>
          ) : (
            <p className="text-label font-semibold text-foreground">{name}</p>
          )}
          <p className="text-footnote text-foreground/85 leading-snug mt-0.5 whitespace-pre-line">
            {comment.body}
          </p>
        </div>
        <div className="flex items-center gap-3 mt-0.5 px-1 min-h-7">
          {!confirming && (
            <span className="text-2xs text-muted-foreground/60">{timeAgo(comment.created_at)}</span>
          )}
          {confirming ? (
            <span className="flex items-center gap-2.5 text-2xs whitespace-nowrap">
              <span className="text-muted-foreground">
                {delError
                  ? "No se pudo eliminar."
                  : replies > 0
                    ? `¿Eliminar ${replies === 1 ? "y su respuesta" : `y sus ${replies} respuestas`}?`
                    : "¿Eliminar?"}
              </span>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={deleting}
                className="font-semibold text-destructive py-1.5 disabled:opacity-50"
              >
                {deleting ? "Eliminando…" : delError ? "Reintentar" : "Eliminar"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirming(false);
                  setDelError(false);
                }}
                disabled={deleting}
                className="font-medium text-muted-foreground py-1.5"
              >
                Cancelar
              </button>
            </span>
          ) : (
            <>
              {onReply && (
                <button
                  onClick={onReply}
                  className="text-2xs font-medium text-primary/80 hover:text-primary py-1.5"
                >
                  Responder
                </button>
              )}
              {onDelete && (
                <button
                  type="button"
                  onClick={() => setConfirming(true)}
                  className="text-2xs font-medium text-muted-foreground/70 hover:text-destructive py-1.5"
                >
                  Eliminar
                </button>
              )}
              {onMore && (
                <button
                  type="button"
                  onClick={onMore}
                  aria-label={`Denunciar o bloquear (comentario de ${name})`}
                  className="-mx-1 px-1 py-1.5 text-muted-foreground/60 hover:text-foreground"
                >
                  <MoreHorizontal className="size-4" strokeWidth={1.9} />
                </button>
              )}
            </>
          )}
          {(canLike || likes > 0) && (
            <button
              type="button"
              onClick={onLike}
              disabled={!canLike}
              aria-pressed={liked}
              aria-label={liked ? "Quitar me gusta" : "Me gusta"}
              className={
                "ml-auto flex items-center gap-1 py-1.5 pl-2 text-2xs font-semibold tabular-nums transition-colors " +
                (liked ? "text-rose-500" : "text-muted-foreground/70")
              }
            >
              <Heart
                className={
                  "size-3.5 transition-transform " + (liked ? "fill-current scale-110" : "")
                }
                strokeWidth={1.9}
              />
              {likes > 0 && likes}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Pie de interacción del devocional diario: botón «Amén» y comentarios,
 * respaldados por el post de comunidad que se sincroniza 1:1 con cada
 * devocional — mismas tablas y mismas query keys que la pestaña Comunidad,
 * así lo que se comenta aquí aparece allá y viceversa. Si el devocional aún
 * no tiene post visible (p. ej. programado a futuro), no se muestra nada.
 */
export function DevotionalEngagement({
  devotionalId,
  userId,
  canInteract,
  focusCommentId,
}: {
  devotionalId: string;
  userId: string | null;
  canInteract: boolean;
  focusCommentId?: string;
}) {
  const qc = useQueryClient();

  const postQ = useQuery({
    queryKey: ["devotional-post", devotionalId],
    queryFn: async () => {
      const { data, error } = await db
        .from("community_posts")
        .select("id")
        .eq("devotional_id", devotionalId)
        .eq("is_published", true)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as { id: string } | null;
    },
    staleTime: 10 * 60 * 1000,
  });
  const postId = postQ.data?.id ?? null;

  const countQ = useQuery({
    queryKey: ["devotional-post-reactions", postId],
    enabled: !!postId,
    queryFn: async () => {
      const { count, error } = await db
        .from("community_post_reactions")
        .select("id", { count: "exact", head: true })
        .eq("post_id", postId!);
      if (error) throw error;
      return (count ?? 0) as number;
    },
  });

  const mineQ = useQuery({
    queryKey: ["devotional-post-my-reaction", postId, userId],
    enabled: !!postId && !!userId,
    queryFn: async () => {
      const { data, error } = await db
        .from("community_post_reactions")
        .select("id")
        .eq("post_id", postId!)
        .eq("user_id", userId!)
        .maybeSingle();
      if (error) throw error;
      return !!data;
    },
  });
  const iReacted = mineQ.data ?? false;

  const reactMut = useMutation({
    mutationFn: async () => {
      if (!userId || !postId) return;
      if (iReacted) {
        const { error } = await db
          .from("community_post_reactions")
          .delete()
          .eq("post_id", postId)
          .eq("user_id", userId);
        if (error) throw error;
      } else {
        const { error } = await db
          .from("community_post_reactions")
          .insert({ post_id: postId, user_id: userId });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["devotional-post-reactions", postId] });
      qc.invalidateQueries({ queryKey: ["devotional-post-my-reaction", postId, userId] });
      // La pestaña Comunidad comparte estos datos.
      qc.invalidateQueries({ queryKey: ["community-counts"] });
      qc.invalidateQueries({ queryKey: ["community-my-reactions"] });
    },
  });

  if (!postId) return null;
  const count = countQ.data ?? 0;

  return (
    <section className="mt-10 rounded-2xl ring-1 ring-border/60 bg-card overflow-hidden">
      <div className="px-5 py-4 flex items-center justify-between">
        <div>
          <p className="text-2xs font-bold uppercase tracking-eyebrow text-muted-foreground/60">
            Comunidad
          </p>
          <p className="text-label text-muted-foreground mt-0.5">
            {count > 0
              ? `${count} ${count === 1 ? "persona dijo" : "personas dijeron"} amén`
              : "¿Este devocional te habló?"}
          </p>
        </div>
        <button
          onClick={() => {
            if (!canInteract) return;
            haptic(iReacted ? "light" : "success");
            reactMut.mutate();
          }}
          disabled={!canInteract || reactMut.isPending}
          className={
            "press flex items-center gap-1.5 h-10 px-4 rounded-2xl text-body-sm font-semibold transition ring-1 disabled:opacity-50 " +
            (iReacted
              ? "bg-rose-500/10 text-rose-500 ring-rose-500/30"
              : "bg-background text-muted-foreground ring-border/60 hover:text-foreground hover:ring-rose-500/30")
          }
        >
          <Heart className={"size-4 " + (iReacted ? "fill-current" : "")} strokeWidth={1.7} />
          Amén
        </button>
      </div>
      <CommentsSection
        postId={postId}
        canInteract={canInteract}
        userId={userId}
        focusCommentId={focusCommentId}
      />
      {!canInteract && (
        <p className="px-5 pb-4 -mt-2 text-caption text-muted-foreground/60 bg-muted/20 flex items-center gap-1.5">
          <MessageCircle className="size-3" strokeWidth={1.7} />
          Crea tu cuenta para decir amén y comentar.
        </p>
      )}
    </section>
  );
}
