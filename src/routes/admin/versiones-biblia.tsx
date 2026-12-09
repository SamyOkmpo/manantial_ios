import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useState, useEffect } from "react";
import {
  BookOpen,
  Star,
  ChevronUp,
  ChevronDown,
  Eye,
  EyeOff,
  Save,
  RotateCcw,
  Globe,
  Zap,
  Database,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { VERSIONS, LANGUAGES_BY_ID } from "@/lib/bible";
import { saveBibleVersionsConfig, type VersionConfig } from "@/lib/bible-admin.functions";

const db = supabase as any;

export const Route = createFileRoute("/admin/versiones-biblia")({
  head: () => ({ meta: [{ title: "Versiones · Admin" }] }),
  component: VersionesPage,
});

async function fetchConfig(): Promise<VersionConfig[]> {
  const { data } = await db
    .from("bible_versions_config")
    .select("version_id,enabled,display_order,is_default")
    .order("display_order", { ascending: true });
  return (data ?? []) as VersionConfig[];
}

type RowState = VersionConfig & {
  label: string;
  short: string;
  language: string;
  tag: string;
  apiSource?: string;
  canon?: string;
};

function buildRows(dbConfig: VersionConfig[]): RowState[] {
  const base = VERSIONS.filter((v) => !v.upcoming).map((v, i) => {
    const cfg = dbConfig.find((c) => c.version_id === v.id);
    return {
      version_id: v.id,
      label: v.label,
      short: v.short,
      language: v.language,
      tag: v.tag,
      apiSource: v.apiSource,
      canon: v.canon,
      enabled: cfg ? cfg.enabled : true,
      display_order: cfg ? cfg.display_order : i,
      is_default: cfg ? cfg.is_default : v.id === "vbl",
    };
  });
  return base.sort((a, b) => a.display_order - b.display_order);
}

function VersionesPage() {
  const qc = useQueryClient();
  const saveConfig = useServerFn(saveBibleVersionsConfig);
  const { data: dbConfig = [], isLoading } = useQuery({
    queryKey: ["bible-versions-config-admin"],
    queryFn: fetchConfig,
  });

  const [rows, setRows] = useState<RowState[]>([]);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setRows(buildRows(dbConfig));
  }, [dbConfig]);

  const mutation = useMutation({
    mutationFn: async () => {
      const configs: VersionConfig[] = rows.map((r, i) => ({
        version_id: r.version_id,
        enabled: r.enabled,
        display_order: i,
        is_default: r.is_default,
      }));
      await saveConfig({ data: { configs } });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bible-versions-config"] });
      qc.invalidateQueries({ queryKey: ["bible-versions-config-admin"] });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    },
  });

  function move(idx: number, dir: -1 | 1) {
    setRows((prev) => {
      const next = [...prev];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  }

  function toggle(id: string) {
    setRows((prev) => prev.map((r) => (r.version_id === id ? { ...r, enabled: !r.enabled } : r)));
  }

  function setDefault(id: string) {
    setRows((prev) => prev.map((r) => ({ ...r, is_default: r.version_id === id })));
  }

  function reset() {
    setRows(buildRows([]));
  }

  const langGroups = Array.from(new Set(rows.map((r) => r.language)));

  if (isLoading) {
    return (
      <div className="space-y-3 pt-4">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-16 bg-muted/40 rounded-2xl animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="max-w-2xl">
      <div className="flex items-center justify-between mb-1">
        <div>
          <h2 className="font-display italic text-2xl text-foreground">Versiones bíblicas</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Activa, ordena y elige la versión predeterminada para nuevos usuarios.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={reset} className="gap-1.5 shrink-0">
          <RotateCcw className="size-3.5" />
          Restaurar
        </Button>
      </div>

      <div className="mt-6 space-y-8">
        {langGroups.map((lang) => {
          const langRows = rows.filter((r) => r.language === lang);
          const langMeta = LANGUAGES_BY_ID[lang as keyof typeof LANGUAGES_BY_ID];
          return (
            <div key={lang}>
              <div className="flex items-center gap-2 mb-3">
                <Globe className="size-3.5 text-muted-foreground" />
                <span className="text-xs font-semibold uppercase tracking-label text-muted-foreground">
                  {langMeta?.flag} {langMeta?.label ?? lang}
                </span>
              </div>
              <div className="rounded-2xl ring-1 ring-border divide-y divide-border overflow-hidden">
                {langRows.map((row, groupIdx) => {
                  const globalIdx = rows.indexOf(row);
                  const isFirst = groupIdx === 0;
                  const isLast = groupIdx === langRows.length - 1;
                  return (
                    <div
                      key={row.version_id}
                      className={
                        "flex items-center gap-3 px-4 py-3 bg-card transition-colors " +
                        (!row.enabled ? "opacity-50" : "")
                      }
                    >
                      {/* Order controls */}
                      <div className="flex flex-col gap-0.5 shrink-0">
                        <button
                          onClick={() => move(globalIdx, -1)}
                          disabled={isFirst}
                          className="p-0.5 rounded hover:bg-muted disabled:opacity-20 transition-opacity"
                          aria-label="Subir"
                        >
                          <ChevronUp className="size-3.5 text-muted-foreground" />
                        </button>
                        <button
                          onClick={() => move(globalIdx, 1)}
                          disabled={isLast}
                          className="p-0.5 rounded hover:bg-muted disabled:opacity-20 transition-opacity"
                          aria-label="Bajar"
                        >
                          <ChevronDown className="size-3.5 text-muted-foreground" />
                        </button>
                      </div>

                      {/* Info */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium text-foreground truncate">
                            {row.label}
                          </span>
                          <span className="text-micro uppercase tracking-label px-1.5 py-0.5 rounded-full bg-primary/10 text-primary shrink-0">
                            {row.tag}
                          </span>
                          {row.apiSource === "apibible" && (
                            <span className="text-micro uppercase tracking-label px-1.5 py-0.5 rounded-full bg-gold/10 text-warning shrink-0 flex items-center gap-1">
                              <Zap className="size-2.5" /> API
                            </span>
                          )}
                          {!row.apiSource && (
                            <span className="text-micro uppercase tracking-label px-1.5 py-0.5 rounded-full bg-success/10 text-success shrink-0 flex items-center gap-1">
                              <Database className="size-2.5" /> Local
                            </span>
                          )}
                          {row.canon && row.canon !== "full" && (
                            <span className="text-micro uppercase tracking-label px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground shrink-0">
                              {row.canon === "nt"
                                ? "Solo NT"
                                : row.canon === "ot"
                                  ? "Solo AT"
                                  : row.canon}
                            </span>
                          )}
                        </div>
                        <div className="text-2xs text-muted-foreground font-mono mt-0.5">
                          {row.short}
                        </div>
                      </div>

                      {/* Default star */}
                      <button
                        onClick={() => setDefault(row.version_id)}
                        disabled={!row.enabled}
                        className="p-1.5 rounded-full hover:bg-muted transition-colors shrink-0 disabled:opacity-30"
                        title={
                          row.is_default
                            ? "Versión predeterminada"
                            : "Establecer como predeterminada"
                        }
                      >
                        <Star
                          className={
                            "size-4 " +
                            (row.is_default ? "fill-gold text-gold" : "text-muted-foreground")
                          }
                        />
                      </button>

                      {/* Enable toggle */}
                      <Switch
                        checked={row.enabled}
                        onCheckedChange={() => toggle(row.version_id)}
                        aria-label="Activar/desactivar versión"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-3 mt-8 pb-24">
        <Button onClick={() => mutation.mutate()} disabled={mutation.isPending}>
          <Save className="size-4 mr-2" />
          {mutation.isPending ? "Guardando…" : saved ? "¡Guardado!" : "Guardar cambios"}
        </Button>
        {mutation.isError && (
          <p className="text-xs text-destructive">
            Error al guardar. Verifica que tienes permisos de admin.
          </p>
        )}
        <p className="text-xs text-muted-foreground ml-auto">
          <Star className="size-3 inline fill-gold text-gold mr-1" />= versión predeterminada para
          nuevos usuarios
        </p>
      </div>
    </div>
  );
}
