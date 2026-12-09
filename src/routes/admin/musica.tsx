import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Music2, RotateCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

export const Route = createFileRoute("/admin/musica")({
  head: () => ({ meta: [{ title: "Música · Admin" }] }),
  component: MusicAdminPage,
});

type Row = {
  video_id: string;
  title: string | null;
  code: number | null;
  fail_count: number;
  first_seen: string;
  last_seen: string;
};

const REASON: Record<number, string> = {
  100: "Ya no está en YouTube (eliminado o privado)",
  101: "Su dueño no deja reproducirlo fuera de YouTube",
  150: "Su dueño no deja reproducirlo fuera de YouTube",
};

const fmt = (iso: string) =>
  new Date(iso).toLocaleDateString("es", { day: "numeric", month: "short" });

/**
 * Canciones de la playlist que no se pueden oír en Manantial (tabla
 * `music_unavailable`, la llena el reproductor al fallar). Se SALTAN para
 * todos. Para limpiarlas: quitarlas de la playlist en YouTube. «Volver a
 * probar» borra la fila (si sigue fallando, se volverá a anotar sola).
 */
function MusicAdminPage() {
  const qc = useQueryClient();
  const listQ = useQuery({
    queryKey: ["admin-music-unavailable"],
    queryFn: async () => {
      const { data, error } = await db
        .from("music_unavailable")
        .select("video_id, title, code, fail_count, first_seen, last_seen")
        .order("last_seen", { ascending: false })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });
  const retry = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await db.from("music_unavailable").delete().in("video_id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-music-unavailable"] });
      qc.invalidateQueries({ queryKey: ["admin-music-unavailable-count"] });
    },
  });
  const rows = listQ.data ?? [];

  return (
    <div>
      <div className="flex items-start justify-between gap-3 mb-2">
        <h2 className="font-display italic text-2xl text-foreground">Música</h2>
        {rows.length > 1 && (
          <button
            type="button"
            onClick={() => {
              if (confirm("¿Volver a probar todas? Las que sigan fallando se anotarán solas."))
                retry.mutate(rows.map((r) => r.video_id));
            }}
            className="raised inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-label font-semibold text-primary"
          >
            <RotateCw className="size-3.5" /> Probar todas
          </button>
        )}
      </div>
      <p className="text-footnote text-muted-foreground mb-5 max-w-prose">
        Canciones de la playlist que YouTube no deja reproducir en Manantial. La app las salta para
        todos. Para quitarlas del todo, bórralas de la playlist en YouTube.
      </p>
      {listQ.isLoading && <div className="text-sm text-muted-foreground">Cargando…</div>}
      {listQ.isError && (
        <div className="text-sm text-destructive">
          No se pudo cargar (¿ya se aplicó la migración?).
        </div>
      )}
      {listQ.data && rows.length === 0 && (
        <div className="rounded-2xl ring-1 ring-border bg-card p-6 text-center text-footnote text-muted-foreground">
          <Music2 className="size-6 mx-auto mb-2 opacity-50" />
          Todas las canciones se pueden escuchar.
        </div>
      )}
      <div className="rounded-2xl ring-1 ring-border bg-card overflow-hidden divide-y divide-border/60">
        {rows.map((r) => (
          <div key={r.video_id} className="flex items-center gap-3 p-3">
            <img
              src={`https://i.ytimg.com/vi/${r.video_id}/mqdefault.jpg`}
              alt=""
              loading="lazy"
              className="aspect-video w-20 shrink-0 rounded-lg object-cover bg-muted"
            />
            <div className="min-w-0 flex-1">
              <p className="text-body-sm font-medium text-foreground truncate">
                {r.title || r.video_id}
              </p>
              <p className="text-caption text-muted-foreground">
                {(r.code !== null && REASON[r.code]) || "No se pudo reproducir"}
              </p>
              <p className="text-caption text-muted-foreground/70">
                Falló {r.fail_count} {r.fail_count === 1 ? "vez" : "veces"} · desde el{" "}
                {fmt(r.first_seen)}
              </p>
            </div>
            <div className="flex flex-col items-end gap-1.5 shrink-0">
              <a
                href={`https://www.youtube.com/watch?v=${r.video_id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-label font-semibold text-primary"
              >
                YouTube <ExternalLink className="size-3" />
              </a>
              <button
                type="button"
                onClick={() => retry.mutate([r.video_id])}
                className="text-label font-medium text-muted-foreground hover:text-foreground"
              >
                Volver a probar
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
