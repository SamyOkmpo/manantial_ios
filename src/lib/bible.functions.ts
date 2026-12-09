import { scoreVerse, searchTerms } from "@/lib/verse-search";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Chapter, BookData, BibleVersionId } from "@/lib/bible";
import { BOOKS, VERSIONS, getVersion, booksForVersion } from "@/lib/bible";
import { fixDivineNameSplits } from "@/lib/apibible-parse";
import {
  API_BIBLE_BOOK_IDS,
  fetchApiBibleChapter,
  isVersionEnabled,
  logApiBibleUsage,
  readSearchCache,
  writeSearchCache,
} from "@/lib/apibible-server";
import { clientIp, rateLimited, withinLimit } from "@/lib/rate-limit.server";
import { noInput } from "@/lib/no-input";

// Límites por IP a lo que de verdad va a API.Bible (lo que sale de caché —la
// del CDN o la de Supabase— no cuenta). Generosos: una iglesia entera en la
// misma wifi comparte IP. Ver rate-limit.server.ts.
const TEN_MIN = 10 * 60;
const LIMIT_CHAPTERS = 60; // capítulos nuevos de API.Bible por IP cada 10 min
const LIMIT_SEARCHES = 30; // búsquedas nuevas en API.Bible por IP cada 10 min
const LIMIT_LISTS = 20; // listas de versiones por IP y hora
const BUSY_MESSAGE =
  "Se han hecho muchas consultas desde tu conexión en poco tiempo. Espera unos minutos e inténtalo de nuevo.";

// ─── API.Bible ────────────────────────────────────────────────────────────────

export type ApiBibleEntry = { id: string; name: string; abbreviation: string; language: string };

// The bible list barely ever changes, so a warm serverless instance can reuse
// it for a day instead of re-hitting API.Bible on every version-picker open.
// Purely an in-memory best-effort layer (cold starts just refetch) — the CDN
// edge cache on this route (src/server.ts, withEdgeCacheHeaders) is what
// actually caps calls across instances/users.
const BIBLE_LIST_TTL_MS = 24 * 60 * 60 * 1000;
const bibleListCache = new Map<string, { data: ApiBibleEntry[]; fetchedAt: number }>();

export const listApiBibles = createServerFn({ method: "GET" })
  .inputValidator((d) =>
    z
      .object({
        language: z
          .string()
          .regex(/^[a-z]{3}$/)
          .default("spa"),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data }): Promise<ApiBibleEntry[]> => {
    const cached = bibleListCache.get(data.language);
    if (cached && Date.now() - cached.fetchedAt < BIBLE_LIST_TTL_MS) return cached.data;

    if (!(await withinLimit("apibible-list", clientIp(), 60 * 60, LIMIT_LISTS))) {
      rateLimited(BUSY_MESSAGE);
    }
    const key = process.env.BIBLE_API_KEY;
    if (!key) throw new Error("BIBLE_API_KEY no configurada");
    void logApiBibleUsage("list", "-", data.language);
    const res = await fetch(`https://api.scripture.api.bible/v1/bibles?language=${data.language}`, {
      headers: { "api-key": key },
    });
    if (!res.ok) throw new Error(`API.Bible ${res.status}`);
    const json = (await res.json()) as { data: ApiBibleEntry[] };
    const list = json.data ?? [];
    bibleListCache.set(data.language, { data: list, fetchedAt: Date.now() });
    return list;
  });

export const fetchApiChapter = createServerFn({ method: "GET" })
  .inputValidator((d) =>
    z
      .object({
        bibleId: z.string().min(1).max(64),
        bookOrder: z.number().int().min(1).max(66),
        chapter: z.number().int().min(1).max(200),
      })
      .parse(d),
  )
  .handler(async ({ data }): Promise<Chapter> => {
    // The admin toggle must hold server-side too: resolve the bibleId back to
    // a configured version and refuse both unknown ids (arbitrary bibleIds
    // would burn quota against our key) and admin-disabled versions.
    const meta = VERSIONS.find((v) => v.apiSource === "apibible" && v.apiBibleId === data.bibleId);
    if (!meta) throw new Error(`bibleId no permitido: ${data.bibleId}`);
    if (!(await isVersionEnabled(meta.id))) {
      throw new Error(`Versión deshabilitada por el administrador: ${meta.id}`);
    }
    return fetchApiBibleChapter(data.bibleId, data.bookOrder, data.chapter, {
      allowUpstream: () => withinLimit("apibible-chapter", clientIp(), TEN_MIN, LIMIT_CHAPTERS),
      onLimited: () => rateLimited(BUSY_MESSAGE),
    });
  });

// ─── Búsqueda de versículos ────────────────────────────────────────────────────

export type VerseSearchResult = {
  book: string;
  bookName: string;
  chapter: number;
  verse: number;
  text: string;
  /** Solo API.Bible: token FUMS de la búsqueda (el mismo en todos los resultados). */
  fums?: string;
  /** Respaldo: texto de otra versión (local) porque la de API no lo encontró. */
  fromVersion?: string;
};

const MAX_SEARCH_RESULTS = 80;

async function searchLocalVersion(
  origin: string,
  dataDir: string,
  versionId: BibleVersionId,
  query: string,
): Promise<VerseSearchResult[]> {
  const terms = searchTerms(query);

  // Los JSON se leen por HTTP desde el propio origin (igual que el lector y el
  // push-sender). NO se puede usar fs.readFileSync: en Vercel la carpeta public/
  // la sirve el CDN y NO está en el sistema de archivos de la función serverless,
  // así que la lectura por disco fallaba y la búsqueda salía siempre vacía en
  // producción (funcionaba solo en `bun run dev`, con los archivos en disco).
  const books = booksForVersion(versionId);
  const loaded = await Promise.all(
    books.map(async (book) => {
      try {
        const res = await fetch(`${origin}/bibles/${dataDir}/${book.slug}.json`);
        if (!res.ok) return null;
        return { book, data: (await res.json()) as BookData };
      } catch {
        return null;
      }
    }),
  );

  // Se recorre TODO y se ordena por relevancia (frase exacta, luego todas las
  // palabras juntas…); antes se cortaba en los primeros 80 en orden de libro.
  const scored: { r: VerseSearchResult; score: number; i: number }[] = [];
  for (const entry of loaded) {
    if (!entry) continue;
    for (const ch of entry.data.chapters) {
      for (const v of ch.verses) {
        const score = scoreVerse(v.t, terms);
        if (score > 0) {
          scored.push({
            r: {
              book: entry.book.slug,
              bookName: entry.book.name,
              chapter: ch.c,
              verse: v.v,
              text: v.t,
            },
            score,
            i: scored.length,
          });
        }
      }
    }
  }
  return scored
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, MAX_SEARCH_RESULTS)
    .map((x) => x.r);
}

/** Versión local de respaldo para las de API.Bible cuando su búsqueda no
 *  encuentra nada que de verdad coincida (castellano moderno, sin cuota). */
const FALLBACK_LOCAL_VERSION: BibleVersionId = "rvg";

// The /search endpoint returns pre-flattened plain text where API.Bible inserts
// a space between adjacent char-styled runs. This splits the small-caps divine
// name ("S" + "eñor" → "S eñor") and leaves stray spaces before punctuation
// ("descendientes ,"). The reader path (fetchApiChapter) spaces runs itself via
// extractContent (see apibible-parse.ts), so only the search text needs the
// punctuation cleanup on top of the shared divine-name rejoin.
function cleanApiSearchText(s: string): string {
  return fixDivineNameSplits(s.replace(/\s+/g, " "))
    .replace(/ ([,;:.!?»])/g, "$1")
    .replace(/([¿¡«]) /g, "$1")
    .trim();
}

async function searchApiBibleVersion(
  apiBibleId: string,
  query: string,
): Promise<VerseSearchResult[]> {
  // Search text is static (scripture doesn't change), so identical queries are
  // cached across ALL users the same way chapters are — see
  // api_bible_search_cache. Unlike chapters, the query space is unbounded, so
  // this only pays off for repeated/popular searches, but it's free to try.
  const queryKey = query.trim().toLowerCase();
  const cached = await readSearchCache<VerseSearchResult[]>(apiBibleId, queryKey);
  if (cached) return cached;

  if (!(await withinLimit("apibible-search", clientIp(), TEN_MIN, LIMIT_SEARCHES))) {
    rateLimited(BUSY_MESSAGE);
  }

  const key = process.env.BIBLE_API_KEY;
  if (!key) throw new Error("BIBLE_API_KEY no configurada en variables de entorno");

  const url = `https://api.scripture.api.bible/v1/bibles/${apiBibleId}/search?query=${encodeURIComponent(query)}&limit=${MAX_SEARCH_RESULTS}&sort=canonical&fums-version=3`;
  void logApiBibleUsage("search", apiBibleId, query);
  const res = await fetch(url, { headers: { "api-key": key } });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`API.Bible ${res.status}: ${body.slice(0, 200)}`);
  }
  const json = (await res.json()) as {
    data?: { verses?: { id: string; text: string }[] };
    meta?: { fumsToken?: string };
  };
  const fums = json.meta?.fumsToken;
  const verses = json.data?.verses ?? [];

  const results = verses
    .map((v): VerseSearchResult | null => {
      const [bookAbbr, chStr, vStr] = v.id.split(".");
      const order = API_BIBLE_BOOK_IDS.indexOf(bookAbbr) + 1;
      const bookMeta = BOOKS.find((b) => b.order === order);
      const chapter = parseInt(chStr, 10);
      const verse = parseInt(vStr, 10);
      if (!bookMeta || !chapter || !verse) return null;
      return {
        book: bookMeta.slug,
        bookName: bookMeta.name,
        chapter,
        verse,
        text: cleanApiSearchText(v.text),
        ...(fums ? { fums } : {}),
      };
    })
    .filter((r): r is VerseSearchResult => r !== null);

  await writeSearchCache(apiBibleId, queryKey, results);
  return results;
}

export const searchVerses = createServerFn({ method: "GET" })
  .inputValidator((d) =>
    z
      .object({
        query: z.string().min(2).max(100),
        version: z.string().min(1).max(32),
      })
      .parse(d),
  )
  .handler(async ({ data }): Promise<VerseSearchResult[]> => {
    const query = data.query.trim();
    if (query.length < 2) return [];

    const versionId = data.version as BibleVersionId;
    const meta = getVersion(versionId);
    if (!meta) throw new Error(`Versión no reconocida: ${data.version}`);

    if (meta.apiSource === "apibible") {
      if (!meta.apiBibleId) throw new Error(`Versión sin apiBibleId: ${versionId}`);
      if (!(await isVersionEnabled(versionId))) {
        throw new Error(`Versión deshabilitada por el administrador: ${versionId}`);
      }
      // La búsqueda de API.Bible mezcla palabras sueltas y ordena mal: se
      // reordena con las mismas reglas que las locales y, si nada coincide de
      // verdad, se añade lo que encuentra una versión local (se abre en la
      // versión que se está leyendo).
      const terms = searchTerms(query);
      const api = (await searchApiBibleVersion(meta.apiBibleId, query))
        .map((r, i) => ({ r, i, score: scoreVerse(r.text, terms) }))
        .sort((a, b) => b.score - a.score || a.i - b.i);
      const good = api.filter((x) => x.score > 0).map((x) => x.r);
      const weak = api.filter((x) => x.score === 0).map((x) => x.r);
      if (good.length > 0) return [...good, ...weak];
      const req = getRequest();
      const origin = process.env.APP_ORIGIN || (req ? new URL(req.url).origin : "");
      const fb = getVersion(FALLBACK_LOCAL_VERSION);
      if (!origin || !fb) return weak;
      const local = await searchLocalVersion(origin, fb.dataDir, fb.id, query).catch(() => []);
      return [...local.slice(0, 20).map((r) => ({ ...r, fromVersion: fb.id })), ...weak];
    }

    const req = getRequest();
    const origin = process.env.APP_ORIGIN || (req ? new URL(req.url).origin : "");
    if (!origin) throw new Error("No se pudo determinar el origin para la búsqueda local");
    return searchLocalVersion(origin, meta.dataDir, versionId, query);
  });

/**
 * Mark a chapter as read. Streak bump is handled separately by registerDailyActivity.
 * `day` (día local) y `readAt` (epoch ms) son los de la lectura REAL: la cola
 * offline sincroniza tarde y, sin ellos, la lectura quedaba fechada al flush.
 */
export const markChapterRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        book: z.string().min(1).max(64),
        chapter: z.number().int().min(1).max(200),
        day: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        readAt: z.number().int().positive().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    // record_chapter_read (20260926120000) guarda CADA lectura en chapter_reads
    // (reto del mes, capítulos por día) y actualiza reading_progress sin
    // retroceder read_at. Valida día y hora en servidor.
    const { error: rpcError } = await (supabase as any).rpc("record_chapter_read", {
      p_book: data.book,
      p_chapter: data.chapter,
      p_day: data.day ?? null,
      p_read_at: data.readAt ? new Date(data.readAt).toISOString() : null,
    });
    if (!rpcError) return { ok: true };
    // Fallback mientras la migración no está aplicada (preview, o el minuto
    // entre el deploy y el workflow de migraciones): el upsert de siempre.
    const { error } = await supabase.from("reading_progress").upsert(
      {
        user_id: userId,
        book: data.book,
        chapter: data.chapter,
        read_at: new Date().toISOString(),
      },
      { onConflict: "user_id,book,chapter" },
    );
    // Lanzar, no tragarse el error: quien llama (lector / cola offline) solo
    // da la lectura por registrada si esto resuelve; si fallaba en silencio,
    // se borraba la entrada de la cola y el capítulo se perdía.
    if (error) throw new Error(`No se pudo guardar la lectura: ${error.message}`);
    return { ok: true };
  });

/**
 * Guarda la posición de lectura (último capítulo ABIERTO), independiente de si
 * el capítulo se llegó a completar. Es lo que hace que "Continuar leyendo" /
 * "Tu lectura de hoy" apunten a donde el usuario se quedó, incluso a mitad de
 * capítulo, y que la posición sincronice entre dispositivos.
 */
export const saveReadingPosition = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({ book: z.string().min(1).max(64), chapter: z.number().int().min(1).max(200) })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await supabase.from("reading_position").upsert(
      {
        user_id: userId,
        book: data.book,
        chapter: data.chapter,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );
    return { ok: true };
  });

/** Por qué la racha cubrió un día sin lectura. */
export type CoveredKind = "grace" | "rest" | "repair";

/** Elegir (o quitar, con null) el día de reposo: ISO 1 = lunes … 7 = domingo. */
export const setRestWeekday = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        weekday: z.number().int().min(1).max(7).nullable(),
        today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await (context.supabase as any).rpc("set_rest_weekday", {
      p_weekday: data.weekday,
      p_today: data.today,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Meta diaria: 1–3 capítulos al día (vale desde hoy; ver 20261110120000). */
export const setDailyGoal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        goal: z.number().int().min(1).max(3),
        today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await (context.supabase as any).rpc("set_daily_goal", {
      p_goal: data.goal,
      p_today: data.today,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const getStreak = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(noInput)
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data: streak } = await supabase
      .from("streaks")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();
    // Pull a generous window (covers any TZ offset for last-7-days client compute).
    // Filtro explícito por usuario: RLS ya no basta — los admins tienen SELECT
    // global sobre reading_progress (políticas del dashboard de Analytics).
    const since = new Date(Date.now() - 9 * 86400000).toISOString();
    const [{ data: recent }, { data: covered }] = await Promise.all([
      supabase
        .from("reading_progress")
        .select("read_at, book, chapter")
        .eq("user_id", userId)
        .gte("read_at", since)
        .order("read_at", { ascending: false }),
      // Días que la racha cubrió sin lectura (gracia, reposo, recuperación).
      // Tabla de 20261109120000; antes de migrar falla y queda vacía.
      (supabase as any)
        .from("streak_grace_days")
        .select("day, kind")
        .eq("user_id", userId)
        .order("day", { ascending: false })
        .limit(400),
    ]);
    const st = (streak ?? {}) as Record<string, unknown>;
    // Meta diaria: capítulos por día desde que rige la meta (o los últimos 14
    // días, para la semana de Inicio). Antes de migrar, la RPC falla: vacío.
    const dailyGoal = Math.min(3, Math.max(1, Number(st.daily_goal ?? 1) || 1));
    const dailyGoalSince = (st.daily_goal_since as string | null) ?? null;
    const twoWeeksAgo = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
    const countsSince =
      dailyGoalSince && dailyGoalSince < twoWeeksAgo ? dailyGoalSince : twoWeeksAgo;
    let dayCounts: { day: string; n: number }[] = [];
    try {
      const { data: counts } = await (supabase as any).rpc("get_chapter_day_counts", {
        p_since: countsSince,
      });
      dayCounts = ((counts ?? []) as { day: string; n: number }[]).map((c) => ({
        day: c.day,
        n: Number(c.n) || 0,
      }));
    } catch {
      /* migración aún no aplicada */
    }
    return {
      dailyGoal,
      dailyGoalSince,
      dayCounts,
      currentStreak: streak?.current_streak ?? 0,
      longestStreak: streak?.longest_streak ?? 0,
      lastActive: streak?.last_active_date ?? null,
      // Column exists after the grace-day migration; null until then.
      graceAvailable: ((streak as any)?.grace_available ?? null) as number | null,
      coveredDays: ((covered ?? []) as { day: string; kind: string }[]).map((c) => ({
        day: c.day,
        kind: (c.kind === "rest" || c.kind === "repair" ? c.kind : "grace") as CoveredKind,
      })),
      brokenStreak: (st.broken_streak as number | null) ?? null,
      brokenOn: (st.broken_on as string | null) ?? null,
      brokenLast: (st.broken_last as string | null) ?? null,
      repairUsedOn: (st.repair_used_on as string | null) ?? null,
      restWeekday: (st.rest_weekday as number | null) ?? null,
      restWeekdaySince: (st.rest_weekday_since as string | null) ?? null,
      recent: recent ?? [],
      lastRead: recent && recent[0] ? { book: recent[0].book, chapter: recent[0].chapter } : null,
    };
  });

// Shape returned by the get_reading_stats SQL RPC (aggregated server-side so
// the raw reading_progress rows never leave Postgres — the payload stays a few
// KB no matter how much history the reader has).
export type ReadingStatsRpc = {
  totalReads: number;
  uniqueChapters: number;
  uniqueBooks: number;
  readDayKeys: string[];
  lastCompleted: { book: string; chapter: number; at: string } | null;
  booksProgress: {
    book: string;
    chaptersRead: number;
    lastReadChapter: number;
    readChaptersList: number[];
  }[];
};

/**
 * Fallback cuando la RPC get_reading_stats aún no existe en la base (deploys
 * de preview, o el minuto entre el deploy a main y el workflow de
 * migraciones): el cálculo antiguo sobre filas crudas. NUNCA devolver ceros
 * cuando la RPC falla — el usuario lo vería como "mis datos se borraron".
 */
export async function computeReadingStatsLegacy(
  supabase: any,
  userId: string,
  tzOffsetMin: number,
): Promise<ReadingStatsRpc> {
  const { data: all } = await supabase
    .from("reading_progress")
    .select("book,chapter,read_at")
    .eq("user_id", userId)
    .order("read_at", { ascending: false })
    .limit(2000);
  const rows: { book: string; chapter: number; read_at: string }[] = all ?? [];

  const bookMap: Record<string, { lastReadChapter: number; chaptersRead: Set<number> }> = {};
  for (const r of rows) {
    if (!bookMap[r.book]) bookMap[r.book] = { lastReadChapter: 0, chaptersRead: new Set() };
    bookMap[r.book].chaptersRead.add(r.chapter);
    // rows ordenadas por read_at desc: la primera aparición es la más reciente
    if (bookMap[r.book].lastReadChapter === 0) bookMap[r.book].lastReadChapter = r.chapter;
  }

  // Mismo agrupado por día LOCAL que hace la RPC con p_tz_offset_min: se
  // desplaza el instante y se leen los campos UTC del resultado (patrón de
  // localClock en push-sender.ts — los helpers de day.ts usan el huso del
  // runtime, que en el servidor no es el del usuario).
  const dayKeys = new Set<string>();
  for (const r of rows) {
    const shifted = new Date(Date.parse(r.read_at) + tzOffsetMin * 60_000);
    const y = shifted.getUTCFullYear();
    const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
    const d = String(shifted.getUTCDate()).padStart(2, "0");
    dayKeys.add(`${y}-${m}-${d}`);
  }

  return {
    totalReads: rows.length,
    uniqueChapters: new Set(rows.map((r) => `${r.book}:${r.chapter}`)).size,
    uniqueBooks: Object.keys(bookMap).length,
    readDayKeys: Array.from(dayKeys).sort(),
    lastCompleted: rows[0]
      ? { book: rows[0].book, chapter: rows[0].chapter, at: rows[0].read_at }
      : null,
    booksProgress: Object.entries(bookMap).map(([book, v]) => ({
      book,
      chaptersRead: v.chaptersRead.size,
      lastReadChapter: v.lastReadChapter,
      readChaptersList: Array.from(v.chaptersRead),
    })),
  };
}

// Señales de interacción y ritmo (RPC get_engagement_stats). Aditivo sobre las
// stats de lectura: alimenta los logros de subrayados/notas/favoritos y de hora
// de lectura. Si la RPC aún no está migrada, se cae a ceros (a diferencia de las
// stats de lectura, aquí no hay expectativa previa que "borrar").
export type EngagementStatsRpc = {
  highlights: number;
  notes: number;
  favorites: number;
  favoriteBooks: number;
  maxChaptersInDay: number;
  readWeekend: boolean;
  earlyBird: boolean;
  nightOwl: boolean;
  /** Capítulos leídos en el mes local en curso (para el reto del mes). */
  chaptersThisMonth: number;
};

/**
 * Fallback cuando get_engagement_stats aún no está migrada (preview de rama, o
 * la ventana deploy→migración en main): cuenta subrayados/notas/favoritos con
 * consultas directas (RLS los limita al usuario) y deriva las señales de ritmo
 * de reading_progress. Así los logros de interacción funcionan sin esperar a la
 * migración, en vez de mostrarse siempre bloqueados.
 */
export async function computeEngagementLegacy(
  supabase: any,
  userId: string,
  tzOffsetMin: number,
): Promise<EngagementStatsRpc> {
  const [hRes, nRes, fRes, rpRes] = await Promise.all([
    supabase.from("highlights").select("id", { count: "exact", head: true }).eq("user_id", userId),
    supabase.from("notes").select("id", { count: "exact", head: true }).eq("user_id", userId),
    supabase.from("favorites").select("book").eq("user_id", userId),
    supabase.from("reading_progress").select("read_at").eq("user_id", userId).limit(4000),
  ]);
  const favRows: { book: string }[] = fRes.data ?? [];
  const favoriteBooks = new Set(favRows.map((r) => r.book)).size;
  const rp: { read_at: string }[] = rpRes.data ?? [];

  // Día/hora LOCAL: se desplaza el instante y se leen los campos UTC (mismo
  // patrón que computeReadingStatsLegacy y que la RPC).
  const perDay = new Map<string, number>();
  let readWeekend = false;
  let earlyBird = false;
  let nightOwl = false;
  let chaptersThisMonth = 0;
  const nowShift = new Date(Date.now() + tzOffsetMin * 60_000);
  const nowYm = `${nowShift.getUTCFullYear()}-${String(nowShift.getUTCMonth() + 1).padStart(2, "0")}`;
  for (const r of rp) {
    const s = new Date(Date.parse(r.read_at) + tzOffsetMin * 60_000);
    const y = s.getUTCFullYear();
    const m = String(s.getUTCMonth() + 1).padStart(2, "0");
    const d = String(s.getUTCDate()).padStart(2, "0");
    perDay.set(`${y}-${m}-${d}`, (perDay.get(`${y}-${m}-${d}`) ?? 0) + 1);
    const dow = s.getUTCDay();
    if (dow === 0 || dow === 6) readWeekend = true;
    const hour = s.getUTCHours();
    if (hour < 7) earlyBird = true;
    if (hour >= 22) nightOwl = true;
    if (`${y}-${m}` === nowYm) chaptersThisMonth++;
  }
  const maxChaptersInDay = perDay.size ? Math.max(...perDay.values()) : 0;

  return {
    highlights: hRes.count ?? 0,
    notes: nRes.count ?? 0,
    favorites: favRows.length,
    favoriteBooks,
    maxChaptersInDay,
    readWeekend,
    earlyBird,
    nightOwl,
    chaptersThisMonth,
  };
}

/** Cifras de los logros de nov. 2026 (RPC get_extra_stats). Sin la migración
 *  (vista previa, o la ventana deploy→migración) salen en cero: esos logros
 *  quedan pendientes, nada se pierde. */
export type ExtraStatsRpc = {
  devotionals: number;
  devotionalStreak: number;
  listened: number;
  goalDays: number;
  friends: number;
  comments: number;
};

export async function fetchExtraStats(supabase: any): Promise<ExtraStatsRpc> {
  const empty: ExtraStatsRpc = {
    devotionals: 0,
    devotionalStreak: 0,
    listened: 0,
    goalDays: 0,
    friends: 0,
    comments: 0,
  };
  try {
    const { data, error } = await supabase.rpc("get_extra_stats");
    if (error || !data) return empty;
    return { ...empty, ...(data as Partial<ExtraStatsRpc>) };
  } catch {
    return empty;
  }
}

/** Aggregated reading statistics for the achievements page. */
export const getReadingStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ tzOffsetMin: z.number().int().min(-840).max(840).default(0) }).parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const [statsRes, engagementRes, { data: position }, extra] = await Promise.all([
      (supabase as any).rpc("get_reading_stats", { p_tz_offset_min: data.tzOffsetMin }),
      (supabase as any).rpc("get_engagement_stats", { p_tz_offset_min: data.tzOffsetMin }),
      supabase
        .from("reading_position")
        .select("book,chapter,updated_at")
        .eq("user_id", userId)
        .maybeSingle(),
      fetchExtraStats(supabase),
    ]);
    const s: ReadingStatsRpc =
      !statsRes.error && statsRes.data
        ? (statsRes.data as ReadingStatsRpc)
        : await computeReadingStatsLegacy(supabase, userId, data.tzOffsetMin);
    const e: EngagementStatsRpc =
      !engagementRes.error && engagementRes.data
        ? (engagementRes.data as EngagementStatsRpc)
        : await computeEngagementLegacy(supabase, userId, data.tzOffsetMin);

    // "Continuar leyendo" apunta a la posición de lectura (último capítulo
    // abierto) cuando es más reciente que el último capítulo COMPLETADO: así
    // una lectura a medias no se pierde ni retrocede a un capítulo anterior.
    const lastCompleted = s.lastCompleted;
    const lastRead =
      position && (!lastCompleted || position.updated_at > lastCompleted.at)
        ? { book: position.book, chapter: position.chapter, at: position.updated_at }
        : lastCompleted;

    return {
      totalReads: s.totalReads,
      uniqueChapters: s.uniqueChapters,
      uniqueBooks: s.uniqueBooks,
      readDayKeys: s.readDayKeys,
      lastRead,
      booksProgress: s.booksProgress,
      ...e,
      ...extra,
    };
  });

/** Update profile display name. */
export const updateDisplayName = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ display_name: z.string().min(1).max(80) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await supabase.from("profiles").update({ display_name: data.display_name }).eq("id", userId);
    return { ok: true };
  });

export const listFavorites = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(noInput)
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    // Filtro explícito por usuario: los admins tienen SELECT global sobre
    // favorites (políticas de Analytics) y verían los favoritos de todos.
    const { data } = await supabase
      .from("favorites")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(100);
    return data ?? [];
  });

export const toggleFavorite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        book: z.string().min(1).max(64),
        chapter: z.number().int().min(1).max(200),
        verse: z.number().int().min(1).max(200),
        reference: z.string().min(1).max(120),
        text: z.string().min(1).max(2000),
        version: z.string().max(32).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const ver = data.version ?? "";
    // Check for exact version match AND legacy records (version='') so old
    // favorites saved before versioning can still be toggled off.
    const { data: existingRows } = await supabase
      .from("favorites")
      .select("id")
      .eq("user_id", userId)
      .eq("book", data.book)
      .eq("chapter", data.chapter)
      .eq("verse", data.verse)
      .in("version", ver ? [ver, ""] : [""]);
    if (existingRows && existingRows.length > 0) {
      await supabase
        .from("favorites")
        .delete()
        .in(
          "id",
          existingRows.map((r) => r.id),
        );
      return { favorited: false };
    }
    const { error } = await supabase.from("favorites").insert({
      user_id: userId,
      book: data.book,
      chapter: data.chapter,
      verse: data.verse,
      reference: data.reference,
      text_snapshot: data.text,
      version: ver,
    });
    if (error) throw new Error(error.message);
    return { favorited: true };
  });

export const listChapterHighlights = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        book: z.string().min(1).max(64),
        chapter: z.number().int().min(1).max(200),
        language: z.string().min(2).max(10).default("es"),
        version: z.string().max(32).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: rows } = await supabase
      .from("highlights")
      .select("verse,color")
      .eq("user_id", userId)
      .eq("book", data.book)
      .eq("chapter", data.chapter)
      .eq("language", data.language)
      .eq("version", data.version ?? "");
    return rows ?? [];
  });

export const listChapterFavorites = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        book: z.string().min(1).max(64),
        chapter: z.number().int().min(1).max(200),
        version: z.string().max(32).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const ver = data.version ?? "";
    const { data: rows } = await supabase
      .from("favorites")
      .select("verse")
      .eq("user_id", userId)
      .eq("book", data.book)
      .eq("chapter", data.chapter)
      .in("version", ver ? [ver, ""] : [""]);
    return (rows ?? []).map((r) => r.verse as number);
  });

// ─── Notes ───────────────────────────────────────────────────────────────────

export const listVerseNotes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        book: z.string().min(1).max(64),
        chapter: z.number().int().min(1).max(200),
        verse: z.number().int().min(1).max(200),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: rows } = await supabase
      .from("notes")
      .select("id,note,color,created_at,updated_at")
      .eq("user_id", userId)
      .eq("book", data.book)
      .eq("chapter", data.chapter)
      .eq("verse", data.verse)
      .order("created_at", { ascending: false });
    return rows ?? [];
  });

export const saveVerseNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        book: z.string().min(1).max(64),
        chapter: z.number().int().min(1).max(200),
        verse: z.number().int().min(1).max(200),
        reference: z.string().min(1).max(120),
        excerpt: z.string().max(500),
        note: z.string().min(1).max(20000),
        color: z.enum(["aqua", "sage", "lavender", "pink", "vanilla", "peach"]).default("aqua"),
        version: z.string().max(32).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: existing } = await supabase
      .from("notes")
      .select("id")
      .eq("user_id", userId)
      .eq("book", data.book)
      .eq("chapter", data.chapter)
      .eq("verse", data.verse)
      .maybeSingle();
    if (existing) {
      await supabase
        .from("notes")
        .update({ note: data.note, color: data.color })
        .eq("id", existing.id);
      return { ok: true, id: existing.id };
    }
    const { data: inserted } = await supabase
      .from("notes")
      .insert({
        user_id: userId,
        book: data.book,
        chapter: data.chapter,
        verse: data.verse,
        reference: data.reference,
        excerpt: data.excerpt,
        note: data.note,
        color: data.color,
        version: data.version ?? null,
      })
      .select("id")
      .single();
    return { ok: true, id: inserted?.id };
  });

export const deleteVerseNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await supabase.from("notes").delete().eq("id", data.id).eq("user_id", userId);
    return { ok: true };
  });

export const listChapterNotes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        book: z.string().min(1).max(64),
        chapter: z.number().int().min(1).max(200),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: rows } = await supabase
      .from("notes")
      .select("id,verse,color")
      .eq("user_id", userId)
      .eq("book", data.book)
      .eq("chapter", data.chapter);
    return rows ?? [];
  });

// ─── Notas libres y reflexiones de devocional (dic. 2026) ────────────────────
// Sin libro ni capítulo (migración 20261208120000). La de un devocional es
// UNA por persona y devocional (`devotional_id`); `reference` guarda su título.

const freeNoteFields = "id,title,note,reference,devotional_id,created_at,updated_at";

export const getFreeNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({ id: z.string().uuid().optional(), devotional_id: z.string().uuid().optional() })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    if (!data.id && !data.devotional_id) return null;
    let q = supabase.from("notes").select(freeNoteFields).eq("user_id", userId);
    q = data.id ? q.eq("id", data.id) : q.eq("devotional_id", data.devotional_id!);
    const { data: rows, error } = await q.order("updated_at", { ascending: false }).limit(1);
    if (error) throw new Error(error.message);
    return rows?.[0] ?? null;
  });

export const saveFreeNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        id: z.string().uuid().optional(),
        title: z.string().max(120).optional(),
        note: z.string().min(1).max(20000),
        devotional_id: z.string().uuid().optional(),
        devotional_title: z.string().max(200).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const title = data.title?.trim() || null;
    let id = data.id ?? null;
    // Reflexión de un devocional: una por persona (si ya hay, se actualiza).
    if (!id && data.devotional_id) {
      const { data: existing } = await supabase
        .from("notes")
        .select("id")
        .eq("user_id", userId)
        .eq("devotional_id", data.devotional_id)
        .limit(1);
      id = existing?.[0]?.id ?? null;
    }
    if (id) {
      const { error } = await supabase
        .from("notes")
        .update({ note: data.note, title })
        .eq("id", id)
        .eq("user_id", userId);
      if (error) throw new Error(error.message);
      return { ok: true, id };
    }
    const { data: inserted, error } = await supabase
      .from("notes")
      .insert({
        user_id: userId,
        book: null,
        chapter: null,
        verse: null,
        reference: data.devotional_title ?? null,
        excerpt: null,
        note: data.note,
        title,
        devotional_id: data.devotional_id ?? null,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { ok: true, id: inserted.id as string };
  });

export const listAllNotes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(noInput)
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data: rows, error } = await supabase
      .from("notes")
      .select(
        "id,book,chapter,verse,reference,excerpt,note,color,version,updated_at,title,devotional_id",
      )
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(200);
    if (!error) return rows ?? [];
    // Base sin la migración 20261208120000 (vista previa, o el deploy llegó
    // antes que el workflow): sin las columnas nuevas, como antes.
    const { data: old } = await supabase
      .from("notes")
      .select("id,book,chapter,verse,reference,excerpt,note,color,version,updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(200);
    return (old ?? []).map((r) => ({ ...r, title: null, devotional_id: null }));
  });

export const listAllHighlights = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ language: z.string().min(2).max(10).default("es") }).parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: rows } = await supabase
      .from("highlights")
      .select("id,book,chapter,verse,color,text_snapshot,version,created_at")
      .eq("user_id", userId)
      .eq("language", data.language)
      .order("created_at", { ascending: false })
      .limit(200);
    return rows ?? [];
  });

// ─── Highlights ───────────────────────────────────────────────────────────────

export const setHighlight = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        book: z.string().min(1).max(64),
        chapter: z.number().int().min(1).max(200),
        verse: z.number().int().min(1).max(200),
        color: z.string().nullable(),
        language: z.string().min(2).max(10).default("es"),
        text_snapshot: z.string().max(2000).optional(),
        version: z.string().max(32).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const ver = data.version ?? "";
    if (data.color === null) {
      const { error } = await supabase
        .from("highlights")
        .delete()
        .eq("user_id", userId)
        .eq("book", data.book)
        .eq("chapter", data.chapter)
        .eq("verse", data.verse)
        .eq("language", data.language)
        .eq("version", ver);
      if (error) throw new Error(error.message);
      return { ok: true };
    }
    // UPSERT atómico sobre la restricción única
    // (user_id, book, chapter, verse, language, version): un solo resaltado por
    // versículo/versión, sin duplicados. Antes era un "select→update/insert" que,
    // con dos escrituras casi simultáneas del mismo versículo (cambiar de color
    // rápido, o la cola offline vaciándose a la par), podía intentar DOS inserts;
    // la restricción los bloqueaba pero devolvía un error espurio. El upsert lo
    // resuelve en una sola operación sin carrera.
    const { error } = await supabase.from("highlights").upsert(
      {
        user_id: userId,
        book: data.book,
        chapter: data.chapter,
        verse: data.verse,
        color: data.color,
        language: data.language,
        text_snapshot: data.text_snapshot ?? null,
        version: ver,
      },
      { onConflict: "user_id,book,chapter,verse,language,version" },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });
// ─── Custom Highlight Colors ──────────────────────────────────────────────────

export const listCustomColors = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(noInput)
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data } = await (supabase as any)
      .from("custom_highlight_colors")
      .select("id,hex")
      .eq("user_id", userId)
      .order("created_at", { ascending: true })
      .limit(20);
    return (data ?? []) as { id: string; hex: string }[];
  });

export const addCustomColor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ hex: z.string().regex(/^#[0-9A-Fa-f]{6}$/) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: row, error } = await (supabase as any)
      .from("custom_highlight_colors")
      .insert({ user_id: userId, hex: data.hex })
      .select("id,hex")
      .single();
    if (error) throw new Error(error.message);
    return row as { id: string; hex: string };
  });

export const deleteCustomColor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { error } = await (supabase as any)
      .from("custom_highlight_colors")
      .delete()
      .eq("id", data.id)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ─── Devocionales favoritos ───────────────────────────────────────────────────

export type FavoritedDevotional = {
  id: string;
  created_at: string;
  devotional_id: string;
  devotionals: {
    id: string;
    title: string;
    content: string;
    scripture_ref: string;
    scripture_text: string | null;
    category: string;
    author_name: string;
    published_date: string | null;
  };
};

export const listFavoritedDevotionals = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(noInput)
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data } = await (supabase as any)
      .from("favorite_devotionals")
      .select(
        "id, created_at, devotional_id, devotionals(id, title, content, scripture_ref, scripture_text, category, author_name, published_date)",
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(100);
    // Un devocional guardado que después se despublicó (o se programó) llega con
    // `devotionals: null` para quien no es admin (RLS solo expone publicados):
    // se omite en vez de romper Guardados → Contenido.
    return ((data ?? []) as FavoritedDevotional[]).filter((f) => !!f.devotionals);
  });

export const toggleFavoritedDevotional = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ devotional_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const supa = supabase as any;
    const { data: existing } = await supa
      .from("favorite_devotionals")
      .select("id")
      .eq("user_id", userId)
      .eq("devotional_id", data.devotional_id)
      .maybeSingle();
    if (existing) {
      await supa.from("favorite_devotionals").delete().eq("id", existing.id);
      return { saved: false };
    }
    await supa
      .from("favorite_devotionals")
      .insert({ user_id: userId, devotional_id: data.devotional_id });
    return { saved: true };
  });
