import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Droplet, Mail, Lock, User, ArrowRight, Eye, EyeOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { useOAuthReturn } from "@/hooks/useOAuthReturn";
import { useQueryClient } from "@tanstack/react-query";
import { stashGuestSessionIfAny, claimGuestDataIfPending } from "@/lib/oauth";
import { authErrorMessage } from "@/lib/auth-errors";
import { GoogleButton } from "@/components/auth/GoogleButton";
import { LegalConsent } from "@/components/legal/LegalParts";
import { forgetAccount } from "@/lib/account-memory";
import { Segmented } from "@/components/ui/segmented";
import { authRedirectUrl } from "@/lib/native-auth";

// UNA sola pantalla de acceso con correo (nov. 2026): «Entrar · Crear cuenta»
// con un segmentado. Antes eran dos (/login y /signup) casi iguales y el Perfil
// llevaba a una u otra con botones que parecían caminos distintos. /signup
// sigue existiendo y redirige aquí con `?modo=crear`.
type Mode = "entrar" | "crear";

export const Route = createFileRoute("/login")({
  ssr: false,
  validateSearch: (s: Record<string, unknown>): { modo?: Mode } =>
    s.modo === "crear" ? { modo: "crear" } : {},
  head: () => ({ meta: [{ title: "Tu cuenta · Manantial" }] }),
  component: AccessPage,
});

const FIELD =
  "w-full h-12 pl-11 rounded-2xl bg-secondary/60 ring-1 ring-border focus:ring-primary outline-none text-base transition";

function AccessPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const { session, loading } = useSession();
  const isGuest = session?.user?.is_anonymous === true;
  const qc = useQueryClient();
  const [mode, setMode] = useState<Mode>(search.modo ?? "entrar");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Correo o contraseña no coinciden: puede ser una cuenta de Google (sin
  // contraseña). Se muestran las dos salidas como botones, no en un párrafo.
  const [badLogin, setBadLogin] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  // Correo pendiente de confirmar: habilita el reenvío. `resendType` distingue
  // el alta normal (signup) de la conversión de invitado (email_change).
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [resendType, setResendType] = useState<"signup" | "email_change">("signup");
  const [resending, setResending] = useState(false);

  useOAuthReturn();

  useEffect(() => {
    if (!loading && session && !session.user.is_anonymous) navigate({ to: "/" });
  }, [session, loading, navigate]);

  function changeMode(m: Mode) {
    setMode(m);
    setError(null);
    setInfo(null);
    setPendingEmail(null);
    setBadLogin(false);
    navigate({ to: "/login", search: m === "crear" ? { modo: "crear" } : {}, replace: true });
  }

  async function signIn() {
    // Si se entra desde una sesión de invitado, su progreso se traslada a la
    // cuenta al terminar (igual que con Google).
    await stashGuestSessionIfAny();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (!error && (await claimGuestDataIfPending())) qc.invalidateQueries();
    setSubmitting(false);
    if (error) {
      // Credenciales inválidas es también lo que devuelve Supabase cuando la
      // cuenta existe pero se creó con Google (no tiene contraseña). No se puede
      // saber con certeza (Supabase no revela qué correos existen), así que se
      // dan las dos salidas posibles.
      const invalid =
        error.code === "invalid_credentials" || /invalid login credentials/i.test(error.message);
      setBadLogin(invalid);
      setError(authErrorMessage(error));
    } else navigate({ to: "/" });
  }

  async function signUp() {
    const emailRedirectTo = authRedirectUrl("/auth/callback");

    // Sesión de invitado: se convierte el usuario anónimo en cuenta real
    // (mismo id → conserva favoritos, racha y logros) en vez de crear otro.
    if (isGuest && session) {
      const { data, error } = await supabase.auth.updateUser(
        { email, password, data: { display_name: name } },
        { emailRedirectTo },
      );
      if (!error && name.trim()) {
        // El perfil ya existe (lo creó el trigger al entrar como invitado),
        // así que el nombre se escribe aparte.
        await supabase
          .from("profiles")
          .update({ display_name: name.trim() })
          .eq("id", session.user.id);
      }
      setSubmitting(false);
      if (error) {
        setError(authErrorMessage(error));
        return;
      }
      // Confirmación de correo desactivada en Supabase: el correo queda
      // vinculado al instante y el invitado ya es cuenta real.
      if (data.user && data.user.is_anonymous === false) {
        navigate({ to: "/" });
        return;
      }
      setPendingEmail(email);
      setResendType("email_change");
      setInfo(
        "Te enviamos un correo para confirmar tu cuenta. Mientras tanto sigue usando esta sesión: tu progreso se conservará al confirmar.",
      );
      return;
    }

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { display_name: name }, emailRedirectTo },
    });
    setSubmitting(false);
    if (error) {
      setError(authErrorMessage(error));
      return;
    }
    // Confirmación de correo desactivada: signUp ya devuelve sesión activa.
    if (data.session) {
      navigate({ to: "/" });
      return;
    }
    setPendingEmail(email);
    setResendType("signup");
    setInfo("Revisa tu correo para confirmar tu cuenta.");
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setInfo(null);
    setPendingEmail(null);
    setBadLogin(false);
    if (mode === "crear") await signUp();
    else await signIn();
  }

  async function onResend() {
    if (!pendingEmail) return;
    setResending(true);
    setError(null);
    const { error } = await supabase.auth.resend({
      type: resendType,
      email: pendingEmail,
      options: { emailRedirectTo: authRedirectUrl("/auth/callback") },
    });
    setResending(false);
    if (error) setError(authErrorMessage(error));
    else setInfo("Te reenviamos el correo de confirmación. Revisa también la carpeta de spam.");
  }

  // La cuenta es opcional: seguir sin ella NO crea nada. El invitado se crea
  // solo cuando la persona guarde algo (ver src/lib/guest.ts).
  function onSkip() {
    forgetAccount();
    navigate({ to: "/" });
  }

  const creating = mode === "crear";

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-6 theme-fade">
      <div className="w-full max-w-sm animate-float-up">
        <div className="flex flex-col items-center mb-7">
          <div className="size-14 rounded-2xl bg-primary/10 flex items-center justify-center mb-4">
            <Droplet className="size-7 text-primary" strokeWidth={1.5} />
          </div>
          <h1 className="page-title-sm">Manantial</h1>
          <p className="text-sm text-muted-foreground mt-2 text-center">
            {creating
              ? "Tu racha, favoritos y notas te seguirán a cualquier teléfono."
              : "Bienvenido de nuevo."}
          </p>
          {creating && isGuest && (
            <p className="text-xs text-primary text-center mt-2 px-4">
              Conservarás lo que ya guardaste en este teléfono.
            </p>
          )}
        </div>

        <Segmented
          className="mb-4"
          label="Acceso"
          value={mode}
          onChange={changeMode}
          options={[
            { id: "entrar", label: "Entrar" },
            { id: "crear", label: "Crear cuenta" },
          ]}
        />

        <form onSubmit={onSubmit} className="space-y-3">
          {creating && (
            <div className="relative">
              <User className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Tu nombre"
                autoComplete="name"
                className={`${FIELD} pr-4`}
              />
            </div>
          )}
          <div className="relative">
            <Mail className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tu@correo.com"
              autoComplete="email"
              className={`${FIELD} pr-4`}
            />
          </div>
          <div className="relative">
            <Lock className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <input
              type={showPassword ? "text" : "password"}
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Contraseña"
              autoComplete={creating ? "new-password" : "current-password"}
              className={`${FIELD} pr-11`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-muted-foreground hover:text-foreground transition"
            >
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>

          {error && !badLogin && (
            <p role="alert" className="text-footnote text-destructive text-center leading-snug">
              {error}
            </p>
          )}
          {badLogin && (
            <div role="alert" className="callout rounded-2xl p-4 text-left">
              <p className="text-footnote font-semibold text-foreground">
                El correo o la contraseña no coinciden
              </p>
              <p className="text-footnote text-muted-foreground mt-1 leading-snug">
                Si creaste tu cuenta con Google, no tienes contraseña: entra con Google. Si no la
                recuerdas, crea una nueva.
              </p>
              <div className="grid grid-cols-2 gap-2 mt-3">
                <GoogleButton
                  className="h-10 text-footnote"
                  label="Entrar con Google"
                  onError={setError}
                />
                <Link
                  to="/reset-password"
                  search={email.trim() ? { email: email.trim() } : {}}
                  className="raised h-10 rounded-2xl text-footnote font-medium grid place-items-center"
                >
                  Crear contraseña
                </Link>
              </div>
            </div>
          )}
          {info && <p className="text-xs text-primary text-center">{info}</p>}
          {pendingEmail && (
            <button
              type="button"
              onClick={onResend}
              disabled={resending}
              className="w-full text-xs text-primary font-medium hover:opacity-80 transition disabled:opacity-50"
            >
              {resending ? "Reenviando…" : "¿No te llegó? Reenviar correo"}
            </button>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="btn-tint w-full h-12 rounded-2xl font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {submitting ? (
              creating ? (
                "Creando…"
              ) : (
                "Entrando…"
              )
            ) : creating ? (
              "Crear cuenta"
            ) : (
              <>
                Entrar <ArrowRight className="size-4" />
              </>
            )}
          </button>
        </form>

        {!creating && (
          <p className="text-center text-xs text-muted-foreground mt-3">
            <Link
              to="/reset-password"
              search={email.trim() ? { email: email.trim() } : {}}
              className="hover:text-foreground"
            >
              ¿Olvidaste tu contraseña?
            </Link>
          </p>
        )}

        <div className="flex items-center gap-3 my-5">
          <div className="h-px flex-1 bg-border" />
          <span className="text-2xs uppercase tracking-wider text-muted-foreground">o</span>
          <div className="h-px flex-1 bg-border" />
        </div>

        <GoogleButton onError={setError} />
        <p className="text-center text-caption text-muted-foreground mt-2">
          Sirve para entrar o para crear tu cuenta.
        </p>

        <button
          onClick={onSkip}
          className="w-full h-10 rounded-2xl text-muted-foreground font-medium text-xs hover:text-foreground transition mt-3"
        >
          Seguir sin cuenta
        </button>
        <LegalConsent className="mt-4" />
      </div>
    </div>
  );
}
