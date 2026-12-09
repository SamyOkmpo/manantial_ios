import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { localDayKey } from "@/lib/day";

export type OccupiedDay = { date: string; title: string; id?: string };

const WEEKDAYS = ["L", "M", "X", "J", "V", "S", "D"] as const;
const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
] as const;

/** Parse a local YYYY-MM-DD key into y/m (0-based)/d parts. */
function parseKey(key: string): { y: number; m: number; d: number } {
  const [y, m, d] = key.split("-").map(Number);
  return { y, m: m - 1, d };
}

/**
 * Inline month calendar for scheduling dated content (devocionales, versículos
 * y frases del día). Marks the days already taken so an admin can see which
 * dates are free before choosing one — the native <input type="date"> gave no
 * such hint, so with several items scheduled it was impossible to tell what was
 * occupied. `itemNoun` y `conflictHint` adaptan el aviso a cada sección (un
 * devocional archiva al anterior; un versículo/frase reemplaza al del día).
 */
export function ScheduleCalendar({
  value,
  occupied,
  onChange,
  itemNoun = "devocional",
  conflictHint = "Si publicas este, el otro pasará a «Archivado».",
}: {
  /** Selected day as YYYY-MM-DD, or null when unscheduled (draft). */
  value: string | null;
  /** Days taken by other items (the one being edited is excluded upstream). */
  occupied: OccupiedDay[];
  onChange: (day: string | null) => void;
  /** Sustantivo del contenido, para el aviso ("Ya hay un {itemNoun} ese día"). */
  itemNoun?: string;
  /** Segunda frase del aviso, específica de la sección. */
  conflictHint?: string;
}) {
  const todayKey = localDayKey();
  const today = parseKey(todayKey);

  // Which month is shown: the selected day's month, else today's.
  const initial = value ? parseKey(value) : today;
  const [view, setView] = useState({ y: initial.y, m: initial.m });

  const occupiedMap = useMemo(() => {
    const map = new Map<string, OccupiedDay>();
    for (const o of occupied) map.set(o.date, o);
    return map;
  }, [occupied]);

  const cells = useMemo(() => {
    const firstOfMonth = new Date(view.y, view.m, 1);
    // Monday-first grid (es-ES): JS getDay() is 0=Sun..6=Sat.
    const lead = (firstOfMonth.getDay() + 6) % 7;
    const daysInMonth = new Date(view.y, view.m + 1, 0).getDate();
    const out: (string | null)[] = [];
    for (let i = 0; i < lead; i++) out.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      out.push(localDayKey(new Date(view.y, view.m, d)));
    }
    return out;
  }, [view]);

  const selectedOccupant = value ? occupiedMap.get(value) : undefined;

  function shiftMonth(delta: number) {
    setView((v) => {
      const next = new Date(v.y, v.m + delta, 1);
      return { y: next.getFullYear(), m: next.getMonth() };
    });
  }

  return (
    <div className="rounded-2xl ring-1 ring-border bg-background p-3">
      {/* Month header */}
      <div className="flex items-center justify-between mb-2">
        <button
          type="button"
          onClick={() => shiftMonth(-1)}
          aria-label="Mes anterior"
          className="p-1.5 rounded-lg text-foreground/60 hover:bg-muted transition"
        >
          <ChevronLeft className="size-4" />
        </button>
        <span className="text-sm font-medium text-foreground capitalize">
          {MONTHS[view.m]} {view.y}
        </span>
        <button
          type="button"
          onClick={() => shiftMonth(1)}
          aria-label="Mes siguiente"
          className="p-1.5 rounded-lg text-foreground/60 hover:bg-muted transition"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>

      {/* Weekday header */}
      <div className="grid grid-cols-7 gap-1 mb-1">
        {WEEKDAYS.map((w, i) => (
          <div
            key={i}
            className="text-center text-2xs font-semibold uppercase text-muted-foreground/60"
          >
            {w}
          </div>
        ))}
      </div>

      {/* Day grid */}
      <div className="grid grid-cols-7 gap-1">
        {cells.map((key, i) => {
          if (!key) return <div key={i} />;
          const { d } = parseKey(key);
          const isSelected = key === value;
          const isToday = key === todayKey;
          const occupant = occupiedMap.get(key);
          const isPast = key < todayKey;
          return (
            <button
              key={i}
              type="button"
              onClick={() => onChange(key)}
              title={occupant ? `Ocupado: ${occupant.title}` : undefined}
              className={
                "relative aspect-square flex flex-col items-center justify-center rounded-lg text-footnote transition " +
                (isSelected
                  ? "bg-primary/20 text-primary ring-1 ring-primary/50 font-semibold"
                  : occupant
                    ? "bg-primary/10 text-primary font-medium hover:bg-primary/15"
                    : "text-foreground hover:bg-muted") +
                (isPast && !isSelected ? " opacity-45" : "")
              }
            >
              <span className={isToday && !isSelected ? "underline underline-offset-2" : ""}>
                {d}
              </span>
              {occupant && (
                <span className={"absolute bottom-1 size-1 rounded-full " + "bg-primary"} />
              )}
            </button>
          );
        })}
      </div>

      {/* Legend + status */}
      <div className="mt-3 flex items-center gap-3 text-caption text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-primary/20 ring-1 ring-primary/40 inline-flex items-center justify-center">
            <span className="size-1 rounded-full bg-primary" />
          </span>
          Día ocupado
        </span>
        {value && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="ml-auto text-primary font-medium hover:underline"
          >
            Quitar fecha
          </button>
        )}
      </div>

      {selectedOccupant && (
        <p className="mt-2 text-label text-warning">
          Ya hay un {itemNoun} ese día: «{selectedOccupant.title}». {conflictHint}
        </p>
      )}
    </div>
  );
}
