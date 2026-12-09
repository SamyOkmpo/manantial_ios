import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { noInput } from "@/lib/no-input";

/**
 * Suma segundos de lectura real al contador global del usuario y devuelve el
 * nuevo total. El cliente (useReadingTimer) mide solo el tiempo en primer plano
 * con interacción reciente y lo envía en lotes; la RPC add_reading_time hace el
 * incremento atómico (con tope de 3600 s por llamada como red de seguridad).
 */
export const addReadingTime = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ seconds: z.number().int().min(1).max(3600) }).parse(d))
  .handler(async ({ data, context }): Promise<{ totalSeconds: number }> => {
    const { supabase } = context;
    const { data: total } = await (supabase as any).rpc("add_reading_time", {
      p_seconds: data.seconds,
    });
    return { totalSeconds: Number(total ?? 0) };
  });

/** Segundos totales de lectura acumulados por el usuario. */
export const getReadingTime = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(noInput)
  .handler(async ({ context }): Promise<{ totalSeconds: number }> => {
    const { supabase, userId } = context;
    const { data } = await (supabase as any)
      .from("reading_time")
      .select("total_seconds")
      .eq("user_id", userId)
      .maybeSingle();
    return { totalSeconds: Number(data?.total_seconds ?? 0) };
  });
