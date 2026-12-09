import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import {
  mirrorSession,
  recoverSessionFromMirror,
  offlineSessionFromMirror,
  hasSessionMirror,
} from "@/lib/session-persistence";
import { logAuth } from "@/lib/auth-log";
import {
  rememberAccount,
  forgetAccount,
  rememberedAccount,
  notifySessionLost,
} from "@/lib/account-memory";

// Caché a nivel de módulo: la PRIMERA resolución de sesión de la página es la
// única que puede tardar (recuperación desde el espejo + getSession). Cada
// montaje posterior (cambiar de pestaña remonta la ruta y su AppShell) arranca
// ya con la sesión conocida — sin esto, cada navegación pintaba el spinner de
// pantalla completa de AppShell durante unos frames: el "flash"
// recurrente al moverse por la app.
let cachedSession: Session | null = null;
/** Lo que se espera a la red al arrancar antes de seguir con la sesión guardada. */
const BOOT_WAIT_MS = 3500;
let sessionKnown = false;

// ¿El usuario pidió cerrar sesión de verdad? supabase-js emite SIGNED_OUT no
// solo en un cierre iniciado por el usuario, sino también ante fallos del
// refresh de token (al recuperar el foco volviendo a Inicio/Perfil, tras un
// serverFn como el de resaltar, o al reusar un refresh token ya rotado en una
// carrera). Sin distinguirlos, ese SIGNED_OUT "falso" mandaba al login Y borraba
// el espejo, tumbando el modo sin conexión. El cierre REAL pasa por
// `signOutUser()`, que marca la intención; cualquier otro SIGNED_OUT se trata
// como transitorio (se conserva la sesión conocida y el espejo).
let intentionalSignOut = false;

/**
 * Cierre de sesión REAL iniciado por el usuario. Úsese en vez de
 * `supabase.auth.signOut()` directo: marca la intención para que el listener de
 * `onAuthStateChange` sepa que ESTE SIGNED_OUT sí debe expulsar (y limpiar el
 * espejo), distinguiéndolo de los cierres falsos por fallos de red/refresh.
 */
export async function signOutUser(): Promise<void> {
  intentionalSignOut = true;
  logAuth("cierre-pedido");
  // Cierre elegido: a partir de aquí sí se puede usar la app como invitado.
  forgetAccount();
  // SOLO este dispositivo (nov. 2026). Sin `scope`, supabase-js cierra la
  // sesión en TODOS (scope "global"): borra en el servidor los refresh tokens
  // de cada teléfono y navegador, y cada uno se enteraba en su siguiente
  // renovación con `refresh_token_not_found` («Tu sesión se cerró»). Pasaba al
  // cerrar sesión en una vista previa o en otro navegador.
  await supabase.auth.signOut({ scope: "local" });
}

// Un SIGNED_OUT que nadie pidió se ignoraba SIEMPRE. Si era un tropiezo, bien;
// pero si el servidor había cerrado la sesión de verdad (token revocado,
// cierre desde otra pestaña), supabase-js ya no tenía sesión y la app seguía
// mostrando a la persona como dentro: nada se guardaba ni se cargaba hasta
// recargar. Ahora se COMPRUEBA: primero se intenta recuperar la sesión desde
// el espejo (si vuelve, no pasó nada); solo si no hay red de por medio y el
// espejo ya no existe (lo borra un rechazo confirmado del servidor o un cierre
// real) se acepta el cierre y se avisa. Nunca expulsa por un fallo de red.
let verifyingSignOut: Promise<boolean> | null = null;
function verifyUnrequestedSignOut(): Promise<boolean> {
  verifyingSignOut ??= (async () => {
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) return false;
      if (await recoverSessionFromMirror()) return false;
      if (await hasSessionMirror()) return false;
      if (typeof navigator !== "undefined" && !navigator.onLine) return false;
      logAuth("sesion-perdida", "cierre confirmado, sin espejo");
      cachedSession = null;
      if (rememberedAccount()) notifySessionLost();
      return true;
    } catch {
      return false;
    } finally {
      verifyingSignOut = null;
    }
  })();
  return verifyingSignOut;
}

export function useSession() {
  const [session, setSession] = useState<Session | null>(() => cachedSession);
  const [loading, setLoading] = useState(() => !sessionKnown);
  useEffect(() => {
    let mounted = true;
    // Block loading=false until recovery is done so onAuthStateChange(INITIAL_SESSION)
    // with a null session doesn't trigger a premature redirect to /login.
    let recoveryDone = sessionKnown;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, s) => {
      if (!mounted) return;
      // Un SIGNED_OUT que el usuario NO pidió (fallo del refresh al recuperar el
      // foco, reuso de un refresh token ya rotado en una carrera, etc.) es un
      // cierre FALSO: se ignora exactamente igual que un null transitorio, para
      // no expulsar al login NI borrar el espejo. El cierre REAL llega marcado
      // por `signOutUser()`. Antes se asumía que TODO SIGNED_OUT era un cierre
      // de usuario, y un tropiezo del refresh al volver a Inicio/Perfil —o tras
      // resaltar y navegar— mandaba al login y tumbaba el modo sin conexión.
      if (event === "SIGNED_OUT" && !intentionalSignOut && cachedSession) {
        logAuth("signed-out-no-pedido");
        void verifyUnrequestedSignOut().then((lost) => {
          if (lost && mounted) setSession(null);
        });
        return;
      }
      // Un evento SIN sesión que NO es un cierre real (SIGNED_OUT) es
      // transitorio: el refresh del token falló en el arranque en frío (la red
      // del SO aún no estaba lista) o llegó un INITIAL_SESSION nulo antes de
      // recuperar el espejo. NO expulsar: se conserva la sesión conocida y el
      // espejo intactos; Supabase reemite la sesión real (TOKEN_REFRESHED /
      // SIGNED_IN) al reconectar.
      if (!s && event !== "SIGNED_OUT" && cachedSession) {
        return;
      }
      // Llegó una sesión real: cualquier intención de cierre previa queda obsoleta
      // (p. ej. el usuario volvió a entrar), así que se rearma el guard.
      if (s) intentionalSignOut = false;
      // Cuenta real iniciada en este dispositivo: se recuerda para que una
      // pérdida de sesión NO acabe creando un invitado en silencio.
      if (s?.user && !s.user.is_anonymous) rememberAccount(s.user);
      if (recoveryDone) {
        cachedSession = s;
        sessionKnown = true;
      }
      setSession(s);
      // Only clear loading after recovery has run, to avoid a null-session flash
      // that kicks unauthenticated users to /login before cookie/IDB restore finishes.
      if (recoveryDone) setLoading(false);
      // El espejo SOLO se borra con un cierre real (SIGNED_OUT). Un
      // INITIAL_SESSION nulo NO es un cierre: al abrir la PWA sin red con el
      // access token caducado, supabase-js no puede refrescarlo y emite
      // INITIAL_SESSION(null) —pero conserva la sesión en su almacenamiento—.
      // Borrar aquí el espejo dejaba a `offlineSessionFromMirror` sin nada y la
      // app mostraba «Tu sesión se cerró» estando solo sin conexión.
      if (s) mirrorSession({ access_token: s.access_token, refresh_token: s.refresh_token });
      else if (event === "SIGNED_OUT") mirrorSession(null);
    });

    (async () => {
      const boot = (async () => {
        // La recuperación desde el espejo solo hace falta una vez por página.
        if (!sessionKnown) await recoverSessionFromMirror();
        recoveryDone = true;
        return supabase.auth.getSession();
      })();
      // Ambos pasos pueden necesitar red (renovar el token caducado) y, con
      // señal intermitente, tardar muchísimo: mientras tanto la app no sabía
      // quién eras (sin subrayados, sin racha, sin datos guardados). Pasado un
      // momento se sigue con la identidad guardada en el dispositivo y la
      // sesión real se aplica cuando llegue.
      const first = await Promise.race([
        boot.catch(() => null),
        new Promise<"slow">((resolve) => setTimeout(() => resolve("slow"), BOOT_WAIT_MS)),
      ]);
      if (!mounted) return;
      if (first === "slow" || first === null) {
        recoveryDone = true;
        if (!sessionKnown) {
          const offline = cachedSession ?? (await offlineSessionFromMirror());
          if (!mounted) return;
          if (offline) {
            cachedSession = offline;
            sessionKnown = true;
            setSession(offline);
          }
        }
        setLoading(false);
        const late = await boot.catch(() => null);
        if (!mounted || !late?.data.session) return;
        if (!late.data.session.user.is_anonymous) rememberAccount(late.data.session.user);
        cachedSession = late.data.session;
        sessionKnown = true;
        setSession(late.data.session);
        return;
      }
      const { data } = first;
      // Sin sesión confirmada: NO expulsar todavía. Un cierre REAL borra el
      // espejo (cookie + IndexedDB), así que un espejo que sobrevive significa
      // que el fallo fue transitorio —sin conexión, o un refresh de arranque en
      // frío que no llegó porque la red del SO aún no estaba lista— y NO un
      // logout. Reconstruimos la identidad desde el espejo (JWT) para que la UI
      // siga reconociendo al usuario (racha, subrayados, persistencia) en vez de
      // mandarlo al login, y —si hay red— reintentamos en segundo plano para que
      // Supabase pase de la identidad degradada a la sesión real. Solo si NO hay
      // espejo se acepta el cierre (login). Antes esto solo aplicaba estando
      // OFFLINE, y un tropiezo de red online tiraba al usuario al login.
      if (!data.session) {
        const offline = cachedSession ?? (await offlineSessionFromMirror());
        if (offline) {
          cachedSession = offline;
          sessionKnown = true;
          setSession(offline);
          setLoading(false);
          if (typeof navigator === "undefined" || navigator.onLine) {
            void recoverSessionFromMirror().then(async (ok) => {
              if (!ok || !mounted) return;
              const { data: fresh } = await supabase.auth.getSession();
              if (mounted && fresh.session) {
                cachedSession = fresh.session;
                sessionKnown = true;
                setSession(fresh.session);
              }
            });
          }
          return;
        }
        sessionKnown = true;
        setLoading(false);
        // Había una cuenta en este dispositivo y nadie cerró sesión: avisar
        // (en vez de dejar que el próximo guardado cree un invitado). Sin red
        // no se avisa: no se puede entrar y la sesión vuelve sola al reconectar.
        const offlineNow = typeof navigator !== "undefined" && !navigator.onLine;
        if (rememberedAccount() && !offlineNow) {
          logAuth("sesion-perdida", "sin sesión ni espejo al arrancar");
          notifySessionLost();
        }
        return;
      }
      if (!data.session.user.is_anonymous) rememberAccount(data.session.user);
      cachedSession = data.session;
      sessionKnown = true;
      setSession(data.session);
      setLoading(false);
    })();
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);
  return { session, loading, user: session?.user ?? null };
}
