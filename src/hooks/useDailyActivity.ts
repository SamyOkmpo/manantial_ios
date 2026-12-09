import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/hooks/useSession";
import { getStreak, getReadingStats, type CoveredKind } from "@/lib/bible.functions";
import { localDayKey } from "@/lib/day";
import { hasPendingActivityForDay } from "@/services/activityQueue";

const WEEK_LETTERS = ["L", "M", "X", "J", "V", "S", "D"];

export type WeekDay = {
  key: string;
  letter: string;
  num: number;
  read: boolean;
  today: boolean;
  future: boolean;
  /** La racha cubrió este día sin lectura (gracia, reposo o recuperación). */
  covered: CoveredKind | null;
  /** Forma parte de la racha VIVA actual (para unirlo en la cadena). */
  inChain: boolean;
  /** Hoy es el día de reposo elegido y aún no se ha leído. */
  restToday: boolean;
};

/** Reto para recuperar una racha rota: leer 3 días seguidos desde que se rompió. */
export type RepairOffer = {
  brokenStreak: number;
  /** Días ya leídos del reto (0–2; al 3.º se restaura sola). */
  done: number;
  /** Se leyó hoy (el día de hoy ya cuenta en `done`). */
  todayDone: boolean;
};

/** Días entre dos claves YYYY-MM-DD (b − a), en calendario local. */
export function dayDiff(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

function addDays(key: string, n: number): string {
  const [y, m, d] = key.split("-").map(Number);
  return localDayKey(new Date(y, m - 1, d + n));
}

/** ISO: 1 = lunes … 7 = domingo. */
export function isoWeekday(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return ((new Date(y, m - 1, d).getDay() + 6) % 7) + 1;
}

export type DailyActivityState = {
  streak: number;
  longestStreak: number;
  /** True once at least one chapter was finished today (local day). */
  todayCompleted: boolean;
  /** Grace days in reserve; null until the streak row (or migration) exists. */
  graceAvailable: number | null;
  /** Tope de la reserva (1, o 2 con racha de 30+; nunca menos de lo que hay). */
  graceCap: number;
  /** Días de lectura que faltan para ganar la próxima gracia; null = reserva llena. */
  daysToNextGrace: number | null;
  /** Días cubiertos sin lectura, por clave de día. */
  coveredDays: Map<string, CoveredKind>;
  /** Día de reposo elegido (ISO 1–7) o null. */
  restWeekday: number | null;
  /** Reto de recuperación disponible, o null. */
  repairOffer: RepairOffer | null;
  /** Meta diaria (capítulos al día, 1–3). 1 = sin meta extra. */
  dailyGoal: number;
  /** Capítulos distintos leídos hoy (de chapter_reads). */
  chaptersToday: number;
  /**
   * ¿Ese día cumplió la meta? Antes de elegir la meta (daily_goal_since) basta
   * con haber leído (meta 1): subirla no rompe semanas pasadas.
   */
  meetsGoal: (key: string, read: boolean) => boolean;
  activeDays: number;
  weekDays: WeekDay[];
  /** Última posición de lectura (capítulo abierto o completado, el más reciente). */
  lastRead: { book: string; chapter: number; at?: string } | null;
  chaptersReadByBook: Record<string, number>;
  localDayKey: string;
  isLoading: boolean;
  /** True mientras reading-stats no ha resuelto aún (incluye sesión pendiente). */
  statsLoading: boolean;
  /**
   * True si hay una lectura de HOY encolada sin sincronizar (se leyó sin
   * conexión). La racha del servidor aún no la refleja, pero no se perderá:
   * se aplica al reconectar. Sirve para dar feedback y no dejar al usuario con
   * la duda de si su lectura offline contó.
   */
  pendingTodaySync: boolean;
};

// Completing a chapter invalidates ["streak"]/["reading-stats"] explicitly
// (reader + PendingActivityFlush), so a long staleTime never shows stale
// progress — it only stops the hourly/idle refetch churn against Supabase.
export const READING_STATS_STALE_MS = 5 * 60 * 1000;

// Canonical queryFn for ["reading-stats"] — every consumer must use this one
// so the key always maps to the same tz-aware fetch (the RPC groups read days
// by the device's local calendar).
export function fetchReadingStats() {
  return getReadingStats({ data: { tzOffsetMin: -new Date().getTimezoneOffset() } });
}

/**
 * Single hook for all daily-activity derived values.
 * Components must not compute streak, activeDays or weekDays themselves —
 * always consume this hook instead.
 */
export function useDailyActivity(): DailyActivityState {
  const { user, loading } = useSession();

  const streakQ = useQuery({
    queryKey: ["streak"],
    queryFn: () => getStreak(),
    enabled: !!user,
    retry: false,
    staleTime: READING_STATS_STALE_MS,
  });

  const statsQ = useQuery({
    queryKey: ["reading-stats"],
    queryFn: fetchReadingStats,
    enabled: !!user,
    retry: false,
    staleTime: READING_STATS_STALE_MS,
  });

  const today = new Date();
  const todayKey = localDayKey(today);

  // Lectura de hoy encolada sin sincronizar (leída sin conexión): la usamos
  // para reflejar de forma optimista que el día ya está leído aunque el
  // servidor todavía no lo sepa.
  const pendingTodaySync = hasPendingActivityForDay(todayKey);

  // Days with actual reading activity — the calendar reflects chapters read,
  // the same thing the streak now measures (not mere app opens).
  const readDays = new Set(statsQ.data?.readDayKeys ?? []);

  const sd = streakQ.data;
  const coveredDays = new Map<string, CoveredKind>(
    (sd?.coveredDays ?? []).map((c) => [c.day, c.kind] as const),
  );
  const restWeekday = sd?.restWeekday ?? null;
  const isRestDay = (key: string) =>
    restWeekday !== null &&
    isoWeekday(key) === restWeekday &&
    (!sd?.restWeekdaySince || key >= sd.restWeekdaySince);
  const todayRead = readDays.has(todayKey) || sd?.lastActive === todayKey || pendingTodaySync;
  const isRead = (k: string) => readDays.has(k) || (k === todayKey && todayRead);

  // Racha VIVA: termina en la última lectura si el hueco hasta hoy aún se
  // puede cubrir (gracia en reserva + días de reposo). Se recorre hacia atrás
  // mientras el día esté leído o cubierto.
  const chain = new Set<string>();
  const lastActive = todayRead ? todayKey : (sd?.lastActive ?? null);
  if (lastActive && (sd?.currentStreak ?? 0) > 0) {
    let need = 0;
    for (let k = addDays(lastActive, 1); k < todayKey; k = addDays(k, 1)) {
      if (!isRestDay(k)) need++;
    }
    if (need <= (sd?.graceAvailable ?? 0)) {
      let k = lastActive;
      for (let guard = 0; guard < 400 && (isRead(k) || coveredDays.has(k)); guard++) {
        chain.add(k);
        k = addDays(k, -1);
      }
    }
  }

  // Semana de LUNES a DOMINGO (nov. 2026): antes eran «los últimos 7 días»,
  // con hoy siempre al final, y las letras salían en un orden distinto cada
  // día (X J V S D L M). Así se ve de un vistazo lo logrado y lo que falta;
  // los días que aún no llegan van como `future`.
  const mondayOffset = (today.getDay() + 6) % 7;
  const weekDays: WeekDay[] = Array.from({ length: 7 }).map((_, i) => {
    const d = new Date(today);
    d.setDate(today.getDate() - mondayOffset + i);
    const key = localDayKey(d);
    const isToday = key === todayKey;
    return {
      key,
      letter: WEEK_LETTERS[(d.getDay() + 6) % 7],
      num: d.getDate(),
      read: isRead(key),
      today: isToday,
      future: key > todayKey,
      covered: coveredDays.get(key) ?? null,
      inChain: chain.has(key),
      restToday: isToday && !isRead(key) && isRestDay(key),
    };
  });

  const streak = sd?.currentStreak ?? 0;
  const graceAvailable = sd?.graceAvailable ?? null;
  const graceCap = Math.max(streak >= 30 ? 2 : 1, graceAvailable ?? 0);
  const daysToNextGrace =
    graceAvailable !== null && graceAvailable >= graceCap ? null : 7 - (streak % 7);

  // Reto de recuperación: la racha se rompió (≥3 días) hace ≤2 días, el hueco
  // fue de 1–7 días, no se usó otro en 30 días y se viene leyendo cada día
  // desde que se rompió. Misma condición que bump_streak (20261109120000).
  let repairOffer: RepairOffer | null = null;
  if (sd?.brokenStreak && sd.brokenStreak >= 3 && sd.brokenOn && sd.brokenLast && lastActive) {
    const sinceBreak = dayDiff(sd.brokenOn, todayKey);
    const gap = dayDiff(sd.brokenLast, sd.brokenOn) - 1;
    const repairOk = !sd.repairUsedOn || dayDiff(sd.repairUsedOn, todayKey) >= 30;
    const runFromBreak = dayDiff(sd.brokenOn, lastActive) + 1;
    const onTrack =
      streak === runFromBreak && dayDiff(lastActive, todayKey) <= 1 && runFromBreak < 3;
    if (sinceBreak >= 0 && sinceBreak <= 2 && gap >= 1 && gap <= 7 && repairOk && onTrack) {
      repairOffer = {
        brokenStreak: sd.brokenStreak,
        done: runFromBreak,
        todayDone: todayRead,
      };
    }
  }

  const dailyGoal = sd?.dailyGoal ?? 1;
  const dayCounts = new Map((sd?.dayCounts ?? []).map((c) => [c.day, c.n] as const));
  const chaptersToday = dayCounts.get(todayKey) ?? 0;
  const goalSince = sd?.dailyGoalSince ?? null;
  const meetsGoal = (key: string, read: boolean) => {
    if (!read) return false;
    if (dailyGoal <= 1 || !goalSince || key < goalSince) return true;
    return (dayCounts.get(key) ?? 0) >= dailyGoal;
  };

  const activeDays = readDays.size;

  const chaptersReadByBook: Record<string, number> = {};
  for (const bp of statsQ.data?.booksProgress ?? []) {
    chaptersReadByBook[bp.book] = bp.chaptersRead;
  }

  return {
    streak,
    longestStreak: sd?.longestStreak ?? 0,
    todayCompleted: todayRead,
    graceAvailable,
    graceCap,
    daysToNextGrace,
    coveredDays,
    restWeekday,
    repairOffer,
    dailyGoal,
    chaptersToday,
    meetsGoal,
    activeDays,
    weekDays,
    lastRead: statsQ.data?.lastRead ?? null,
    chaptersReadByBook,
    localDayKey: todayKey,
    pendingTodaySync,
    isLoading: streakQ.isLoading,
    // isPending (no isLoading): también cuenta el tramo en que la query está
    // deshabilitada porque la sesión aún no resolvió — para la UI sigue
    // siendo "todavía no lo sé", no "no hay datos". Sin sesión (cuenta
    // opcional: visitante que aún no guardó nada) sí se sabe: no hay datos.
    statsLoading: statsQ.isPending && (loading || !!user),
  };
}
