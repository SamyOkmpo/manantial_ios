import { markChapterRead } from "@/lib/bible.functions";
import { registerDailyActivity } from "@/services/dailyEngine";
import { localDayKey } from "@/lib/day";

/**
 * Cola local (localStorage) de finalizaciones de capítulo pendientes de
 * registrar en el servidor. Cubre dos huecos del flujo del lector:
 *
 * 1. El usuario llega al final del capítulo antes del tiempo mínimo de
 *    permanencia y cierra la app antes de que venza el timer — la lectura era
 *    real, así que se registra en la siguiente apertura una vez transcurrido
 *    el dwell en tiempo de reloj (la propiedad anti-farmeo se conserva: el
 *    tiempo tiene que pasar igualmente). Si en cambio NAVEGA a otro capítulo
 *    dentro de la app antes de cumplir el dwell, el lector retira la entrada
 *    (removePendingActivity): hojear capítulos rápido no debe acreditarlos.
 * 2. La red falla justo al registrar — la entrada queda encolada y se
 *    reintenta al volver a la app.
 *
 * Solo se vacían entradas de hoy o de ayer (bump_streak acepta ±1 día del
 * servidor); las más viejas se descartan para no acreditar "hoy" una lectura
 * de hace días.
 */

const LS_KEY = "manantial.pendingActivity";

export type PendingActivity = {
  book: string;
  chapter: number;
  /** Día local (YYYY-MM-DD) en que se leyó el capítulo. */
  day: string;
  /** Momento (epoch ms) a partir del cual el dwell mínimo está cumplido. */
  dueAt: number;
};

function loadQueue(): PendingActivity[] {
  try {
    const raw = localStorage.getItem(LS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function saveQueue(entries: PendingActivity[]) {
  try {
    if (entries.length === 0) localStorage.removeItem(LS_KEY);
    else localStorage.setItem(LS_KEY, JSON.stringify(entries));
  } catch {
    /* storage no disponible (modo privado) — la cola simplemente no persiste */
  }
}

function sameChapter(a: PendingActivity, book: string, chapter: number, day: string) {
  return a.book === book && a.chapter === chapter && a.day === day;
}

/** Encola una finalización pendiente (dedupe por libro+capítulo+día, conservando el dueAt más temprano). */
export function enqueuePendingActivity(entry: PendingActivity) {
  const queue = loadQueue();
  const existing = queue.find((e) => sameChapter(e, entry.book, entry.chapter, entry.day));
  if (existing) {
    existing.dueAt = Math.min(existing.dueAt, entry.dueAt);
  } else {
    queue.push(entry);
  }
  saveQueue(queue);
}

/** ¿Hay alguna lectura encolada (pendiente de sincronizar) para ese día? */
export function hasPendingActivityForDay(day: string): boolean {
  return loadQueue().some((e) => e.day === day);
}

/** ¿Queda alguna lectura encolada? (sin sesión, decide si hay que crear el invitado) */
export function hasPendingActivities(): boolean {
  return loadQueue().length > 0;
}

/** Retira una entrada ya registrada con éxito por el flujo normal del lector. */
export function removePendingActivity(book: string, chapter: number, day: string) {
  const queue = loadQueue();
  const next = queue.filter((e) => !sameChapter(e, book, chapter, day));
  if (next.length !== queue.length) saveQueue(next);
}

export type FlushResult = {
  flushed: number;
  /** true si alguna entrada completó un día de racha, con el estado resultante. */
  dayCompleted: boolean;
  streak: number;
  graceConsumed: boolean;
};

let flushing = false;

/**
 * Registra en el servidor todas las entradas vencidas (dwell cumplido). Las de
 * hoy o de ayer cuentan para la racha; las más viejas solo marcan el capítulo.
 * Idempotente frente a dobles registros: markChapterRead es un upsert y
 * bump_streak no-opea si el día ya estaba contado.
 */
export async function flushPendingActivities(): Promise<FlushResult> {
  const none: FlushResult = { flushed: 0, dayCompleted: false, streak: 0, graceConsumed: false };
  if (flushing) return none;
  const queue = loadQueue();
  if (queue.length === 0) return none;

  const now = Date.now();
  const t = new Date();
  const todayKey = localDayKey(t);
  const yesterdayKey = localDayKey(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1));

  // Las de dwell aún no cumplido se quedan en la cola.
  const due = queue.filter((e) => e.dueAt <= now);

  if (due.length === 0) return none;

  flushing = true;
  const result: FlushResult = { ...none };
  const sent: PendingActivity[] = [];
  try {
    for (const e of due) {
      try {
        // Día y hora de la lectura real (dueAt ≈ fin del dwell), no los del
        // flush: si no, una lectura offline quedaba fechada al sincronizar.
        await markChapterRead({
          data: { book: e.book, chapter: e.chapter, day: e.day, readAt: e.dueAt },
        });
        result.flushed += 1;
        sent.push(e);
        // Más vieja que ayer: el capítulo SÍ queda leído (antes se descartaba
        // entera y la lectura se perdía), pero ya no cuenta para la racha.
        if (e.day !== todayKey && e.day !== yesterdayKey) continue;
        const res = await registerDailyActivity({ data: { day: e.day } });
        if (res.dayCompleted) {
          result.dayCompleted = true;
          result.streak = res.streak;
          result.graceConsumed = res.graceConsumed;
        }
      } catch {
        // red caída — se reintenta en el siguiente flush. Si markChapterRead ya
        // pasó y falló la racha, se reintenta entera (ambas son idempotentes).
        const i = sent.indexOf(e);
        if (i !== -1) sent.splice(i, 1);
      }
    }
    // Se RELEE la cola y solo se quitan las enviadas: guardar la copia tomada
    // al empezar borraba lo que el lector encoló mientras tanto.
    if (sent.length > 0) {
      saveQueue(
        loadQueue().filter((q) => !sent.some((s) => sameChapter(q, s.book, s.chapter, s.day))),
      );
    }
  } finally {
    flushing = false;
  }
  return result;
}
