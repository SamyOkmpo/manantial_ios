import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Leaf } from "lucide-react";
import { haptic } from "@/lib/haptics";
import { toast } from "sonner";
import { setDailyGoal, setRestWeekday } from "@/lib/bible.functions";
import { localDayKey } from "@/lib/day";
import { tryEnsureUser } from "@/lib/guest";

// Ajustes de la racha que se eligen en DOS sitios (Logros → «¿Cómo funciona?»
// y Perfil → Mi racha): una sola pieza para cada uno.

const REST_DAYS = [
  { iso: 1, short: "L", name: "lunes" },
  { iso: 2, short: "M", name: "martes" },
  { iso: 3, short: "X", name: "miércoles" },
  { iso: 4, short: "J", name: "jueves" },
  { iso: 5, short: "V", name: "viernes" },
  { iso: 6, short: "S", name: "sábado" },
  { iso: 7, short: "D", name: "domingo" },
];

const plural = (n: string) => (n.endsWith("s") ? n : n + "s");

/** Elegir (o quitar) el día de reposo. Cuenta desde mañana. */
export function RestDayPicker({ restWeekday }: { restWeekday: number | null }) {
  const qc = useQueryClient();
  const save = useServerFn(setRestWeekday);
  const [rest, setRest] = useState<number | null>(restWeekday);
  const [saving, setSaving] = useState(false);

  const choose = async (iso: number | null) => {
    if (saving || iso === rest) return;
    const before = rest;
    setRest(iso);
    setSaving(true);
    try {
      const user = await tryEnsureUser();
      if (!user) throw new Error("no-user");
      await save({ data: { weekday: iso, today: localDayKey() } });
      qc.invalidateQueries({ queryKey: ["streak"] });
      toast.success(
        iso
          ? `Tu día de reposo es el ${REST_DAYS[iso - 1].name}. Cuenta desde mañana.`
          : "Quitaste el día de reposo.",
      );
    } catch {
      setRest(before);
      toast.error("No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setSaving(false);
    }
  };

  // Semana como la del Inicio (StreakWeek): círculos en un carril hundido,
  // con el nombre corto debajo. El elegido se pinta como el reposo en la
  // racha (hojita verde), así se reconoce luego en la semana. Antes eran siete
  // fichas cuadradas sueltas.
  return (
    <div>
      <div className="rounded-3xl bg-muted/50 px-1.5 pt-3 pb-2.5 ring-1 ring-inset ring-border/50">
        <div className="grid grid-cols-7">
          {REST_DAYS.map((d) => {
            const on = rest === d.iso;
            return (
              <button
                key={d.iso}
                type="button"
                disabled={saving}
                onClick={() => {
                  haptic("light");
                  void choose(on ? null : d.iso);
                }}
                aria-pressed={on}
                aria-label={on ? `Quitar ${d.name} como día de reposo` : d.name}
                className="flex flex-col items-center gap-1.5 disabled:opacity-60"
              >
                <span
                  className={
                    "grid size-9 place-items-center rounded-full text-footnote font-semibold transition-[background-color,box-shadow,color,scale] duration-200 " +
                    (on
                      ? "scale-110 bg-success/15 text-success ring-[1.5px] ring-success/60 shadow-[0_4px_12px_-4px] shadow-success/50"
                      : "bg-card text-foreground/75 ring-1 ring-border/70 shadow-sm active:scale-95")
                  }
                >
                  {on ? <Leaf className="size-[18px]" strokeWidth={2} /> : d.short}
                </span>
                <span
                  className={
                    "text-2xs leading-none " +
                    (on ? "font-semibold text-success" : "text-muted-foreground/70")
                  }
                >
                  {d.name.slice(0, 3)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-3 px-1">
        <span className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
          {rest ? (
            <>
              <Leaf className="size-3.5 shrink-0 text-success" strokeWidth={2} />
              <span className="truncate">Descansas los {plural(REST_DAYS[rest - 1].name)}.</span>
            </>
          ) : (
            "Toca un día para elegirlo."
          )}
        </span>
        {rest && (
          <button
            type="button"
            disabled={saving}
            onClick={() => choose(null)}
            className="raised shrink-0 rounded-full px-3 py-1 text-2xs font-semibold text-foreground/75"
          >
            Quitar
          </button>
        )}
      </div>
    </div>
  );
}

const GOALS = [
  { n: 1, title: "1 capítulo", sub: "Lo de siempre: con uno, el día cuenta" },
  { n: 2, title: "2 capítulos", sub: "Un poco más cada día" },
  { n: 3, title: "3 capítulos", sub: "Para avanzar a buen ritmo" },
];

/**
 * Meta diaria (1–3 capítulos). No cambia la racha: con un capítulo sigue
 * contando. La meta marca el día como cumplido (aro «1/2» en Inicio, aviso en
 * el lector) y la meta semanal cuenta los días que la cumplen.
 */
export function DailyGoalPicker({ goal }: { goal: number }) {
  const qc = useQueryClient();
  const save = useServerFn(setDailyGoal);
  const [value, setValue] = useState(goal);
  const [saving, setSaving] = useState(false);

  const choose = async (n: number) => {
    if (saving || n === value) return;
    const before = value;
    setValue(n);
    setSaving(true);
    try {
      const user = await tryEnsureUser();
      if (!user) throw new Error("no-user");
      await save({ data: { goal: n, today: localDayKey() } });
      qc.invalidateQueries({ queryKey: ["streak"] });
    } catch {
      setValue(before);
      toast.error("No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2">
      {GOALS.map((g) => (
        <button
          key={g.n}
          type="button"
          disabled={saving}
          onClick={() => choose(g.n)}
          data-state={value === g.n ? "current" : undefined}
          aria-pressed={value === g.n}
          className="raised w-full px-4 py-3 rounded-2xl flex items-center gap-3 text-left"
        >
          <span className="flex-1 min-w-0">
            <span className="block text-body-sm font-semibold text-foreground">{g.title}</span>
            <span className="block text-caption text-muted-foreground">{g.sub}</span>
          </span>
          {value === g.n && <Check className="size-4 text-primary shrink-0" />}
        </button>
      ))}
    </div>
  );
}
