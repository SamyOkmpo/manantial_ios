import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  computeReadingStatsLegacy,
  computeEngagementLegacy,
  fetchExtraStats,
  type EngagementStatsRpc,
} from "@/lib/bible.functions";
import {
  ACHIEVEMENTS_BY_ID,
  computeUnlockedIds,
  type AchievementMeta,
  type ReadingStatsInput,
} from "@/lib/achievements";
import { noInput } from "@/lib/no-input";

/**
 * Logros ligados a la hora/día LOCAL de la lectura: solo se celebran si la
 * lectura que dispara la sync cumple la condición ahora mismo. `localNow` es el
 * instante desplazado al huso del usuario (se leen sus campos UTC).
 */
const MOMENT_CHECKS: Record<string, (localNow: Date) => boolean> = {
  madrugador: (d) => d.getUTCHours() < 7,
  "antes-de-dormir": (d) => d.getUTCHours() >= 22,
  "dia-de-reposo": (d) => d.getUTCDay() === 0 || d.getUTCDay() === 6,
};

/**
 * Recomputes the user's earned achievements and persists any new ones in
 * user_achievements. Returns the freshly unlocked ones so the client can
 * celebrate them at the moment they happen (from any screen), instead of
 * silently flipping state on the constancia page.
 *
 * First sync for a veteran user (no rows yet but many earned) is treated as a
 * backfill: everything is persisted but nothing is returned, so the user isn't
 * greeted with a wall of stale toasts.
 */
export const syncAchievements = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ tzOffsetMin: z.number().int().min(-840).max(840).default(0) }).parse(d ?? {}),
  )
  .handler(async ({ data, context }): Promise<{ newlyUnlocked: AchievementMeta[] }> => {
    const { supabase, userId } = context;
    const supa = supabase as any;
    // Mismo huso que el cliente en /logros (getReadingStats): así los logros de
    // día/hora (madrugador, fin de semana, capítulos en un día) se desbloquean
    // en servidor con el MISMO límite de día que la UI muestra, sin divergencia.
    const tz = data.tzOffsetMin;

    // get_reading_stats aggregates the whole reading history in SQL — the raw
    // reading_progress rows never leave Postgres (before this pulled up to
    // 2000 rows on every chapter completion). Si la RPC aún no está migrada
    // (preview, o la ventana deploy→migración en main), se recalcula con el
    // método antiguo: computar logros con stats en cero sería mentir.
    const [streakRes, statsRes, engagementRes, existingRes, extra] = await Promise.all([
      supa.from("streaks").select("longest_streak").eq("user_id", userId).maybeSingle(),
      supa.rpc("get_reading_stats", { p_tz_offset_min: tz }),
      supa.rpc("get_engagement_stats", { p_tz_offset_min: tz }),
      supa.from("user_achievements").select("achievement_id").eq("user_id", userId),
      fetchExtraStats(supa),
    ]);

    const rpcStats =
      !statsRes.error && statsRes.data
        ? (statsRes.data as {
            uniqueChapters: number;
            uniqueBooks: number;
            booksProgress: { book: string; chaptersRead: number; readChaptersList?: number[] }[];
          })
        : await computeReadingStatsLegacy(supa, userId, tz);
    // Si la RPC de engagement aún no está migrada (preview de rama, etc.), se
    // recalcula con consultas directas para que los logros de interacción SÍ se
    // desbloqueen, en vez de quedarse en cero hasta el deploy de la migración.
    const e: Partial<EngagementStatsRpc> =
      !engagementRes.error && engagementRes.data
        ? (engagementRes.data as EngagementStatsRpc)
        : await computeEngagementLegacy(supa, userId, tz);
    const stats: ReadingStatsInput = {
      uniqueChapters: rpcStats.uniqueChapters,
      uniqueBooks: rpcStats.uniqueBooks,
      booksProgress: rpcStats.booksProgress.map((b) => ({
        book: b.book,
        chaptersRead: b.chaptersRead,
        readChaptersList: (b as { readChaptersList?: number[] }).readChaptersList ?? [],
      })),
      highlights: e.highlights ?? 0,
      notes: e.notes ?? 0,
      favorites: e.favorites ?? 0,
      favoriteBooks: e.favoriteBooks ?? 0,
      maxChaptersInDay: e.maxChaptersInDay ?? 0,
      readWeekend: e.readWeekend ?? false,
      earlyBird: e.earlyBird ?? false,
      nightOwl: e.nightOwl ?? false,
      ...extra,
    };

    const unlockedIds = computeUnlockedIds({
      longestStreak: streakRes.data?.longest_streak ?? 0,
      stats,
    });
    const known = new Set<string>(
      (existingRes.data ?? []).map((e: { achievement_id: string }) => e.achievement_id),
    );
    const fresh = unlockedIds.filter((id) => !known.has(id));
    if (fresh.length === 0) return { newlyUnlocked: [] };

    // Silent backfill: la PRIMERA sync de un usuario con historial PREVIO al
    // sistema de logros (muchos capítulos ya leídos) persiste todo pero no
    // celebra nada, para no recibir a un veterano con una pila de toasts.
    // Se detecta por volumen de lectura, no por cuántos logros saltan de golpe:
    // un lector NUEVO puede desbloquear varios el primer día (racha-1 +
    // primera-palabra + madrugador + día de reposo…) y esos SÍ merecen toast.
    // Como syncAchievements corre al completar cada capítulo, known.size===0 con
    // más de un puñado de capítulos únicos solo ocurre con historial importado.
    const isBackfill = known.size === 0 && rpcStats.uniqueChapters > 5;

    // Logros de "momento" (hora/día de lectura) que salen del HISTORIAL pero no
    // de la lectura de ahora — p. ej. una lectura nocturna de hace semanas que
    // desbloquea "Antes de dormir" al completar un capítulo por la mañana —
    // se guardan en silencio: celebrar "antes de las 7" a las 10 confunde.
    const localNow = new Date(Date.now() + tz * 60_000);
    const silent = new Set(
      fresh.filter((id) => {
        const matchesNow = MOMENT_CHECKS[id];
        return !!matchesNow && !matchesNow(localNow);
      }),
    );
    const now = new Date().toISOString();

    await supa.from("user_achievements").upsert(
      fresh.map((id) => ({
        user_id: userId,
        achievement_id: id,
        seen_at: isBackfill || silent.has(id) ? now : null,
      })),
      { onConflict: "user_id,achievement_id", ignoreDuplicates: true },
    );

    if (isBackfill) return { newlyUnlocked: [] };

    const celebrated = fresh
      .filter((id) => !silent.has(id))
      .map((id) => ACHIEVEMENTS_BY_ID[id])
      .filter((m): m is AchievementMeta => !!m);

    // Avisar a los AMIGOS (Actividad, con «Felicitar»): solo raros o más (los
    // comunes llegan muchos al empezar) y solo si es una racha normal de
    // desbloqueos; muchos de golpe huelen a historial recuperado (logros
    // nuevos que ya se cumplían) y no se anuncian. Si falla, no pasa nada.
    const toAnnounce = celebrated.filter((m) => m.tier !== "comun").map((m) => m.id);
    if (toAnnounce.length > 0 && celebrated.length <= 3) {
      try {
        await supa.rpc("announce_achievements", { p_ids: toAnnounce });
      } catch {
        /* sin la migración o sin red */
      }
    }

    return { newlyUnlocked: celebrated };
  });

/**
 * Achievements unlocked but never viewed on /logros — drives the badge (and
 * the home page's "logros recientes" strip) that surfaces a win even when
 * its in-reader celebration was missed (app backgrounded, navigated away
 * before the queued card showed).
 */
export const getUnseenAchievements = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(noInput)
  .handler(async ({ context }): Promise<AchievementMeta[]> => {
    const { supabase, userId } = context;
    const supa = supabase as any;
    const { data } = await supa
      .from("user_achievements")
      .select("achievement_id, unlocked_at")
      .eq("user_id", userId)
      .is("seen_at", null)
      .order("unlocked_at", { ascending: false });
    return (data ?? [])
      .map((row: { achievement_id: string }) => ACHIEVEMENTS_BY_ID[row.achievement_id])
      .filter((m: AchievementMeta | undefined): m is AchievementMeta => !!m);
  });

export type EarnedAchievement = { id: string; unlockedAt: string };

/**
 * Todos los logros que el usuario YA ganó (persistidos en user_achievements),
 * con su fecha. /logros los usa para mostrar como desbloqueado lo que se ganó
 * alguna vez aunque el cálculo en vivo hoy dé menos (p. ej. una racha que se
 * reinició, o historial previo al RPC de stats): "una vez ganado, se queda".
 * La fecha sale en la imagen de compartir ("Conseguido el …").
 */
export const listEarnedAchievements = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(noInput)
  .handler(async ({ context }): Promise<EarnedAchievement[]> => {
    const { supabase, userId } = context;
    const supa = supabase as any;
    const { data } = await supa
      .from("user_achievements")
      .select("achievement_id, unlocked_at")
      .eq("user_id", userId);
    return (data ?? []).map((r: { achievement_id: string; unlocked_at: string }) => ({
      id: r.achievement_id,
      unlockedAt: r.unlocked_at,
    }));
  });

/** Marks every currently-unseen achievement as viewed. Called on /logros mount. */
export const markAchievementsSeen = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(noInput)
  .handler(async ({ context }): Promise<void> => {
    const { supabase } = context;
    const supa = supabase as any;
    await supa.rpc("mark_achievements_seen");
  });
