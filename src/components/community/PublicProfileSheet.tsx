import { shareText } from "@/lib/native-share";
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Ban,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Flag,
  Flame,
  Loader2,
  Pencil,
  PartyPopper,
  Share2,
  Trophy,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { BodyPortal } from "@/components/ui/body-portal";
import { Sheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";
import { CaminoIcon } from "@/components/streak/CaminoIcon";
import { ACHIEVEMENT_ICONS } from "@/components/streak/achievement-icons";
import { tierTileStyle } from "@/components/streak/tier-style";
import {
  MILESTONES,
  READING_ACHIEVEMENTS,
  TIER_META,
  computeCamino,
  tierOf,
  type AchievementIconKey,
  type AchievementTier,
} from "@/lib/achievements";
import { fetchPublicProfile, loadErrorHint, useHasActivity, type Friendship } from "@/lib/activity";
import {
  declineWithUndo,
  profileLink,
  useFriendAction,
  useFriends,
  type FriendRow,
} from "@/lib/friends";
import { haptic } from "@/lib/haptics";
import { BlockSheet, ReportSheet } from "@/components/community/ModerationSheets";
import { refreshAfterModeration, unblockUser, useMyBlocks } from "@/lib/moderation";
import { useSession } from "@/hooks/useSession";

// Lo que hace falta para pintar una insignia, por id de logro.
const BADGES: Record<string, { label: string; icon: AchievementIconKey }> = Object.fromEntries([
  ...MILESTONES.map((m) => [m.id, { label: m.label, icon: m.icon }]),
  ...READING_ACHIEVEMENTS.map((a) => [a.id, { label: a.label, icon: a.icon }]),
]);
const TIER_RANK: Record<AchievementTier, number> = {
  celestial: 4,
  legendario: 3,
  epico: 2,
  raro: 1,
  comun: 0,
};
const BADGES_SHOWN = 8;

type Person = { userId: string; name: string; avatar: string | null };

/** Perfil de una persona (el de otro o el propio: es la MISMA vista, así uno
 *  ve el suyo tal como lo ven los demás). La CONSTANCIA es siempre pública
 *  (racha, mejor racha, capítulos, etapa del camino y logros); qué lee, sus
 *  notas y sus subrayados no salen de aquí. En el propio se añaden «Editar
 *  perfil», las solicitudes y la lista de amigos; tocar un amigo abre su
 *  perfil dentro de la misma hoja (con «atrás»). */
export function PublicProfileSheet({
  userId,
  fallbackName,
  fallbackAvatar,
  onEdit,
  onClose,
}: {
  userId: string;
  /** Lo que ya se sabe de la persona: sale al instante. */
  fallbackName: string;
  fallbackAvatar: string | null;
  /** En el perfil propio: abre la hoja de nombre, correo y contraseña. */
  onEdit?: () => void;
  onClose: () => void;
}) {
  const [stack, setStack] = useState<Person[]>([
    { userId, name: fallbackName, avatar: fallbackAvatar },
  ]);
  const current = stack[stack.length - 1];
  return (
    <BodyPortal>
      <Sheet
        onClose={onClose}
        label={`Perfil de ${current.name}`}
        zIndex="z-[110]"
        className="verse-sheet sheet-solid glass-surface rounded-t-3xl h-[90dvh] shadow-2xl"
      >
        {(dismiss) => (
          <>
            <SheetGrabber />
            <div className="shrink-0 flex items-center justify-between px-5 pb-2 min-h-8">
              {stack.length > 1 ? (
                <button
                  type="button"
                  onClick={() => setStack((s) => s.slice(0, -1))}
                  aria-label="Volver"
                  className="icon-raised size-8 grid place-items-center rounded-full text-muted-foreground"
                >
                  <ChevronLeft className="size-[17px]" strokeWidth={2.2} />
                </button>
              ) : (
                <span />
              )}
              <SheetClose />
            </div>
            <ProfileBody
              key={current.userId}
              person={current}
              onOpen={(p) => setStack((s) => [...s, p])}
              onEdit={
                onEdit && stack.length === 1
                  ? () =>
                      dismiss(() => {
                        onClose();
                        onEdit();
                      })
                  : undefined
              }
              onNavigateAway={() => dismiss()}
            />
          </>
        )}
      </Sheet>
    </BodyPortal>
  );
}

function ProfileBody({
  person,
  onOpen,
  onEdit,
  onNavigateAway,
}: {
  person: Person;
  onOpen: (p: Person) => void;
  onEdit?: () => void;
  onNavigateAway: () => void;
}) {
  const { user } = useSession();
  const { enabled: realAccount } = useHasActivity();
  const isSelf = user?.id === person.userId;

  const q = useQuery({
    queryKey: ["public-profile", person.userId],
    queryFn: () => fetchPublicProfile(person.userId),
    enabled: !!user,
    staleTime: 60 * 1000,
  });
  const p = q.data;
  const name = p?.display_name || person.name;
  const avatar = p?.avatar_url ?? person.avatar;
  const since = p?.created_at
    ? new Date(p.created_at).toLocaleDateString("es", { month: "long", year: "numeric" })
    : null;

  // Logros conocidos por esta versión de la app, los más raros primero.
  const badges = useMemo(
    () =>
      (p?.achievements ?? [])
        .filter((id) => BADGES[id])
        .map((id, i) => ({ id, i, tier: tierOf(id), ...BADGES[id] }))
        .sort((a, b) => TIER_RANK[b.tier] - TIER_RANK[a.tier] || a.i - b.i),
    [p?.achievements],
  );
  const [allBadges, setAllBadges] = useState(false);
  const shown = allBadges ? badges : badges.slice(0, BADGES_SHOWN);

  const camino =
    p && !p.blocked
      ? computeCamino({
          uniqueChapters: p.chapters,
          longestStreak: p.longest_streak,
          achievementsUnlocked: badges.length,
        })
      : null;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pb-[calc(env(safe-area-inset-bottom)+2rem)]">
      {/* ── Cabecera: franja de color con la foto montada encima ── */}
      <div className="profile-banner h-24 rounded-3xl" aria-hidden />
      <div className="-mt-12 flex flex-col items-center text-center">
        <Avatar className="size-24 ring-4 ring-[var(--card)] shadow-lg">
          <AvatarImage src={avatar ?? undefined} alt={name} />
          <AvatarFallback className="text-3xl font-display italic bg-gradient-to-br from-sky-100 to-sky-400 text-sky-900">
            {(name[0] || "?").toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <h2 className="mt-3 font-display italic text-[1.7rem] leading-tight text-foreground text-balance">
          {name}
        </h2>
        <p className="mt-1 text-footnote text-muted-foreground min-h-[1.25rem]">
          {p ? (
            <>
              {since && `Desde ${since}`}
              {p.friends > 0 && ` · ${p.friends} ${p.friends === 1 ? "amigo" : "amigos"}`}
            </>
          ) : (
            " "
          )}
        </p>
      </div>

      {!user && (
        <p className="mt-6 text-center text-footnote text-muted-foreground">
          <Link to="/perfil" onClick={onNavigateAway} className="text-primary font-semibold">
            Crea tu cuenta
          </Link>{" "}
          para ver perfiles y añadir amigos.
        </p>
      )}

      {q.isLoading && (
        <div className="mt-8 flex justify-center">
          <Loader2 className="size-4 animate-spin text-muted-foreground/50" />
        </div>
      )}

      {q.isError && (
        <p className="mt-8 text-center text-footnote text-muted-foreground">
          No se pudo cargar el perfil. {loadErrorHint(q.error)}
        </p>
      )}

      {p?.blocked && <BlockedNotice userId={p.id} name={name} by={p.blocked} />}

      {p && camino && (
        <>
          {/* ── Acción principal ── */}
          <div className="mt-4 flex justify-center">
            {isSelf ? (
              <SelfActions userId={p.id} onEdit={onEdit} />
            ) : realAccount ? (
              p.can_befriend && <FriendButton userId={p.id} state={p.friendship} name={name} />
            ) : (
              <p className="text-caption text-muted-foreground">
                <Link to="/perfil" onClick={onNavigateAway} className="text-primary font-semibold">
                  Crea tu cuenta
                </Link>{" "}
                para añadir amigos.
              </p>
            )}
          </div>

          {/* ── Constancia: tres cifras en una sola tarjeta ── */}
          <div className="mt-6 rounded-3xl bg-card ring-1 ring-border/60 grid grid-cols-3 divide-x divide-border/50 py-4">
            <Stat
              icon={<Flame className="size-[18px] text-streak" strokeWidth={2} />}
              value={p.streak}
              label={p.streak === 1 ? "día de racha" : "días de racha"}
            />
            <Stat
              icon={<Trophy className="size-[18px] text-gold" strokeWidth={2} />}
              value={p.longest_streak}
              label="mejor racha"
            />
            <Stat
              icon={<BookOpen className="size-[18px] text-primary" strokeWidth={2} />}
              value={p.chapters}
              label={p.chapters === 1 ? "capítulo" : "capítulos"}
            />
          </div>

          {/* ── Etapa del camino ── */}
          <div className="mt-3 rounded-3xl bg-card ring-1 ring-border/60 px-4 py-3.5 flex items-center gap-3.5">
            <span className="size-12 shrink-0 rounded-2xl grid place-items-center bg-success/10">
              <CaminoIcon stage={camino.stageIndex} size={30} />
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-2xs font-bold uppercase tracking-eyebrow text-muted-foreground/70">
                {isSelf ? "Tu camino" : "Su camino"}
              </p>
              <p className="text-callout font-semibold text-foreground leading-snug">
                {camino.stage.name}
              </p>
              <p className="text-caption text-muted-foreground leading-snug">
                {camino.stage.blurb}
              </p>
            </div>
          </div>

          {/* ── Logros ── */}
          <SectionTitle count={badges.length}>Logros</SectionTitle>
          {!!p.congrats && (
            <p className="-mt-0.5 mb-1 px-1 flex items-center gap-1.5 text-caption text-muted-foreground">
              <PartyPopper className="size-3.5 text-gold" strokeWidth={1.9} />
              {p.congrats === 1 ? "1 felicitación" : `${p.congrats} felicitaciones`} de amigos por{" "}
              {isSelf ? "tus" : "sus"} logros
            </p>
          )}
          {badges.length === 0 ? (
            <p className="mt-2 text-footnote text-muted-foreground">
              {isSelf ? "Aún no tienes logros." : "Aún no tiene logros."} Llegan leyendo.
            </p>
          ) : (
            <div className="mt-3 grid grid-cols-4 gap-x-1.5 gap-y-4">
              {shown.map((b) => {
                const Icon = ACHIEVEMENT_ICONS[b.icon];
                const hex = TIER_META[b.tier].hex;
                return (
                  <div key={b.id} className="flex flex-col items-center text-center">
                    <span
                      className="size-12 rounded-full grid place-items-center"
                      style={tierTileStyle(hex)}
                    >
                      <Icon className="size-5" strokeWidth={1.8} />
                    </span>
                    <span className="mt-1.5 text-2xs font-medium text-foreground/80 leading-tight line-clamp-2">
                      {b.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          {badges.length > BADGES_SHOWN && !allBadges && (
            <button
              type="button"
              onClick={() => setAllBadges(true)}
              className="mt-3 mx-auto block text-label font-semibold text-primary py-1.5 px-3"
            >
              Ver los {badges.length}
            </button>
          )}

          {isSelf && realAccount && <MyFriends onOpen={onOpen} />}

          {isSelf && (
            <p className="mt-7 text-center text-caption text-muted-foreground/80 text-balance">
              Así te ven los demás. Tu constancia es pública; lo que lees, tus notas y tus
              subrayados no.
            </p>
          )}

          {!isSelf && p.friendship === "friends" && <Unfriend userId={p.id} name={name} />}

          {isSelf && <MyBlocks />}
          {!isSelf && <ProfileModeration userId={p.id} name={name} />}
        </>
      )}
    </div>
  );
}

function SectionTitle({ children, count }: { children: ReactNode; count?: number }) {
  return (
    <div className="mt-7 flex items-baseline justify-between px-1">
      <h3 className="text-2xs font-bold uppercase tracking-eyebrow text-muted-foreground/70">
        {children}
      </h3>
      {!!count && <span className="text-caption text-muted-foreground tabular-nums">{count}</span>}
    </div>
  );
}

function Stat({ icon, value, label }: { icon: ReactNode; value: number; label: string }) {
  return (
    <div className="px-2 flex flex-col items-center text-center">
      <div className="flex items-center gap-1.5">
        {icon}
        <span className="font-display text-[1.6rem] leading-none font-medium text-foreground tabular-nums">
          {value}
        </span>
      </div>
      <span className="mt-1.5 text-caption text-muted-foreground leading-tight">{label}</span>
    </div>
  );
}

const BTN = "press h-11 px-5 rounded-full text-body-sm font-semibold flex items-center gap-2";
const BTN_PRIMARY = BTN + " btn-tint disabled:opacity-60";
const BTN_QUIET = BTN + " raised text-foreground/85 disabled:opacity-60";

function SelfActions({ userId, onEdit }: { userId: string; onEdit?: () => void }) {
  async function invite() {
    const url = profileLink(userId);
    const text = "Agrégame como amigo en Manantial.";
    try {
      if (await shareText({ title: "Manantial", text, url })) return;
      await navigator.clipboard.writeText(`${text} ${url}`);
      toast.success("Enlace copiado", { description: "Envíaselo a quien quieras añadir." });
    } catch {
      /* compartir cancelado */
    }
  }
  return (
    <div className="flex flex-wrap justify-center gap-2.5">
      {onEdit && (
        <button type="button" onClick={onEdit} className={BTN_QUIET}>
          <Pencil className="size-4" strokeWidth={1.9} /> Editar perfil
        </button>
      )}
      <button type="button" onClick={invite} className={BTN_QUIET}>
        <Share2 className="size-4" strokeWidth={1.9} /> Invitar amigos
      </button>
    </div>
  );
}

function FriendButton({
  userId,
  state,
  name,
}: {
  userId: string;
  state: Friendship;
  name: string;
}) {
  const act = useFriendAction(userId);
  const fail = () => toast.error("No se pudo completar", { description: "Inténtalo de nuevo." });
  if (state === "friends") {
    return (
      <span className="h-11 px-5 rounded-full callout text-body-sm font-semibold text-foreground/85 flex items-center gap-2">
        <Check className="size-4 text-success" strokeWidth={2.4} /> Amigos
      </span>
    );
  }
  if (state === "incoming") {
    return (
      <div className="flex flex-col items-center gap-2.5">
        <p className="text-footnote text-muted-foreground">{name} quiere ser tu amigo.</p>
        <div className="flex gap-2.5">
          <button
            type="button"
            disabled={act.isPending}
            onClick={() => {
              haptic("success");
              act.mutate({ kind: "respond", accept: true }, { onError: fail });
            }}
            className={BTN_PRIMARY}
          >
            <Check className="size-4" strokeWidth={2.4} /> Aceptar
          </button>
          <button
            type="button"
            disabled={act.isPending}
            onClick={() => declineWithUndo(act, name)}
            className={BTN_QUIET}
          >
            Rechazar
          </button>
        </div>
      </div>
    );
  }
  if (state === "declined") {
    return (
      <div className="flex flex-col items-center gap-2.5">
        <p className="text-footnote text-muted-foreground">Rechazaste su solicitud de amistad.</p>
        <button
          type="button"
          disabled={act.isPending}
          onClick={() => {
            haptic("success");
            act.mutate({ kind: "respond", accept: true }, { onError: fail });
          }}
          className={BTN_QUIET}
        >
          <Check className="size-4 text-success" strokeWidth={2.4} /> Aceptarla ahora
        </button>
      </div>
    );
  }
  if (state === "outgoing") {
    return (
      <div className="flex flex-col items-center gap-1">
        <span className="h-11 px-5 rounded-full callout text-body-sm font-semibold text-foreground/75 flex items-center">
          Solicitud enviada
        </span>
        <button
          type="button"
          disabled={act.isPending}
          onClick={() => act.mutate({ kind: "remove" }, { onError: fail })}
          className="text-caption font-medium text-muted-foreground py-1.5 px-3"
        >
          Cancelar solicitud
        </button>
      </div>
    );
  }
  return (
    <button
      type="button"
      disabled={act.isPending}
      onClick={() => {
        haptic("success");
        act.mutate({ kind: "add" }, { onError: fail });
      }}
      className={BTN_PRIMARY}
    >
      <UserPlus className="size-4" strokeWidth={2} /> Añadir amigo
    </button>
  );
}

function Unfriend({ userId, name }: { userId: string; name: string }) {
  const act = useFriendAction(userId);
  const [sure, setSure] = useState(false);
  return (
    <div className="mt-8 flex justify-center">
      <button
        type="button"
        disabled={act.isPending}
        onClick={() => (sure ? act.mutate({ kind: "remove" }) : setSure(true))}
        className={
          "text-caption font-medium py-2 px-3 " +
          (sure ? "text-destructive" : "text-muted-foreground/80")
        }
      >
        {sure ? `Sí, quitar a ${name} de mis amigos` : "Dejar de ser amigos"}
      </button>
    </div>
  );
}

/** En el perfil propio: solicitudes recibidas y lista de amigos. */
function MyFriends({ onOpen }: { onOpen: (p: Person) => void }) {
  const q = useFriends();
  const data = q.data;
  const open = (f: FriendRow) =>
    onOpen({ userId: f.id, name: f.display_name || "Miembro de Manantial", avatar: f.avatar_url });
  return (
    <>
      {!!data?.incoming.length && (
        <>
          <SectionTitle count={data.incoming.length}>Solicitudes</SectionTitle>
          <div className="mt-2 rounded-3xl bg-card ring-1 ring-border/60 overflow-hidden [&>*+*]:border-t [&>*+*]:border-border/50">
            {data.incoming.map((f) => (
              <RequestRow key={f.id} friend={f} onOpen={() => open(f)} />
            ))}
          </div>
        </>
      )}

      <SectionTitle count={data?.friends.length}>Amigos</SectionTitle>
      {q.isLoading ? (
        <div className="mt-4 flex justify-center">
          <Loader2 className="size-4 animate-spin text-muted-foreground/50" />
        </div>
      ) : q.isError ? (
        <p className="mt-2 text-footnote text-muted-foreground">
          No se pudieron cargar. {loadErrorHint(q.error)}
        </p>
      ) : !data?.friends.length ? (
        <div className="mt-2 rounded-3xl bg-card ring-1 ring-border/60 px-4 py-5 text-center">
          <Users className="size-6 mx-auto text-muted-foreground/60" strokeWidth={1.5} />
          <p className="mt-2 text-footnote text-muted-foreground text-balance">
            Aún no tienes amigos aquí. Invita a alguien con el botón de arriba, o toca un nombre en
            los comentarios.
          </p>
        </div>
      ) : (
        <div className="mt-2 rounded-3xl bg-card ring-1 ring-border/60 overflow-hidden [&>*+*]:border-t [&>*+*]:border-border/50">
          {data.friends.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => open(f)}
              className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left active:bg-foreground/5"
            >
              <FriendAvatar friend={f} />
              <span className="flex-1 min-w-0 text-body-sm font-medium text-foreground truncate">
                {f.display_name || "Miembro de Manantial"}
              </span>
              {f.streak > 0 && (
                <span className="flex items-center gap-1 text-footnote font-semibold text-streak tabular-nums">
                  <Flame className="size-3.5" strokeWidth={2} />
                  {f.streak}
                </span>
              )}
              <ChevronRight className="size-4 text-muted-foreground/40 shrink-0" />
            </button>
          ))}
        </div>
      )}

      {!!data?.declined.length && <DeclinedList rows={data.declined} onOpen={open} />}

      {!!data?.outgoing.length && (
        <p className="mt-3 px-1 text-caption text-muted-foreground">
          {data.outgoing.length === 1
            ? "1 solicitud enviada, esperando respuesta."
            : `${data.outgoing.length} solicitudes enviadas, esperando respuesta.`}
        </p>
      )}
    </>
  );
}

function FriendAvatar({ friend }: { friend: FriendRow }) {
  const name = friend.display_name || "?";
  return (
    <Avatar className="size-9 shrink-0">
      <AvatarImage src={friend.avatar_url ?? undefined} alt={name} />
      <AvatarFallback className="text-footnote bg-primary/10 text-primary">
        {(name[0] || "?").toUpperCase()}
      </AvatarFallback>
    </Avatar>
  );
}

function RequestRow({ friend, onOpen }: { friend: FriendRow; onOpen: () => void }) {
  const act = useFriendAction(friend.id);
  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5">
      <button type="button" onClick={onOpen} className="flex-1 min-w-0 flex items-center gap-3">
        <FriendAvatar friend={friend} />
        <span className="flex-1 min-w-0 text-left text-body-sm font-medium text-foreground truncate">
          {friend.display_name || "Miembro de Manantial"}
        </span>
      </button>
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
        onClick={() => declineWithUndo(act, friend.display_name || "Esa persona")}
        className="press h-8 px-3 rounded-full raised text-label font-semibold text-foreground/75 disabled:opacity-60"
      >
        Rechazar
      </button>
    </div>
  );
}

/** Las que rechacé: plegadas al final, por si fue sin querer. */
function DeclinedList({ rows, onOpen }: { rows: FriendRow[]; onOpen: (f: FriendRow) => void }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-3 px-1 text-caption font-medium text-muted-foreground underline underline-offset-2 decoration-muted-foreground/40"
      >
        {rows.length === 1 ? "1 solicitud rechazada" : `${rows.length} solicitudes rechazadas`}
      </button>
    );
  }
  return (
    <>
      <SectionTitle count={rows.length}>Rechazadas</SectionTitle>
      <div className="mt-2 rounded-3xl bg-card ring-1 ring-border/60 overflow-hidden [&>*+*]:border-t [&>*+*]:border-border/50">
        {rows.map((f) => (
          <DeclinedRow key={f.id} friend={f} onOpen={() => onOpen(f)} />
        ))}
      </div>
    </>
  );
}

function DeclinedRow({ friend, onOpen }: { friend: FriendRow; onOpen: () => void }) {
  const act = useFriendAction(friend.id);
  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5">
      <button type="button" onClick={onOpen} className="flex-1 min-w-0 flex items-center gap-3">
        <FriendAvatar friend={friend} />
        <span className="flex-1 min-w-0 text-left text-body-sm font-medium text-foreground truncate">
          {friend.display_name || "Miembro de Manantial"}
        </span>
      </button>
      <button
        type="button"
        disabled={act.isPending}
        onClick={() => {
          haptic("success");
          act.mutate({ kind: "respond", accept: true });
        }}
        className="press h-8 px-3.5 rounded-full raised text-label font-semibold text-foreground/85 disabled:opacity-60"
      >
        Aceptar
      </button>
    </div>
  );
}

/** Pie del perfil ajeno: denunciar el perfil (nombre o foto ofensivos) o
 *  bloquear a la persona (App Store 1.2). */
function ProfileModeration({ userId, name }: { userId: string; name: string }) {
  const [sheet, setSheet] = useState<"report" | "block" | null>(null);
  return (
    <div className="mt-8 flex justify-center gap-6 text-footnote font-medium">
      <button
        type="button"
        onClick={() => setSheet("report")}
        className="py-2 text-muted-foreground hover:text-destructive flex items-center gap-1.5"
      >
        <Flag className="size-3.5" strokeWidth={1.9} /> Denunciar
      </button>
      <button
        type="button"
        onClick={() => setSheet("block")}
        className="py-2 text-muted-foreground hover:text-destructive flex items-center gap-1.5"
      >
        <Ban className="size-3.5" strokeWidth={1.9} /> Bloquear
      </button>
      {sheet === "report" && (
        <ReportSheet
          type="profile"
          targetId={userId}
          authorId={userId}
          authorName={name}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === "block" && (
        <BlockSheet userId={userId} name={name} onClose={() => setSheet(null)} />
      )}
    </div>
  );
}

/** Perfil con un bloqueo de por medio: sin cifras. Si lo bloqueé yo, puedo
 *  desbloquear; si me bloqueó, solo «no disponible» (no se le dice por qué). */
function BlockedNotice({
  userId,
  name,
  by,
}: {
  userId: string;
  name: string;
  by: "by_me" | "by_them";
}) {
  const qc = useQueryClient();
  const { user } = useSession();
  const [busy, setBusy] = useState(false);
  if (by === "by_them")
    return (
      <p className="mt-8 text-center text-footnote text-muted-foreground">
        Este perfil no está disponible.
      </p>
    );
  async function unblock() {
    setBusy(true);
    try {
      await unblockUser(userId);
      refreshAfterModeration(qc, user?.id);
      toast.success(`Desbloqueaste a ${name}`);
    } catch {
      toast.error("No se pudo desbloquear. Inténtalo de nuevo.");
    }
    setBusy(false);
  }
  return (
    <div className="mt-8 flex flex-col items-center gap-3 text-center">
      <p className="text-footnote text-muted-foreground text-balance">
        Bloqueaste a {name}. No ves sus comentarios ni sus avisos, y no puede enviarte solicitudes.
      </p>
      <button type="button" onClick={unblock} disabled={busy} className={BTN_QUIET}>
        {busy ? "Desbloqueando…" : "Desbloquear"}
      </button>
    </div>
  );
}

/** En el perfil propio: personas bloqueadas, con «Desbloquear». */
function MyBlocks() {
  const qc = useQueryClient();
  const { user } = useSession();
  const q = useMyBlocks();
  const [busy, setBusy] = useState<string | null>(null);
  const list = q.data ?? [];
  if (!list.length) return null;
  async function unblock(id: string) {
    setBusy(id);
    try {
      await unblockUser(id);
      refreshAfterModeration(qc, user?.id);
    } catch {
      toast.error("No se pudo desbloquear. Inténtalo de nuevo.");
    }
    setBusy(null);
  }
  return (
    <>
      <SectionTitle count={list.length}>Personas bloqueadas</SectionTitle>
      <div className="mt-2 rounded-3xl bg-card ring-1 ring-border/60 divide-y divide-border/50">
        {list.map((b) => {
          const n = b.profile?.display_name || "Miembro de Manantial";
          return (
            <div key={b.blocked_id} className="flex items-center gap-3 px-4 py-3">
              <Avatar className="size-8">
                <AvatarImage src={b.profile?.avatar_url ?? undefined} alt={n} />
                <AvatarFallback className="text-2xs bg-primary/10 text-primary">
                  {(n[0] || "?").toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <span className="flex-1 min-w-0 truncate text-body-sm text-foreground">{n}</span>
              <button
                type="button"
                onClick={() => unblock(b.blocked_id)}
                disabled={busy === b.blocked_id}
                className="text-footnote font-semibold text-primary py-1.5 disabled:opacity-50"
              >
                {busy === b.blocked_id ? "…" : "Desbloquear"}
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}
