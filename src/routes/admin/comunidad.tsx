import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { richTextToPlain } from "@/lib/utils";
import { useState, type ReactNode } from "react";
import {
  Plus,
  Pencil,
  Trash2,
  Heart,
  MessageCircle,
  Link2,
  Folder,
  FolderPlus,
  ChevronUp,
  ChevronDown,
  Mail,
} from "lucide-react";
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
import { Switch } from "@/components/ui/switch";
import { localDayKey } from "@/lib/day";
import { getMediaEmbed } from "@/lib/mediaEmbed";
import { saveConfigKeys } from "@/components/admin/config";

const db = supabase as any;

export const Route = createFileRoute("/admin/comunidad")({
  head: () => ({ meta: [{ title: "Contenido · Admin · Manantial" }] }),
  component: AdminComunidad,
});

type PostType = "anuncio" | "devocional" | "plan" | "musica" | "predica" | "general";

type CommunityFolder = {
  id: string;
  parent_id: string | null;
  name: string;
  icon: string;
  sort_order: number;
};
type FolderInsert = Omit<CommunityFolder, "id">;

type Post = {
  id: string;
  type: PostType;
  title: string;
  body: string;
  image_url: string | null;
  media_url: string | null;
  folder_id: string | null;
  is_published: boolean;
  devotional_id: string | null;
  plan_id: string | null;
  created_at?: string;
  /** Devocional del que sale (solo lectura): su fecha decide cuándo se ve. */
  devotionals?: {
    published_date: string | null;
    is_published: boolean;
    hidden_in_community?: boolean;
  } | null;
};
type PostInsert = Omit<Post, "id" | "created_at" | "devotional_id" | "plan_id" | "devotionals">;

const TYPES: PostType[] = ["anuncio", "devocional", "plan", "musica", "predica", "general"];
const TYPE_LABELS: Record<PostType, string> = {
  anuncio: "Anuncio",
  devocional: "Devocional",
  plan: "Plan de lectura",
  musica: "Música",
  predica: "Prédica",
  general: "General",
};

const emptyPost: PostInsert = {
  type: "anuncio",
  title: "",
  body: "",
  image_url: "",
  media_url: "",
  folder_id: null,
  is_published: false,
};
const emptyFolder: FolderInsert = { name: "", icon: "📁", parent_id: null, sort_order: 0 };

function buildFolderOptions(folders: CommunityFolder[], excludeIds: Set<string> = new Set()) {
  const byParent = new Map<string | null, CommunityFolder[]>();
  for (const f of folders) {
    const list = byParent.get(f.parent_id) ?? [];
    list.push(f);
    byParent.set(f.parent_id, list);
  }
  const out: { id: string; label: string; depth: number }[] = [];
  function walk(parentId: string | null, depth: number) {
    const children = (byParent.get(parentId) ?? []).sort(
      (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name),
    );
    for (const f of children) {
      if (excludeIds.has(f.id)) continue;
      out.push({ id: f.id, label: `${"— ".repeat(depth)}${f.name}`, depth });
      walk(f.id, depth + 1);
    }
  }
  walk(null, 0);
  return out;
}

function descendantIds(folders: CommunityFolder[], rootId: string): Set<string> {
  const byParent = new Map<string | null, CommunityFolder[]>();
  for (const f of folders) {
    const list = byParent.get(f.parent_id) ?? [];
    list.push(f);
    byParent.set(f.parent_id, list);
  }
  const out = new Set<string>([rootId]);
  function walk(id: string) {
    for (const child of byParent.get(id) ?? []) {
      out.add(child.id);
      walk(child.id);
    }
  }
  walk(rootId);
  return out;
}

/** Correo del botón «Escríbenos» de la sección Contenido (antes vivía en
 *  Configuración, lejos de donde se muestra). Vacío = el botón no sale. */
function ContactEmailCard() {
  const qc = useQueryClient();
  const cfgQ = useQuery({
    queryKey: ["admin-contact-email"],
    queryFn: async () => {
      const { data, error } = await db
        .from("app_config")
        .select("value")
        .eq("key", "community_contact_email")
        .maybeSingle();
      if (error) throw error;
      return ((data?.value as string | undefined) ?? "") as string;
    },
  });
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? cfgQ.data ?? "";
  const dirty = draft !== null && draft.trim() !== (cfgQ.data ?? "");
  const saveMut = useMutation({
    mutationFn: async (email: string) => {
      await saveConfigKeys([{ key: "community_contact_email", value: email }]);
      return email;
    },
    onSuccess: (email) => {
      qc.setQueryData(["admin-contact-email"], email);
      qc.invalidateQueries({ queryKey: ["public-app-config"] });
      qc.invalidateQueries({ queryKey: ["app-config"] });
      setDraft(null);
    },
  });
  return (
    <section className="rounded-2xl border border-border/60 bg-card/40 p-4">
      <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
        <Mail className="size-4" /> Correo para proponer contenido
      </h3>
      <p className="text-xs text-muted-foreground mt-1 mb-3">
        Sale al final de Contenido con el botón «Escríbenos», para que propongan devocionales,
        planes o música. Déjalo vacío para ocultarlo.
      </p>
      <div className="flex gap-2">
        <Input
          type="email"
          value={value}
          disabled={cfgQ.isLoading}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="contacto@manantial.app"
        />
        <Button
          size="sm"
          className="h-9 shrink-0"
          disabled={!dirty || saveMut.isPending}
          onClick={() => saveMut.mutate(value.trim())}
        >
          {saveMut.isPending ? "Guardando…" : "Guardar"}
        </Button>
      </div>
      {saveMut.isError && (
        <p className="text-xs text-destructive mt-2">No se pudo guardar. Inténtalo de nuevo.</p>
      )}
    </section>
  );
}

function AdminComunidad() {
  const qc = useQueryClient();

  const foldersQ = useQuery({
    queryKey: ["admin-community-folders"],
    queryFn: async () => {
      const { data, error } = await db
        .from("community_folders")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true });
      if (error) throw error;
      return data as CommunityFolder[];
    },
  });
  const folders = foldersQ.data ?? [];

  const [folderOpen, setFolderOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<CommunityFolder | null>(null);
  const [folderForm, setFolderForm] = useState<FolderInsert>(emptyFolder);
  const [deleteFolderId, setDeleteFolderId] = useState<string | null>(null);

  const saveFolderMut = useMutation({
    mutationFn: async (f: FolderInsert & { id?: string }) => {
      if (f.id) {
        const { id, ...rest } = f;
        const { error } = await db
          .from("community_folders")
          .update({ ...rest, updated_at: new Date().toISOString() })
          .eq("id", id);
        if (error) throw error;
      } else {
        const { error } = await db.from("community_folders").insert(f);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-community-folders"] });
      setFolderOpen(false);
      setEditingFolder(null);
      setFolderForm(emptyFolder);
    },
  });

  const deleteFolderMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("community_folders").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-community-folders"] });
      qc.invalidateQueries({ queryKey: ["admin-community-posts"] });
      setDeleteFolderId(null);
    },
  });

  // Reordenar carpetas con flechas ↑↓: reasigna sort_order secuencial dentro del
  // grupo de hermanas (misma carpeta padre) tras mover una posición.
  const reorderMut = useMutation({
    mutationFn: async (updates: { id: string; sort_order: number }[]) => {
      for (const u of updates) {
        const { error } = await db
          .from("community_folders")
          .update({ sort_order: u.sort_order, updated_at: new Date().toISOString() })
          .eq("id", u.id);
        if (error) throw error;
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-community-folders"] }),
  });

  const siblingsOf = (parentId: string | null) =>
    folders
      .filter((f) => f.parent_id === parentId)
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));

  const moveFolder = (folder: CommunityFolder, dir: -1 | 1) => {
    const sibs = siblingsOf(folder.parent_id);
    const i = sibs.findIndex((s) => s.id === folder.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= sibs.length) return;
    const arr = [...sibs];
    [arr[i], arr[j]] = [arr[j], arr[i]];
    reorderMut.mutate(arr.map((f, idx) => ({ id: f.id, sort_order: idx })));
  };

  function openCreateFolder() {
    setEditingFolder(null);
    setFolderForm(emptyFolder);
    setFolderOpen(true);
  }
  function openEditFolder(f: CommunityFolder) {
    setEditingFolder(f);
    setFolderForm({ name: f.name, icon: f.icon, parent_id: f.parent_id, sort_order: f.sort_order });
    setFolderOpen(true);
  }
  function handleSaveFolder() {
    if (!folderForm.name.trim()) return;
    if (editingFolder) {
      saveFolderMut.mutate({ ...folderForm, id: editingFolder.id });
    } else {
      // Carpeta nueva: se agrega al final de sus hermanas.
      const sort_order = siblingsOf(folderForm.parent_id).length;
      saveFolderMut.mutate({ ...folderForm, sort_order });
    }
  }

  const folderOptions = buildFolderOptions(
    folders,
    editingFolder ? descendantIds(folders, editingFolder.id) : new Set(),
  );
  const allFolderOptions = buildFolderOptions(folders);
  const folderName = (id: string | null) =>
    id ? (folders.find((f) => f.id === id)?.name ?? "—") : null;

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Post | null>(null);
  const [form, setForm] = useState<PostInsert>(emptyPost);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [filterFolder, setFilterFolder] = useState<string>("all");
  const [postQuery, setPostQuery] = useState("");

  const listQ = useQuery({
    queryKey: ["admin-community-posts"],
    queryFn: async () => {
      const { data, error } = await db
        .from("community_posts")
        .select("*, devotionals(*)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as Post[];
    },
  });

  const postIds = (listQ.data ?? []).map((p) => p.id);
  const countsQ = useQuery({
    queryKey: ["admin-community-counts", postIds],
    enabled: postIds.length > 0,
    queryFn: async () => {
      // Agregado en SQL (vista community_post_counts) en vez de descargar
      // todas las filas de reacciones/comentarios para contarlas aquí. Con
      // fallback al conteo antiguo si la vista aún no está migrada.
      const reactionCounts: Record<string, number> = {};
      const commentCounts: Record<string, number> = {};
      const { data, error } = await db
        .from("community_post_counts")
        .select("post_id, reactions, comments")
        .in("post_id", postIds);
      if (!error) {
        for (const row of (data ?? []) as {
          post_id: string;
          reactions: number;
          comments: number;
        }[]) {
          reactionCounts[row.post_id] = row.reactions;
          commentCounts[row.post_id] = row.comments;
        }
        return { reactionCounts, commentCounts };
      }
      const [reactions, comments] = await Promise.all([
        db.from("community_post_reactions").select("post_id").in("post_id", postIds),
        db.from("community_post_comments").select("post_id").in("post_id", postIds),
      ]);
      for (const r of reactions.data ?? [])
        reactionCounts[r.post_id] = (reactionCounts[r.post_id] ?? 0) + 1;
      for (const c of comments.data ?? [])
        commentCounts[c.post_id] = (commentCounts[c.post_id] ?? 0) + 1;
      return { reactionCounts, commentCounts };
    },
  });

  const saveMut = useMutation({
    mutationFn: async (p: PostInsert & { id?: string }) => {
      const payload = {
        ...p,
        image_url: p.image_url?.trim() || null,
        media_url: p.media_url?.trim() || null,
      };
      if (p.id) {
        const { id, ...rest } = payload;
        const { error } = await db
          .from("community_posts")
          .update({ ...rest, updated_at: new Date().toISOString() })
          .eq("id", id);
        if (error) throw error;
      } else {
        const { error } = await db.from("community_posts").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-community-posts"] });
      setOpen(false);
      setEditing(null);
      setForm(emptyPost);
    },
  });

  const deleteMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("community_posts").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-community-posts"] });
      setDeleteId(null);
    },
  });

  const toggleMut = useMutation({
    mutationFn: async ({ id, is_published }: { id: string; is_published: boolean }) => {
      const { error } = await db
        .from("community_posts")
        .update({ is_published, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-community-posts"] }),
  });

  function openCreate() {
    setEditing(null);
    setForm(emptyPost);
    setOpen(true);
  }
  function openEdit(p: Post) {
    setEditing(p);
    setForm({
      type: p.type,
      title: p.title,
      body: p.body,
      image_url: p.image_url ?? "",
      media_url: p.media_url ?? "",
      folder_id: p.folder_id,
      is_published: p.is_published,
    });
    setOpen(true);
  }
  function handleSave() {
    if (!form.title || !form.body) return;
    saveMut.mutate(editing ? { ...form, id: editing.id } : form);
  }

  const posts = listQ.data ?? [];
  const folderCount = (id: string) =>
    folders.filter((f) => f.parent_id === id).length +
    posts.filter((p) => p.folder_id === id).length;
  const q = postQuery
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  const filteredPosts = posts.filter(
    (p) =>
      (filterFolder === "all"
        ? true
        : filterFolder === "none"
          ? !p.folder_id
          : p.folder_id === filterFolder) &&
      (!q ||
        p.title
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .includes(q)),
  );
  const hasUnfiled = posts.some((p) => !p.folder_id);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display italic text-2xl text-foreground">Publicaciones</h2>
        <p className="text-xs text-muted-foreground mt-1">
          Administra las carpetas y las publicaciones que la gente ve en la sección Contenido.
        </p>
      </div>

      {/* ── Carpetas ── */}
      <section className="rounded-2xl border border-border/60 bg-card/40 p-4">
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
            <Folder className="size-4" /> Carpetas
            <span className="text-xs font-normal text-muted-foreground">({folders.length})</span>
          </h3>
          <Button onClick={openCreateFolder} size="sm" variant="outline" className="gap-2">
            <FolderPlus className="size-4" /> Nueva
          </Button>
        </div>
        <p className="text-xs text-muted-foreground mb-3">
          Toca una carpeta para editarla; ordénalas con ↑↓.
        </p>
        <div className="flex flex-col gap-1.5">
          {allFolderOptions.map((opt) => {
            const f = folders.find((x) => x.id === opt.id)!;
            const count = folderCount(f.id);
            const sibs = siblingsOf(f.parent_id);
            const pos = sibs.findIndex((s) => s.id === f.id);
            const isFirst = pos <= 0;
            const isLast = pos >= sibs.length - 1;
            return (
              <div
                key={f.id}
                className="flex items-center gap-1"
                style={{ paddingLeft: opt.depth * 18 }}
              >
                {/* Reordenar entre hermanas */}
                <div className="flex flex-col shrink-0">
                  <button
                    onClick={() => moveFolder(f, -1)}
                    disabled={isFirst || reorderMut.isPending}
                    aria-label="Subir"
                    className="p-0.5 rounded-md text-muted-foreground hover:text-foreground disabled:opacity-25 transition"
                  >
                    <ChevronUp className="size-4" />
                  </button>
                  <button
                    onClick={() => moveFolder(f, 1)}
                    disabled={isLast || reorderMut.isPending}
                    aria-label="Bajar"
                    className="p-0.5 rounded-md text-muted-foreground hover:text-foreground disabled:opacity-25 transition"
                  >
                    <ChevronDown className="size-4" />
                  </button>
                </div>
                <button
                  onClick={() => openEditFolder(f)}
                  className="flex-1 min-w-0 rounded-xl bg-card ring-1 ring-border hover:ring-primary/40 hover:bg-primary/[0.03] transition px-3 py-2.5 flex items-center gap-2.5 text-left"
                >
                  <span className="size-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                    <Folder className="size-4 text-primary" />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium text-foreground truncate">
                      {f.name}
                    </span>
                    <span className="block text-caption text-muted-foreground">
                      {count} {count === 1 ? "elemento" : "elementos"}
                    </span>
                  </span>
                  <Pencil className="size-3.5 text-muted-foreground/50 shrink-0" />
                </button>
                <button
                  onClick={() => setDeleteFolderId(f.id)}
                  title="Eliminar carpeta"
                  className="p-2.5 rounded-xl hover:bg-destructive/10 transition shrink-0"
                >
                  <Trash2 className="size-4 text-destructive" />
                </button>
              </div>
            );
          })}
          {folders.length === 0 && !foldersQ.isLoading && (
            <div className="rounded-xl bg-muted/30 ring-1 ring-border p-4 text-center text-xs text-muted-foreground">
              No hay carpetas todavía.
            </div>
          )}
        </div>
      </section>

      {/* ── Publicaciones ── */}
      <section className="rounded-2xl border border-border/60 bg-card/40 p-4">
        <div className="flex items-center justify-between gap-3 mb-3">
          <h3 className="text-sm font-semibold text-foreground">
            Publicaciones{" "}
            <span className="text-xs font-normal text-muted-foreground">({posts.length})</span>
          </h3>
          <Button onClick={openCreate} size="sm" className="gap-2">
            <Plus className="size-4" /> Nueva
          </Button>
        </div>

        {/* Buscar + UNA carpeta a la vez (antes, un chip por carpeta en
            varias líneas). */}
        <div className="flex gap-2 mb-3">
          <input
            type="search"
            value={postQuery}
            onChange={(e) => setPostQuery(e.target.value)}
            placeholder="Buscar por título"
            aria-label="Buscar publicaciones"
            className="field-sunken flex-1 min-w-0 h-10 rounded-xl px-3 text-sm text-foreground"
          />
          <select
            value={filterFolder}
            onChange={(e) => setFilterFolder(e.target.value)}
            aria-label="Carpeta"
            className="field-sunken w-[42%] shrink-0 h-10 rounded-xl px-2.5 text-sm text-foreground"
          >
            <option value="all">Todas</option>
            {allFolderOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
            {hasUnfiled && <option value="none">Sin carpeta</option>}
          </select>
        </div>

        {listQ.isLoading && <div className="text-sm text-muted-foreground">Cargando…</div>}

        {/* Filas compactas: título, UNA línea de datos y publicar. Tocar la
            fila edita; eliminar está dentro de la edición. */}
        <div className="rounded-2xl bg-card ring-1 ring-border overflow-hidden divide-y divide-border/60">
          {filteredPosts.map((p) => {
            const folder = folderName(p.folder_id);
            const synced = !!(p.devotional_id || p.plan_id);
            const reactions = countsQ.data?.reactionCounts[p.id] ?? 0;
            const comments = countsQ.data?.commentCounts[p.id] ?? 0;
            const status = postStatus(p);
            return (
              <div key={p.id} className="flex items-center gap-3 pl-4 pr-3 py-2.5">
                <button onClick={() => openEdit(p)} className="flex-1 min-w-0 text-left py-0.5">
                  <p
                    className={
                      "text-sm truncate " +
                      (status.kind === "hidden"
                        ? "text-muted-foreground"
                        : "font-medium text-foreground")
                    }
                  >
                    {p.title}
                  </p>
                  <div className="flex items-center gap-2 mt-1 min-w-0 text-caption text-muted-foreground">
                    {status.kind === "scheduled" ? (
                      <Badge variant="scheduled">{status.label}</Badge>
                    ) : status.kind === "hidden" ? (
                      <Badge variant="draft">{status.label}</Badge>
                    ) : null}
                    {/* La carpeta ya dice el tipo (Devocionales, Música…); sin
                        carpeta, el tipo. */}
                    <span className="truncate min-w-0">
                      {folder || TYPE_LABELS[p.type] || p.type}
                    </span>
                    {(reactions > 0 || comments > 0) && (
                      <span className="ml-auto shrink-0 flex items-center gap-2 tabular-nums">
                        {reactions > 0 && (
                          <span className="flex items-center gap-0.5">
                            <Heart className="size-3" /> {reactions}
                          </span>
                        )}
                        {comments > 0 && (
                          <span className="flex items-center gap-0.5">
                            <MessageCircle className="size-3" /> {comments}
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                </button>
                {/* Visible en Contenido: un interruptor (encendido = la ven
                    todos). Las que salen de un devocional o plan no lo
                    llevan: las publica su devocional/plan en su fecha. */}
                {synced ? (
                  <span
                    className="shrink-0 grid place-items-center size-9 text-muted-foreground/60"
                    title={
                      p.devotional_id
                        ? "Se publica sola con su devocional"
                        : "Se publica sola con su plan"
                    }
                    aria-label={
                      p.devotional_id
                        ? "Se publica sola con su devocional"
                        : "Se publica sola con su plan"
                    }
                  >
                    <Link2 className="size-4" />
                  </span>
                ) : (
                  <Switch
                    checked={p.is_published}
                    onCheckedChange={(v) => toggleMut.mutate({ id: p.id, is_published: v })}
                    aria-label={p.is_published ? "Ocultar de Contenido" : "Mostrar en Contenido"}
                    className="shrink-0"
                  />
                )}
              </div>
            );
          })}
        </div>
        {filteredPosts.length > 0 && (
          <p className="mt-2 px-1 flex items-center gap-1.5 text-caption text-muted-foreground">
            <Link2 className="size-3 shrink-0" /> Sale de un devocional o plan: se publica sola en
            su fecha.
          </p>
        )}
        <div className="flex flex-col gap-3">
          {!listQ.isLoading && filteredPosts.length === 0 && (
            <div className="rounded-2xl bg-muted/30 ring-1 ring-border p-8 text-center text-sm text-muted-foreground">
              {posts.length === 0
                ? "No hay publicaciones aún. Crea la primera."
                : "No hay publicaciones con estos filtros."}
            </div>
          )}
        </div>
      </section>

      <ContactEmailCard />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display italic text-xl">
              {editing ? "Editar publicación" : "Nueva publicación"}
            </DialogTitle>
          </DialogHeader>
          {editing && (editing.devotional_id || editing.plan_id) && (
            <p className="text-xs text-muted-foreground bg-muted/50 rounded-xl px-3 py-2 -mt-1">
              Esta publicación está sincronizada con{" "}
              {editing.devotional_id ? "un devocional" : "un plan"}. El título y contenido se
              sobrescribirán la próxima vez que lo edites allá, pero la carpeta que elijas aquí se
              conserva.
            </p>
          )}
          <div className="flex flex-col gap-4 py-2">
            <div className="grid gap-1.5">
              <Label>Tipo</Label>
              <select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value as PostType })}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                {TYPES.map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label>Carpeta</Label>
              <Select
                value={form.folder_id ?? "none"}
                onValueChange={(v) => setForm({ ...form, folder_id: v === "none" ? null : v })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Sin carpeta" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sin carpeta</SelectItem>
                  {allFolderOptions.map((opt) => (
                    <SelectItem key={opt.id} value={opt.id}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="c-title">Título</Label>
              <Input
                id="c-title"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Ej: Nueva serie de devocionales esta semana"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="c-body">Contenido</Label>
              <Textarea
                id="c-body"
                value={form.body}
                onChange={(e) => setForm({ ...form, body: e.target.value })}
                rows={5}
                placeholder="Escribe el mensaje para la publicación…"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="c-media">Enlace de música o video (opcional)</Label>
              <Input
                id="c-media"
                value={form.media_url ?? ""}
                onChange={(e) => setForm({ ...form, media_url: e.target.value })}
                placeholder="https://open.spotify.com/playlist/…"
              />
              {/* Aviso al pegar: enlace de playlist cortado, Mix automático o video
                  suelto (ver youtubeIssue en mediaEmbed.ts). */}
              {(() => {
                const issue = getMediaEmbed(form.media_url).issue;
                if (!issue) return null;
                return (
                  <p
                    className={
                      "rounded-lg px-2.5 py-1.5 text-label leading-snug ring-1 " +
                      (issue.level === "invalid"
                        ? "bg-destructive/10 text-destructive ring-destructive/30"
                        : "bg-gold/10 text-warning ring-gold/30")
                    }
                  >
                    {issue.message}
                  </p>
                );
              })()}
              <p className="text-caption text-muted-foreground leading-snug">
                YouTube, Spotify, Apple Music o SoundCloud. Usa YouTube para que todos la oigan
                completa (Spotify y Apple Music solo dan 30 s sin cuenta).
              </p>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="c-image">Imagen (URL, opcional)</Label>
              <Input
                id="c-image"
                value={form.image_url ?? ""}
                onChange={(e) => setForm({ ...form, image_url: e.target.value })}
                placeholder="https://…"
              />
            </div>
            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                id="c-published"
                checked={form.is_published ?? false}
                onChange={(e) => setForm({ ...form, is_published: e.target.checked })}
                className="size-4 accent-primary"
              />
              <Label htmlFor="c-published">Publicar inmediatamente</Label>
            </div>
          </div>
          <DialogFooter className="gap-2">
            {editing && (
              <Button
                variant="ghost"
                className="sm:mr-auto text-destructive hover:text-destructive"
                onClick={() => {
                  setOpen(false);
                  setDeleteId(editing.id);
                }}
              >
                <Trash2 /> Eliminar
              </Button>
            )}
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleSave} disabled={saveMut.isPending || !form.title || !form.body}>
              {saveMut.isPending ? "Guardando…" : editing ? "Guardar cambios" : "Crear publicación"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>¿Eliminar publicación?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Se eliminarán también sus reacciones y comentarios. Acción irreversible.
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

      <Dialog open={folderOpen} onOpenChange={setFolderOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-display italic text-xl">
              {editingFolder ? "Editar carpeta" : "Nueva carpeta"}
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4 py-2">
            <div className="grid gap-1.5">
              <Label htmlFor="f-name">Nombre</Label>
              <Input
                id="f-name"
                value={folderForm.name}
                onChange={(e) => setFolderForm({ ...folderForm, name: e.target.value })}
                placeholder="Ej: Alabanza acústica"
              />
              <p className="text-caption text-muted-foreground leading-snug">
                El color y el ícono se eligen solos.
              </p>
            </div>
            <div className="grid gap-1.5">
              <Label>Carpeta padre</Label>
              <Select
                value={folderForm.parent_id ?? "none"}
                onValueChange={(v) =>
                  setFolderForm({ ...folderForm, parent_id: v === "none" ? null : v })
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="— Raíz —" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">— Raíz —</SelectItem>
                  {folderOptions.map((opt) => (
                    <SelectItem key={opt.id} value={opt.id}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFolderOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleSaveFolder}
              disabled={saveFolderMut.isPending || !folderForm.name.trim()}
            >
              {saveFolderMut.isPending
                ? "Guardando…"
                : editingFolder
                  ? "Guardar cambios"
                  : "Crear carpeta"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteFolderId} onOpenChange={() => setDeleteFolderId(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>¿Eliminar carpeta?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Se eliminarán también sus subcarpetas. Las publicaciones dentro quedarán sin carpeta.
            Acción irreversible.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteFolderId(null)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteFolderId && deleteFolderMut.mutate(deleteFolderId)}
              disabled={deleteFolderMut.isPending}
            >
              {deleteFolderMut.isPending ? "Eliminando…" : "Eliminar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const MONTHS_SHORT = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];
const DOW_SHORT = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

/** Estado de una publicación, en palabras: visible (sin etiqueta: es lo
 *  normal), «Sale el jue 20» (la de un devocional con fecha futura) u
 *  «Oculta» (ni la ven los usuarios ni tiene fecha). */
function postStatus(p: Post): { kind: "visible" | "scheduled" | "hidden"; label: string } {
  if (p.is_published) return { kind: "visible", label: "Visible" };
  if (p.devotionals?.hidden_in_community)
    return { kind: "hidden", label: "Oculta en su devocional" };
  const date = p.devotionals?.published_date;
  if (p.devotional_id && date && date > localDayKey()) {
    const [y, m, d] = date.split("-").map(Number);
    const dow = DOW_SHORT[new Date(y, m - 1, d).getDay()];
    return { kind: "scheduled", label: `Sale el ${dow} ${d} ${MONTHS_SHORT[m - 1]}` };
  }
  return { kind: "hidden", label: "Oculta" };
}
