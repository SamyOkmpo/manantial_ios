import { useEffect, useState } from "react";
import { Bell, BellOff, AlertCircle } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { ensureUser } from "@/lib/guest";
import { canShowInstallEntry, openInstallEntry } from "@/lib/pwa-install";
import { Switch } from "@/components/ui/switch";
import {
  getVapidPublicKey,
  savePushSubscription,
  deletePushSubscription,
  getPushSubscription,
  updatePushStreakHour,
} from "@/lib/push.functions";
import {
  pushSupported,
  requestNotificationPermission,
  subscribeToPush,
  getCurrentPushSubscription,
  subscriptionPayload,
  deviceTzOffsetMin,
} from "@/lib/push-client";
import { markPushBibleVersionSynced } from "@/lib/push-version-sync";
import { useTheme } from "@/components/ThemeProvider";

const HOURS = Array.from({ length: 17 }, (_, i) => i + 6); // 06:00 – 22:00
const STREAK_HOURS = [17, 18, 19, 20, 21, 22];
const LS_STREAK_HOUR = "manantial.pushStreakHour";

function loadStreakHour(): number | null {
  try {
    const raw = localStorage.getItem(LS_STREAK_HOUR);
    if (raw === "off") return null;
    if (raw) return Number(raw);
  } catch {}
  return 20;
}
function saveStreakHour(h: number | null) {
  try {
    localStorage.setItem(LS_STREAK_HOUR, h === null ? "off" : String(h));
  } catch {}
}

// Último estado conocido del recordatorio en ESTE dispositivo. Sin él, el
// switch nace apagado en cada visita al perfil y "salta" a encendido cuando
// termina la detección async (service worker + servidor) — el usuario lo ve
// como si la sección se recargara.
const LS_REMINDER = "manantial.pushReminder";

function loadReminderSnapshot(): { enabled: boolean; hour: number } | null {
  try {
    const raw = localStorage.getItem(LS_REMINDER);
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (typeof v?.enabled === "boolean" && typeof v?.hour === "number") return v;
  } catch {}
  return null;
}
function saveReminderSnapshot(enabled: boolean, hour: number) {
  try {
    localStorage.setItem(LS_REMINDER, JSON.stringify({ enabled, hour }));
  } catch {}
}

/**
 * Perfil section: daily reminder notification (versículo del día + streak
 * nudge) delivered via Web Push at the hour the user picks.
 */
export function NotificationSettings() {
  const fetchVapidKey = useServerFn(getVapidPublicKey);
  const saveSub = useServerFn(savePushSubscription);
  const deleteSub = useServerFn(deletePushSubscription);
  const getSub = useServerFn(getPushSubscription);
  const saveStreakHourFn = useServerFn(updatePushStreakHour);
  const [streakHour, setStreakHour] = useState<number | null>(() => loadStreakHour());
  const { version } = useTheme();

  const [supported, setSupported] = useState(true);
  const [canInstall, setCanInstall] = useState(false);
  const [enabled, setEnabled] = useState(() => loadReminderSnapshot()?.enabled ?? false);
  const [hour, setHour] = useState(() => loadReminderSnapshot()?.hour ?? 8);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Detect the current device's subscription state on mount and reconcile the
  // snapshot silently (the UI already shows the last known state).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!pushSupported()) {
        setSupported(false);
        setCanInstall(canShowInstallEntry());
        return;
      }
      const sub = await getCurrentPushSubscription();
      if (cancelled) return;
      if (!sub) {
        setEnabled(false);
        saveReminderSnapshot(false, 8);
        return;
      }
      try {
        const { reminderHour, streakReminderHour } = await getSub({
          data: { endpoint: sub.endpoint },
        });
        if (cancelled) return;
        if (reminderHour !== null) {
          setStreakHour(streakReminderHour);
          saveStreakHour(streakReminderHour);
          setEnabled(true);
          setHour(reminderHour);
          saveReminderSnapshot(true, reminderHour);
        } else {
          setEnabled(false);
          saveReminderSnapshot(false, 8);
        }
      } catch {
        /* offline or signed out — keep the snapshot's state */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [getSub]);

  async function enable(selectedHour: number) {
    setBusy(true);
    setError(null);
    try {
      // The permission prompt must be the FIRST thing after the tap: on iOS
      // any network await beforehand expires the gesture and the OS denies
      // silently without ever showing the prompt.
      const permission = await requestNotificationPermission();
      if (permission !== "granted") {
        setError(
          permission === "default"
            ? "No aceptaste el permiso. Vuelve a intentarlo."
            : "Las notificaciones están bloqueadas para esta app. En iPhone: elimina Manantial de la pantalla de inicio, vuelve a añadirla (Compartir → Añadir a pantalla de inicio) e inténtalo de nuevo. En Android/PC: permite las notificaciones del sitio en los ajustes del navegador.",
        );
        return;
      }
      const { publicKey } = await fetchVapidKey();
      if (!publicKey) {
        setError("Las notificaciones no están configuradas en el servidor (falta la clave VAPID).");
        return;
      }
      const result = await subscribeToPush(publicKey);
      if (!result.ok) {
        setError(
          result.reason === "denied"
            ? "Permiso denegado. Actívalo en los ajustes de tu navegador."
            : result.reason === "no-sw"
              ? "Las notificaciones requieren la app instalada (o el sitio en producción)."
              : "Tu navegador no permite notificaciones push.",
        );
        return;
      }
      // Sin sesión: activar avisos crea el invitado (la suscripción se guarda
      // por usuario). Va DESPUÉS del permiso: en iOS debe ser lo primero.
      await ensureUser();
      await saveSub({
        data: {
          ...subscriptionPayload(result.subscription),
          reminderHour: selectedHour,
          tzOffsetMin: deviceTzOffsetMin(),
          bibleVersion: version,
          streakReminderHour: streakHour,
        },
      });
      markPushBibleVersionSynced(version);
      setEnabled(true);
      setHour(selectedHour);
      saveReminderSnapshot(true, selectedHour);
    } catch {
      setError("No se pudo activar el recordatorio. Intenta de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  async function changeStreakHour(h: number | null) {
    const before = streakHour;
    setStreakHour(h);
    setBusy(true);
    setError(null);
    try {
      const sub = await getCurrentPushSubscription();
      if (!sub) throw new Error("no-sub");
      await saveStreakHourFn({ data: { endpoint: sub.endpoint, hour: h } });
      saveStreakHour(h);
    } catch {
      setStreakHour(before);
      setError("No se pudo cambiar el aviso de racha. Intenta de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError(null);
    try {
      const sub = await getCurrentPushSubscription();
      if (sub) {
        await deleteSub({ data: { endpoint: sub.endpoint } });
        await sub.unsubscribe();
      }
      setEnabled(false);
      saveReminderSnapshot(false, hour);
    } catch {
      setError("No se pudo desactivar. Intenta de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  if (!supported) {
    return (
      <div className="px-4 py-3.5 rounded-2xl bg-card ring-1 ring-border flex items-center gap-3">
        <div className="glass-icon size-9 rounded-xl bg-muted/60 flex items-center justify-center shrink-0">
          <BellOff className="size-4 text-muted-foreground/60" strokeWidth={1.7} />
        </div>
        <div className="min-w-0">
          <p className="text-label text-muted-foreground leading-snug">
            Tu navegador no soporta notificaciones push. En iPhone, instala la app en tu pantalla de
            inicio para activarlas.
          </p>
          {/* Sin tutorial propio: abre el de Perfil → Aplicación (único sitio fijo). */}
          {canInstall && (
            <button
              type="button"
              onClick={openInstallEntry}
              className="mt-1.5 text-label font-semibold text-primary hover:opacity-80 transition"
            >
              Ver cómo instalar
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-card ring-1 ring-border overflow-hidden">
      <div className="px-4 py-3.5 flex items-center gap-3">
        <div className="glass-icon size-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
          <Bell className="size-4 text-primary" strokeWidth={1.7} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-foreground">Recordatorio diario</p>
          <p className="text-caption text-muted-foreground">
            Versículo del día y, por la tarde, tu racha
          </p>
        </div>
        <Switch
          checked={enabled}
          disabled={busy}
          onCheckedChange={(on) => (on ? enable(hour) : disable())}
          aria-label="Activar recordatorio diario"
        />
      </div>

      {enabled && (
        <div className="px-4 pb-3.5 pt-1 flex items-center justify-between gap-3 border-t border-border/40">
          <span className="text-label text-muted-foreground">Hora del recordatorio</span>
          <select
            value={hour}
            disabled={busy}
            onChange={(e) => enable(Number(e.target.value))}
            className="text-footnote font-semibold text-foreground bg-muted/50 rounded-lg px-2.5 py-1.5 outline-none ring-1 ring-border/60"
            aria-label="Hora del recordatorio diario"
          >
            {HOURS.map((h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, "0")}:00
              </option>
            ))}
          </select>
        </div>
      )}

      {enabled && (
        <div className="px-4 pb-3.5 pt-2.5 flex items-center justify-between gap-3 border-t border-border/40">
          <div className="min-w-0">
            <span className="block text-label text-muted-foreground">Aviso de racha</span>
            <span className="block text-caption text-muted-foreground/70 leading-snug">
              Solo si ese día aún no has leído
            </span>
          </div>
          <select
            value={streakHour === null ? "off" : String(streakHour)}
            disabled={busy}
            onChange={(e) =>
              changeStreakHour(e.target.value === "off" ? null : Number(e.target.value))
            }
            className="text-footnote font-semibold text-foreground bg-muted/50 rounded-lg px-2.5 py-1.5 outline-none ring-1 ring-border/60"
            aria-label="Hora del aviso de racha"
          >
            <option value="off">Apagado</option>
            {STREAK_HOURS.map((h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, "0")}:00
              </option>
            ))}
          </select>
        </div>
      )}

      {error && (
        <div className="px-4 pb-3.5 flex items-start gap-1.5 text-caption text-destructive">
          <AlertCircle className="size-3 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
