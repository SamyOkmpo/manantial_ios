import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Droplet, CheckCircle2, AlertCircle } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { mirrorSession } from "@/lib/session-persistence";
import {
  claimGuestDataIfPending,
  consumeStandaloneOAuthFlag,
  notifyOAuthComplete,
} from "@/lib/oauth";

export const Route = createFileRoute("/auth/callback")({
  ssr: false,
  component: AuthCallbackPage,
});

type Status =
  | { kind: "working" }
  // Signed in from the in-app browser of an installed PWA: this window is a
  // browser overlay, not the app — tell the user to go back instead of
  // navigating here.
  | { kind: "back-to-app" }
  | { kind: "error"; message: string };

function AuthCallbackPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status>({ kind: "working" });

  useEffect(() => {
    let cancelled = false;

    function fail(message: string) {
      console.error("[auth/callback]", message);
      if (!cancelled) setStatus({ kind: "error", message });
    }

    async function run() {
      const params = new URLSearchParams(window.location.search);
      const providerError = params.get("error_description") || params.get("error");
      if (providerError) {
        fail(providerError);
        return;
      }

      // With detectSessionInUrl enabled the SDK already exchanges the ?code
      // during initialization (getSession awaits that), so only exchange
      // manually when no signed-in session materialized — exchanging twice
      // burns the one-time code and used to bounce users through /login.
      const { data } = await supabase.auth.getSession();
      let session = data.session;
      const code = params.get("code");
      if ((!session || session.user.is_anonymous) && code) {
        const { data: exchanged, error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) {
          fail(error.message);
          return;
        }
        session = exchanged.session;
      }

      if (!session) {
        fail("No se recibió una sesión válida.");
        return;
      }

      mirrorSession({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      });
      notifyOAuthComplete();

      // Enlace de Google desde invitado: si acabó en una cuenta nueva en vez de
      // conservar el id, reclamamos el progreso del invitado (racha, logros,
      // favoritos…) hacia esta cuenta antes de navegar.
      if (!session.user.is_anonymous) {
        try {
          if (await claimGuestDataIfPending()) qc.invalidateQueries();
        } catch {
          /* el login no debe fallar porque la fusión falle: se reintenta al arrancar */
        }
      }

      if (consumeStandaloneOAuthFlag()) {
        // Esta es la ventana del navegador in-app de una PWA instalada: la app
        // real (standalone) es la dueña de la sesión y quien debe refrescar el
        // token. Si dejamos vivo el auto-refresh de ESTA ventana, quedan DOS
        // clientes rotando el MISMO refresh token; en cuanto uno lo rota, el
        // otro presenta el token ya usado y la detección de reuso de Supabase
        // REVOCA toda la familia de tokens → logout real a la hora/las horas.
        // Detenerlo (sin signOut: no debe tocar el almacenamiento compartido que
        // la app va a leer) deja al único dueño del refresh a la app instalada.
        try {
          await supabase.auth.stopAutoRefresh();
        } catch {
          /* si no está disponible, el cierre de ventana es el respaldo */
        }
        window.close();
        if (!cancelled) setStatus({ kind: "back-to-app" });
      } else {
        navigate({ to: "/" });
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [navigate, qc]);

  if (status.kind === "back-to-app") {
    return (
      <Shell>
        <CheckCircle2 className="size-7 text-primary" strokeWidth={1.5} />
        <div className="text-center space-y-1">
          <p className="text-sm font-medium text-foreground">Sesión iniciada</p>
          <p className="text-sm text-muted-foreground">
            Cierra esta ventana y vuelve a la app Manantial.
          </p>
        </div>
        <button
          onClick={() => navigate({ to: "/" })}
          className="text-xs text-primary font-medium hover:opacity-80 transition"
        >
          O continúa aquí
        </button>
      </Shell>
    );
  }

  if (status.kind === "error") {
    // A missing PKCE verifier means the redirect landed in a browser context
    // that didn't start the flow (e.g. started in the installed app but
    // returned in Safari on iOS).
    const isForeignContext = /code verifier|code_verifier/i.test(status.message);
    return (
      <Shell>
        <AlertCircle className="size-7 text-destructive" strokeWidth={1.5} />
        <div className="text-center space-y-1 max-w-xs">
          <p className="text-sm font-medium text-foreground">
            No se pudo completar el inicio de sesión
          </p>
          <p className="text-sm text-muted-foreground">
            {isForeignContext
              ? "Este enlace se abrió fuera de la app. Abre Manantial e inicia sesión desde ahí."
              : status.message}
          </p>
        </div>
        <Link to="/login" className="text-xs text-primary font-medium hover:opacity-80 transition">
          Volver a intentar
        </Link>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="size-14 rounded-2xl bg-primary/10 flex items-center justify-center">
        <Droplet className="size-7 text-primary animate-pulse" strokeWidth={1.5} />
      </div>
      <p className="text-sm text-muted-foreground">Iniciando sesión…</p>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-background gap-4 px-6">
      {children}
    </div>
  );
}
