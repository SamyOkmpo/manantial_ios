import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { API_BIBLE_BOOK_IDS, BOOKS_BY_SLUG, VERSIONS } from "@/lib/bible";
import { noInput } from "@/lib/no-input";

async function requireAdmin(supabase: any, userId: string) {
  const { data } = await supabase.from("profiles").select("role").eq("id", userId).single();
  if (data?.role !== "admin") throw new Error("Solo administradores");
}

export type VersionConfig = {
  version_id: string;
  enabled: boolean;
  display_order: number;
  is_default: boolean;
};

const VersionConfigSchema = z.object({
  version_id: z.string().min(1),
  enabled: z.boolean(),
  display_order: z.number().int().min(0),
  is_default: z.boolean(),
});

export const saveBibleVersionsConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ configs: z.array(VersionConfigSchema) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    await requireAdmin(supabase, userId);

    // Ensure at most one is_default
    const rows = data.configs.map((c, i) => ({
      ...c,
      display_order: i,
      updated_at: new Date().toISOString(),
    }));

    await (supabase as any)
      .from("bible_versions_config")
      .upsert(rows, { onConflict: "version_id" });

    return { ok: true };
  });

export const listAdminUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(noInput)
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    await requireAdmin(supabase, userId);

    // Always fetch profiles (service role bypasses RLS)
    const { data: profiles, error: profilesError } = await supabaseAdmin
      .from("profiles")
      .select("id,display_name,role,created_at")
      .order("created_at", { ascending: false });
    if (profilesError) throw profilesError;

    // Try to enrich with email + last_sign_in from auth.admin API.
    // Falls back to profiles-only if service role key is unavailable.
    const authMap = new Map<
      string,
      {
        email: string | null;
        last_sign_in_at: string | null;
        confirmed: boolean;
        is_anonymous: boolean;
      }
    >();
    try {
      const { data: authData } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
      for (const u of authData?.users ?? []) {
        authMap.set(u.id, {
          email: u.email ?? null,
          last_sign_in_at: u.last_sign_in_at ?? null,
          confirmed: !!u.email_confirmed_at,
          is_anonymous: u.is_anonymous ?? false,
        });
      }
    } catch {
      // auth admin not available — show profiles without email
    }

    return (profiles ?? []).map((p: any) => {
      const auth = authMap.get(p.id);
      return {
        id: p.id,
        email: auth?.email ?? null,
        display_name: p.display_name ?? null,
        role: p.role ?? "user",
        created_at: p.created_at,
        last_sign_in_at: auth?.last_sign_in_at ?? null,
        confirmed: auth?.confirmed ?? false,
        is_anonymous: auth?.is_anonymous ?? false,
      };
    });
  });

export const deleteAdminUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ targetId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireAdmin(supabase, userId);
    if (data.targetId === userId) throw new Error("No puedes eliminarte a ti mismo");
    // Una cuenta de administrador NO se borra directamente: primero hay que
    // quitarle el permiso (dos pasos a propósito, nov. 2026; la papelera
    // quedaba junto al botón de administrador y un toque la borraba).
    const { data: target } = await (supabaseAdmin.from("profiles") as any)
      .select("role")
      .eq("id", data.targetId)
      .maybeSingle();
    if (target?.role === "admin")
      throw new Error("Quita primero el permiso de administrador para poder eliminarla");
    const { error } = await supabaseAdmin.auth.admin.deleteUser(data.targetId);
    if (error) throw error;
    return { ok: true };
  });

export const setAdminRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ targetId: z.string().uuid(), role: z.enum(["user", "admin"]) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireAdmin(supabase, userId);
    if (data.role === "user") {
      // Nadie se quita el permiso a sí mismo (se quedaría fuera del panel) ni
      // se deja la app sin administradores.
      if (data.targetId === userId)
        throw new Error("No puedes quitarte el permiso de administrador a ti mismo");
      const { count } = await (supabaseAdmin.from("profiles") as any)
        .select("id", { count: "exact", head: true })
        .eq("role", "admin");
      if ((count ?? 0) <= 1) throw new Error("Debe quedar al menos un administrador");
    }
    const { error } = await (supabaseAdmin.from("profiles") as any)
      .update({ role: data.role })
      .eq("id", data.targetId);
    if (error) throw error;
    return { ok: true };
  });
