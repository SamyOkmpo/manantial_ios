import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getRequest, setResponseStatus } from "@tanstack/react-start/server";
import { RATE_LIMIT_TAG } from "@/lib/rate-limit-message";

// Límites de uso que valen en Vercel (dic. 2026): el contador vive en Supabase
// (`rate_limit_hit`, migración 20261209140000), no en la memoria de la
// instancia (cada petición puede caer en otra). SOLO del servidor.
//
// Si Supabase falla o la migración aún no está, se DEJA PASAR (fail-open): un
// límite que se cae no debe dejar a nadie sin leer la Biblia.

let db: SupabaseClient | null | undefined;
function serviceDb(): SupabaseClient | null {
  if (db !== undefined) return db;
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  db = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
  return db;
}

/** Hash corto (no se guarda la IP ni el id en claro). */
async function digest(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(`manantial:${value}`);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash).slice(0, 16))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** IP del cliente según Vercel (`x-forwarded-for`: la primera es el cliente). */
export function clientIp(): string {
  const h = getRequest()?.headers;
  const raw =
    h?.get("x-vercel-forwarded-for") ||
    h?.get("x-forwarded-for") ||
    h?.get("x-real-ip") ||
    h?.get("cf-connecting-ip") ||
    "";
  return raw.split(",")[0]?.trim() || "unknown";
}

/** Cuenta un uso y dice si sigue dentro del tope (`max` por `windowSec`). */
export async function withinLimit(
  bucket: string,
  rawKey: string,
  windowSec: number,
  max: number,
): Promise<boolean> {
  const client = serviceDb();
  if (!client) return true;
  try {
    const { data, error } = await (client as any).rpc("rate_limit_hit", {
      p_bucket: bucket,
      p_key: await digest(rawKey),
      p_window: windowSec,
      p_max: max,
    });
    if (error) return true;
    return data !== false;
  } catch {
    return true;
  }
}

/** Corta la petición con 429 y un mensaje en español para mostrar tal cual. */
export function rateLimited(message: string): never {
  try {
    setResponseStatus(429);
  } catch {
    /* fuera de una petición */
  }
  throw new Error(`${RATE_LIMIT_TAG} ${message}`);
}
