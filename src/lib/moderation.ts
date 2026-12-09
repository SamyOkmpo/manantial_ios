import { useQuery, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";

// Moderación de la comunidad (dic. 2026, App Store 1.2). Tablas y funciones en
// la migración 20261209120000_moderation.sql:
//  · report_content  → denunciar un comentario, un perfil o una respuesta de IA
//  · block_user / unblock_user → bloquear (oculta en los dos sentidos)
//  · accept_community_terms → aceptar los términos antes del primer comentario
// Lo denunciado y lo de personas bloqueadas lo filtra la BASE (RLS), así que
// basta con volver a pedir las listas.

const db = supabase as any;

export type ReportTarget = "comment" | "profile" | "ai_answer";

export type ReportReason =
  | "offensive"
  | "harassment"
  | "hate"
  | "sexual"
  | "violence"
  | "spam"
  | "false_info"
  | "other";

export const REPORT_REASONS: { id: ReportReason; label: string; hint: string; ai?: boolean }[] = [
  { id: "offensive", label: "Ofensivo o grosero", hint: "Insultos, palabras groseras" },
  { id: "harassment", label: "Acoso o amenazas", hint: "Ataca o intimida a alguien" },
  { id: "hate", label: "Odio o discriminación", hint: "Por raza, origen, sexo, fe…" },
  { id: "sexual", label: "Contenido sexual", hint: "Imágenes o textos sexuales" },
  { id: "violence", label: "Violencia o autolesión", hint: "Promueve hacer daño" },
  { id: "spam", label: "Spam o estafa", hint: "Publicidad, enlaces engañosos" },
  {
    id: "false_info",
    label: "Incorrecto o engañoso",
    hint: "Cita mal la Biblia o dice algo falso",
    ai: true,
  },
  { id: "other", label: "Otro motivo", hint: "Cuéntanos qué pasa" },
];

export async function reportContent(input: {
  type: ReportTarget;
  id: string;
  reason: ReportReason;
  details?: string;
  /** Solo para respuestas de IA: el texto denunciado (comentarios y perfiles
   *  los copia el servidor). */
  snapshot?: string;
  context?: Record<string, unknown>;
}): Promise<void> {
  const { error } = await db.rpc("report_content", {
    p_type: input.type,
    p_id: input.id,
    p_reason: input.reason,
    p_details: input.details?.trim() || null,
    p_snapshot: input.snapshot ?? null,
    p_context: input.context ?? null,
  });
  if (error) throw error;
}

export async function blockUser(userId: string): Promise<void> {
  const { error } = await db.rpc("block_user", { p_user: userId });
  if (error) throw error;
}

export async function unblockUser(userId: string): Promise<void> {
  const { error } = await db.rpc("unblock_user", { p_user: userId });
  if (error) throw error;
}

export async function acceptCommunityTerms(): Promise<void> {
  const { error } = await db.rpc("accept_community_terms");
  if (error) throw error;
}

/** Tras denunciar o bloquear: lo que ya no se debe ver sale de las listas. */
export function refreshAfterModeration(qc: QueryClient, userId?: string) {
  qc.invalidateQueries({ queryKey: ["community-comments"] });
  qc.invalidateQueries({ queryKey: ["community-counts"] });
  qc.invalidateQueries({ queryKey: ["public-profile"] });
  qc.invalidateQueries({ queryKey: ["friends", userId] });
  qc.invalidateQueries({ queryKey: ["activity-list", userId] });
  qc.invalidateQueries({ queryKey: ["activity-unread", userId] });
  qc.invalidateQueries({ queryKey: blocksKey(userId) });
}

export type BlockedPerson = {
  blocked_id: string;
  created_at: string;
  profile: { display_name: string | null; avatar_url: string | null } | null;
};

export const blocksKey = (userId: string | undefined) => ["my-blocks", userId] as const;

/** Personas que he bloqueado (para poder desbloquear). */
export function useMyBlocks(enabled = true) {
  const { user } = useSession();
  return useQuery({
    queryKey: blocksKey(user?.id),
    enabled: enabled && !!user,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db
        .from("user_blocks")
        // Dos FK a perfiles: relación NOMBRADA (si no, PGRST201).
        .select(
          "blocked_id, created_at, profile:profiles!user_blocks_blocked_id_fkey(display_name, avatar_url)",
        )
        .eq("blocker_id", user!.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as BlockedPerson[];
    },
  });
}

function errText(err: unknown): string {
  if (!err || typeof err !== "object") return "";
  const e = err as { message?: string; details?: string; hint?: string };
  return `${e.message ?? ""} ${e.details ?? ""} ${e.hint ?? ""}`;
}

/** El servidor pidió aceptar los términos antes de comentar. */
export function isTermsRequired(err: unknown): boolean {
  return /terms_required/.test(errText(err));
}

/** Mensaje en español para un comentario que el servidor rechazó. */
export function commentErrorMessage(err: unknown): string {
  const t = errText(err);
  if (/offensive_content/.test(t))
    return "Tu comentario tiene palabras que no se permiten en la comunidad. Cámbialas e inténtalo de nuevo.";
  if (/account_suspended/.test(t))
    return "Tu cuenta no puede comentar porque se retiró por incumplir las normas de la comunidad.";
  if (/too_fast/.test(t)) return "Vas muy rápido. Espera un momento antes de volver a comentar.";
  if (/\bblocked\b/.test(t)) return "No puedes responder a esta persona.";
  if (/fetch|network|load failed|timeout|abort/i.test(t))
    return "No se pudo enviar. Revisa tu conexión e inténtalo de nuevo.";
  return "No se pudo enviar el comentario. Inténtalo de nuevo en un momento.";
}

/** Mensaje para una denuncia que no se pudo enviar. */
export function reportErrorMessage(err: unknown): string {
  const t = errText(err);
  if (/too many reports/.test(t)) return "Has enviado muchas denuncias hoy. Inténtalo mañana.";
  if (/not found/.test(t)) return "Ese contenido ya no existe.";
  if (/fetch|network|load failed|timeout|abort/i.test(t))
    return "No se pudo enviar. Revisa tu conexión e inténtalo de nuevo.";
  return "No se pudo enviar la denuncia. Inténtalo de nuevo en un momento.";
}
