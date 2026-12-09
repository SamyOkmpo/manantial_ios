// Mensajes de error de acceso (Supabase Auth) en español sencillo.
//
// Supabase devuelve textos en inglés y con jerga («Invalid login credentials»,
// «For security purposes, you can only request this after 47 seconds»…) que
// la app mostraba tal cual. Aquí se traducen por su `code` (y, si falta, por
// el texto). Pantalla nueva de acceso → usar `authErrorMessage`, nunca
// `error.message` directamente.

import { isNetworkError } from "@/lib/network";

type AuthLikeError = { code?: string; message?: string; status?: number } | null | undefined;

/** Segundos que pide esperar Supabase antes de volver a enviar un correo. */
export function rateLimitSeconds(error: AuthLikeError): number | null {
  const m = error?.message?.match(/after (\d+) seconds?/i);
  return m ? Number(m[1]) : null;
}

export function isRateLimited(error: AuthLikeError): boolean {
  if (!error) return false;
  return (
    error.status === 429 ||
    error.code === "over_email_send_rate_limit" ||
    error.code === "over_request_rate_limit" ||
    /rate limit|for security purposes/i.test(error.message ?? "")
  );
}

export function authErrorMessage(error: AuthLikeError): string {
  if (!error) return "";
  if (isNetworkError(error.message)) {
    return "No hay conexión. Revisa tu internet e inténtalo de nuevo.";
  }
  if (isRateLimited(error)) {
    const s = rateLimitSeconds(error);
    return s
      ? `Espera ${s} segundos antes de pedir otro correo.`
      : "Se enviaron demasiados correos seguidos. Espera unos minutos y vuelve a intentarlo.";
  }
  const msg = error.message ?? "";
  switch (error.code) {
    case "invalid_credentials":
      return "El correo o la contraseña no coinciden.";
    case "email_not_confirmed":
      return "Aún no confirmaste tu correo. Busca el mensaje que te enviamos (mira también en spam).";
    case "user_already_exists":
    case "email_exists":
      return "Ya hay una cuenta con este correo. Entra con él, o con Google si te registraste así.";
    case "weak_password":
      return "Esa contraseña es muy fácil de adivinar. Prueba con una más larga, mezclando letras y números.";
    case "same_password":
      return "Es la misma contraseña que ya tenías. Elige una distinta.";
    case "email_address_invalid":
      return "Ese correo no parece válido. Revisa que esté bien escrito.";
    case "otp_expired":
    case "flow_state_expired":
    case "flow_state_not_found":
      return "El enlace ya caducó o ya se usó. Pide uno nuevo.";
    case "pkce_code_verifier_not_found":
    case "bad_code_verifier":
      return "El enlace se abrió en otro navegador. Pide uno nuevo desde aquí.";
    case "session_not_found":
    case "refresh_token_not_found":
      return "Tu sesión terminó. Vuelve a entrar.";
    case "signup_disabled":
    case "email_provider_disabled":
      return "Ahora mismo no se pueden crear cuentas con correo. Prueba con Google.";
  }
  if (/invalid login credentials/i.test(msg)) return "El correo o la contraseña no coinciden.";
  if (/email not confirmed/i.test(msg))
    return "Aún no confirmaste tu correo. Busca el mensaje que te enviamos (mira también en spam).";
  if (/already registered|already been registered/i.test(msg))
    return "Ya hay una cuenta con este correo. Entra con él, o con Google si te registraste así.";
  if (/password should be at least|password is too short/i.test(msg))
    return "La contraseña debe tener al menos 6 caracteres.";
  if (/different from the old password/i.test(msg))
    return "Es la misma contraseña que ya tenías. Elige una distinta.";
  if (/invalid email|unable to validate email/i.test(msg))
    return "Ese correo no parece válido. Revisa que esté bien escrito.";
  return "Algo salió mal. Inténtalo de nuevo en un momento.";
}
