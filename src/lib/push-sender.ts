/**
 * Daily push sender, exposed as /api/push/send from src/server.ts.
 *
 * Invoked hourly by pg_cron from the user's Supabase project (see
 * docs/NOTIFICACIONES.md). For every stored subscription it converts the
 * current time to the subscriber's local clock (tz_offset_min captured at
 * subscribe time) and, when their chosen reminder hour arrives, sends ONE
 * notification for the day: "Versículo del día" plus the verse text, nothing
 * else.
 *
 * The verse reference matches what the home screen shows that day: an
 * admin-scheduled verse (scheduled_daily_verses) takes priority over the
 * automatic rotation. The text is quoted from the subscriber's OWN Bible
 * version — bundled static-JSON versions are read from disk, and API.Bible
 * versions go through the SHARED chapter cache (fetchApiBibleChapter /
 * api_bible_chapters). Quoting an API version therefore costs at most one
 * API.Bible call per chapter per 14-day window across ALL users and features —
 * the very same call the reader/home already make — and never scales per
 * subscriber (the cache plus the per-user last_notified_day dedupe the work).
 * If the version's text can't be produced (API down/quota, admin-disabled, or
 * the book is outside the version's canon), the bundled default is quoted.
 *
 * Requires env vars: PUSH_CRON_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
 * SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (bypasses RLS to read all
 * subscriptions). Optional: VAPID_SUBJECT, APP_ORIGIN.
 */
import webpush from "web-push";
import { createClient } from "@supabase/supabase-js";
import { DAILY_VERSES } from "@/data/daily-verses";
import {
  BOOKS_BY_SLUG,
  DEFAULT_VERSION,
  bookInVersionCanon,
  getVersion,
  type VersionMeta,
} from "@/lib/bible";
import { fetchApiBibleChapter, isVersionEnabled } from "@/lib/apibible-server";
import { pickStreakReminder, streakReminderKind, type StreakRow } from "@/lib/streak-reminders";

type SubRow = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  reminder_hour: number;
  tz_offset_min: number;
  last_notified_day: string | null;
  bible_version: string | null;
  streak_reminder_hour: number | null;
  last_streak_notified_day: string | null;
};

type VerseRef = { slug: string; chapter: number; verse: number };

function isAuthorized(request: Request): boolean {
  const secret = process.env.PUSH_CRON_SECRET;
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7) : "";
  const querySecret = new URL(request.url).searchParams.get("secret") ?? "";
  return bearer === secret || querySecret === secret;
}

/** YYYY-MM-DD + hour + day-number of "now" shifted to the given UTC offset. */
function localClock(now: Date, tzOffsetMin: number) {
  const shiftedMs = now.getTime() + tzOffsetMin * 60_000;
  const shifted = new Date(shiftedMs);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return {
    dayKey: `${y}-${m}-${d}`,
    hour: shifted.getUTCHours(),
    // Same value src/lib/day.ts#localDayNumber produces on the device, so the
    // notification shows the SAME verse the home screen will show that day.
    dayNum: Math.floor(shiftedMs / 86_400_000),
  };
}

/**
 * The subscriber's stored version if it can quote the verse's book (NT-only
 * versions can't quote Isaías); the default otherwise. Both bundled and
 * API.Bible versions are allowed — API text comes from the shared chapter cache
 * (see fetchVerseTextForMeta), so it never spends per-subscriber quota.
 */
function versionForVerse(storedVersion: string | null, slug: string): VersionMeta {
  const fallback = getVersion(DEFAULT_VERSION)!;
  const meta = storedVersion ? getVersion(storedVersion as any) : undefined;
  if (!meta || meta.upcoming) return fallback;
  if (!bookInVersionCanon(meta.id, slug)) return fallback;
  return meta;
}

/** Verse text from the version's static JSON (API versions never reach here). */
async function fetchVerseText(
  origin: string,
  meta: VersionMeta,
  ref: VerseRef,
  cache: Map<string, any>,
): Promise<string | null> {
  try {
    const key = `local:${meta.dataDir}:${ref.slug}`;
    let book = cache.get(key);
    if (!book) {
      const res = await fetch(`${origin}/bibles/${meta.dataDir}/${ref.slug}.json`);
      if (!res.ok) return null;
      book = await res.json();
      cache.set(key, book);
    }
    const ch = book.chapters?.find((c: any) => c.c === ref.chapter);
    return ch?.verses?.find((x: any) => x.v === ref.verse)?.t ?? null;
  } catch {
    return null;
  }
}

/**
 * API.Bible verse text via the SHARED chapter cache (api_bible_chapters): one
 * real API call per chapter per 14-day window across every user and feature,
 * exactly like the reader and the home screen. Returns null — so the caller
 * quotes the bundled default — when the version is admin-disabled or the API
 * can't be reached (down/quota), never blocking the notification.
 */
async function fetchApiVerseText(meta: VersionMeta, ref: VerseRef): Promise<string | null> {
  if (!meta.apiBibleId) return null;
  try {
    if (!(await isVersionEnabled(meta.id))) return null;
    const bookMeta = BOOKS_BY_SLUG[ref.slug];
    if (!bookMeta) return null;
    const ch = await fetchApiBibleChapter(meta.apiBibleId, bookMeta.order, ref.chapter);
    return ch?.verses.find((v) => v.v === ref.verse)?.t ?? null;
  } catch {
    return null;
  }
}

/** Quotes from the API cache or the bundled JSON depending on the version. */
async function fetchVerseTextForMeta(
  origin: string,
  meta: VersionMeta,
  ref: VerseRef,
  cache: Map<string, any>,
): Promise<string | null> {
  if (meta.apiSource === "apibible") return fetchApiVerseText(meta, ref);
  return fetchVerseText(origin, meta, ref, cache);
}

export async function handleSendDailyPush(request: Request): Promise<Response> {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });

  if (!process.env.PUSH_CRON_SECRET) {
    return json({ error: "PUSH_CRON_SECRET no configurado" }, 503);
  }
  if (!isAuthorized(request)) return json({ error: "unauthorized" }, 401);

  const vapidPublic = process.env.VAPID_PUBLIC_KEY;
  const vapidPrivate = process.env.VAPID_PRIVATE_KEY;
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!vapidPublic || !vapidPrivate) return json({ error: "VAPID keys no configuradas" }, 503);
  if (!supabaseUrl || !serviceKey) {
    return json({ error: "SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY no configurados" }, 503);
  }

  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:hola@manantial.app",
    vapidPublic,
    vapidPrivate,
  );

  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const origin = process.env.APP_ORIGIN || new URL(request.url).origin;
  const now = new Date();

  const BASE_COLS =
    "id,user_id,endpoint,p256dh,auth,reminder_hour,tz_offset_min,last_notified_day,bible_version";
  let { data: subsData, error: subsErr } = await (db as any)
    .from("push_subscriptions")
    .select(BASE_COLS + ",streak_reminder_hour,last_streak_notified_day")
    .limit(5000);
  if (subsErr) {
    // Migración 20261109140000 aún sin aplicar: el versículo del día no debe
    // dejar de salir por eso (sin columnas de racha, no hay aviso de racha).
    ({ data: subsData, error: subsErr } = await (db as any)
      .from("push_subscriptions")
      .select(BASE_COLS)
      .limit(5000));
    subsData = (subsData ?? []).map((r: any) => ({ ...r, streak_reminder_hour: null }));
  }
  if (subsErr) return json({ error: subsErr.message }, 500);
  const subs: SubRow[] = subsData ?? [];

  // Aviso de racha (tarde): independiente del versículo del día.
  const streakResult = await sendStreakReminders(db, subs, now);

  // Keep only subscriptions whose local clock is at their reminder hour and
  // that haven't been notified yet on their local day.
  const due = subs.filter((s) => {
    const { dayKey, hour } = localClock(now, s.tz_offset_min);
    return hour === s.reminder_hour && s.last_notified_day !== dayKey;
  });
  if (due.length === 0)
    return json({ checked: subs.length, sent: 0, removed: 0, streak: streakResult });

  // Admin-scheduled verses take priority over the automatic rotation — same
  // rule as the home screen. Subscribers can live on different local days
  // (timezones), so look up every local day currently due.
  const dueDayKeys = Array.from(new Set(due.map((s) => localClock(now, s.tz_offset_min).dayKey)));
  const { data: scheduledData } = await (db as any)
    .from("scheduled_daily_verses")
    .select("scheduled_date,slug,chapter,verse")
    .in("scheduled_date", dueDayKeys);
  const scheduledByDay = new Map<string, VerseRef>(
    ((scheduledData ?? []) as (VerseRef & { scheduled_date: string })[]).map((r) => [
      r.scheduled_date,
      { slug: r.slug, chapter: r.chapter, verse: r.verse },
    ]),
  );

  const verseCache = new Map<string, any>();
  let sent = 0;
  let removed = 0;

  for (const sub of due) {
    const { dayKey, dayNum } = localClock(now, sub.tz_offset_min);

    const auto =
      DAILY_VERSES[((dayNum % DAILY_VERSES.length) + DAILY_VERSES.length) % DAILY_VERSES.length];
    const entry: VerseRef = scheduledByDay.get(dayKey) ?? auto;

    const bookName = BOOKS_BY_SLUG[entry.slug]?.name ?? entry.slug;
    const reference = `${bookName} ${entry.chapter}:${entry.verse}`;

    // Quote the verse in the subscriber's own version; if its text can't be
    // fetched (API down, missing key), fall back to the bundled default so
    // the notification still carries the verse.
    let meta = versionForVerse(sub.bible_version, entry.slug);
    let text = await fetchVerseTextForMeta(origin, meta, entry, verseCache);
    if (text === null && meta.id !== DEFAULT_VERSION) {
      meta = getVersion(DEFAULT_VERSION)!;
      text = await fetchVerseText(origin, meta, entry, verseCache);
    }
    // Just the verse — no streak nudges or extra lines, so the notification
    // stays short and never gets truncated down to noise.
    const body = text
      ? `«${text.length > 178 ? text.slice(0, 175).trimEnd() + "…" : text}» — ${reference} ${meta.short}`
      : `Tu versículo de hoy: ${reference}`;

    const payload = JSON.stringify({
      title: "Versículo del día",
      body,
      url: `/biblia/${entry.slug}/${entry.chapter}?verse=${entry.verse}`,
      tag: "manantial-daily",
    });

    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        payload,
        // Expire undelivered notifications after 10h — a stale "read today"
        // reminder arriving tomorrow would be noise.
        { TTL: 10 * 60 * 60 },
      );
      sent++;
      await (db as any)
        .from("push_subscriptions")
        .update({ last_notified_day: dayKey })
        .eq("id", sub.id);
    } catch (err: any) {
      const status = err?.statusCode ?? 0;
      if (status === 404 || status === 410) {
        // Subscription expired or revoked by the browser — clean it up.
        await (db as any).from("push_subscriptions").delete().eq("id", sub.id);
        removed++;
      } else {
        console.error(`[push] send failed (${status})`, err?.body ?? err?.message ?? err);
      }
    }
  }

  return json({ checked: subs.length, due: due.length, sent, removed, streak: streakResult });
}

/**
 * Aviso de racha en riesgo: a la hora elegida (20:00 por defecto), solo si
 * hoy aún no se ha leído y la racha está en juego, la cubre la gracia o hay
 * un reto de recuperación en marcha (ver streakReminderKind). Uno al día por
 * dispositivo; abre donde se dejó la lectura.
 */
async function sendStreakReminders(db: any, subs: SubRow[], now: Date) {
  const due = subs.filter((s) => {
    if (s.streak_reminder_hour === null || s.streak_reminder_hour === undefined) return false;
    const { dayKey, hour } = localClock(now, s.tz_offset_min);
    return hour === s.streak_reminder_hour && s.last_streak_notified_day !== dayKey;
  });
  if (due.length === 0) return { due: 0, sent: 0 };

  const userIds = Array.from(new Set(due.map((s) => s.user_id)));
  const [{ data: streakRows }, { data: posRows }] = await Promise.all([
    db
      .from("streaks")
      .select(
        "user_id,current_streak,last_active_date,grace_available,broken_streak,broken_on,rest_weekday",
      )
      .in("user_id", userIds),
    db.from("reading_position").select("user_id,book,chapter").in("user_id", userIds),
  ]);
  const streakBy = new Map<string, StreakRow>(
    ((streakRows ?? []) as (StreakRow & { user_id: string })[]).map((r) => [r.user_id, r]),
  );
  const posBy = new Map<string, { book: string; chapter: number }>(
    ((posRows ?? []) as { user_id: string; book: string; chapter: number }[]).map((r) => [
      r.user_id,
      r,
    ]),
  );

  let sent = 0;
  for (const sub of due) {
    const { dayKey, dayNum } = localClock(now, sub.tz_offset_min);
    const row = streakBy.get(sub.user_id);
    const pick = row ? streakReminderKind(row, dayKey) : null;
    // Marcar el día aunque no toque aviso: así no se vuelve a evaluar hoy.
    await db
      .from("push_subscriptions")
      .update({ last_streak_notified_day: dayKey })
      .eq("id", sub.id);
    if (!pick) continue;
    // Con gracia en reserva se alternan los textos de gracia y los de «te espera».
    const kind = pick.kind === "grace" && dayNum % 2 === 0 ? "risk" : pick.kind;
    const msg = pickStreakReminder(kind, pick.vars, dayNum, sub.user_id);
    const pos = posBy.get(sub.user_id);
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify({
          title: msg.title,
          body: msg.body,
          url: pos ? `/biblia/${pos.book}/${pos.chapter}` : "/",
          tag: "manantial-streak",
        }),
        // Pasada la medianoche ya no tiene sentido.
        { TTL: 4 * 60 * 60 },
      );
      sent++;
    } catch (err: any) {
      const status = err?.statusCode ?? 0;
      if (status === 404 || status === 410) {
        await db.from("push_subscriptions").delete().eq("id", sub.id);
      } else {
        console.error(`[push] streak send failed (${status})`, err?.body ?? err?.message ?? err);
      }
    }
  }
  return { due: due.length, sent };
}
