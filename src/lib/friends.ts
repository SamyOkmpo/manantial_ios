import { publicOrigin } from "@/lib/native-share";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { syncAndToastAchievements } from "@/lib/achievement-toast";
import { supabase } from "@/integrations/supabase/client";
import { activityKeys, useHasActivity, type Friendship, type PublicProfile } from "@/lib/activity";

// Amigos: amistad ACEPTADA por los dos lados (no seguidores). Todo se escribe
// con funciones de la base (`send_friend_request`, `respond_friend_request`,
// `remove_friend`); un rechazo es silencioso (quien la envió la sigue viendo
// como «enviada» y no puede insistir). Quien rechazó puede arrepentirse:
// «Deshacer» en el aviso, su lista de rechazadas o el perfil de la persona.

const db = supabase as any;

export type FriendRow = {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  streak: number;
};

export type FriendsData = {
  friends: FriendRow[];
  incoming: FriendRow[];
  outgoing: FriendRow[];
  /** Las que rechacé: se pueden aceptar después. */
  declined: FriendRow[];
};

export const friendsKey = (userId: string | undefined) => ["friends", userId] as const;

/** Mis amigos y mis solicitudes. Solo con cuenta real. */
export function useFriends(on = true) {
  const { user, enabled } = useHasActivity();
  return useQuery({
    queryKey: friendsKey(user?.id),
    enabled: enabled && on,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const { data, error } = await db.rpc("get_friends");
      if (error) throw error;
      const d = (data ?? {}) as Partial<FriendsData>;
      return {
        friends: d.friends ?? [],
        incoming: d.incoming ?? [],
        outgoing: d.outgoing ?? [],
        declined: d.declined ?? [],
      };
    },
  });
}

type Action = { kind: "add" } | { kind: "respond"; accept: boolean } | { kind: "remove" };

function nextState(a: Action, prev: Friendship): Friendship {
  if (a.kind === "add") {
    return prev === "incoming" || prev === "declined" ? "friends" : "outgoing";
  }
  if (a.kind === "respond") return a.accept ? "friends" : "declined";
  return "none";
}

/** Acciones de amistad sobre una persona, con respuesta al instante en su
 *  perfil (optimista) y vuelta atrás si el servidor dice que no. */
export function useFriendAction(otherId: string) {
  const qc = useQueryClient();
  const { user } = useHasActivity();
  const profileKey = ["public-profile", otherId];
  return useMutation({
    mutationFn: async (a: Action) => {
      const { error } =
        a.kind === "add"
          ? await db.rpc("send_friend_request", { p_user: otherId })
          : a.kind === "respond"
            ? await db.rpc("respond_friend_request", { p_user: otherId, p_accept: a.accept })
            : await db.rpc("remove_friend", { p_user: otherId });
      if (error) throw error;
    },
    onMutate: async (a) => {
      await qc.cancelQueries({ queryKey: profileKey });
      const prev = qc.getQueryData<PublicProfile | null>(profileKey);
      if (prev) {
        const friendship = nextState(a, prev.friendship);
        const delta = (friendship === "friends" ? 1 : 0) - (prev.friendship === "friends" ? 1 : 0);
        qc.setQueryData(profileKey, { ...prev, friendship, friends: prev.friends + delta });
      }
      return { prev };
    },
    onError: (_e, _a, ctx) => {
      if (ctx?.prev !== undefined) qc.setQueryData(profileKey, ctx.prev);
    },
    onSuccess: (_d, a) => {
      // Aceptar (o pedir a quien ya me la había pedido) puede dar «Compañero
      // de camino».
      if ((a.kind === "respond" && a.accept) || a.kind === "add") {
        void syncAndToastAchievements();
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: profileKey });
      qc.invalidateQueries({ queryKey: friendsKey(user?.id) });
      qc.invalidateQueries({ queryKey: ["public-profile", user?.id] });
      qc.invalidateQueries({ queryKey: activityKeys.list(user?.id) });
      qc.invalidateQueries({ queryKey: activityKeys.unread(user?.id) });
    },
  });
}

/** Rechazar con «Deshacer»: un toque sin querer no deja a nadie fuera. */
export function declineWithUndo(act: ReturnType<typeof useFriendAction>, name: string) {
  act.mutate(
    { kind: "respond", accept: false },
    {
      onSuccess: () =>
        toast("Solicitud rechazada", {
          description: `${name} no recibe ningún aviso.`,
          action: {
            label: "Deshacer",
            onClick: () => act.mutate({ kind: "respond", accept: true }),
          },
        }),
      onError: () => toast.error("No se pudo completar", { description: "Inténtalo de nuevo." }),
    },
  );
}

/** Enlace para que alguien abra mi perfil y me añada. */
export function profileLink(userId: string): string {
  return `${publicOrigin()}/perfil?amigo=${userId}`;
}
