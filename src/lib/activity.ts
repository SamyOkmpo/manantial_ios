import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useIsGuest } from "@/hooks/useIsGuest";
import { useSession } from "@/hooks/useSession";

// Actividad: «a X le gustó tu comentario», «X te respondió», «X quiere ser tu
// amigo», «X aceptó tu solicitud».
// Las filas las crean disparadores en la base (tabla `notifications`); aquí
// solo se leen. Es una lista DENTRO de la app (campanita), sin push: los
// avisos push se reservan para lo que llama a leer (recordatorio, racha).

const db = supabase as any;

export type ActivityItem = {
  id: string;
  kind:
    | "comment_like"
    | "comment_reply"
    | "friend_request"
    | "friend_accept"
    | "friend_achievement"
    | "congrats";
  created_at: string;
  read_at: string | null;
  /** Solo en los avisos de comentarios. */
  post_id: string | null;
  comment_id: string | null;
  actor_id: string;
  /** Logro de un amigo (friend_achievement) o por el que me felicitaron. */
  achievement_id: string | null;
  /** En «X consiguió…»: si ya lo felicité. */
  congratulated: boolean;
  actor: { display_name: string | null; avatar_url: string | null } | null;
  comment: { body: string } | null;
  post: { title: string; devotional_id: string | null } | null;
};

export const activityKeys = {
  unread: (userId: string | undefined) => ["activity-unread", userId] as const,
  list: (userId: string | undefined) => ["activity-list", userId] as const,
};

/** Solo las cuentas reales comentan, así que solo ellas tienen actividad. */
export function useHasActivity() {
  const { user } = useSession();
  const isGuest = useIsGuest();
  return { user, enabled: !!user && !isGuest };
}

/** Cuántos avisos sin ver (para el punto de la campanita). */
export function useUnreadActivity() {
  const { user, enabled } = useHasActivity();
  const q = useQuery({
    queryKey: activityKeys.unread(user?.id),
    enabled,
    staleTime: 60 * 1000,
    // Mientras la app está a la vista; en segundo plano no consulta.
    refetchInterval: 2 * 60 * 1000,
    queryFn: async () => {
      const { count, error } = await db
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .is("read_at", null);
      if (error) throw error;
      return (count ?? 0) as number;
    },
  });
  return enabled ? (q.data ?? 0) : 0;
}

export async function fetchActivity(): Promise<ActivityItem[]> {
  const { data, error } = await db
    .from("notifications")
    .select(
      "id, kind, created_at, read_at, post_id, comment_id, actor_id, achievement_id, congratulated, actor:profiles!notifications_actor_id_fkey(display_name, avatar_url), comment:community_post_comments(body), post:community_posts(title, devotional_id)",
    )
    .order("created_at", { ascending: false })
    .limit(60);
  if (error) throw error;
  return (data ?? []) as ActivityItem[];
}

export async function markActivityRead(): Promise<void> {
  const { error } = await db.rpc("mark_notifications_read");
  if (error) throw error;
}

/** `declined`: me la pidió y la rechacé (aún puedo aceptarla). */
export type Friendship = "self" | "friends" | "outgoing" | "incoming" | "declined" | "none";

export type PublicProfile = {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  created_at: string;
  /** Racha viva (0 si se cortó). */
  streak: number;
  longest_streak: number;
  /** Capítulos distintos leídos. */
  chapters: number;
  /** Ids de logros, del más reciente al más antiguo. */
  achievements: string[];
  /** Cuántos amigos tiene. */
  friends: number;
  /** Felicitaciones de amigos recibidas por sus logros. */
  congrats?: number;
  /** Mi relación con esta persona. */
  friendship: Friendship;
  /** false = invitado (tiene perfil, pero no puede tener amigos). */
  can_befriend: boolean;
  /** Bloqueo de por medio (migración 20261209120000): con él no llegan cifras. */
  blocked?: "by_me" | "by_them" | null;
};

export async function fetchPublicProfile(userId: string): Promise<PublicProfile | null> {
  const { data, error } = await db.rpc("get_public_profile", { p_user: userId });
  if (error) throw error;
  return (data ?? null) as PublicProfile | null;
}

/** Texto de «no se pudo cargar»: solo culpa a la conexión si de verdad es la
 *  red. Un fallo del servidor (p. ej. una vista previa cuya base aún no tiene
 *  la migración) decía «revisa tu conexión» con la conexión bien. */
export function loadErrorHint(err: unknown): string {
  const msg =
    err && typeof err === "object" && "message" in err ? String((err as any).message) : "";
  const offline = typeof navigator !== "undefined" && !navigator.onLine;
  return offline || /fetch|network|load failed|timeout|timed out|abort/i.test(msg)
    ? "Revisa tu conexión e inténtalo de nuevo."
    : "Algo falló de nuestro lado. Inténtalo de nuevo en un momento.";
}

/** Felicitar a un amigo por un logro (un toque, sin texto). */
export async function congratulateFriend(userId: string, achievementId: string): Promise<boolean> {
  const { data, error } = await db.rpc("congratulate_friend", {
    p_user: userId,
    p_achievement: achievementId,
  });
  if (error) throw error;
  return !!data;
}
