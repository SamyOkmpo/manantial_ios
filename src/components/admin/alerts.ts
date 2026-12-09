import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

// Avisos del panel: sugerencias sin leer y canciones que no se pueden
// reproducir. Los usan la barra del panel (placas) y el Resumen.

const db = supabase as any;

const SEEN_KEY = "manantial.admin.feedbackSeen";
const SEEN_EVENT = "manantial:admin-feedback-seen";

export function readFeedbackSeen(): string {
  try {
    return localStorage.getItem(SEEN_KEY) ?? "";
  } catch {
    return "";
  }
}

/** Marca como leídas todas las sugerencias recibidas hasta ahora (se guarda
 *  en este dispositivo: la tabla no lleva estado de «leída»). */
export function markFeedbackSeen() {
  try {
    localStorage.setItem(SEEN_KEY, new Date().toISOString());
  } catch {
    /* sin almacenamiento: la placa se queda, no pasa nada */
  }
  window.dispatchEvent(new Event(SEEN_EVENT));
}

/** Fecha hasta la que se han leído las sugerencias ("" = nunca). */
export function useFeedbackSeen(): string {
  const [seen, setSeen] = useState("");
  useEffect(() => {
    const sync = () => setSeen(readFeedbackSeen());
    sync();
    window.addEventListener(SEEN_EVENT, sync);
    return () => window.removeEventListener(SEEN_EVENT, sync);
  }, []);
  return seen;
}

export function useAdminAlerts() {
  const seen = useFeedbackSeen();
  const feedbackQ = useQuery({
    queryKey: ["admin-feedback-dates"],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db
        .from("app_feedback")
        .select("created_at")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return ((data ?? []) as { created_at: string }[]).map((r) => r.created_at);
    },
  });
  const musicQ = useQuery({
    queryKey: ["admin-music-unavailable-count"],
    staleTime: 60_000,
    queryFn: async () => {
      const { count, error } = await db
        .from("music_unavailable")
        .select("video_id", { count: "exact", head: true });
      if (error) throw error;
      return (count as number | null) ?? 0;
    },
  });
  // Denuncias abiertas (moderación, 20261209120000): hay que revisarlas en < 24 h.
  const reportsQ = useQuery({
    queryKey: ["admin-reports-open-count"],
    staleTime: 60_000,
    queryFn: async () => {
      const { count, error } = await db
        .from("content_reports")
        .select("id", { count: "exact", head: true })
        .eq("status", "open");
      if (error) throw error;
      return (count as number | null) ?? 0;
    },
  });
  const dates = feedbackQ.data ?? [];
  const seenMs = seen ? Date.parse(seen) : 0;
  return {
    feedbackTotal: dates.length,
    feedbackNew: dates.filter((d) => Date.parse(d) > seenMs).length,
    musicDown: musicQ.data ?? 0,
    reportsOpen: reportsQ.data ?? 0,
  };
}
