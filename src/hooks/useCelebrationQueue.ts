import { useCallback, useState } from "react";
import type { AchievementMeta } from "@/lib/achievements";

/**
 * Shared by the reader and the devotional page: both complete the day and
 * sync achievements in the same async step, and both need the resulting
 * celebrations to show one at a time (day-completed card first, then any
 * newly unlocked achievements) instead of stacking overlays or relying on a
 * toast that's easy to miss when it's the only feedback of the visit.
 */
/** Lo que pasó al completar el día (de bump_streak), para el mensaje. */
export type StreakDayResult = {
  streak: number;
  longestStreak?: number;
  previousStreak?: number;
  previousLongest?: number;
  graceConsumed: boolean;
  graceEarned?: boolean;
  graceAvailable?: number;
  /** Días cubiertos esta vez (YYYY-MM-DD). */
  graceDays?: string[];
  streakBroken?: boolean;
  repairOffer?: boolean;
  streakRepaired?: boolean;
  /** Qué se leyó, p. ej. «Juan 3» o «el devocional». */
  readLabel?: string;
};

export type CelebrationItem =
  | ({ kind: "streak" } & StreakDayResult)
  | { kind: "achievement"; achievement: AchievementMeta };

export function useCelebrationQueue() {
  const [queue, setQueue] = useState<CelebrationItem[]>([]);

  const enqueue = useCallback(
    (opts: { dayCompleted?: StreakDayResult | null; achievements?: AchievementMeta[] }) => {
      const items: CelebrationItem[] = [];
      if (opts.dayCompleted) {
        items.push({ kind: "streak", ...opts.dayCompleted });
      }
      for (const achievement of opts.achievements ?? []) {
        items.push({ kind: "achievement", achievement });
      }
      if (items.length > 0) setQueue((q) => [...q, ...items]);
    },
    [],
  );

  const advance = useCallback(() => setQueue((q) => q.slice(1)), []);

  return { current: queue[0] ?? null, enqueue, advance };
}
