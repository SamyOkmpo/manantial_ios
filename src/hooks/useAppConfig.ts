import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type AppConfig = {
  banner_enabled: boolean;
  banner_text: string;
  ai_enabled: boolean;
  /** Días sin devocional nuevo: mostrar uno anterior "de repaso" (rotando). */
  devotionals_repeat: boolean;
  community_contact_email: string;
};

const PUBLIC_KEYS = [
  "banner_enabled",
  "banner_text",
  "ai_enabled",
  "devotionals_repeat",
  "community_contact_email",
];

async function fetchPublicConfig(): Promise<AppConfig> {
  const { data } = await (supabase as any)
    .from("app_config")
    .select("key,value")
    .in("key", PUBLIC_KEYS);

  const map: Record<string, string> = Object.fromEntries(
    ((data as { key: string; value: string }[]) ?? []).map((r) => [r.key, r.value]),
  );

  return {
    banner_enabled: map.banner_enabled === "true",
    banner_text: map.banner_text ?? "",
    ai_enabled: map.ai_enabled !== "false",
    // Ausente = apagado: solo un "true" explícito del admin lo activa.
    devotionals_repeat: map.devotionals_repeat === "true",
    community_contact_email: map.community_contact_email ?? "",
  };
}

export function useAppConfig() {
  return useQuery<AppConfig>({
    queryKey: ["public-app-config"],
    queryFn: fetchPublicConfig,
    // El banner/flags cambian rara vez; 30 s de staleTime hacía que cada
    // cambio de foco volviera a pedir la config a Supabase.
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}
