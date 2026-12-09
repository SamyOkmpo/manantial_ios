import { Flame } from "lucide-react";
import type { RepairOffer } from "@/hooks/useDailyActivity";
import { StreakCheck } from "./StreakCheck";

const STEP_LABELS = ["Día 1", "Día 2", "Día 3"];

/**
 * Reto para recuperar una racha rota: leer un capítulo cada día durante 3
 * días desde que se rompió. Al completar el 3.º, bump_streak la restaura sola
 * (racha anterior + 3). Se gana leyendo; nunca se paga.
 */
export function RepairStreakCard({ offer }: { offer: RepairOffer }) {
  const left = 3 - offer.done;
  return (
    <div className="rounded-3xl bg-card ring-1 ring-streak/30 p-4 relative overflow-hidden">
      <div className="absolute inset-0 pointer-events-none bg-gradient-to-br from-streak/10 via-transparent to-transparent" />
      <div className="relative flex items-center gap-3">
        <div className="size-11 shrink-0 rounded-2xl flex items-center justify-center bg-muted text-muted-foreground">
          <Flame className="size-6" strokeWidth={1.8} />
        </div>
        <div className="min-w-0">
          <p className="text-body-sm font-semibold text-foreground leading-snug">
            Tu racha de {offer.brokenStreak} días se apagó
          </p>
          <p className="text-caption text-muted-foreground leading-snug">
            Puedes recuperarla: lee un capítulo cada día durante 3 días.
          </p>
        </div>
      </div>
      <div className="relative grid grid-cols-3 gap-2 mt-3.5">
        {STEP_LABELS.map((label, i) => {
          const done = i < offer.done;
          const isNext = i === offer.done && !offer.todayDone;
          return (
            <div
              key={label}
              className={
                "rounded-xl py-2 flex flex-col items-center gap-1 text-2xs " +
                (done
                  ? "bg-streak/12 ring-1 ring-streak/40 text-foreground font-semibold"
                  : "border border-dashed border-border text-muted-foreground")
              }
            >
              <span
                className={"streak-dot " + (done ? "is-chain" : isNext ? "is-today" : "is-missed")}
                style={{ width: 24, height: 24 }}
              >
                {done ? <StreakCheck size={12} /> : i + 1}
              </span>
              {label}
            </div>
          );
        })}
      </div>
      <p className="relative mt-3 text-caption text-muted-foreground">
        {offer.todayDone
          ? `Hoy ya cuenta. ${left === 1 ? "Mañana" : `En ${left} días`} vuelve tu racha: ${
              offer.brokenStreak + 3
            } días.`
          : `Lee hoy para seguir. Te ${left === 1 ? "falta 1 día" : `faltan ${left} días`}.`}
        <span className="block text-muted-foreground/60 mt-0.5">Disponible una vez al mes.</span>
      </p>
    </div>
  );
}
