/**
 * Best-effort sync of the user's Bible version into their push subscription,
 * so the daily notification quotes the verse in the version they actually
 * read. Safe to call often: skips work unless this device has an active
 * subscription and the version actually changed since the last sync.
 */
import { getCurrentPushSubscription, pushSupported } from "@/lib/push-client";
import { updatePushBibleVersion } from "@/lib/push.functions";

const LS_SYNCED = "manantial.push.bibleVersionSynced";

/** Call after savePushSubscription already stored this version server-side. */
export function markPushBibleVersionSynced(version: string): void {
  try {
    localStorage.setItem(LS_SYNCED, version);
  } catch {
    /* ignore */
  }
}

export async function syncPushBibleVersion(version: string): Promise<void> {
  try {
    if (!pushSupported() || Notification.permission !== "granted") return;
    if (localStorage.getItem(LS_SYNCED) === version) return;
    const sub = await getCurrentPushSubscription();
    if (!sub) return;
    const { updated } = await updatePushBibleVersion({
      data: { endpoint: sub.endpoint, bibleVersion: version },
    });
    if (updated) markPushBibleVersionSynced(version);
  } catch {
    /* sin sesión u offline — se reintenta en el próximo cambio/arranque */
  }
}
