import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Droplet,
  Eye,
  EyeOff,
  KeyRound,
  Link2Off,
  Loader2,
  Lock,
  Mail,
  MailCheck,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { useOAuthReturn } from "@/hooks/useOAuthReturn";
import { authErrorMessage, isRateLimited, rateLimitSeconds } from "@/lib/auth-errors";
import { isPwaStandalone } from "@/lib/pwa-utils";
import { GoogleButton } from "@/components/auth/GoogleButton";
import { AUTH_LINK_EVENT, authRedirectUrl } from "@/lib/native-auth";
import { useIsNativeApp } from "@/hooks/useIsNativeApp";

// Recuperar la contraseña (dic. 2026). Pasos: pedir el enlace → «Revisa tu
// correo» → (enlace) nueva contraseña → listo. Si el enlace no sirve se DICE
// por qué (antes volvía a pedir el correo sin explicar nada).
//
// El enlace puede llegar de dos formas:
//  · `?token_hash=…&type=recovery` (plantilla «Reset password» de Supabase
//    apuntando aquí): funciona en CUALQUIER navegador o dispositivo. Es la
//    recomendada: en iPhone, el correo pedido desde la app instalada se abre
//    en Safari, que no comparte almacenamiento con la app.
//  · `?code=…` (plantilla por defecto, PKCE): solo funciona en el MISMO
//    navegador que lo pidió (guarda allí el «code verifier»).
//
// Las cuentas creadas con Google no tienen contraseña, pero el enlace también
// les llega: al poner una, se AÑADE a la misma cuenta (no crea otra).

type Search = { email?: string };

export const Route = createFileRoute("/reset-password")({
  ssr: false,
  validateSearch: (s: Record<string, unknown>): Search =>
    typeof s.email === "string" && s.email ? { email: s.email } : {},
  head: () => ({ meta: [{ title: "Recuperar contraseña · Manantial" }] }),
  component: ResetPage,
});

type Stage =
  | { kind: "request" }
  | { kind: "sent"; email: string }
  | { kind: "checking" }
  | { kind: "recovery" }
  | { kind: "done"; hasGoogle: boolean }
  | { kind: "linkError"; reason: "expired" | "otherBrowser" };

const RESEND_COOLDOWN = 60;
const FIELD =
  "w-full h-12 pl-11 rounded-2xl bg-secondary/60 ring-1 ring-border focus:ring-primary outline-none text-base transition";

/** ¿La sesión viene de un enlace de recuperación de hace poco? (claim `amr` del JWT). */
function isRecoverySession(accessToken: string | undefined): boolean {
  if (!accessToken) return false;
  try {
    const part = accessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(part)) as { amr?: { method: string; timestamp: number }[] };
    const now = Date.now() / 1000;
    return !!payload.amr?.some((a) => a.method === "recovery" && now - a.timestamp < 3600);
  } catch {
    return false;
  }
}

/** Lee el enlace del correo (o su error) de la URL, una sola vez. */
function readLink(href: string = window.location.href) {
  const url = new URL(href, window.location.href);
  const hash = new URLSearchParams(url.hash.slice(1));
  const get = (k: string) => url.searchParams.get(k) ?? hash.get(k);
  return {
    errorCode: get("error_code") ?? (get("error") ? "unknown" : null),
    tokenHash: url.searchParams.get("token_hash"),
    code: url.searchParams.get("code"),
    legacyRecovery: hash.get("type") === "recovery",
  };
}

function linkErrorReason(code: string | undefined | null): "expired" | "otherBrowser" {
  return code === "pkce_code_verifier_not_found" || code === "bad_code_verifier"
    ? "otherBrowser"
    : "expired";
}

function ResetPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const { session } = useSession();
  const [stage, setStage] = useState<Stage>({ kind: "request" });
  const [email, setEmail] = useState(search.email ?? "");
  const [err, setErr] = useState<string | null>(null);
  const stageRef = useRef(stage);
  stageRef.current = stage;

  useOAuthReturn();

  // Si entra con Google desde aquí, ya está dentro: al Inicio. (No durante la
  // recuperación: ahí la sesión es la del enlace.)
  useEffect(() => {
    const k = stage.kind;
    if ((k === "request" || k === "sent") && session && !session.user.is_anonymous) {
      navigate({ to: "/" });
    }
  }, [session, stage.kind, navigate]);

  useEffect(() => {
    const clean = () => window.history.replaceState({}, "", "/reset-password");

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY" && stageRef.current.kind === "checking") {
        setStage({ kind: "recovery" });
      }
    });

    handleLink(readLink());

    // App nativa: el enlace del correo llega por el esquema propio
    // (NativeAppBridge) quizá con esta página YA abierta (estaba en «Revisa tu
    // correo»), así que no se vuelve a montar: se avisa con un evento.
    function onAuthLink(e: Event) {
      const path = (e as CustomEvent<{ path?: string }>).detail?.path;
      if (path?.startsWith("/reset-password")) handleLink(readLink(path));
    }
    window.addEventListener(AUTH_LINK_EVENT, onAuthLink);

    function handleLink(link: ReturnType<typeof readLink>) {
      if (link.errorCode) {
        clean();
        setStage({ kind: "linkError", reason: linkErrorReason(link.errorCode) });
      } else if (link.tokenHash) {
        setStage({ kind: "checking" });
        void supabase.auth
          .verifyOtp({ token_hash: link.tokenHash, type: "recovery" })
          .then(({ error }) => {
            clean();
            setStage(error ? { kind: "linkError", reason: "expired" } : { kind: "recovery" });
          });
      } else if (link.code) {
        setStage({ kind: "checking" });
        void (async () => {
          // supabase-js canjea el código él solo al arrancar si este navegador
          // tiene el «code verifier»; getSession espera a que termine.
          const { data } = await supabase.auth.getSession();
          if (isRecoverySession(data.session?.access_token)) {
            clean();
            setStage({ kind: "recovery" });
            return;
          }
          const { error } = await supabase.auth.exchangeCodeForSession(link.code!);
          clean();
          if (stageRef.current.kind !== "checking") return; // ya llegó PASSWORD_RECOVERY
          setStage(
            error
              ? { kind: "linkError", reason: linkErrorReason(error.code) }
              : { kind: "recovery" },
          );
        })();
      } else if (link.legacyRecovery) {
        setStage({ kind: "checking" });
        void supabase.auth.getSession().then(({ data }) => {
          clean();
          setStage(data.session ? { kind: "recovery" } : { kind: "linkError", reason: "expired" });
        });
      }
    }
    return () => {
      subscription.unsubscribe();
      window.removeEventListener(AUTH_LINK_EVENT, onAuthLink);
    };
  }, []);

  function backToRequest() {
    setErr(null);
    setStage({ kind: "request" });
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-6 py-10 theme-fade">
      <div key={stage.kind} className="w-full max-w-sm animate-float-up">
        {stage.kind === "request" && (
          <RequestStep
            email={email}
            setEmail={setEmail}
            err={err}
            setErr={setErr}
            onSent={(e) => setStage({ kind: "sent", email: e })}
          />
        )}
        {stage.kind === "sent" && (
          <SentStep email={stage.email} onChangeEmail={backToRequest} err={err} setErr={setErr} />
        )}
        {stage.kind === "checking" && (
          <Hero
            icon={<Loader2 className="size-7 text-primary animate-spin" strokeWidth={1.6} />}
            title="Un momento…"
          >
            Estamos comprobando tu enlace.
          </Hero>
        )}
        {stage.kind === "recovery" && (
          <NewPasswordStep
            email={session?.user?.email}
            onDone={(hasGoogle) => setStage({ kind: "done", hasGoogle })}
          />
        )}
        {stage.kind === "done" && <DoneStep hasGoogle={stage.hasGoogle} />}
        {stage.kind === "linkError" && (
          <LinkErrorStep reason={stage.reason} onRetry={backToRequest} />
        )}

        {stage.kind !== "done" && stage.kind !== "checking" && stage.kind !== "recovery" && (
          <p className="text-center text-xs text-muted-foreground mt-8">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 hover:text-foreground transition"
            >
              <ArrowLeft className="size-3.5" />
              Volver a iniciar sesión
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}

// ── Piezas ───────────────────────────────────────────────────────────────────

function Hero({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center mb-7 text-center">
      <div className="size-14 rounded-2xl bg-primary/10 flex items-center justify-center mb-4">
        {icon}
      </div>
      <h1 className="page-title-sm">{title}</h1>
      {children && (
        <p className="text-sm text-muted-foreground mt-2 leading-relaxed text-balance">
          {children}
        </p>
      )}
    </div>
  );
}

function ErrorText({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="text-footnote text-destructive text-center leading-snug">
      {children}
    </p>
  );
}

/** «¿Te registraste con Google?»: la confusión más común (no tienen contraseña). */
function GoogleHint({ setErr }: { setErr: (m: string) => void }) {
  return (
    <div className="callout rounded-2xl p-4 mt-6">
      <p className="text-footnote font-semibold text-foreground">¿Te registraste con Google?</p>
      <p className="text-footnote text-muted-foreground mt-1 leading-snug">
        Entonces no necesitas contraseña: entra directamente con tu cuenta de Google.
      </p>
      <GoogleButton className="mt-3 h-11" onError={setErr} />
    </div>
  );
}

function RequestStep({
  email,
  setEmail,
  err,
  setErr,
  onSent,
}: {
  email: string;
  setEmail: (v: string) => void;
  err: string | null;
  setErr: (m: string | null) => void;
  onSent: (email: string) => void;
}) {
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const clean = email.trim();
    setErr(null);
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(clean, {
      redirectTo: authRedirectUrl("/reset-password"),
    });
    setBusy(false);
    if (error) setErr(authErrorMessage(error));
    else onSent(clean);
  }

  return (
    <>
      <Hero
        icon={<KeyRound className="size-7 text-primary" strokeWidth={1.5} />}
        title="¿Olvidaste tu contraseña?"
      >
        Escribe el correo de tu cuenta y te enviaremos un enlace para crear una nueva.
      </Hero>
      <form onSubmit={submit} className="space-y-3">
        <div className="relative">
          <Mail className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <input
            type="email"
            required
            autoFocus={!email}
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="tu@correo.com"
            className={`${FIELD} pr-4`}
          />
        </div>
        {err && <ErrorText>{err}</ErrorText>}
        <button
          disabled={busy}
          className="btn-tint w-full h-12 rounded-2xl font-semibold text-sm disabled:opacity-60"
        >
          {busy ? "Enviando…" : "Enviarme el enlace"}
        </button>
      </form>
      <GoogleHint setErr={setErr} />
    </>
  );
}

function SentStep({
  email,
  onChangeEmail,
  err,
  setErr,
}: {
  email: string;
  onChangeEmail: () => void;
  err: string | null;
  setErr: (m: string | null) => void;
}) {
  const [wait, setWait] = useState(RESEND_COOLDOWN);
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);
  const standalone = typeof window !== "undefined" && isPwaStandalone();

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function resend() {
    setErr(null);
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: authRedirectUrl("/reset-password"),
    });
    setBusy(false);
    if (error) {
      if (isRateLimited(error)) setWait(rateLimitSeconds(error) ?? RESEND_COOLDOWN);
      setErr(authErrorMessage(error));
      return;
    }
    setResent(true);
    setWait(RESEND_COOLDOWN);
  }

  return (
    <>
      <Hero
        icon={<MailCheck className="size-7 text-primary" strokeWidth={1.5} />}
        title="Revisa tu correo"
      >
        Si hay una cuenta con este correo, te llegará un enlace en unos minutos:
        <span className="block mt-1 font-semibold text-foreground [overflow-wrap:anywhere]">
          {email}
        </span>
      </Hero>

      <ol className="space-y-3 mb-5">
        {[
          "Abre el correo de Manantial. Si no lo ves, busca en Spam o Promociones.",
          "Toca el enlace para restablecer la contraseña.",
          "Escribe tu contraseña nueva y listo.",
        ].map((text, i) => (
          <li key={i} className="flex gap-3 items-start">
            <span className="size-6 shrink-0 rounded-full bg-primary/12 text-primary text-label font-semibold grid place-items-center">
              {i + 1}
            </span>
            <span className="text-footnote text-foreground/85 leading-snug pt-0.5">{text}</span>
          </li>
        ))}
      </ol>

      {standalone && (
        <p className="text-caption text-muted-foreground text-center mb-4 leading-snug">
          El enlace puede abrirse en el navegador en vez de en la app. Está bien: crea ahí tu
          contraseña y luego entra con ella aquí.
        </p>
      )}

      {err && <ErrorText>{err}</ErrorText>}
      {resent && !err && (
        <p className="text-footnote text-success text-center">Te enviamos otro enlace.</p>
      )}

      <div className="flex flex-col gap-2 mt-3">
        <button
          type="button"
          onClick={resend}
          disabled={busy || wait > 0}
          className="raised w-full h-11 rounded-2xl text-sm font-medium disabled:opacity-60"
        >
          {busy
            ? "Enviando…"
            : wait > 0
              ? `¿No llegó? Reenviar en ${wait} s`
              : "Reenviar el correo"}
        </button>
        <button
          type="button"
          onClick={onChangeEmail}
          className="h-10 text-footnote text-muted-foreground hover:text-foreground transition"
        >
          Usar otro correo
        </button>
      </div>

      <GoogleHint setErr={setErr} />
    </>
  );
}

function NewPasswordStep({
  email,
  onDone,
}: {
  email: string | undefined;
  onDone: (hasGoogle: boolean) => void;
}) {
  const [pass, setPass] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const short = pass.length > 0 && pass.length < 6;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pass.length < 6) {
      setErr("La contraseña debe tener al menos 6 caracteres.");
      return;
    }
    setErr(null);
    setBusy(true);
    const { data, error } = await supabase.auth.updateUser({ password: pass });
    setBusy(false);
    if (error) {
      setErr(authErrorMessage(error));
      return;
    }
    const hasGoogle = !!data.user?.identities?.some((i) => i.provider === "google");
    onDone(hasGoogle);
  }

  return (
    <>
      <Hero
        icon={<Lock className="size-7 text-primary" strokeWidth={1.5} />}
        title="Tu contraseña nueva"
      >
        {email ? (
          <>
            Para la cuenta
            <span className="block mt-1 font-semibold text-foreground [overflow-wrap:anywhere]">
              {email}
            </span>
          </>
        ) : (
          "Elige una que puedas recordar."
        )}
      </Hero>
      <form onSubmit={submit} className="space-y-3">
        <div className="relative">
          <Lock className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <input
            type={show ? "text" : "password"}
            required
            autoFocus
            autoComplete="new-password"
            value={pass}
            onChange={(e) => setPass(e.target.value)}
            placeholder="Contraseña nueva"
            className={`${FIELD} pr-11`}
          />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-label={show ? "Ocultar contraseña" : "Mostrar contraseña"}
            className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-muted-foreground hover:text-foreground transition"
          >
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        <p
          className={`text-caption text-center transition-colors ${short ? "text-warning" : "text-muted-foreground"}`}
        >
          Al menos 6 caracteres. Mejor si mezclas letras y números.
        </p>
        {err && <ErrorText>{err}</ErrorText>}
        <button
          disabled={busy}
          className="btn-tint w-full h-12 rounded-2xl font-semibold text-sm disabled:opacity-60"
        >
          {busy ? "Guardando…" : "Guardar contraseña"}
        </button>
      </form>
    </>
  );
}

function DoneStep({ hasGoogle }: { hasGoogle: boolean }) {
  const native = useIsNativeApp();
  const navigate = useNavigate();
  const standalone = typeof window !== "undefined" && isPwaStandalone();
  return (
    <>
      <div className="flex flex-col items-center mb-7 text-center">
        <div className="size-14 rounded-2xl bg-success/12 flex items-center justify-center mb-4">
          <CheckCircle2 className="size-7 text-success" strokeWidth={1.6} />
        </div>
        <h1 className="page-title-sm">¡Listo!</h1>
        <p className="text-sm text-muted-foreground mt-2 leading-relaxed text-balance">
          {hasGoogle
            ? "Tu contraseña quedó guardada. Puedes seguir entrando con Google y, desde ahora, también con tu correo y esta contraseña."
            : "Tu contraseña quedó guardada. Desde ahora entra con tu correo y esta contraseña."}
        </p>
      </div>
      <button
        type="button"
        onClick={() => navigate({ to: "/" })}
        className="btn-tint w-full h-12 rounded-2xl font-semibold text-sm flex items-center justify-center gap-2"
      >
        <Droplet className="size-4" strokeWidth={1.8} />
        Ir a Manantial
      </button>
      {!standalone && !native && (
        <p className="text-caption text-muted-foreground text-center mt-4 leading-snug">
          ¿Tienes Manantial instalado en la pantalla de inicio? Ábrelo y entra con tu correo y la
          contraseña nueva.
        </p>
      )}
    </>
  );
}

function LinkErrorStep({
  reason,
  onRetry,
}: {
  reason: "expired" | "otherBrowser";
  onRetry: () => void;
}) {
  const native = useIsNativeApp();
  return (
    <>
      <div className="flex flex-col items-center mb-6 text-center">
        <div className="size-14 rounded-2xl bg-warning/12 flex items-center justify-center mb-4">
          <Link2Off className="size-7 text-warning" strokeWidth={1.5} />
        </div>
        <h1 className="page-title-sm">Este enlace no funcionó</h1>
        <p className="text-sm text-muted-foreground mt-2 leading-relaxed text-balance">
          {reason === "otherBrowser"
            ? native
              ? "Se abrió fuera de la app desde la que lo pediste."
              : "Se abrió en un navegador distinto al que lo pidió (pasa a menudo con la app instalada, que abre los enlaces en Safari o Chrome)."
            : "Los enlaces solo sirven una vez y caducan al cabo de un rato."}
        </p>
      </div>
      <div className="callout rounded-2xl p-4 mb-5">
        <p className="text-footnote text-foreground leading-snug">
          <span className="font-semibold">Solución:</span> pide un enlace nuevo desde{" "}
          <span className="font-semibold">esta misma pantalla</span> y ábrelo en cuanto te llegue.
        </p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="btn-tint w-full h-12 rounded-2xl font-semibold text-sm"
      >
        Pedir un enlace nuevo
      </button>
    </>
  );
}
