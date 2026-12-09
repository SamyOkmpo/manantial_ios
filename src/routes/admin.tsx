import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useRef } from "react";
import { useSession } from "@/hooks/useSession";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useFixedBarReanchor } from "@/hooks/useFixedBarReanchor";
import { SegIndicator } from "@/components/ui/segmented";
import { useAdminAlerts } from "@/components/admin/alerts";
import {
  LayoutDashboard,
  Users,
  ArrowLeft,
  ShieldAlert,
  Settings,
  CalendarDays,
  LayoutGrid,
} from "lucide-react";

const db = supabase as any;

export const Route = createFileRoute("/admin")({
  component: AdminLayout,
});

function AdminLayout() {
  const { user, loading } = useSession();
  const adminQ = useQuery({
    queryKey: ["admin-check", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await db.from("profiles").select("role").eq("id", user!.id).single();
      return data?.role === "admin";
    },
  });

  if (loading || adminQ.isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="size-8 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
      </div>
    );
  }

  if (!user || adminQ.data === false) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-background px-6 text-center">
        <ShieldAlert className="size-12 text-muted-foreground" />
        <h1 className="font-display italic text-2xl">Acceso restringido</h1>
        <p className="text-sm text-muted-foreground">Esta sección es solo para administradores.</p>
        <Link to="/" className="text-sm text-primary underline">
          Volver al inicio
        </Link>
      </div>
    );
  }

  return <AdminShell />;
}

type NavItem = {
  to: string;
  label: string;
  exact?: boolean;
  alert?: "feedback" | "music" | "reports";
};
type NavGroup = { id: string; label: string; icon: typeof Users; items: NavItem[] };

// CINCO pestañas fijas (antes 12 en una barra que había que deslizar). Cada
// una agrupa secciones afines; dentro se cambia con el segmentado de arriba.
// Las rutas no cambiaron: los enlaces guardados siguen sirviendo.
const navGroups: NavGroup[] = [
  {
    id: "inicio",
    label: "Inicio",
    icon: LayoutDashboard,
    items: [
      { to: "/admin", label: "Resumen", exact: true },
      { to: "/admin/sugerencias", label: "Sugerencias", alert: "feedback" },
      { to: "/admin/musica", label: "Música", alert: "music" },
    ],
  },
  {
    id: "diario",
    label: "Diario",
    icon: CalendarDays,
    items: [
      { to: "/admin/calendario", label: "Calendario" },
      { to: "/admin/devocionales", label: "Devocionales" },
      { to: "/admin/versiculos", label: "Listas" },
    ],
  },
  {
    id: "contenido",
    label: "Contenido",
    icon: LayoutGrid,
    items: [
      { to: "/admin/comunidad", label: "Publicaciones" },
      { to: "/admin/planes", label: "Planes" },
    ],
  },
  {
    id: "personas",
    label: "Personas",
    icon: Users,
    items: [
      { to: "/admin/usuarios", label: "Usuarios" },
      { to: "/admin/analytics", label: "Estadísticas" },
      { to: "/admin/denuncias", label: "Denuncias", alert: "reports" },
    ],
  },
  {
    id: "ajustes",
    label: "Ajustes",
    icon: Settings,
    items: [
      { to: "/admin/configuracion", label: "General" },
      { to: "/admin/apariencia", label: "Apariencia" },
      { to: "/admin/versiones-biblia", label: "Versiones" },
    ],
  },
];

function isItemActive(item: NavItem, pathname: string) {
  const path = pathname.replace(/\/+$/, "") || "/";
  return item.exact ? path === item.to : path === item.to || path.startsWith(item.to + "/");
}

function AdminShell() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const bottomNavRef = useRef<HTMLElement | null>(null);
  useFixedBarReanchor(bottomNavRef);
  const alerts = useAdminAlerts();
  const alertCount = (a?: NavItem["alert"]) =>
    a === "feedback"
      ? alerts.feedbackNew
      : a === "music"
        ? alerts.musicDown
        : a === "reports"
          ? alerts.reportsOpen
          : 0;

  const activeGroup =
    navGroups.find((g) => g.items.some((i) => isItemActive(i, pathname))) ?? navGroups[0];
  const activeIndex = activeGroup.items.findIndex((i) => isItemActive(i, pathname));

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Top bar */}
      <header className="sticky top-0 z-40 border-b border-border bg-background px-4 py-3 flex items-center gap-4">
        <Link
          to="/"
          aria-label="Volver a la app"
          className="p-1.5 rounded-lg hover:bg-muted transition"
        >
          <ArrowLeft className="size-4 text-muted-foreground" />
        </Link>
        <h1 className="font-display italic text-lg text-foreground flex-1">Manantial Admin</h1>
        <span className="text-2xs font-medium px-2 py-1 rounded-full bg-primary/10 text-primary">
          {activeGroup.label}
        </span>
      </header>

      <div className="flex flex-1">
        {/* Barra lateral (escritorio): los cinco grupos con sus secciones */}
        <aside className="hidden md:flex flex-col w-52 shrink-0 border-r border-border p-4 gap-4">
          {navGroups.map((g) => (
            <div key={g.id} className="flex flex-col gap-0.5">
              <div className="flex items-center gap-2 px-3 pb-1 text-2xs font-semibold uppercase tracking-label text-muted-foreground/70">
                <g.icon className="size-3.5" strokeWidth={1.6} />
                {g.label}
              </div>
              {g.items.map((item) => {
                const on = isItemActive(item, pathname);
                const n = alertCount(item.alert);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={
                      "flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl text-sm font-medium transition " +
                      (on
                        ? "bg-primary/10 text-primary"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground")
                    }
                  >
                    {item.label}
                    {n > 0 && <span className="seg-count">{n}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </aside>

        {/* Main content */}
        <main className="flex-1 min-w-0 p-4 md:p-6 max-w-4xl pb-24 md:pb-6">
          {/* Secciones del grupo (móvil) */}
          <nav
            aria-label={`Secciones de ${activeGroup.label}`}
            className="md:hidden seg-track flex gap-0.5 p-1 rounded-2xl mb-5"
          >
            <SegIndicator index={activeIndex} count={activeGroup.items.length} />
            {activeGroup.items.map((item) => {
              const on = isItemActive(item, pathname);
              const n = alertCount(item.alert);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={on ? "page" : undefined}
                  className={
                    "seg-btn flex-1 basis-0 min-w-0 h-[34px] px-2 inline-flex items-center justify-center gap-1.5 rounded-xl text-label font-semibold" +
                    (on ? " is-on" : "")
                  }
                >
                  <span className="min-w-0 truncate">{item.label}</span>
                  {n > 0 && <span className="seg-count">{n}</span>}
                </Link>
              );
            })}
          </nav>
          <Outlet />
        </main>
      </div>

      {/* Barra inferior (móvil): cinco pestañas, sin deslizar */}
      <nav
        ref={bottomNavRef}
        aria-label="Panel de administración"
        className="md:hidden fixed bottom-0 left-0 right-0 bg-background border-t border-border pt-2 z-40 grid grid-cols-5 px-1"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom), 0.5rem)" }}
      >
        {navGroups.map((g) => {
          const on = g.id === activeGroup.id;
          const n = g.items.reduce((sum, i) => sum + alertCount(i.alert), 0);
          return (
            <Link
              key={g.id}
              to={g.items[0].to}
              aria-current={on ? "page" : undefined}
              className="relative flex flex-col items-center gap-1 py-1 min-w-0"
            >
              <span className="relative">
                <g.icon
                  className={"size-5 " + (on ? "text-primary" : "text-muted-foreground")}
                  strokeWidth={on ? 2 : 1.6}
                />
                {n > 0 && (
                  <span className="absolute -top-1 -right-2.5 min-w-4 h-4 px-1 rounded-full bg-destructive text-destructive-foreground text-micro font-semibold flex items-center justify-center">
                    {n > 9 ? "9+" : n}
                  </span>
                )}
              </span>
              <span
                className={
                  "text-2xs truncate max-w-full " +
                  (on ? "text-primary font-semibold" : "text-muted-foreground")
                }
              >
                {g.label}
              </span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
