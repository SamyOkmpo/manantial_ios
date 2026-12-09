import { supabase } from "@/integrations/supabase/client";

// Canciones que YouTube no deja reproducir aquí (tabla `music_unavailable`,
// migración 20261110130000). El reproductor las SALTA y, cuando una falla por
// primera vez, la anota para todos. El admin las ve en admin → Música.

const db = supabase as any;

/** Códigos de la IFrame API que significan «aquí no se puede» (no red/carga). */
export const UNAVAILABLE_CODES = new Set([100, 101, 150]);

/** IDs de video que se saltan. Vacío si la tabla aún no existe o sin red. */
export async function fetchUnavailableIds(): Promise<string[]> {
  try {
    const { data, error } = await db.from("music_unavailable").select("video_id").limit(2000);
    if (error) return [];
    return ((data ?? []) as { video_id: string }[]).map((r) => r.video_id);
  } catch {
    return [];
  }
}

/** Anota un fallo (también sin cuenta). Silencioso: no debe molestar a nadie. */
export function reportUnavailable(videoId: string, title: string | null, code: number): void {
  if (!UNAVAILABLE_CODES.has(code)) return;
  void db
    .rpc("report_music_unavailable", {
      p_video_id: videoId,
      p_title: title || null,
      p_code: code,
    })
    .then(
      () => {},
      () => {},
    );
}
