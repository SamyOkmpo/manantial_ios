import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/hooks/useSession";
import { getUnseenAchievements } from "@/lib/achievements.functions";
import type { AchievementMeta } from "@/lib/achievements";

/** Achievements unlocked but not yet viewed on /logros — badge + home strip. */
export function useUnseenAchievements(): AchievementMeta[] {
  const { user } = useSession();
  const q = useQuery({
    queryKey: ["achievements-unseen"],
    queryFn: () => getUnseenAchievements(),
    enabled: !!user,
    retry: false,
    staleTime: 60 * 1000,
  });
  return q.data ?? [];
}
