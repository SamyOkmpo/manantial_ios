import { Flame, Leaf, RotateCcw, Target } from "lucide-react";
import { Sheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";
import { GraceDove } from "./GraceDove";
import { StreakCheck } from "./StreakCheck";
import { RestDayPicker } from "./StreakSettings";

function Rule({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 items-start py-2.5 border-t border-border/40 first:border-t-0">
      <span className="shrink-0 mt-0.5">{icon}</span>
      <p className="text-footnote text-foreground/85 leading-snug">{children}</p>
    </div>
  );
}

/**
 * «¿Cómo funciona la racha?»: las reglas en un sitio (antes solo se
 * explicaban dentro de la celebración) y la elección del día de reposo.
 */
export function StreakRulesSheet({
  restWeekday,
  onClose,
}: {
  restWeekday: number | null;
  onClose: () => void;
}) {
  return (
    <Sheet
      onClose={onClose}
      label="Cómo funciona la racha"
      className="glass-surface verse-sheet sheet-solid px-5"
      style={{ paddingBottom: "max(env(safe-area-inset-bottom), 1.25rem)" }}
    >
      <SheetGrabber className="-mx-5" />
      <div className="flex items-center justify-between mb-2">
        <span className="text-caption uppercase tracking-eyebrow text-primary">
          Cómo funciona la racha
        </span>
        <SheetClose />
      </div>

      <div className="overflow-y-auto overscroll-contain max-h-[70dvh] -mx-5 px-5">
        <Rule
          icon={
            <span className="streak-dot is-chain" style={{ width: 24, height: 24 }}>
              <StreakCheck size={12} />
            </span>
          }
        >
          <b>Cuenta al terminar un capítulo</b>: llegar al final o escucharlo entero. Abrir la app o
          pasar de capítulo sin terminarlo no cuenta.
        </Rule>
        <Rule icon={<GraceDove size={26} />}>
          <b>Gracia</b>: cada semana completa ganas una. Si un día no lees, la gracia cubre ese día
          y la racha sigue. Puedes guardar 1, o 2 con una racha de 30 días o más.
        </Rule>
        <Rule
          icon={
            <span className="streak-dot is-chain" style={{ width: 24, height: 24 }}>
              <RotateCcw className="size-3" strokeWidth={2.4} />
            </span>
          }
        >
          <b>Si se apaga</b>, puedes recuperarla: lee un capítulo cada día durante los 3 días
          siguientes y vuelve sola. Una vez al mes, si faltaste 7 días o menos.
        </Rule>
        <Rule
          icon={
            <span className="streak-dot is-rest" style={{ width: 24, height: 24 }}>
              <Leaf className="size-3" strokeWidth={2.2} />
            </span>
          }
        >
          <b>Día de reposo</b>: elige un día de la semana que no rompe la racha ni gasta gracia. Si
          lees ese día, cuenta igual.
        </Rule>

        <Rule
          icon={
            <span className="streak-dot is-chain" style={{ width: 24, height: 24 }}>
              <Target className="size-3" strokeWidth={2.4} />
            </span>
          }
        >
          <b>Meta diaria</b> (Perfil → Mi racha): 1, 2 o 3 capítulos al día. No cambia la racha: con
          uno sigue contando. La meta semanal cuenta los días que la cumples.
        </Rule>

        <div className="mt-2 rounded-2xl bg-muted/40 p-3">
          <p className="text-label font-semibold text-foreground mb-2 flex items-center gap-1.5">
            <Flame className="size-3.5 text-streak" strokeWidth={2} />
            Tu día de reposo
          </p>
          <RestDayPicker restWeekday={restWeekday} />
        </div>
      </div>
    </Sheet>
  );
}
