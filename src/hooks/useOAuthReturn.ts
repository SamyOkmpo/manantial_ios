import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  claimGuestDataIfPending,
  clearOAuthReturnPending,
  isOAuthReturnPending,
  subscribeOAuthComplete,
} from "@/lib/oauth";

/**
 * Companion to signInWithGoogle()'s installed-PWA path. OAuth completes in a
 * separate in-app browser window, so no auth event ever fires here — the new
 * session only exists in shared storage. When the app regains focus (or the
 * callback page broadcasts), re-read the persisted session and re-emit it via
 * setSession so every useSession subscriber updates, then go home.
 *
 * Mount on pages that can launch OAuth (login/signup). Does nothing unless a
 * standalone OAuth launch is actually pending.
 */
export function useOAuthReturn() {
  const navigate = useNavigate();
  const qc = useQueryClient();

  useEffect(() => {
    let syncing = false;

    async function sync() {
      if (!isOAuthReturnPending() || syncing) return;
      syncing = true;
      try {
        // getSession re-reads persisted storage, so it sees a session written
        // by the in-app browser window.
        const { data } = await supabase.auth.getSession();
        const session = data.session;
        if (session && !session.user.is_anonymous) {
          clearOAuthReturnPending();
          await supabase.auth.setSession({
            access_token: session.access_token,
            refresh_token: session.refresh_token,
          });
          // Enlace de Google desde invitado que acabó en cuenta nueva: reclamar
          // el progreso del invitado hacia esta cuenta. Idempotente si el
          // callback (ventana del navegador in-app) ya lo hizo.
          try {
            if (await claimGuestDataIfPending()) qc.invalidateQueries();
          } catch {
            /* la fusión no debe bloquear la vuelta a la app */
          }
          navigate({ to: "/" });
        }
      } finally {
        syncing = false;
      }
    }

    function onFocus() {
      void sync();
    }
    function onVisibility() {
      if (document.visibilityState === "visible") void sync();
    }

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    const unsubscribe = subscribeOAuthComplete(() => void sync());

    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      unsubscribe();
    };
  }, [navigate, qc]);
}
