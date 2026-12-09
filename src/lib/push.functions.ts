import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { AVAILABLE_VERSION_IDS, DEFAULT_VERSION } from "@/lib/bible";
import { noInput } from "@/lib/no-input";

/** Store only versions the app can actually render; anything else falls back. */
function sanitizeBibleVersion(v: string | undefined): string {
  return v && (AVAILABLE_VERSION_IDS as string[]).includes(v) ? v : DEFAULT_VERSION;
}

/**
 * Server functions for managing the user's Web Push subscription (daily
 * reminder with the versículo del día + streak-at-risk nudge). The actual
 * sending happens in /api/push/send (src/server.ts), invoked hourly by
 * pg_cron from Supabase.
 */

export const getVapidPublicKey = createServerFn({ method: "GET" })
  .inputValidator(noInput)
  .handler(async () => {
    return { publicKey: process.env.VAPID_PUBLIC_KEY ?? null };
  });

export const savePushSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        endpoint: z.string().url().max(1000),
        p256dh: z.string().min(1).max(300),
        auth: z.string().min(1).max(300),
        reminderHour: z.number().int().min(0).max(23),
        tzOffsetMin: z.number().int().min(-840).max(840),
        bibleVersion: z.string().min(1).max(32).optional(),
        /** Hora del aviso de racha (null = apagado); sin enviar, 20:00. */
        streakReminderHour: z.number().int().min(0).max(23).nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const supa = supabase as any;
    // Delete-then-insert instead of upsert: RLS scopes the delete to this
    // user's rows, and a fresh insert resets last_notified_day so a changed
    // reminder hour can still fire today.
    await supa
      .from("push_subscriptions")
      .delete()
      .eq("user_id", userId)
      .eq("endpoint", data.endpoint);
    const { error } = await supa.from("push_subscriptions").insert({
      user_id: userId,
      endpoint: data.endpoint,
      p256dh: data.p256dh,
      auth: data.auth,
      reminder_hour: data.reminderHour,
      tz_offset_min: data.tzOffsetMin,
      bible_version: sanitizeBibleVersion(data.bibleVersion),
      ...(data.streakReminderHour !== undefined
        ? { streak_reminder_hour: data.streakReminderHour }
        : {}),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deletePushSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ endpoint: z.string().url().max(1000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await (supabase as any)
      .from("push_subscriptions")
      .delete()
      .eq("user_id", userId)
      .eq("endpoint", data.endpoint);
    return { ok: true };
  });

/**
 * Keeps the stored subscription's Bible version aligned with the version the
 * user reads in the app, so the daily notification quotes the same text.
 */
export const updatePushBibleVersion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        endpoint: z.string().url().max(1000),
        bibleVersion: z.string().min(1).max(32),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: rows } = await (supabase as any)
      .from("push_subscriptions")
      .update({ bible_version: sanitizeBibleVersion(data.bibleVersion) })
      .eq("user_id", userId)
      .eq("endpoint", data.endpoint)
      .select("id");
    return { updated: ((rows as unknown[] | null)?.length ?? 0) > 0 };
  });

/** Current subscription row for this device, if any (matched by endpoint). */
export const getPushSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ endpoint: z.string().url().max(1000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: row } = await (supabase as any)
      .from("push_subscriptions")
      .select("*")
      .eq("user_id", userId)
      .eq("endpoint", data.endpoint)
      .maybeSingle();
    return {
      reminderHour: (row?.reminder_hour ?? null) as number | null,
      // undefined = columna aún no migrada (se trata como 20:00).
      streakReminderHour: (row && "streak_reminder_hour" in row ? row.streak_reminder_hour : 20) as
        | number
        | null,
    };
  });

/** Hora del aviso de racha en riesgo (null = apagado). */
export const updatePushStreakHour = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        endpoint: z.string().url().max(1000),
        hour: z.number().int().min(0).max(23).nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { error } = await (supabase as any)
      .from("push_subscriptions")
      .update({ streak_reminder_hour: data.hour })
      .eq("user_id", userId)
      .eq("endpoint", data.endpoint);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
