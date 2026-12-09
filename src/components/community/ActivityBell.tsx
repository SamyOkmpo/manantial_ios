import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  Check,
  CornerDownRight,
  Heart,
  Loader2,
  PartyPopper,
  UserPlus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { AchievementGlyph } from "@/components/streak/AchievementGlyph";
import { tierSolidBackground } from "@/components/streak/tier-style";
import { ACHIEVEMENTS_BY_ID, TIER_META } from "@/lib/achievements";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { BodyPortal } from "@/components/ui/body-portal";
import { BottomSheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";
import { EmptyState } from "@/components/PageParts";
import { timeAgo } from "@/components/CommunityEngagement";
import { useSheetExit } from "@/hooks/useSheetExit";
import { PublicProfileSheet } from "@/components/community/LazyProfileSheet";
import { declineWithUndo, useFriendAction } from "@/lib/friends";
import { haptic } from "@/lib/haptics";
import {
  activityKeys,
  congratulateFriend,
  fetchActivity,
  loadErrorHint,
  markActivityRead,
  useHasActivity,
  useUnreadActivity,
  type ActivityItem,
} from "@/lib/activity";

/** Campanita de actividad (me gusta, respuestas y solicitudes de amistad). Solo
 *  sale con cuenta real: un invitado no comenta y no tiene nada que ver aquí.
 *  El punto rojo indica que hay algo sin ver. */
export function ActivityBell({ className = "" }: { className?: string }) {
  const { enabled } = useHasActivity();
  const unread = useUnreadActivity();
  const [open, setOpen] = useState(false);
  // Tras montar: el servidor no conoce la sesión y, si el primer pintado del
  // navegador ya la tuviera, el HTML no coincidiría (fallo de hidratación).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!enabled || !mounted) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={unread > 0 ? `Actividad: ${unread} sin ver` : "Actividad"}
        className={`icon-raised relative size-9 shrink-0 grid place-items-center rounded-full text-foreground/75 ${className}`}
      >
        <Bell className="size-[17px]" strokeWidth={1.9} />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-micro font-bold grid place-items-center tabular-nums">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && <ActivitySheet onClose={() => setOpen(false)} />}
    </>
  );
}

function ActivitySheet({ onClose }: { onClose: () => void }) {
  const sheet = useSheetExit(onClose);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useHasActivity();

  const listQ = useQuery({
    queryKey: activityKeys.list(user?.id),
    queryFn: fetchActivity,
    staleTime: 0,
  });

  // Al ver la lista, todo queda como visto (el punto de la campanita se
  // apaga); las filas nuevas siguen marcadas mientras la hoja está abierta.
  const fetchedAt = listQ.dataUpdatedAt;
  useEffect(() => {
    if (!fetchedAt || !listQ.data?.some((n) => !n.read_at)) return;
    markActivityRead()
      .then(() => qc.setQueryData(activityKeys.unread(user?.id), 0))
      .catch(() => {});
  }, [fetchedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  function open(n: ActivityItem) {
    if (n.kind !== "comment_like" && n.kind !== "comment_reply") {
      setProfileOf(n);
      return;
    }
    if (!n.post || !n.post_id || !n.comment_id) return;
    const commentId = n.comment_id;
    const postId = n.post_id;
    const devotionalId = n.post.devotional_id;
    sheet.dismiss(() => {
      onClose();
      if (devotionalId) {
        navigate({
          to: "/devocional/$id",
          params: { id: devotionalId },
          search: { c: commentId },
        });
      } else {
        navigate({ to: "/comunidad", search: { post: postId, c: commentId } });
      }
    });
  }

  const items = listQ.data ?? [];
  const [profileOf, setProfileOf] = useState<ActivityItem | null>(null);

  return (
    <BodyPortal>
      <BottomSheet
        sheet={sheet}
        label="Actividad"
        className="verse-sheet sheet-solid glass-surface rounded-t-3xl h-[80dvh] max-h-[90dvh] shadow-2xl"
      >
        <SheetGrabber />
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 pb-3">
          <h2 className="text-headline font-semibold text-foreground">Actividad</h2>
          <SheetClose />
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
          {listQ.isLoading && (
            <div className="py-10 flex justify-center">
              <Loader2 className="size-5 animate-spin text-muted-foreground/50" />
            </div>
          )}
          {listQ.isError && (
            <EmptyState Icon={Bell} title="No se pudo cargar" hint={loadErrorHint(listQ.error)} />
          )}
          {listQ.isSuccess && items.length === 0 && (
            <EmptyState
              Icon={Bell}
              title="Aún no hay actividad"
              hint="Me gusta, respuestas, solicitudes de amistad y los logros de tus amigos aparecerán aquí."
            />
          )}
          <ul className="flex flex-col">
            {items.map((n) => (
              <li key={n.id}>
                <ActivityRow item={n} onOpen={() => open(n)} />
              </li>
            ))}
          </ul>
        </div>
      </BottomSheet>
      {profileOf && (
        <PublicProfileSheet
          userId={profileOf.actor_id}
          fallbackName={profileOf.actor?.display_name || "Miembro de Manantial"}
          fallbackAvatar={profileOf.actor?.avatar_url ?? null}
          onClose={() => setProfileOf(null)}
        />
      )}
    </BodyPortal>
  );
}

const KIND_TEXT: Record<ActivityItem["kind"], string> = {
  comment_like: "le dio me gusta a tu comentario",
  comment_reply: "respondió a tu comentario",
  friend_request: "quiere ser tu amigo",
  friend_accept: "aceptó tu solicitud de amistad",
  friend_achievement: "consiguió",
  congrats: "te felicitó por",
};

function ActivityRow({ item, onOpen }: { item: ActivityItem; onOpen: () => void }) {
  const name = item.actor?.display_name || "Alguien";
  const isLike = item.kind === "comment_like";
  const isFriend = item.kind === "friend_request" || item.kind === "friend_accept";
  // Logros: el de un amigo («X consiguió…») o el mío («X te felicitó por…»),
  // con su nombre y el color de su rareza.
  const ach = item.achievement_id ? ACHIEVEMENTS_BY_ID[item.achievement_id] : null;
  const achHex = ach ? TIER_META[ach.tier].hex : null;
  const snippet = item.comment?.body?.trim();
  const act = useFriendAction(item.actor_id);
  return (
    <div className="flex items-start gap-3 px-2 py-2.5 rounded-2xl">
      <button
        type="button"
        onClick={onOpen}
        className="flex-1 min-w-0 text-left flex items-start gap-3 active:opacity-70 transition-opacity"
      >
        <span className="relative shrink-0">
          <Avatar className="size-10">
            <AvatarImage src={item.actor?.avatar_url ?? undefined} alt={name} />
            <AvatarFallback className="text-footnote bg-primary/10 text-primary">
              {(name[0] || "?").toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <span
            className={
              "absolute -bottom-0.5 -right-0.5 size-[18px] rounded-full grid place-items-center ring-2 ring-card text-white " +
              (ach ? "" : isLike ? "bg-rose-500" : isFriend ? "bg-success" : "bg-primary")
            }
            style={achHex ? { background: tierSolidBackground(achHex) } : undefined}
          >
            {ach ? (
              item.kind === "congrats" ? (
                <PartyPopper className="size-2.5" strokeWidth={2.4} />
              ) : (
                <AchievementGlyph id={ach.id} size={10} className="text-white" />
              )
            ) : isLike ? (
              <Heart className="size-2.5 fill-current" strokeWidth={0} />
            ) : isFriend ? (
              <UserPlus className="size-2.5" strokeWidth={2.6} />
            ) : (
              <CornerDownRight className="size-2.5" strokeWidth={2.6} />
            )}
          </span>
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-footnote text-foreground leading-snug">
            <span className="font-semibold">{name}</span> {KIND_TEXT[item.kind]}
            {ach && achHex && (
              <>
                {" "}
                <span className="font-semibold" style={{ color: achHex }}>
                  {ach.label}
                </span>
              </>
            )}
            <span className="text-muted-foreground/70 whitespace-nowrap">
              {" "}
              · {timeAgo(item.created_at)}
            </span>
          </span>
          {ach && (
            <span className="block mt-0.5 text-caption text-muted-foreground">
              {ach.desc} · {TIER_META[ach.tier].label}
            </span>
          )}
          {snippet && (
            <span className="block mt-0.5 text-label text-muted-foreground line-clamp-2">
              {isLike ? `«${snippet}»` : snippet}
            </span>
          )}
          {item.post?.title && (
            <span className="block mt-0.5 text-caption text-muted-foreground/60 truncate">
              {item.post.title}
            </span>
          )}
        </span>
      </button>
      {item.kind === "friend_request" ? (
        <span className="flex items-center gap-1.5 shrink-0 pt-0.5">
          <button
            type="button"
            disabled={act.isPending}
            onClick={() => {
              haptic("success");
              act.mutate({ kind: "respond", accept: true });
            }}
            className="btn-tint h-8 px-3.5 rounded-full text-label font-semibold disabled:opacity-60"
          >
            Aceptar
          </button>
          <button
            type="button"
            disabled={act.isPending}
            onClick={() => declineWithUndo(act, name)}
            aria-label="Rechazar"
            className="press size-8 rounded-full raised grid place-items-center text-muted-foreground disabled:opacity-60"
          >
            <X className="size-3.5" strokeWidth={2.2} />
          </button>
        </span>
      ) : item.kind === "friend_achievement" && ach ? (
        <CongratsButton item={item} />
      ) : (
        !item.read_at && (
          <span className="mt-2 size-2 rounded-full bg-primary shrink-0" aria-label="Nuevo" />
        )
      )}
    </div>
  );
}

/** «Felicitar» de un toque. Al pulsarlo queda «Felicitado» (también al
 *  volver: la base guarda `congratulated` en mi aviso). */
function CongratsButton({ item }: { item: ActivityItem }) {
  const qc = useQueryClient();
  const { user } = useHasActivity();
  const [done, setDone] = useState(item.congratulated);
  const [busy, setBusy] = useState(false);
  if (done) {
    return (
      <span className="mt-0.5 flex shrink-0 items-center gap-1 rounded-full bg-success/12 px-2.5 py-1 text-2xs font-semibold text-success">
        <Check className="size-3" strokeWidth={2.6} /> Felicitado
      </span>
    );
  }
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        haptic("success");
        setBusy(true);
        setDone(true);
        try {
          await congratulateFriend(item.actor_id, item.achievement_id!);
          qc.setQueryData<ActivityItem[]>(activityKeys.list(user?.id), (old) =>
            old?.map((n) => (n.id === item.id ? { ...n, congratulated: true } : n)),
          );
        } catch {
          setDone(false);
          toast.error("No se pudo felicitar", { description: "Inténtalo de nuevo." });
        } finally {
          setBusy(false);
        }
      }}
      className="btn-tint mt-0.5 flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-label font-semibold disabled:opacity-60"
    >
      <PartyPopper className="size-3.5" strokeWidth={2} /> Felicitar
    </button>
  );
}
