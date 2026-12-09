/**
 * Server-side helper to fetch a chapter from API.Bible. Shared by the
 * fetchApiChapter server function (reader) and the daily push sender
 * (src/lib/push-sender.ts), which needs the same text outside of a
 * createServerFn context.
 *
 * Responses are cached in the api_bible_chapters Supabase table so every
 * chapter costs at most one API.Bible call per TTL window across ALL users
 * and features. API.Bible's terms allow caching if content is refreshed at
 * least every 30 days (14 recommended) — see the cache migration for details.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { extractContent, type ApiBibleNode } from "@/lib/apibible-parse";
import { API_BIBLE_BOOK_IDS, type Chapter } from "@/lib/bible";

export { API_BIBLE_BOOK_IDS };

// Versión del parser de API.Bible. Al SUBIRLA se invalidan las entradas de
// caché generadas por un parser anterior: se vuelven a pedir y re-parsear al
// próximo acceso (auto-sanado, sin SQL manual ni esperar los 14 días).
//   v2: se dejó de colar en el v.1 el texto previo (título/etiqueta de
//       capítulo) y el rango de división pasa a subtítulo del encabezado.
//   v4: rótulos de quién habla (Cantares, "sp"), letras del acróstico ("qa",
//       con la letra hebrea) y pasajes paralelos ("r") pasan a encabezado en
//       vez de colarse en el versículo; se ignoran "mte"/"cl"/etc.; y se
//       conservan estilos de carácter (palabras de Jesús "wj", añadidas "add",
//       nombre divino "nd"), las líneas poéticas y rótulos a mitad de
//       versículo y los cambios de estrofa.
//   v5: "Selah" de la NVI (párrafo "qs") se queda en el versículo y el lector
//       lo aparta como en NBLA, en vez de salir como un renglón del poema; y
//       sin espacio antes de la comilla de cierre tras un nombre divino
//       ("al SEÑOR »." → "al SEÑOR».").
const PARSER_VERSION = 5;

// Cache freshness: refresh every 14 days (API.Bible's recommended cadence);
// 30 days is their hard T&C limit, kept as an emergency window so a transient
// API outage doesn't take chapters offline the moment the 14 days lapse.
const CACHE_REFRESH_MS = 14 * 24 * 60 * 60 * 1000;
const CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

// The cache table has RLS with no policies, so only the service role can use
// it. When the key isn't configured (e.g. local dev), skip caching entirely.
let cacheDb: SupabaseClient | null | undefined;
function getCacheDb(): SupabaseClient | null {
  if (cacheDb !== undefined) return cacheDb;
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  cacheDb = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
  return cacheDb;
}

type CachedChapter = { chapter: Chapter; ageMs: number };

async function readChapterCache(bibleId: string, chapterId: string): Promise<CachedChapter | null> {
  const db = getCacheDb();
  if (!db) return null;
  try {
    const { data } = await (db as any)
      .from("api_bible_chapters")
      .select("content,fetched_at")
      .eq("bible_id", bibleId)
      .eq("chapter_id", chapterId)
      .maybeSingle();
    if (!data?.content) return null;
    return { chapter: data.content as Chapter, ageMs: Date.now() - Date.parse(data.fetched_at) };
  } catch {
    return null; // cache is best-effort — e.g. table not migrated yet
  }
}

async function writeChapterCache(bibleId: string, chapterId: string, chapter: Chapter) {
  const db = getCacheDb();
  if (!db) return;
  try {
    // supabase-js NO lanza en errores de base de datos: los devuelve en
    // `error`. Antes se ignoraba, por eso un upsert fallido (p. ej. la
    // restricción única que necesita onConflict ausente por deriva de esquema)
    // dejaba la caché vacía sin dejar rastro. Se registra para diagnóstico —
    // buscar "[api_bible_chapters]" en los logs de Vercel. Sigue siendo
    // best-effort: no interrumpe ni falla la lectura del capítulo.
    const { error } = await (db as any).from("api_bible_chapters").upsert(
      {
        bible_id: bibleId,
        chapter_id: chapterId,
        content: chapter,
        fetched_at: new Date().toISOString(),
      },
      { onConflict: "bible_id,chapter_id" },
    );
    if (error) {
      console.error(
        `[api_bible_chapters] upsert falló para ${bibleId}/${chapterId}:`,
        JSON.stringify({
          message: error.message,
          details: error.details,
          hint: error.hint,
          code: error.code,
        }),
      );
    }
  } catch (err) {
    console.error(
      `[api_bible_chapters] excepción al escribir ${bibleId}/${chapterId}:`,
      err instanceof Error ? err.message : String(err),
    );
  }
}

// ── Admin toggle enforcement ─────────────────────────────────────────────────
// The bible_versions_config admin toggle only filtered the version picker in
// the client; without a server-side check, any request (a device with the
// version still persisted, a direct call to the server function) kept burning
// API.Bible quota for versions the admin disabled. Cached in memory so it
// costs one Supabase read per instance every few minutes, not one per chapter.
const VERSIONS_CONFIG_TTL_MS = 5 * 60 * 1000;
let disabledVersionsCache: { at: number; ids: Set<string> } | undefined;

export async function isVersionEnabled(versionId: string): Promise<boolean> {
  if (disabledVersionsCache && Date.now() - disabledVersionsCache.at < VERSIONS_CONFIG_TTL_MS) {
    return !disabledVersionsCache.ids.has(versionId);
  }
  const db = getCacheDb();
  if (!db) return true; // local dev without service key: fail open, like the cache
  try {
    const { data } = await (db as any)
      .from("bible_versions_config")
      .select("version_id")
      .eq("enabled", false);
    const ids = new Set<string>(
      ((data ?? []) as { version_id: string }[]).map((r) => r.version_id),
    );
    disabledVersionsCache = { at: Date.now(), ids };
    return !ids.has(versionId);
  } catch {
    return true; // best-effort, same as the chapter cache
  }
}

// Search results don't need the chapter path's two-tier refresh/stale-fallback
// split — scripture text never changes, so one 30-day TTL is enough (matches
// API.Bible's caching compliance window, same as chapters).
const SEARCH_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export async function readSearchCache<T>(bibleId: string, queryKey: string): Promise<T | null> {
  const db = getCacheDb();
  if (!db) return null;
  try {
    const { data } = await (db as any)
      .from("api_bible_search_cache")
      .select("results,fetched_at")
      .eq("bible_id", bibleId)
      .eq("query_key", queryKey)
      .maybeSingle();
    if (!data?.results) return null;
    if (Date.now() - Date.parse(data.fetched_at) > SEARCH_CACHE_MAX_AGE_MS) return null;
    return data.results as T;
  } catch {
    return null; // cache is best-effort — e.g. table not migrated yet
  }
}

export async function writeSearchCache(bibleId: string, queryKey: string, results: unknown) {
  const db = getCacheDb();
  if (!db) return;
  try {
    await (db as any)
      .from("api_bible_search_cache")
      .upsert(
        { bible_id: bibleId, query_key: queryKey, results, fetched_at: new Date().toISOString() },
        { onConflict: "bible_id,query_key" },
      );
  } catch {
    /* best-effort */
  }
}

// Logs every REAL outbound call to api.scripture.api.bible (never cache
// hits) so the admin Analytics page can show what's consuming the monthly
// quota — see api_bible_usage_log migration. Best-effort: logging must never
// block or fail the actual API.Bible request.
export async function logApiBibleUsage(
  kind: "chapter" | "search" | "list",
  bibleId: string,
  resource: string,
) {
  const db = getCacheDb();
  if (!db) return;
  try {
    await (db as any).from("api_bible_usage_log").insert({ kind, bible_id: bibleId, resource });
  } catch {
    /* best-effort */
  }
}

async function fetchChapterFromApi(
  bibleId: string,
  chapterId: string,
  chapter: number,
): Promise<Chapter> {
  const key = process.env.BIBLE_API_KEY;
  if (!key) throw new Error("BIBLE_API_KEY no configurada en variables de entorno");

  // include-notes=true trae las notas al pie (style "f") y referencias cruzadas
  // (style "x"). El parser (extractContent) extrae las notas al pie como
  // footnotes e IGNORA las cruzadas (esas las proveemos vía OpenBible); el texto
  // del versículo queda igual que con notes=false (sin volcar el cuerpo).
  const url = `https://api.scripture.api.bible/v1/bibles/${bibleId}/chapters/${chapterId}?content-type=json&include-notes=true&include-titles=true&include-chapter-numbers=false&include-verse-numbers=true&include-verse-spans=false&fums-version=3`;

  void logApiBibleUsage("chapter", bibleId, chapterId);
  const res = await fetch(url, { headers: { "api-key": key } });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`API.Bible ${res.status}: ${body.slice(0, 200)}`);
  }

  const json = (await res.json()) as {
    data: { content: ApiBibleNode[]; copyright?: string };
    meta?: { fumsToken?: string };
  };
  const fums = json.meta?.fumsToken;
  // Aviso de copyright COMPLETO que manda API.Bible con cada capítulo (editorial, de qué texto deriva,
  // sitios web…). Al pie del capítulo va la línea corta de la versión y, al tocarla, este texto.
  const copyrightFull = json.data?.copyright?.replace(/\s+/g, " ").trim();
  // El libro esperado se toma del chapterId ("DAN.12" → "DAN"): así el parser
  // puede descartar versículos intrusos de otro pasaje que API.Bible haya
  // devuelto dentro de este capítulo (ver extractContent / ExpectedChapter).
  const expectedBook = chapterId.split(".")[0]?.toUpperCase() ?? "";
  const { verses, headings, paras, footnotes, marks, breaks, labels, stanzas } = extractContent(
    json.data?.content ?? [],
    {
      book: expectedBook,
      chapter,
    },
  );
  if (verses.length === 0) throw new Error(`Sin versículos para ${chapterId}`);

  // paras is always present (even empty) — its absence marks pre-paragraph
  // cache entries as stale (see fetchApiBibleChapter).
  return {
    c: chapter,
    verses,
    paras,
    ...(Object.keys(headings).length > 0 ? { headings } : {}),
    // footnotes SIEMPRE presente (aunque vacío): su ausencia marca las entradas
    // cacheadas antes de esta función como obsoletas (ver fetchApiBibleChapter),
    // igual que `paras`.
    footnotes,
    ...(Object.keys(marks).length > 0 ? { marks } : {}),
    ...(Object.keys(breaks).length > 0 ? { breaks } : {}),
    ...(Object.keys(labels).length > 0 ? { labels } : {}),
    ...(stanzas.length > 0 ? { stanzas } : {}),
    // Token FUMS: se guarda con el capítulo en la caché compartida y se reporta
    // en cada visualización (también de esta copia cacheada). Las entradas
    // previas no lo traen; se completan solas en su refresco de 14 días.
    ...(fums ? { fums } : {}),
    // Las entradas cacheadas antes no lo traen: se completan solas en su refresco de 14 días.
    ...(copyrightFull ? { copyrightFull } : {}),
    parserV: PARSER_VERSION,
  };
}

// Dedupe de peticiones EN VUELO por instancia: el prefetch del capítulo
// vecino y la navegación del usuario (o dos pantallas, p. ej. lector +
// comparador) pueden pedir el mismo capítulo casi a la vez; sin esto, ambas
// pasaban el chequeo de caché antes de que la primera escribiera y se cobraban
// DOS llamadas reales a API.Bible por el mismo capítulo.
const inFlightChapters = new Map<string, Promise<Chapter>>();

// Los números de versículo de un capítulo nunca RETROCEDEN. Si una entrada
// cacheada tiene un versículo con número menor que uno anterior, quedó
// corrupta —p. ej. un versículo intruso de otro pasaje que un parser viejo
// (sin el filtro de `foreign`) dejó pasar—: se trata como obsoleta y se vuelve
// a pedir, de modo que las filas dañadas se sanan solas al próximo acceso sin
// esperar la ventana de refresco de 14 días.
function chapterVersesAreOrdered(ch: Chapter): boolean {
  for (let i = 1; i < ch.verses.length; i++) {
    if (ch.verses[i].v < ch.verses[i - 1].v) return false;
  }
  return true;
}

export async function fetchApiBibleChapter(
  bibleId: string,
  bookOrder: number,
  chapter: number,
  /** Antes de ir a API.Bible (lo que está en caché no cuenta): si devuelve
   *  false se sirve la copia guardada aún válida o se llama a `onLimited`. */
  guard?: { allowUpstream: () => Promise<boolean>; onLimited: () => never },
): Promise<Chapter> {
  const bookAbbr = API_BIBLE_BOOK_IDS[bookOrder - 1];
  if (!bookAbbr) throw new Error(`Libro no reconocido: orden ${bookOrder}`);
  const chapterId = `${bookAbbr}.${chapter}`;

  const cached = await readChapterCache(bibleId, chapterId);
  // Entries cached before paragraph/footnote extraction lack `paras`/`footnotes`;
  // re-fetch them eagerly so the reading layout gets real structure and the API
  // versions get their footnotes without waiting out the 14-day window (they
  // still serve as the stale fallback below).
  if (
    cached &&
    cached.ageMs < CACHE_REFRESH_MS &&
    cached.chapter.paras &&
    cached.chapter.footnotes &&
    cached.chapter.parserV === PARSER_VERSION &&
    chapterVersesAreOrdered(cached.chapter)
  ) {
    return cached.chapter;
  }

  if (guard && !(await guard.allowUpstream())) {
    if (cached && cached.ageMs < CACHE_MAX_AGE_MS && chapterVersesAreOrdered(cached.chapter))
      return cached.chapter;
    guard.onLimited();
  }

  const inFlightKey = `${bibleId}:${chapterId}`;
  const inFlight = inFlightChapters.get(inFlightKey);
  if (inFlight) return inFlight;

  const fetchPromise = (async () => {
    try {
      const fresh = await fetchChapterFromApi(bibleId, chapterId, chapter);
      await writeChapterCache(bibleId, chapterId, fresh);
      return fresh;
    } catch (err) {
      // API down or quota exhausted: serve the stale copy while it's still
      // within API.Bible's 30-day compliance window — pero nunca una copia
      // corrupta (mejor el error que un versículo intruso).
      if (cached && cached.ageMs < CACHE_MAX_AGE_MS && chapterVersesAreOrdered(cached.chapter))
        return cached.chapter;
      throw err;
    } finally {
      inFlightChapters.delete(inFlightKey);
    }
  })();
  inFlightChapters.set(inFlightKey, fetchPromise);
  return fetchPromise;
}
