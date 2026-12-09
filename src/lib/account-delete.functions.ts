import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { noInput } from "@/lib/no-input";

/**
 * Perfil → «Eliminar cuenta»: borra DE VERDAD la cuenta de quien llama (antes
 * solo cerraba la sesión). Solo puede borrarse a sí mismo: el id sale del
 * token verificado, nunca del cliente. Primero la foto de perfil (Storage no
 * se borra en cascada) y luego el usuario de auth; sus datos (racha,
 * favoritos, notas…) se van con él por las claves foráneas `on delete cascade`,
 * igual que al borrar un usuario desde /admin/usuarios.
 */
export const deleteMyAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(noInput)
  .handler(async ({ context }): Promise<{ ok: true }> => {
    const { userId } = context;
    try {
      const bucket = supabaseAdmin.storage.from("Avatars");
      const { data: files } = await bucket.list(userId);
      if (files?.length) await bucket.remove(files.map((f) => `${userId}/${f.name}`));
    } catch {
      /* sin foto o Storage caído: no impide borrar la cuenta */
    }
    const { error } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
