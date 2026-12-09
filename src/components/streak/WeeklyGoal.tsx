import { useMemo } from "react";
import { localDayKey } from "@/lib/day";

const GOAL = 5;

function mondayOf(d: Date): Date {
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return m;
}

/**
 * Meta semanal: 5 de 7 días leídos (con meta diaria de 2–3 capítulos, 5 de 7
 * días que la CUMPLEN: `isMet`, de useDailyActivity().meetsGoal). Otra forma de ver la constancia para quien
 * no lee a diario: cuenta semanas seguidas que llegan a la meta (la semana en
 * curso suma en cuanto la alcanza). Solo lectura real (reading_days).
 */
export function useWeeklyGoal(
  readDayKeys: string[] | undefined,
  isMet?: (key: string, read: boolean) => boolean,
) {
  return useMemo(() => {
    const readSet = new Set(readDayKeys ?? []);
    const read = { has: (k: string) => (isMet ? isMet(k, readSet.has(k)) : readSet.has(k)) };
    const today = new Date();
    const todayKey = localDayKey(today);
    const mon = mondayOf(today);
    const week = Array.from({ length: 7 }).map((_, i) => {
      const d = new Date(mon);
      d.setDate(mon.getDate() + i);
      const key = localDayKey(d);
      return { key, read: read.has(key), future: key > todayKey, today: key === todayKey };
    });
    const count = week.filter((d) => d.read).length;

    const weekCount = (start: Date) => {
      let n = 0;
      for (let i = 0; i < 7; i++) {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        if (read.has(localDayKey(d))) n++;
      }
      return n;
    };
    let streakWeeks = count >= GOAL ? 1 : 0;
    const w = new Date(mon);
    for (let guard = 0; guard < 520; guard++) {
      w.setDate(w.getDate() - 7);
      if (weekCount(w) >= GOAL) streakWeeks++;
      else break;
    }
    return { week, count, streakWeeks, goal: GOAL, reached: count >= GOAL };
    // isMet cambia de identidad en cada render: se recalcula siempre (barato).
  }, [readDayKeys, isMet]);
}

/** Meta semanal como pie del calendario de Constancia (antes era otra tarjeta
 *  que repetía la semana que el calendario ya muestra): cinco pastillas que se
 *  llenan, cuántas lleva y las semanas seguidas que la cumplen. */
export function WeeklyGoalSummary({
  readDayKeys,
  isMet,
  dailyGoal = 1,
}: {
  readDayKeys?: string[];
  isMet?: (key: string, read: boolean) => boolean;
  dailyGoal?: number;
}) {
  const { count, streakWeeks, reached } = useWeeklyGoal(readDayKeys, isMet);
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-footnote font-semibold text-foreground">
          {reached ? "Meta semanal cumplida" : "Meta semanal"}
        </p>
        <p className="text-caption text-muted-foreground">
          {Math.min(count, GOAL)} de {GOAL} días esta semana
          {dailyGoal > 1 ? ` · ${dailyGoal} cap. al día` : ""}
        </p>
      </div>
      <div className="flex items-center gap-1" aria-hidden>
        {Array.from({ length: GOAL }).map((_, i) => (
          <span
            key={i}
            className={"h-2 w-4 rounded-full " + (i < count ? "bg-success" : "bg-border/80")}
          />
        ))}
      </div>
      {streakWeeks > 1 && (
        <span className="shrink-0 rounded-full bg-success/12 px-2 py-0.5 text-2xs font-semibold text-success tabular-nums">
          {streakWeeks} sem.
        </span>
      )}
    </div>
  );
}
