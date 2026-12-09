import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, MessageSquare } from "lucide-react";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { markFeedbackSeen, readFeedbackSeen } from "@/components/admin/alerts";

const db = supabase as any;

export const Route = createFileRoute("/admin/sugerencias")({
  head: () => ({ meta: [{ title: "Sugerencias · Admin" }] }),
  component: FeedbackPage,
});

type Feedback = {
  id: string;
  user_id: string | null;
  message: string;
  contact: string | null;
  created_at: string;
};

/** Lo que llega desde Perfil → Manantial → «Enviar una sugerencia» (tabla
 *  app_feedback, 20261110121000). Solo los admins pueden leerlo y borrarlo. */
function FeedbackPage() {
  const qc = useQueryClient();
  const listQ = useQuery({
    queryKey: ["admin-feedback"],
    queryFn: async () => {
      const { data, error } = await db
        .from("app_feedback")
        .select("id, user_id, message, contact, created_at")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as Feedback[];
    },
  });
  const del = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("app_feedback").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-feedback"] });
      qc.invalidateQueries({ queryKey: ["admin-feedback-dates"] });
    },
  });
  // Hasta dónde se había leído al entrar: lo posterior se marca «Nueva». Al
  // cargar la lista se dan todas por leídas (se apaga la placa de la barra).
  const [seenBefore] = useState(() => {
    const seen = readFeedbackSeen();
    return seen ? Date.parse(seen) : 0;
  });
  const loaded = !!listQ.data;
  useEffect(() => {
    if (loaded) markFeedbackSeen();
  }, [loaded]);

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h2 className="font-display italic text-2xl text-foreground">Sugerencias</h2>
        {listQ.data && (
          <span className="text-footnote text-muted-foreground">{listQ.data.length}</span>
        )}
      </div>
      {listQ.isLoading && <div className="text-sm text-muted-foreground">Cargando…</div>}
      {listQ.isError && (
        <div className="text-sm text-destructive">
          No se pudieron cargar (¿ya se aplicó la migración?).
        </div>
      )}
      {listQ.data?.length === 0 && (
        <div className="rounded-2xl ring-1 ring-border bg-card p-6 text-center text-footnote text-muted-foreground">
          <MessageSquare className="size-6 mx-auto mb-2 opacity-50" />
          Aún no hay sugerencias.
        </div>
      )}
      <div className="flex flex-col gap-3">
        {listQ.data?.map((f) => (
          <article key={f.id} className="rounded-2xl ring-1 ring-border bg-card p-4">
            {Date.parse(f.created_at) > seenBefore && (
              <span className="inline-block mb-2 text-2xs font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                Nueva
              </span>
            )}
            <p className="text-body-sm text-foreground whitespace-pre-wrap break-words">
              {f.message}
            </p>
            <div className="mt-3 flex items-center gap-2 text-caption text-muted-foreground">
              <span>
                {new Date(f.created_at).toLocaleString("es", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </span>
              {f.contact && <span className="truncate">· {f.contact}</span>}
              {!f.user_id && <span>· sin cuenta</span>}
              <button
                type="button"
                onClick={() => {
                  if (confirm("¿Borrar esta sugerencia?")) del.mutate(f.id);
                }}
                aria-label="Borrar sugerencia"
                className="ml-auto p-1.5 rounded-lg hover:bg-destructive/10 hover:text-destructive transition"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
