import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Flag } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { REPORT_REASONS } from "@/lib/moderation";

const db = supabase as any;

export const Route = createFileRoute("/admin/denuncias")({
  head: () => ({ meta: [{ title: "Denuncias · Admin" }] }),
  component: ReportsPage,
});

type Report = {
  id: string;
  target_type: "comment" | "profile" | "ai_answer";
  target_id: string;
  target_user_id: string | null;
  reason: string;
  details: string | null;
  snapshot: string | null;
  context: Record<string, any> | null;
  status: "open" | "resolved" | "dismissed";
  action: "none" | "hidden" | "deleted" | "banned" | null;
  created_at: string;
  resolved_at: string | null;
  reporter: { display_name: string | null } | null;
  target_user: { display_name: string | null; banned_at: string | null } | null;
};

type Action = "dismiss" | "resolve" | "hide" | "delete" | "ban";

const TYPE_LABEL: Record<Report["target_type"], string> = {
  comment: "Comentario",
  profile: "Perfil",
  ai_answer: "Respuesta de IA",
};
const ACTION_LABEL: Record<NonNullable<Report["action"]>, string> = {
  none: "Sin cambios",
  hidden: "Ocultado",
  deleted: "Borrado",
  banned: "Autor expulsado",
};
const reasonLabel = (id: string) => REPORT_REASONS.find((r) => r.id === id)?.label ?? id;

const reportsKey = ["admin-reports"] as const;

/** Denuncias de la comunidad (migración 20261209120000). La App Store pide
 *  actuar en menos de 24 h: ocultar o borrar el contenido y, si hace falta,
 *  expulsar al autor. Cada acción cierra todas las denuncias abiertas del
 *  mismo contenido (`admin_resolve_report`). */
function ReportsPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"open" | "closed">("open");
  const listQ = useQuery({
    queryKey: [...reportsKey, tab],
    queryFn: async () => {
      let q = db
        .from("content_reports")
        .select(
          "id, target_type, target_id, target_user_id, reason, details, snapshot, context, status, action, created_at, resolved_at, reporter:profiles!content_reports_reporter_id_fkey(display_name), target_user:profiles!content_reports_target_user_id_fkey(display_name, banned_at)",
        )
        .order("created_at", { ascending: tab === "open" })
        .limit(200);
      q = tab === "open" ? q.eq("status", "open") : q.neq("status", "open");
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as Report[];
    },
  });

  const act = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: Action }) => {
      const { error } = await db.rpc("admin_resolve_report", { p_report: id, p_action: action });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Hecho");
      qc.invalidateQueries({ queryKey: reportsKey });
      qc.invalidateQueries({ queryKey: ["admin-reports-open-count"] });
      qc.invalidateQueries({ queryKey: ["community-comments"] });
    },
    onError: (e: any) => toast.error(e?.message ?? "No se pudo completar"),
  });

  const unban = useMutation({
    mutationFn: async (userId: string) => {
      const { error } = await db.rpc("admin_unban_user", { p_user: userId });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Cuenta readmitida");
      qc.invalidateQueries({ queryKey: reportsKey });
    },
  });

  function run(r: Report, action: Action) {
    const ask: Partial<Record<Action, string>> = {
      delete: "¿Borrar el comentario de forma definitiva? (y sus respuestas)",
      ban: `¿Expulsar a ${r.target_user?.display_name || "esta persona"}? No podrá comentar y se ocultarán todos sus comentarios.`,
      hide:
        r.target_type === "profile"
          ? "¿Quitar el nombre y la foto de este perfil?"
          : "¿Ocultar este comentario para todos?",
    };
    if (ask[action] && !confirm(ask[action])) return;
    act.mutate({ id: r.id, action });
  }

  const list = listQ.data ?? [];

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-display italic text-2xl text-foreground">Denuncias</h2>
        {tab === "open" && listQ.data && (
          <span className="text-footnote text-muted-foreground">{list.length} abiertas</span>
        )}
      </div>
      <p className="text-footnote text-muted-foreground mb-4">
        Revisa cada denuncia en menos de 24 h (lo exige la App Store). Quien denunció ya no ve ese
        contenido.
      </p>
      <Segmented
        className="mb-5"
        label="Estado"
        value={tab}
        onChange={setTab}
        options={[
          { id: "open", label: "Abiertas" },
          { id: "closed", label: "Resueltas" },
        ]}
      />

      {listQ.isLoading && <div className="text-sm text-muted-foreground">Cargando…</div>}
      {listQ.isError && (
        <div className="text-sm text-destructive">
          No se pudieron cargar (¿ya se aplicó la migración de moderación?).
        </div>
      )}
      {listQ.isSuccess && list.length === 0 && (
        <div className="rounded-2xl ring-1 ring-border bg-card p-6 text-center text-footnote text-muted-foreground">
          <Flag className="size-6 mx-auto mb-2 opacity-50" />
          {tab === "open" ? "No hay denuncias pendientes." : "Aún no hay denuncias resueltas."}
        </div>
      )}

      <div className="flex flex-col gap-3">
        {list.map((r) => {
          const author = r.target_user?.display_name || "Sin nombre";
          const banned = !!r.target_user?.banned_at;
          const postId = r.context?.post_id as string | undefined;
          const ageH = (Date.now() - Date.parse(r.created_at)) / 3_600_000;
          return (
            <article key={r.id} className="rounded-2xl ring-1 ring-border bg-card p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{TYPE_LABEL[r.target_type]}</Badge>
                <Badge variant="destructive">{reasonLabel(r.reason)}</Badge>
                {r.status === "open" && ageH >= 20 && (
                  <Badge variant="destructive">{Math.floor(ageH)} h sin revisar</Badge>
                )}
                {r.status !== "open" && (
                  <Badge variant="muted">
                    {r.status === "dismissed" ? "Descartada" : ACTION_LABEL[r.action ?? "none"]}
                  </Badge>
                )}
              </div>

              {r.target_type !== "ai_answer" && (
                <p className="mt-3 text-caption text-muted-foreground">
                  Autor: <span className="font-semibold text-foreground">{author}</span>
                  {banned && <span className="text-destructive"> · expulsado</span>}
                </p>
              )}
              {r.snapshot && (
                <blockquote className="mt-2 rounded-xl bg-muted/50 px-3 py-2 text-body-sm text-foreground whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
                  {r.target_type === "profile" ? `Nombre: ${r.snapshot || "(vacío)"}` : r.snapshot}
                </blockquote>
              )}
              {r.target_type === "ai_answer" && r.context && (
                <p className="mt-2 text-caption text-muted-foreground break-words">
                  {[r.context.reference, r.context.section].filter(Boolean).join(" · ")}
                </p>
              )}
              {r.details && (
                <p className="mt-2 text-footnote text-foreground/85">
                  <span className="text-muted-foreground">Detalle: </span>
                  {r.details}
                </p>
              )}
              <p className="mt-2 text-caption text-muted-foreground">
                Denunció {r.reporter?.display_name || "alguien"} ·{" "}
                {new Date(r.created_at).toLocaleString("es", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
                {r.target_type === "comment" && postId && (
                  <>
                    {" · "}
                    <Link
                      to="/comunidad"
                      search={{ post: postId, c: r.target_id }}
                      className="text-primary font-medium"
                    >
                      Ver en Contenido
                    </Link>
                  </>
                )}
              </p>

              {r.status === "open" ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {r.target_type === "comment" && (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => run(r, "hide")}>
                        Ocultar
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => run(r, "delete")}>
                        Borrar
                      </Button>
                    </>
                  )}
                  {r.target_type === "profile" && (
                    <Button size="sm" variant="secondary" onClick={() => run(r, "hide")}>
                      Quitar nombre y foto
                    </Button>
                  )}
                  {r.target_type !== "ai_answer" && r.target_user_id && !banned && (
                    <Button size="sm" variant="destructive" onClick={() => run(r, "ban")}>
                      Expulsar autor
                    </Button>
                  )}
                  {r.target_type === "ai_answer" && (
                    <Button size="sm" variant="secondary" onClick={() => run(r, "resolve")}>
                      Revisada
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => run(r, "dismiss")}>
                    Descartar
                  </Button>
                </div>
              ) : (
                banned &&
                r.target_user_id && (
                  <div className="mt-3">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        if (confirm(`¿Readmitir a ${author}? Podrá volver a comentar.`))
                          unban.mutate(r.target_user_id!);
                      }}
                    >
                      Readmitir
                    </Button>
                  </div>
                )
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
