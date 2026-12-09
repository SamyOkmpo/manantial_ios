import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useState } from "react";
import { Plus, Pencil, Trash2, Star, StarOff, ToggleLeft, ToggleRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";

const db = supabase as any;

export const Route = createFileRoute("/admin/planes")({
  head: () => ({ meta: [{ title: "Planes · Admin · Manantial" }] }),
  component: AdminPlanes,
});

type Plan = {
  id: string;
  title: string;
  description: string | null;
  cover_emoji: string | null;
  duration_days: number;
  category: string;
  difficulty: string;
  is_active: boolean;
  is_featured: boolean;
  created_at?: string;
  updated_at?: string;
};
type PlanInsert = Omit<Plan, "id" | "created_at" | "updated_at">;

const CATEGORIES = ["general", "nt", "at", "tematico", "cronologico"];
const CAT_LABELS: Record<string, string> = {
  general: "General",
  nt: "Nuevo Testamento",
  at: "Antiguo Testamento",
  tematico: "Temático",
  cronologico: "Cronológico",
};
const DIFFICULTIES = ["principiante", "intermedio", "avanzado"];

const emptyPlan: PlanInsert = {
  title: "",
  description: "",
  cover_emoji: "📖",
  duration_days: 30,
  category: "general",
  difficulty: "principiante",
  is_active: false,
  is_featured: false,
};

function AdminPlanes() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Plan | null>(null);
  const [form, setForm] = useState<PlanInsert>(emptyPlan);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const listQ = useQuery({
    queryKey: ["admin-plans"],
    queryFn: async () => {
      const { data, error } = await db
        .from("reading_plans")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as Plan[];
    },
  });

  const saveMut = useMutation({
    mutationFn: async (p: PlanInsert & { id?: string }) => {
      if (p.id) {
        const { id, ...rest } = p;
        const { error } = await db
          .from("reading_plans")
          .update({ ...rest, updated_at: new Date().toISOString() })
          .eq("id", id);
        if (error) throw error;
      } else {
        const { error } = await db.from("reading_plans").insert(p);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-plans"] });
      setOpen(false);
      setEditing(null);
      setForm(emptyPlan);
    },
  });

  const deleteMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("reading_plans").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-plans"] });
      setDeleteId(null);
    },
  });

  const patchMut = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<Plan> }) => {
      const { error } = await db
        .from("reading_plans")
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-plans"] }),
  });

  function openCreate() {
    setEditing(null);
    setForm(emptyPlan);
    setOpen(true);
  }
  function openEdit(p: Plan) {
    setEditing(p);
    setForm({
      title: p.title,
      description: p.description ?? "",
      cover_emoji: p.cover_emoji ?? "📖",
      duration_days: p.duration_days,
      category: p.category,
      difficulty: p.difficulty,
      is_active: p.is_active,
      is_featured: p.is_featured,
    });
    setOpen(true);
  }
  function handleSave() {
    if (!form.title) return;
    saveMut.mutate(editing ? { ...form, id: editing.id } : form);
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h2 className="font-display italic text-2xl text-foreground">Planes de lectura</h2>
        <Button onClick={openCreate} size="sm" className="gap-2">
          <Plus className="size-4" /> Nuevo
        </Button>
      </div>

      {listQ.isLoading && <div className="text-sm text-muted-foreground">Cargando…</div>}

      <div className="flex flex-col gap-3">
        {listQ.data?.map((p) => (
          <div
            key={p.id}
            className="rounded-2xl bg-card ring-1 ring-border p-4 flex items-start gap-3"
          >
            <span className="text-3xl shrink-0 mt-0.5">{p.cover_emoji ?? "📖"}</span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1 flex-wrap">
                <span className="text-sm font-medium text-foreground">{p.title}</span>
                {p.is_featured && <Badge className="text-2xs shrink-0">Destacado</Badge>}
                <Badge variant={p.is_active ? "live" : "draft"} className="shrink-0">
                  {p.is_active ? "Activo" : "Inactivo"}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                {CAT_LABELS[p.category] ?? p.category} · {p.duration_days} días · {p.difficulty}
              </p>
              {p.description && (
                <p className="text-xs text-muted-foreground mt-1 line-clamp-1">{p.description}</p>
              )}
            </div>
            <div className="flex gap-1 shrink-0">
              <button
                onClick={() =>
                  patchMut.mutate({ id: p.id, patch: { is_featured: !p.is_featured } })
                }
                className="p-2 rounded-xl hover:bg-muted transition"
                title={p.is_featured ? "Quitar destacado" : "Destacar"}
              >
                {p.is_featured ? (
                  <StarOff className="size-4 text-muted-foreground" />
                ) : (
                  <Star className="size-4 text-yellow-500" />
                )}
              </button>
              <button
                onClick={() => patchMut.mutate({ id: p.id, patch: { is_active: !p.is_active } })}
                className="p-2 rounded-xl hover:bg-muted transition"
                title={p.is_active ? "Desactivar" : "Activar"}
              >
                {p.is_active ? (
                  <ToggleRight className="size-4 text-primary" />
                ) : (
                  <ToggleLeft className="size-4 text-muted-foreground" />
                )}
              </button>
              <button
                onClick={() => openEdit(p)}
                className="p-2 rounded-xl hover:bg-muted transition"
              >
                <Pencil className="size-4 text-muted-foreground" />
              </button>
              <button
                onClick={() => setDeleteId(p.id)}
                className="p-2 rounded-xl hover:bg-destructive/10 transition"
              >
                <Trash2 className="size-4 text-destructive" />
              </button>
            </div>
          </div>
        ))}
        {listQ.data?.length === 0 && (
          <div className="rounded-2xl bg-muted/30 ring-1 ring-border p-8 text-center text-sm text-muted-foreground">
            No hay planes aún. Crea el primero.
          </div>
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display italic text-xl">
              {editing ? "Editar plan" : "Nuevo plan"}
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4 py-2">
            <div className="grid gap-1.5">
              <Label htmlFor="p-title">Título</Label>
              <Input
                id="p-title"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Ej: Nuevo Testamento en 90 días"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="p-desc">Descripción</Label>
              <Textarea
                id="p-desc"
                value={form.description ?? ""}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                rows={2}
                placeholder="Descripción breve del plan…"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="p-emoji">Emoji de portada</Label>
                <Input
                  id="p-emoji"
                  value={form.cover_emoji ?? "📖"}
                  onChange={(e) => setForm({ ...form, cover_emoji: e.target.value })}
                  placeholder="📖"
                  maxLength={4}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="p-days">Duración (días)</Label>
                <Input
                  id="p-days"
                  type="number"
                  min={1}
                  max={365}
                  value={form.duration_days ?? 30}
                  onChange={(e) =>
                    setForm({ ...form, duration_days: parseInt(e.target.value) || 30 })
                  }
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>Categoría</Label>
                <Select
                  value={form.category ?? "general"}
                  onValueChange={(v) => setForm({ ...form, category: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {CAT_LABELS[c]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label>Dificultad</Label>
                <Select
                  value={form.difficulty ?? "principiante"}
                  onValueChange={(v) => setForm({ ...form, difficulty: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DIFFICULTIES.map((d) => (
                      <SelectItem key={d} value={d} className="capitalize">
                        {d.charAt(0).toUpperCase() + d.slice(1)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex gap-6">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="p-active"
                  checked={form.is_active ?? false}
                  onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                  className="size-4 accent-primary"
                />
                <Label htmlFor="p-active">Activo (visible a usuarios)</Label>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="p-featured"
                  checked={form.is_featured ?? false}
                  onChange={(e) => setForm({ ...form, is_featured: e.target.checked })}
                  className="size-4 accent-primary"
                />
                <Label htmlFor="p-featured">Destacado</Label>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleSave} disabled={saveMut.isPending || !form.title}>
              {saveMut.isPending ? "Guardando…" : editing ? "Guardar cambios" : "Crear plan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>¿Eliminar plan?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Se eliminarán también todos los días del plan. Acción irreversible.
          </p>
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
