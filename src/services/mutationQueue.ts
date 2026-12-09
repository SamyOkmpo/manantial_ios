import { isNetworkError } from "@/lib/network";
import {
  setHighlight,
  toggleFavorite,
  saveVerseNote,
  deleteVerseNote,
} from "@/lib/bible.functions";

/**
 * Cola (outbox) de ESCRITURAS de datos de usuario hechas SIN CONEXIÓN:
 * subrayados, favoritos y notas. Completa el modo offline — antes esas
 * escrituras necesitaban red y se perdían/revertían sin conexión.
 *
 * Cómo funciona:
 *   - El lector aplica el cambio de forma optimista en la caché de React Query
 *     (que además se persiste por usuario, ver query-persistence.ts), así que
 *     se VE al instante y sobrevive a recargas offline.
 *   - Si la escritura al servidor falla por estar sin red, se ENCOLA aquí.
 *   - Al reconectar (flushMutations, disparado en __root) se reenvía al
 *     servidor y se vacía la cola.
 *
 * Semántica de reintento (idempotencia):
 *   - subrayado: setHighlight es un "set" por versículo (color o null) →
 *     reenviar el ÚLTIMO estado deseado es idempotente.
 *   - nota: saveVerseNote es un upsert por (libro,cap,versículo) → idempotente.
 *   - favorito: toggleFavorite es un TOGGLE (no idempotente). Se guarda el
 *     estado FINAL deseado y al vaciar se togglea y, si el resultado no
 *     coincide con lo deseado, se togglea otra vez (converge en ≤2 llamadas).
 *   - Se COALESCE por versículo: solo sobrevive la última intención de cada uno.
 */

const LS_KEY = "manantial.mutationQueue";

type HighlightMut = {
  kind: "highlight";
  book: string;
  chapter: number;
  verse: number;
  color: string | null;
  language: string;
  version?: string;
  text_snapshot?: string;
};
type FavoriteMut = {
  kind: "favorite";
  book: string;
  chapter: number;
  verse: number;
  reference: string;
  text: string;
  version?: string;
  desired: boolean;
};
type NoteSaveMut = {
  kind: "note-save";
  book: string;
  chapter: number;
  verse: number;
  reference: string;
  excerpt: string;
  note: string;
  color: "aqua" | "sage" | "lavender" | "pink" | "vanilla" | "peach";
  version?: string;
};
type NoteDeleteMut = {
  kind: "note-delete";
  book: string;
  chapter: number;
  verse: number;
  version?: string;
  /** id del servidor si la nota ya existía; null si se creó y borró offline. */
  id: string | null;
};

export type MutationInput = HighlightMut | FavoriteMut | NoteSaveMut | NoteDeleteMut;
export type Mutation = MutationInput & { ts: number };

// Clave de coalescencia: una intención viva por (tipo-lógico, versículo).
// Nota: "note-save" y "note-delete" comparten prefijo "note" a propósito, para
// que borrar cancele un guardado pendiente del mismo versículo (y viceversa).
function keyOf(m: Mutation): string {
  const v = `${m.book}:${m.chapter}:${m.verse}:${m.version ?? ""}`;
  if (m.kind === "highlight") return `hl:${v}:${m.language}`;
  if (m.kind === "favorite") return `fav:${v}`;
  return `note:${v}`;
}

/** Identidad de UNA entrada concreta (versículo + momento en que se encoló). */
function entryId(m: Mutation): string {
  return `${keyOf(m)}@${m.ts}`;
}

function load(): Mutation[] {
  try {
    const raw = localStorage.getItem(LS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function save(entries: Mutation[]) {
  try {
    if (entries.length === 0) localStorage.removeItem(LS_KEY);
    else localStorage.setItem(LS_KEY, JSON.stringify(entries));
  } catch {
    /* storage no disponible (modo privado) — la cola no persiste */
  }
}

/** Encola una mutación, reemplazando cualquier intención previa del mismo versículo. */
export function enqueueMutation(m: MutationInput) {
  const entry = { ...m, ts: Date.now() } as Mutation;
  const key = keyOf(entry);
  const next = load().filter((e) => keyOf(e) !== key);
  next.push(entry);
  save(next);
}

export function hasPendingMutations(): boolean {
  return load().length > 0;
}

let flushing = false;

/**
 * Reenvía al servidor todas las escrituras encoladas. Idempotente y seguro de
 * llamar varias veces. Devuelve cuántas se sincronizaron. Las que fallan (sigue
 * sin red) se conservan para el próximo intento.
 */
export async function flushMutations(): Promise<{ flushed: number; failed: number }> {
  if (flushing) return { flushed: 0, failed: 0 };
  const queue = load();
  if (queue.length === 0) return { flushed: 0, failed: 0 };

  flushing = true;
  const done = new Set<string>();
  let flushed = 0;
  let failed = 0;
  try {
    for (const m of queue) {
      try {
        await applyMutation(m);
        done.add(entryId(m));
        flushed += 1;
      } catch (err) {
        failed += 1; // sigue sin red / error transitorio — reintentar luego
        // Sin red, el resto también fallaría: con mala señal cada intento puede
        // tardar hasta el tiempo límite y la cola entera bloqueaba minutos.
        if (isNetworkError(err)) break;
      }
    }
    // Se RELEE la cola y solo se quitan las enviadas: lo que se encoló mientras
    // tanto (subrayar durante la sincronización) se perdía al guardar la copia
    // tomada al empezar. Una entrada reemplazada por otra más nueva del mismo
    // versículo tiene otro `ts` y se conserva para el próximo envío.
    if (done.size > 0) save(load().filter((e) => !done.has(entryId(e))));
  } finally {
    flushing = false;
  }
  return { flushed, failed };
}

async function applyMutation(m: Mutation): Promise<void> {
  if (m.kind === "highlight") {
    await setHighlight({
      data: {
        book: m.book,
        chapter: m.chapter,
        verse: m.verse,
        color: m.color,
        language: m.language,
        version: m.version,
        text_snapshot: m.text_snapshot,
      },
    });
    return;
  }
  if (m.kind === "note-save") {
    await saveVerseNote({
      data: {
        book: m.book,
        chapter: m.chapter,
        verse: m.verse,
        reference: m.reference,
        excerpt: m.excerpt,
        note: m.note,
        color: m.color,
        version: m.version,
      },
    });
    return;
  }
  if (m.kind === "note-delete") {
    // Sin id la nota nunca llegó al servidor (creada y borrada offline): no-op.
    if (m.id) await deleteVerseNote({ data: { id: m.id } });
    return;
  }
  // favorite: converger al estado deseado (toggle no idempotente).
  const first = await toggleFavorite({
    data: {
      book: m.book,
      chapter: m.chapter,
      verse: m.verse,
      reference: m.reference,
      text: m.text,
      version: m.version,
    },
  });
  if (first?.favorited !== m.desired) {
    await toggleFavorite({
      data: {
        book: m.book,
        chapter: m.chapter,
        verse: m.verse,
        reference: m.reference,
        text: m.text,
        version: m.version,
      },
    });
  }
}
