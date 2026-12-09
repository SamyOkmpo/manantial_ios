import { toast } from "sonner";

// Recuerda que en ESTE dispositivo hay una cuenta real iniciada (no invitado).
//
// Por qué: si Supabase pierde la sesión sin que la persona cierre sesión (el
// refresh token se revoca por reuso tras una suspensión de iOS a mitad de un
// refresh, o se borra el almacenamiento), `ensureUser()` veía «sin sesión» y
// creaba un INVITADO en silencio al completar un capítulo: la persona seguía
// leyendo, pero su racha y sus logros de ese día iban a una cuenta anónima
// nueva. Con esta marca, en un dispositivo con cuenta recordada NO se crea
// invitado: se avisa de que la sesión se cerró y se pide volver a entrar.
//
// Solo se olvida con un cierre de sesión REAL (`signOutUser`) o si la persona
// elige explícitamente «Continuar sin cuenta».

const KEY = "manantial.accountRemembered";

type Remembered = { id: string; email?: string };

export function rememberAccount(user: {
  id: string;
  email?: string | null;
  is_anonymous?: boolean;
}) {
  if (user.is_anonymous) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ id: user.id, email: user.email ?? undefined }));
  } catch {
    /* sin almacenamiento: no hay red de seguridad, pero nada se rompe */
  }
}

export function forgetAccount() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export function rememberedAccount(): Remembered | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Remembered;
    return v && typeof v.id === "string" ? v : null;
  } catch {
    return null;
  }
}

let notified = false;

/** Aviso (una vez por carga de página) de que la sesión de la cuenta se cerró sola. */
export function notifySessionLost() {
  if (notified || typeof window === "undefined") return;
  notified = true;
  const acc = rememberedAccount();
  toast("Tu sesión se cerró", {
    description: acc?.email
      ? `Entra de nuevo con ${acc.email} para seguir guardando tu progreso en tu cuenta.`
      : "Entra de nuevo para seguir guardando tu progreso en tu cuenta.",
    duration: 10_000,
    action: { label: "Entrar", onClick: () => window.location.assign("/login") },
  });
}
