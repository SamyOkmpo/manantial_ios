import { GraceToken } from "./GraceDove";

/**
 * Reserva de gracia como fichas (llenas las que hay, vacías hasta el tope) y
 * cuánto falta para la siguiente: se gana una por cada semana completa.
 */
export function GraceReserve({
  available,
  cap,
  daysToNext,
  compact = false,
}: {
  available: number;
  cap: number;
  /** null = reserva llena. */
  daysToNext: number | null;
  compact?: boolean;
}) {
  const slots = Math.max(cap, available);
  const tokens = (
    <span className="inline-flex items-center gap-1">
      {Array.from({ length: slots }).map((_, i) => (
        <GraceToken key={i} filled={i < available} size={compact ? 20 : 30} />
      ))}
    </span>
  );
  if (compact) {
    return (
      <span className="inline-flex items-center gap-1.5 text-2xs font-semibold px-1.5 py-0.5 pr-2 rounded-full ring-1 text-muted-foreground bg-muted/50 ring-border/50">
        {tokens}
        {available > 0 ? (available > 1 ? `${available} gracias` : "1 gracia") : "Sin gracia"}
      </span>
    );
  }
  const progress = daysToNext === null ? 1 : (7 - daysToNext) / 7;
  return (
    <div className="flex items-center gap-3">
      {tokens}
      <div className="min-w-0 text-caption text-muted-foreground leading-snug">
        <p className="text-foreground font-semibold">
          {available} de {slots} {slots === 1 ? "gracia" : "gracias"}
        </p>
        <p>
          {daysToNext === null
            ? "Reserva llena"
            : `Próxima en ${daysToNext} día${daysToNext === 1 ? "" : "s"} de lectura`}
        </p>
        <div className="mt-1 h-1 w-32 max-w-full rounded-full bg-border/60 overflow-hidden">
          <i
            className="block h-full rounded-full bg-primary transition-[width] duration-500"
            style={{ width: `${progress * 100}%` }}
          />
        </div>
      </div>
    </div>
  );
}
