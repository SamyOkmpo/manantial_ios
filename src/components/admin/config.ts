import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

/** Guarda pares clave/valor en `app_config`. Pasar SOLO las claves de la
 *  página: guardar todas pisaba lo cambiado desde otra sección. */
export async function saveConfigKeys(pairs: { key: string; value: string }[]) {
  if (pairs.length === 0) return;
  const now = new Date().toISOString();
  const { error } = await db.from("app_config").upsert(
    pairs.map((p) => ({ key: p.key, value: p.value, updated_at: now })),
    { onConflict: "key" },
  );
  if (error) throw error;
}
