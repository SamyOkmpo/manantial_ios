// ── Preferencias de versiones del usuario (globales) ─────────────────────────
// Qué versiones OCULTA el usuario (para no verlas en ningún selector) y en qué
// ORDEN las quiere. Es una capa POR ENCIMA de la config del admin
// (`useBibleVersionsConfig`): el admin decide qué existe/está habilitado; esto
// solo filtra/ordena entre lo disponible, por gusto del usuario. Compartido por
// el selector principal, Lectura paralela y Comparar. Mismo patrón tolerante a
// modo privado que el resto de prefs.
import type { BibleVersionId, VersionMeta } from "@/lib/bible";

const LS_PREFS = "manantial.versionPrefs";

export interface VersionPrefs {
  /** Versiones ocultas por el usuario (no aparecen en ningún selector). */
  hidden: BibleVersionId[];
  /** Orden preferido (ids). Los que no estén aquí van después, en su orden. */
  order: BibleVersionId[];
}

const EMPTY: VersionPrefs = { hidden: [], order: [] };

export function loadVersionPrefs(): VersionPrefs {
  try {
    const raw = localStorage.getItem(LS_PREFS);
    if (!raw) return EMPTY;
    const p = JSON.parse(raw);
    return {
      hidden: Array.isArray(p?.hidden) ? p.hidden : [],
      order: Array.isArray(p?.order) ? p.order : [],
    };
  } catch {
    return EMPTY;
  }
}

export function saveVersionPrefs(prefs: VersionPrefs) {
  try {
    localStorage.setItem(LS_PREFS, JSON.stringify(prefs));
  } catch {
    /* modo privado / cuota — sigue en memoria */
  }
}

/**
 * Aplica las preferencias a una lista de versiones (ya filtrada por el admin):
 * quita las ocultas (salvo includeHidden) y las reordena según `order`
 * (las no listadas conservan su orden original, gracias al sort estable).
 */
export function applyVersionPrefs<T extends VersionMeta>(
  versions: T[],
  prefs: VersionPrefs,
  opts: { includeHidden?: boolean } = {},
): T[] {
  const list = opts.includeHidden
    ? versions.slice()
    : versions.filter((v) => !prefs.hidden.includes(v.id));
  const idx = new Map(prefs.order.map((id, i) => [id, i]));
  return list.sort((a, b) => {
    const ia = idx.has(a.id) ? (idx.get(a.id) as number) : Number.POSITIVE_INFINITY;
    const ib = idx.has(b.id) ? (idx.get(b.id) as number) : Number.POSITIVE_INFINITY;
    return ia - ib;
  });
}

export function toggleHidden(prefs: VersionPrefs, id: BibleVersionId): VersionPrefs {
  const hidden = prefs.hidden.includes(id)
    ? prefs.hidden.filter((x) => x !== id)
    : [...prefs.hidden, id];
  return { ...prefs, hidden };
}
