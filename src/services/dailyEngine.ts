import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type BumpStreakResult = {
  day_completed?: boolean;
  grace_consumed?: boolean;
  current_streak?: number;
  longest_streak?: number;
  last_active_date?: string | null;
  grace_available?: number;
  grace_earned?: boolean;
  grace_days?: string[] | null;
  previous_streak?: number;
  previous_longest?: number;
  repair_offer?: boolean;
  streak_broken?: boolean;
  streak_repaired?: boolean;
};

/**
 * Single entry point for recording reading activity. The streak only advances
 * through here, and callers only invoke it when the user actually finishes a
 * chapter — the streak measures reading, not app opens.
 * Idempotent: bump_streak no-ops (day_completed=false) if the day was already
 * registered. Returns the updated streak state so callers can celebrate the
 * exact moment the day is completed.
 */
export const registerDailyActivity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    // p_user is not accepted — the SQL function derives the user from
    // auth.uid() and clamps p_day to within ±1 of the server's current_date
    // to prevent streak forgery while still tolerating client timezones.
    const { data: raw } = await supabase.rpc("bump_streak", { p_day: data.day });

    // El calendario de lectura vive en reading_days, con el MISMO día local
    // que recibe bump_streak: así una lectura registrada al día siguiente (cola
    // pendiente) o un capítulo releído no dejan huecos en el calendario aunque
    // la racha sí haya contado el día. Best-effort: la política RLS rechaza
    // días fuera de ±1 del servidor, y el upsert ignora duplicados.
    try {
      await (supabase as any)
        .from("reading_days")
        .upsert({ user_id: userId, day: data.day }, { ignoreDuplicates: true });
    } catch {
      /* la racha ya quedó registrada; el calendario se completa en el próximo día */
    }
    const r = (raw ?? null) as BumpStreakResult | null;

    // Meta diaria: capítulos distintos leídos HOY y la meta, para celebrar el
    // momento justo en que se cumple. Best-effort (antes de migrar: meta 1).
    let chaptersToday = 0;
    let dailyGoal = 1;
    try {
      const [{ count }, { data: goalRow }] = await Promise.all([
        (supabase as any)
          .from("chapter_reads")
          .select("chapter", { count: "exact", head: true })
          .eq("user_id", userId)
          .eq("day", data.day),
        (supabase as any).from("streaks").select("daily_goal").eq("user_id", userId).maybeSingle(),
      ]);
      chaptersToday = count ?? 0;
      dailyGoal = Number(goalRow?.daily_goal ?? 1) || 1;
    } catch {
      /* sin meta */
    }

    if (r && typeof r.current_streak === "number") {
      return {
        dayCompleted: r.day_completed ?? false,
        graceConsumed: r.grace_consumed ?? false,
        streak: r.current_streak,
        longestStreak: r.longest_streak ?? 0,
        lastActive: r.last_active_date ?? null,
        graceAvailable: r.grace_available ?? 0,
        graceEarned: r.grace_earned ?? false,
        graceDays: r.grace_days ?? [],
        previousStreak: r.previous_streak ?? 0,
        previousLongest: r.previous_longest ?? r.longest_streak ?? 0,
        repairOffer: r.repair_offer ?? false,
        streakBroken: r.streak_broken ?? false,
        streakRepaired: r.streak_repaired ?? false,
        localDayKey: data.day,
        chaptersToday,
        dailyGoal,
      };
    }

    // Fallback for a not-yet-migrated bump_streak that still returns void.
    const { data: streak } = await supabase
      .from("streaks")
      .select("current_streak, longest_streak, last_active_date")
      .eq("user_id", userId)
      .maybeSingle();
    return {
      dayCompleted: false,
      graceConsumed: false,
      streak: streak?.current_streak ?? 0,
      longestStreak: streak?.longest_streak ?? 0,
      lastActive: streak?.last_active_date ?? null,
      graceAvailable: 0,
      graceEarned: false,
      graceDays: [] as string[],
      previousStreak: 0,
      previousLongest: streak?.longest_streak ?? 0,
      repairOffer: false,
      streakBroken: false,
      streakRepaired: false,
      localDayKey: data.day,
      chaptersToday,
      dailyGoal,
    };
  });
