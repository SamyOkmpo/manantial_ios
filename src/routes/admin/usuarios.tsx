import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, CircleCheck, CircleDashed, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useState } from "react";
import { useSession } from "@/hooks/useSession";
import { listAdminUsers, deleteAdminUser, setAdminRole } from "@/lib/bible-admin.functions";

export const Route = createFileRoute("/admin/usuarios")({
  head: () => ({ meta: [{ title: "Usuarios · Admin · Manantial" }] }),
  component: AdminUsuarios,
});

type AdminUser = {
  id: string;
  email: string | null;
  display_name: string | null;
  role: string;
  created_at: string;
  last_sign_in_at: string | null;
  confirmed: boolean;
  is_anonymous: boolean;
};

type UserFilter = "all" | "registered" | "guests";

function fmt(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("es", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function AdminUsuarios() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<UserFilter>("all");
  // Acciones de UNA cuenta a la vez, plegadas tras «⋯» (antes la papelera
  // quedaba junto al escudo de administrador: un toque de más la borraba).
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"role" | "delete" | null>(null);
  const [typed, setTyped] = useState("");
  const { user: me } = useSession();
  function toggleOpen(id: string) {
    setOpenId((cur) => (cur === id ? null : id));
    setConfirm(null);
    setTyped("");
  }

  const listQ = useQuery({
    queryKey: ["admin-users"],
    queryFn: () => listAdminUsers(),
  });

  const roleMut = useMutation({
    mutationFn: (vars: { targetId: string; role: "user" | "admin" }) =>
      setAdminRole({ data: vars }),
    onSuccess: () => {
      setConfirm(null);
      qc.invalidateQueries({ queryKey: ["admin-users"] });
    },
  });

  const deleteMut = useMutation({
    mutationFn: (targetId: string) => deleteAdminUser({ data: { targetId } }),
    onSuccess: () => {
      setOpenId(null);
      setConfirm(null);
      qc.invalidateQueries({ queryKey: ["admin-users"] });
    },
  });

  const users: AdminUser[] = listQ.data ?? [];
  const guestCount = users.filter((u) => u.is_anonymous).length;
  const registeredCount = users.length - guestCount;
  const filtered = users.filter((u) => {
    if (filter === "registered" && u.is_anonymous) return false;
    if (filter === "guests" && !u.is_anonymous) return false;
    const q = search.toLowerCase();
    return (
      !q ||
      u.email?.toLowerCase().includes(q) ||
      u.display_name?.toLowerCase().includes(q) ||
      u.id.includes(q)
    );
  });

  const filterTabs: { value: UserFilter; label: string }[] = [
    { value: "all", label: `Todos (${users.length})` },
    { value: "registered", label: `Registrados (${registeredCount})` },
    { value: "guests", label: `Invitados (${guestCount})` },
  ];

  return (
    <div>
      <div className="flex items-center justify-between mb-6 gap-4">
        <h2 className="font-display italic text-2xl text-foreground">Usuarios</h2>
        <span className="text-xs text-muted-foreground">
          {registeredCount} registrados · {guestCount} invitados
        </span>
      </div>

      {/* Search */}
      <div className="relative mb-4">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por email o nombre…"
          className="w-full pl-9 pr-4 h-10 rounded-xl bg-card ring-1 ring-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-primary/50"
        />
      </div>

      {/* Filter tabs */}
      <div className="flex gap-2 mb-4">
        {filterTabs.map((t) => (
          <button
            key={t.value}
            onClick={() => setFilter(t.value)}
            className={
              "px-3 py-1.5 rounded-xl text-xs font-medium transition " +
              (filter === t.value ? "chip is-on" : "chip")
            }
          >
            {t.label}
          </button>
        ))}
      </div>

      {listQ.isLoading && <div className="text-sm text-muted-foreground">Cargando…</div>}
      {listQ.error && <div className="text-sm text-destructive">Error al cargar usuarios.</div>}

      <div className="flex flex-col gap-3">
        {filtered.map((u) => (
          <div key={u.id} className="rounded-2xl bg-card ring-1 ring-border p-4">
            <div className="flex items-center gap-3">
              <div className="size-9 rounded-full bg-primary/10 flex items-center justify-center text-sm font-medium text-primary shrink-0">
                {(u.display_name ?? u.email ?? "?").charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">
                    {u.display_name ?? (
                      <span className="text-muted-foreground italic">
                        {u.is_anonymous ? "Invitado" : "Sin nombre"}
                      </span>
                    )}
                  </p>
                  {u.role === "admin" && <Badge className="shrink-0">Administrador</Badge>}
                  {u.is_anonymous && u.display_name && (
                    <Badge variant="outline" className="shrink-0">
                      Invitado
                    </Badge>
                  )}
                  {u.is_anonymous ? null : u.confirmed ? (
                    <CircleCheck className="size-3 text-success shrink-0" />
                  ) : (
                    <CircleDashed
                      className="size-3 text-muted-foreground shrink-0"
                      aria-label="Email sin confirmar"
                    />
                  )}
                </div>
                <p className="text-2xs text-muted-foreground truncate">{u.email ?? "—"}</p>
                <p className="text-2xs text-muted-foreground">
                  Registrado {fmt(u.created_at)}
                  {u.last_sign_in_at ? ` · Último acceso ${fmt(u.last_sign_in_at)}` : ""}
                </p>
              </div>
              <button
                onClick={() => toggleOpen(u.id)}
                aria-expanded={openId === u.id}
                aria-label="Acciones"
                className={
                  "p-2 rounded-xl transition shrink-0 " +
                  (openId === u.id
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:bg-muted")
                }
              >
                <MoreHorizontal className="size-4" />
              </button>
            </div>

            {openId === u.id && (
              <UserActions
                u={u}
                isMe={u.id === me?.id}
                confirm={confirm}
                setConfirm={(c) => {
                  setConfirm(c);
                  setTyped("");
                }}
                typed={typed}
                setTyped={setTyped}
                rolePending={roleMut.isPending}
                roleError={roleMut.error?.message ?? null}
                onRole={() =>
                  roleMut.mutate({
                    targetId: u.id,
                    role: u.role === "admin" ? "user" : "admin",
                  })
                }
                deletePending={deleteMut.isPending}
                deleteError={deleteMut.error?.message ?? null}
                onDelete={() => deleteMut.mutate(u.id)}
              />
            )}
          </div>
        ))}

        {!listQ.isLoading && filtered.length === 0 && (
          <div className="rounded-2xl bg-muted/30 ring-1 ring-border p-8 text-center text-sm text-muted-foreground">
            {search ? "Sin resultados." : "No hay usuarios."}
          </div>
        )}
      </div>
    </div>
  );
}

/** Acciones de una cuenta. Proteger a los administradores:
 *  - una cuenta de administrador NO se puede eliminar (primero se le quita el
 *    permiso; el servidor también lo exige);
 *  - dar o quitar el permiso pide confirmar;
 *  - eliminar una cuenta registrada pide escribir ELIMINAR. */
function UserActions({
  u,
  isMe,
  confirm,
  setConfirm,
  typed,
  setTyped,
  rolePending,
  roleError,
  onRole,
  deletePending,
  deleteError,
  onDelete,
}: {
  u: AdminUser;
  isMe: boolean;
  confirm: "role" | "delete" | null;
  setConfirm: (c: "role" | "delete" | null) => void;
  typed: string;
  setTyped: (s: string) => void;
  rolePending: boolean;
  roleError: string | null;
  onRole: () => void;
  deletePending: boolean;
  deleteError: string | null;
  onDelete: () => void;
}) {
  const isAdmin = u.role === "admin";
  const who = u.display_name ?? u.email ?? "esta cuenta";
  const needsTyping = !u.is_anonymous;
  const canDelete = !needsTyping || typed.trim().toUpperCase() === "ELIMINAR";

  if (isMe) {
    return (
      <p className="mt-3 pt-3 border-t border-border/60 text-caption text-muted-foreground">
        Es tu cuenta: tu permiso y tu cuenta se gestionan desde tu Perfil.
      </p>
    );
  }

  return (
    <div className="mt-3 pt-3 border-t border-border/60 space-y-3">
      {/* Permiso de administrador */}
      {!u.is_anonymous &&
        (confirm === "role" ? (
          <div className="space-y-2">
            <p className="text-sm text-foreground">
              {isAdmin
                ? `¿Quitar el permiso de administrador a ${who}?`
                : `¿Dar permiso de administrador a ${who}? Podrá cambiar todo el panel.`}
            </p>
            {roleError && <p className="text-caption text-destructive">{roleError}</p>}
            <div className="flex gap-2">
              <Button size="sm" className="flex-1" disabled={rolePending} onClick={onRole}>
                {rolePending ? "Guardando…" : isAdmin ? "Quitar permiso" : "Hacerlo administrador"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="flex-1"
                onClick={() => setConfirm(null)}
              >
                Cancelar
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="outline" size="sm" className="w-full" onClick={() => setConfirm("role")}>
            {isAdmin ? "Quitar permiso de administrador" : "Hacer administrador"}
          </Button>
        ))}

      {/* Eliminar: separado y bloqueado para administradores */}
      {isAdmin ? (
        <p className="text-caption text-muted-foreground">
          Para eliminar esta cuenta, primero quítale el permiso de administrador.
        </p>
      ) : confirm === "delete" ? (
        <div className="rounded-xl bg-destructive/5 ring-1 ring-destructive/25 p-3 space-y-2">
          <p className="text-sm text-foreground">
            Se borrará <span className="font-semibold">{who}</span> con todos sus datos. No se puede
            deshacer.
          </p>
          {needsTyping && (
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="Escribe ELIMINAR"
              aria-label="Escribe ELIMINAR para confirmar"
              autoCapitalize="characters"
              autoComplete="off"
              className="field-sunken w-full h-10 rounded-xl px-3 text-sm text-foreground"
            />
          )}
          {deleteError && <p className="text-caption text-destructive">{deleteError}</p>}
          <div className="flex gap-2">
            <Button
              variant="destructive"
              size="sm"
              className="flex-1"
              disabled={deletePending || !canDelete}
              onClick={onDelete}
            >
              {deletePending ? "Eliminando…" : "Eliminar cuenta"}
            </Button>
            <Button size="sm" variant="outline" className="flex-1" onClick={() => setConfirm(null)}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => setConfirm("delete")}
          className="w-full text-center text-label font-medium text-destructive/90 py-1.5"
        >
          Eliminar cuenta…
        </button>
      )}
    </div>
  );
}
