import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { rememberedAccount, notifySessionLost } from "@/lib/account-memory";
import { recoverSessionFromMirror, hasSessionMirror } from "@/lib/session-persistence";

/**
 * Invitado "perezoso": Manantial se usa SIN cuenta. Leer, buscar, devocionales
 * y el versículo del día no crean nada; el usuario anónimo de Supabase
 * (`signInAnonymously`, un usuario REAL en `auth.users`) se crea solo en el
 * momento en que la persona hace algo que hay que GUARDAR: subrayar, marcar
 * favorito, escribir una nota, completar un capítulo (racha), activar avisos…
 * Así las visitas de paso y los bots no generan usuarios basura, y quien sí se
 * engancha conserva su progreso desde el primer gesto. Al crear cuenta después
 * (signup / Google), el invitado se convierte conservando el mismo id.
 *
 * Nunca se llama en SSR: solo desde handlers del cliente.
 */

// Una sola creación en vuelo: dos gestos casi simultáneos (p. ej. subrayar y
// que se complete el capítulo) no deben crear DOS invitados.
let pending: Promise<User> | null = null;

export class GuestSignInError extends Error {}

/**
 * No hay sesión, pero en este dispositivo había una CUENTA iniciada que nadie
 * cerró: no se crea invitado (se perdería el progreso en una cuenta anónima
 * nueva). El llamante trata el fallo como cualquier otro (cola / reintento).
 */
export class SessionLostError extends GuestSignInError {}

/**
 * Devuelve el usuario actual; si no hay sesión, crea el invitado — salvo que en
 * este dispositivo haya una cuenta recordada (ver account-memory.ts): entonces
 * intenta recuperar su sesión y, si no puede, falla sin crear invitado.
 */
export async function ensureUser(): Promise<User> {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user) return data.session.user;

  if (rememberedAccount()) {
    // Primero, recuperar la sesión de la cuenta desde el espejo (cookie/IDB).
    if (await recoverSessionFromMirror()) {
      const { data: again } = await supabase.auth.getSession();
      if (again.session?.user) return again.session.user;
    }
    // Sin red o con el espejo aún vivo, el fallo es transitorio: no se avisa
    // de nada (se reintentará). Sin espejo, la sesión de verdad se perdió.
    const transient =
      (typeof navigator !== "undefined" && !navigator.onLine) || (await hasSessionMirror());
    if (!transient) notifySessionLost();
    throw new SessionLostError("La sesión de la cuenta no está disponible");
  }

  if (pending) return pending;
  pending = (async () => {
    try {
      const { data: created, error } = await supabase.auth.signInAnonymously();
      if (error || !created.user) {
        throw new GuestSignInError(error?.message ?? "No se pudo iniciar la sesión de invitado");
      }
      return created.user;
    } finally {
      pending = null;
    }
  })();
  return pending;
}

/** Variante que no lanza: `null` si no se pudo (sin red, límite de Supabase…). */
export async function tryEnsureUser(): Promise<User | null> {
  try {
    return await ensureUser();
  } catch (err) {
    console.warn("[guest] no se pudo crear la sesión de invitado", err);
    return null;
  }
}
