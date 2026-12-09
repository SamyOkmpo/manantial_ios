import { Flame, Leaf } from "lucide-react";
import type { WeekDay } from "@/hooks/useDailyActivity";
import { GraceDove } from "./GraceDove";
import { StreakCheck } from "./StreakCheck";

type DotState = "chain" | "todayDone" | "today" | "covered" | "rest" | "old" | "missed" | "future";

function dotState(d: WeekDay): DotState {
  if (d.today) return d.read ? "todayDone" : d.restToday ? "rest" : "today";
  if (d.read) return d.inChain ? "chain" : "old";
  if (d.covered === "rest") return "rest";
  if (d.covered) return "covered";
  if (d.future) return "future";
  return "missed";
}

const LINKED: ReadonlySet<DotState> = new Set(["chain", "todayDone", "covered", "rest"]);

/**
 * Semana como CADENA: los días de la racha actual se unen con una banda
 * naranja (a rayas azules si el tramo lo cubrió la gracia o el reposo); las
 * lecturas anteriores a un corte van apagadas. Hoy pendiente: aro que late y
 * tramo punteado «esperando» desde ayer.
 */
export function StreakWeek({
  days,
  animateToday = false,
  size = 30,
}: {
  days: WeekDay[];
  animateToday?: boolean;
  size?: number;
}) {
  const states = days.map(dotState);
  return (
    <div className="grid grid-cols-7">
      {days.map((d, i) => {
        const s = states[i];
        const next = states[i + 1];
        const linkedHere = LINKED.has(s) && (s !== "rest" || d.inChain || d.today);
        let link: "solid" | "dash" | "wait" | null = null;
        if (i < days.length - 1 && linkedHere && (d.inChain || d.today)) {
          if (next === "today" && d.inChain) link = "wait";
          else if (LINKED.has(next) && (days[i + 1].inChain || days[i + 1].today))
            link =
              s === "covered" || next === "covered" || s === "rest" || next === "rest"
                ? "dash"
                : "solid";
        }
        return (
          <div key={d.key} className="flex flex-col items-center gap-1">
            <span className="text-micro uppercase tracking-tight text-muted-foreground/50">
              {d.letter}
            </span>
            <div className="relative w-full flex justify-center" style={{ height: size }}>
              {link && (
                <i
                  className={"streak-link is-" + link}
                  style={{ top: size * 0.15, height: size * 0.7 }}
                />
              )}
              <div
                className={"streak-dot is-" + s + (animateToday && d.today ? " streak-pop" : "")}
                style={{ width: size, height: size }}
                title={
                  s === "covered"
                    ? d.covered === "repair"
                      ? "Cubierto al recuperar la racha"
                      : "Cubierto con gracia"
                    : s === "rest"
                      ? "Día de reposo"
                      : undefined
                }
              >
                {s === "chain" || s === "old" ? (
                  <StreakCheck size={size * 0.5} />
                ) : s === "todayDone" ? (
                  <Flame
                    className="fill-current"
                    style={{ width: size * 0.52, height: size * 0.52 }}
                    strokeWidth={1.8}
                  />
                ) : s === "covered" ? (
                  <GraceDove size={size * 0.7} />
                ) : s === "rest" ? (
                  <Leaf style={{ width: size * 0.45, height: size * 0.45 }} strokeWidth={2} />
                ) : (
                  d.num
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
