// Devocional «de repaso» (Inicio, con `devotionals_repeat`): los días sin
// devocional nuevo sale uno ya emitido. Regla (nov. 2026): el que lleva MÁS
// TIEMPO sin aparecer.
//
// Antes se elegía con `día % cantidad`: al publicar uno nuevo la cantidad
// cambiaba y la rotación se corría entera, así que ese día podía saltarse uno
// o repetirse uno que había salido hacía poco. Ahora se recorre la historia
// día a día desde el primer devocional: cada día con devocional nuevo, ese
// cuenta como «visto hoy»; cada día sin él, sale el visto hace más tiempo
// (empate: el más antiguo). Un devocional nuevo entra al final de la cola y
// nunca se repite uno hasta que salieron todos. Es determinista: el mismo
// para todos ese día, sin guardar nada.

export type RepasoCandidate = {
  id: string;
  /** Día en que salió (AAAA-MM-DD); los publicados sin fecha, su creación. */
  day: string;
};

const DAY_MS = 86_400_000;
const toNum = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
};

/** Cuántos días de historia se recorren como mucho (≈ 3 años). */
const MAX_DAYS = 1100;

export function pickRepaso(pool: RepasoCandidate[], todayKey: string): string | null {
  const today = toNum(todayKey);
  const items = pool
    .map((p) => ({ id: p.id, day: toNum(p.day) }))
    .filter((p) => Number.isFinite(p.day) && p.day <= today)
    .sort((a, b) => a.day - b.day || a.id.localeCompare(b.id));
  if (items.length === 0) return null;

  const start = Math.max(items[0].day, today - MAX_DAYS);
  // Último día en que se vio cada uno: al principio, el día en que salió.
  const lastSeen = new Map(items.map((p) => [p.id, p.day]));
  const newOn = new Set(items.map((p) => p.day));
  let pick: string | null = null;

  for (let day = start; day <= today; day++) {
    if (newOn.has(day)) {
      // Día con devocional nuevo: no hay repaso (ya quedó «visto» ese día).
      pick = null;
      continue;
    }
    let best: { id: string; day: number } | null = null;
    let bestSeen = Infinity;
    for (const p of items) {
      if (p.day > day) break; // aún no había salido
      const seen = lastSeen.get(p.id)!;
      if (seen < bestSeen) {
        best = p;
        bestSeen = seen;
      }
    }
    if (!best) continue;
    lastSeen.set(best.id, day);
    pick = best.id;
  }
  return pick;
}
