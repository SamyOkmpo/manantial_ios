import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";

/**
 * Reclama (fusiona) el progreso de una sesión de INVITADO hacia la cuenta real
 * que acaba de iniciar sesión. Hace falta porque enlazar Google desde invitado
 * (src/lib/oauth.ts → linkIdentity) sólo conserva el mismo id cuando en Supabase
 * está activado "Enable manual linking"; si no, signInWithOAuth crea una cuenta
 * NUEVA y la racha, los logros y los favoritos del invitado quedan huérfanos.
 *
 * Seguridad: el llamante demuestra que era dueño de la sesión de invitado
 * entregando su refresh_token, que aquí se canjea en un cliente aislado para
 * obtener el id anónimo de origen. La RPC (service_role) rechaza cualquier
 * origen que no sea anónimo, así que nadie puede reclamar los datos de otra
 * cuenta real aunque adivine su id.
 */
export const claimGuestData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ guestRefreshToken: z.string().min(1) }).parse(d))
  .handler(async ({ data, context }): Promise<{ merged: boolean; reason?: string }> => {
    const { userId } = context; // cuenta destino: la real que hizo la petición

    const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
    const KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
    if (!SUPABASE_URL || !KEY) return { merged: false, reason: "config" };

    // Cliente aislado (sin persistencia) sólo para verificar la propiedad de la
    // sesión de invitado: canjear el refresh_token prueba que el llamante la
    // tenía y nos da su id + is_anonymous sin confiar en ningún dato del cliente.
    const verifier = createClient<Database>(SUPABASE_URL, KEY, {
      auth: { persistSession: false, autoRefreshToken: false, storage: undefined },
    });
    const { data: refreshed, error } = await verifier.auth.refreshSession({
      refresh_token: data.guestRefreshToken,
    });
    const guest = refreshed?.user;
    if (error || !guest) return { merged: false, reason: "invalid-token" };
    if (guest.is_anonymous !== true) return { merged: false, reason: "not-anonymous" };
    if (guest.id === userId) return { merged: false, reason: "same-account" };

    // La RPC sólo es ejecutable por service_role (supabaseAdmin); su tipo no está
    // en el Database generado todavía, de ahí el cast.
    const { data: rpc, error: rpcErr } = await (supabaseAdmin as any).rpc(
      "claim_anonymous_user_data",
      { p_from: guest.id, p_to: userId },
    );
    if (rpcErr) return { merged: false, reason: rpcErr.message };
    const res = (rpc ?? {}) as { merged?: boolean; reason?: string };
    return { merged: res.merged ?? false, reason: res.reason };
  });
