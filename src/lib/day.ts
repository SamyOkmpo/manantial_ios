/**
 * Single source of truth for local-day logic.
 * All daily features (streak, calendar, daily verse, milestones) MUST use
 * these helpers — never `toISOString().slice(0,10)` or UTC math, since those
 * drift across timezones (esp. negative-UTC users in the Americas).
 */

/** Local YYYY-MM-DD key for a given Date (defaults to now). */
export function localDayKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Local day number (days since 1970-01-01 in the device's local calendar).
 * Deterministic and TZ-stable for picking a "verse of the day" rotation.
 */
export function localDayNumber(date: Date = new Date()): number {
  // Midnight local time of the given date, then convert to days.
  const local = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  // Compensate the local-midnight Date's TZ offset so the result is calendar-stable.
  return Math.floor((local.getTime() - local.getTimezoneOffset() * 60_000) / 86_400_000);
}

/** Convert any ISO/Date input to its local YYYY-MM-DD key. */
export function toLocalDayKey(input: string | Date): string {
  return localDayKey(typeof input === "string" ? new Date(input) : input);
}
