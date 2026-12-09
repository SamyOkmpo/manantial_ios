// ── Último capítulo abierto ────────────────────────────────────────────────
// Dos copias: la LOCAL (`manantial.lastRead`, la escribe el lector al abrir
// cada capítulo, al instante y sin red) y la del SERVIDOR (reading_position,
// para sincronizar entre dispositivos). La del servidor puede ir atrasada: se
// guarda por red, la query de estadísticas se cachea (y se persiste offline) y
// el reloj del móvil y el del servidor no coinciden. Por eso en ESTE
// dispositivo manda la local salvo que la del servidor sea claramente más
// nueva (se leyó después en otro dispositivo). Antes /biblia usaba solo la del
// servidor y «Continuar leyendo» te devolvía a un capítulo anterior.

import { BOOKS_BY_SLUG } from "@/lib/bible";

export const LAST_READ_KEY = "manantial.lastRead";

export type LastRead = { book: string; chapter: number; at?: number | string };

/** Margen por desfase de relojes (móvil ↔ servidor) y guardados en vuelo. */
const SERVER_NEWER_MARGIN_MS = 2 * 60 * 1000;

function valid(r: { book?: string; chapter?: number } | null | undefined): r is LastRead {
  if (!r?.book || !r.chapter) return false;
  const meta = BOOKS_BY_SLUG[r.book];
  return !!meta && r.chapter >= 1 && r.chapter <= meta.chapters;
}

export function readLocalLastRead(): (LastRead & { at?: number }) | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(LAST_READ_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { book?: string; chapter?: number; at?: number };
    return valid(parsed) ? (parsed as LastRead & { at?: number }) : null;
  } catch {
    return null;
  }
}

function toMs(at: number | string | undefined): number {
  if (typeof at === "number") return at;
  if (!at) return 0;
  const t = new Date(at).getTime();
  return Number.isFinite(t) ? t : 0;
}

/** La posición que hay que mostrar/reanudar: la local, salvo que la del
 *  servidor sea claramente posterior (lectura en otro dispositivo). */
export function pickLastRead<S extends LastRead, L extends LastRead>(
  server: S | null | undefined,
  local: L | null | undefined,
): S | L | null {
  const s = valid(server) ? server : null;
  const l = valid(local) ? local : null;
  if (!s) return l;
  if (!l) return s;
  return toMs(s.at) > toMs(l.at) + SERVER_NEWER_MARGIN_MS ? s : l;
}

/** Guarda la copia local. Si localStorage está lleno (Safari, ~5 MB) libera
 *  cachés que se regeneran solas y reintenta: sin esto la copia se quedaba
 *  congelada en un capítulo viejo y el tab «Biblia» volvía siempre a él. */
export function writeLocalLastRead(book: string, chapter: number): void {
  const value = JSON.stringify({ book, chapter, at: Date.now() });
  try {
    localStorage.setItem(LAST_READ_KEY, value);
    return;
  } catch {
    /* cuota llena: liberar y reintentar */
  }
  try {
    localStorage.removeItem("manantial.readingTabs.previews");
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      // Cachés de queries y miniaturas de pestañas (una clave por pestaña).
      if (k?.startsWith("manantial.qcache.") || k?.startsWith("manantial.readingTabs.preview."))
        localStorage.removeItem(k);
    }
    localStorage.setItem(LAST_READ_KEY, value);
  } catch {
    /* sin almacenamiento (modo privado) */
  }
}

// Guardado en el servidor EN ORDEN: al pasar capítulos rápido (3 → 4 → 5 → 6)
// las peticiones podían llegar desordenadas y reading_position quedarse en uno
// anterior. Una sola en vuelo; mientras tanto solo se recuerda la ÚLTIMA.
let saving = false;
let queued: { run: () => Promise<unknown> } | null = null;
export function saveServerPositionInOrder(run: () => Promise<unknown>): void {
  if (saving) {
    queued = { run };
    return;
  }
  saving = true;
  void run()
    .catch(() => {
      /* sin red: queda la copia local */
    })
    .finally(() => {
      saving = false;
      const next = queued;
      queued = null;
      if (next) saveServerPositionInOrder(next.run);
    });
}
