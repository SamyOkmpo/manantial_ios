import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Segmented } from "@/components/ui/segmented";
import {
  DevotionalEditorSheet,
  clearLocalDevotionalDraft,
} from "@/components/DevotionalEditorSheet";
import { localDayKey } from "@/lib/day";
import {
  type Devotional,
  type DevotionalStatus,
  DevotionalBadge,
  EMPTY_DEVOTIONAL,
  devotionalStatus,
  liveDevotionalId,
  toDraft,
  useDevotionalMutations,
  useDevotionals,
} from "@/components/admin/devotionals";

const db = supabase as any;

export const Route = createFileRoute("/admin/devocionales")({
  head: () => ({ meta: [{ title: "Devocionales · Admin · Manantial" }] }),
  component: AdminDevocionales,
});

type Status = DevotionalStatus;
type Filter = "all" | "scheduled" | "draft" | "archived";

const PAST_PAGE = 15;

function AdminDevocionales() {
  const [editor, setEditor] = useState<{ devo: Devotional | null } | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [pastShown, setPastShown] = useState(PAST_PAGE);

  const listQ = useDevotionals();
  const { saveMut, deleteMut, toggleMut } = useDevotionalMutations({
    onSaved: () => setEditor(null),
    onDeleted: () => setDeleteId(null),
  });

  const today = localDayKey();
  const list = useMemo(() => listQ.data ?? [], [listQ.data]);
  const liveId = liveDevotionalId(list, today);

  const groups = useMemo(() => {
    const q = normalize(query);
    const match = (d: Devotional) => !q || normalize(`${d.title} ${d.scripture_ref}`).includes(q);
    const by: Record<Status, Devotional[]> = { live: [], scheduled: [], draft: [], archived: [] };
    for (const d of list) if (match(d)) by[devotionalStatus(d, liveId, today)].push(d);
    by.scheduled.sort((a, b) => a.published_date!.localeCompare(b.published_date!));
    by.draft.sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""));
    by.archived.sort((a, b) => (b.published_date ?? "").localeCompare(a.published_date ?? ""));
    return by;
  }, [list, query, liveId, today]);

  const sections = (
    [
      { status: "live", title: "Hoy en Inicio" },
      { status: "scheduled", title: "Próximos" },
      { status: "draft", title: "Borradores" },
      { status: "archived", title: "Anteriores" },
    ] as const
  ).filter(
    (s) =>
      filter === "all" || s.status === filter || (filter === "scheduled" && s.status === "live"),
  );
  const nothing = sections.every((s) => groups[s.status].length === 0);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display italic text-2xl text-foreground">Devocionales</h2>
        <Button size="sm" onClick={() => setEditor({ devo: null })}>
          <Plus /> Nuevo
        </Button>
      </div>

      <RepeatSetting />

      <div className="space-y-2.5">
        <label className="relative block">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground/60 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por título o cita"
            aria-label="Buscar devocionales"
            className="field-sunken w-full h-10 rounded-xl pl-9 pr-3 text-sm text-foreground"
          />
        </label>
        <Segmented
          label="Mostrar"
          size="sm"
          value={filter}
          onChange={setFilter}
          options={[
            { id: "all", label: "Todos" },
            { id: "scheduled", label: "Próximos" },
            { id: "draft", label: "Borradores" },
            { id: "archived", label: "Anteriores" },
          ]}
        />
      </div>

      {listQ.isLoading && <p className="text-sm text-muted-foreground">Cargando…</p>}
      {listQ.isError && (
        <p className="text-sm text-muted-foreground">No se pudieron cargar los devocionales.</p>
      )}

      {sections.map(({ status, title }) => {
        const all = groups[status];
        if (all.length === 0) return null;
        const items = status === "archived" ? all.slice(0, pastShown) : all;
        return (
          <section key={status}>
            <h3 className="px-1 mb-1.5 text-caption uppercase tracking-label font-semibold text-muted-foreground">
              {title}
              {status !== "live" && ` · ${all.length}`}
            </h3>
            <div className="rounded-2xl bg-card ring-1 ring-border overflow-hidden divide-y divide-border/60">
              {items.map((d) => (
                <DevoRow
                  key={d.id}
                  d={d}
                  status={status}
                  today={today}
                  onOpen={() => setEditor({ devo: d })}
                  onToggle={() => toggleMut.mutate(d)}
                />
              ))}
            </div>
            {status === "archived" && all.length > pastShown && (
              <button
                onClick={() => setPastShown((n) => n + PAST_PAGE)}
                className="mt-2 w-full text-center text-label font-medium text-primary py-2"
              >
                Ver más ({all.length - pastShown})
              </button>
            )}
          </section>
        );
      })}

      {!listQ.isLoading && !listQ.isError && nothing && (
        <div className="rounded-2xl bg-muted/30 ring-1 ring-border p-8 text-center text-sm text-muted-foreground">
          {query ? `Ningún devocional coincide con «${query}».` : "Aún no hay devocionales aquí."}
        </div>
      )}

      {editor && (
        <DevotionalEditorSheet
          key={editor.devo?.id ?? "new"}
          editing={!!editor.devo}
          initial={editor.devo ? toDraft(editor.devo) : EMPTY_DEVOTIONAL}
          saving={saveMut.isPending}
          saveError={saveMut.isError}
          occupiedDays={list
            .filter((d) => d.published_date && d.id !== editor.devo?.id)
            .map((d) => ({ date: d.published_date!, title: d.title, id: d.id }))}
          onClose={() => setEditor(null)}
          onDelete={
            editor.devo
              ? () => {
                  setDeleteId(editor.devo!.id);
                  setEditor(null);
                }
              : undefined
          }
          onSave={(draft) =>
            editor.devo
              ? saveMut.mutate({ ...draft, id: editor.devo.id })
              : saveMut.mutate(draft, { onSuccess: clearLocalDevotionalDraft })
          }
        />
      )}

      <Dialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>¿Eliminar devocional?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">No se puede deshacer.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteId(null)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteId && deleteMut.mutate(deleteId)}
              disabled={deleteMut.isPending}
            >
              {deleteMut.isPending ? "Eliminando…" : "Eliminar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DevoRow({
  d,
  status,
  today,
  onOpen,
  onToggle,
}: {
  d: Devotional;
  status: Status;
  today: string;
  onOpen: () => void;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center gap-1 pl-4 pr-2 py-2.5">
      <button onClick={onOpen} className="flex-1 min-w-0 text-left py-0.5">
        <p
          className={
            "text-sm truncate " +
            (status === "archived" ? "text-muted-foreground" : "font-medium text-foreground")
          }
        >
          {d.title}
        </p>
        <div className="flex items-center gap-2 mt-1 min-w-0">
          <DevotionalBadge d={d} status={status} today={today} />
          {d.hidden_in_community && <Badge variant="outline">Fuera de Contenido</Badge>}
          {d.scripture_ref && (
            <span className="text-caption text-muted-foreground truncate">{d.scripture_ref}</span>
          )}
        </div>
      </button>
      {/* Una acción con NOMBRE y solo donde tiene sentido (antes un ojo que
          mostraba la acción, no el estado, y confundía). Programados y
          anteriores no llevan: salen solos en su fecha. Eliminar, dentro de
          la edición. */}
      {status === "live" ? (
        <Button size="sm" variant="outline" className="shrink-0" onClick={onToggle}>
          Quitar de Inicio
        </Button>
      ) : status === "archived" && d.published_date === today ? (
        // Deshacer un «Quitar de Inicio» del mismo día.
        <Button size="sm" variant="outline" className="shrink-0" onClick={onToggle}>
          Volver a Inicio
        </Button>
      ) : status === "draft" ? (
        <Button size="sm" variant="outline" className="shrink-0" onClick={onToggle}>
          Publicar hoy
        </Button>
      ) : null}
    </div>
  );
}

// ── Repaso (clave de app_config; se guarda al tocarla) ──────────────────────
function RepeatSetting() {
  const qc = useQueryClient();
  const cfgQ = useQuery({
    queryKey: ["admin-devotional-home-config"],
    queryFn: async () => {
      const { data, error } = await db
        .from("app_config")
        .select("value")
        .eq("key", "devotionals_repeat")
        .maybeSingle();
      if (error) throw error;
      return (data?.value as string | undefined) ?? null;
    },
  });
  // Ausente = apagado (igual que useAppConfig).
  const repeat = cfgQ.data === "true";

  const saveMut = useMutation({
    mutationFn: async (value: boolean) => {
      const { error } = await db
        .from("app_config")
        .upsert(
          { key: "devotionals_repeat", value: String(value), updated_at: new Date().toISOString() },
          { onConflict: "key" },
        );
      if (error) throw error;
    },
    onMutate: (value) => {
      qc.setQueryData(["admin-devotional-home-config"], String(value));
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["admin-devotional-home-config"] });
      qc.invalidateQueries({ queryKey: ["app-config"] });
      qc.invalidateQueries({ queryKey: ["public-app-config"] });
      qc.invalidateQueries({ queryKey: ["today-devotional"] });
    },
  });

  return (
    <label className="flex items-center gap-3 rounded-2xl bg-card ring-1 ring-border px-4 py-3 cursor-pointer">
      <span className="flex-1 min-w-0">
        <span className="block text-sm text-foreground">Repasar los anteriores</span>
        <span className="block text-caption text-muted-foreground">
          {saveMut.isError
            ? "No se pudo guardar. Inténtalo de nuevo."
            : "Los días sin devocional nuevo sale uno ya publicado."}
        </span>
      </span>
      <Switch
        checked={repeat}
        disabled={cfgQ.isLoading}
        onCheckedChange={(v) => saveMut.mutate(v)}
        aria-label="Repasar los anteriores"
      />
    </label>
  );
}

function normalize(s: string) {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
}
