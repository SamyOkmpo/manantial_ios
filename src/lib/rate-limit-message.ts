// Errores por límite de uso (rate-limit.server.ts): llegan al cliente como un
// Error cuyo texto empieza por esta marca. Archivo sin dependencias del
// servidor: lo importa también la interfaz.

/** Marca de los errores por límite. */
export const RATE_LIMIT_TAG = "[límite]";

/** Mensaje en español para mostrar (sin la marca), o null si no es un límite. */
export function rateLimitMessage(err: unknown): string | null {
  const msg = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  return msg.startsWith(RATE_LIMIT_TAG) ? msg.slice(RATE_LIMIT_TAG.length).trim() : null;
}
