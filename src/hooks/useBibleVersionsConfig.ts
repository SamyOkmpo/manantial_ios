import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { VERSIONS, DEFAULT_VERSION, type BibleVersionId, type VersionMeta } from "@/lib/bible";
import type { VersionConfig } from "@/lib/bible-admin.functions";

const db = supabase as any;

// Espejo en localStorage de la config del admin. Se lee de forma SÍNCRONA como
// respaldo cuando no hay red (o antes de que resuelva la query), para que el
// selector respete SIEMPRE las versiones habilitadas/orden/por defecto — sin
// depender de estar logueado ni del timing de la caché de React Query. Sin
// esto, sin conexión se caía a "todas habilitadas" y aparecían versiones
// deshabilitadas.
const LS_CONFIG = "manantial.versionsConfig";

function readCachedConfig(): VersionConfig[] | null {
  try {
    const raw = localStorage.getItem(LS_CONFIG);
    if (!raw) return null;
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as VersionConfig[]) : null;
  } catch {
    return null;
  }
}

function writeCachedConfig(config: VersionConfig[]) {
  try {
    localStorage.setItem(LS_CONFIG, JSON.stringify(config));
  } catch {
    /* sin storage */
  }
}

async function fetchVersionsConfig(): Promise<VersionConfig[]> {
  const { data, error } = await db
    .from("bible_versions_config")
    .select("version_id,enabled,display_order,is_default")
    .order("display_order", { ascending: true });
  // Supabase NO lanza sin red: devuelve `data: null` + error. Si se convertía
  // en `[]`, ese array vacío (no nulo) ganaba al espejo local y TODAS las
  // versiones salían habilitadas sin conexión. Se lanza para que la query
  // conserve el último dato bueno y se use el espejo.
  if (error) throw error;
  const config = (data ?? []) as VersionConfig[];
  // Guarda el último estado bueno para uso sin conexión.
  if (config.length > 0) writeCachedConfig(config);
  return config;
}

export type MergedVersion = VersionMeta & {
  enabled: boolean;
  display_order: number;
  is_default: boolean;
};

export function useBibleVersionsConfig() {
  const q = useQuery<VersionConfig[]>({
    queryKey: ["bible-versions-config"],
    queryFn: fetchVersionsConfig,
    // Solo cambia cuando el admin toca las versiones — no hace falta
    // re-pedirla más que de tanto en tanto.
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  // Sin datos de la query todavía (offline / primera carga) → usa el espejo
  // local si existe, para no mostrar versiones deshabilitadas.
  // Una config vacía (fallo, caché persistida de un fallo) cuenta como "sin
  // datos": la tabla siempre tiene filas.
  const dbConfig = (q.data?.length ? q.data : null) ?? readCachedConfig() ?? [];

  const merged: MergedVersion[] = VERSIONS.filter((v) => !v.upcoming)
    .map((v, i) => {
      const cfg = dbConfig.find((c) => c.version_id === v.id);
      return {
        ...v,
        enabled: cfg ? cfg.enabled : true,
        display_order: cfg ? cfg.display_order : i,
        is_default: cfg ? cfg.is_default : v.id === DEFAULT_VERSION,
      };
    })
    .sort((a, b) => a.display_order - b.display_order);

  const availableVersions = merged.filter((v) => v.enabled);

  const defaultVersion: BibleVersionId =
    (merged.find((v) => v.is_default && v.enabled)?.id as BibleVersionId) ?? DEFAULT_VERSION;

  return { merged, availableVersions, defaultVersion, isLoading: q.isLoading };
}
