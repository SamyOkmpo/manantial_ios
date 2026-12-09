import { createStart, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";
import { resilientFetch } from "@/lib/network";
import { isNativeApp, resolveApiUrl } from "@/lib/native";

const baseServerFnFetch = resilientFetch(25_000);
const serverFnFetch: typeof fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  if (isNativeApp() && typeof input === "string" && input.startsWith("/")) {
    return baseServerFnFetch(resolveApiUrl(input), init);
  }
  return baseServerFnFetch(input, init);
}) as typeof fetch;

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

export const startInstance = createStart(() => ({
  requestMiddleware: [errorMiddleware],
  functionMiddleware: [attachSupabaseAuth],
  // Llamadas a funciones del servidor: sin conexión fallan al instante y con
  // una red que no responde, a los 25 s (antes esperaban sin fin y nada caía a
  // las colas sin conexión). La IA de Explorar pasa su propio fetch (tarda más).
  serverFns: { fetch: serverFnFetch },
}));
