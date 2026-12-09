import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import type { ComponentType } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  AlertTriangle,
  BookHeart,
  BookOpen,
  CalendarDays,
  ChevronRight,
  Flame,
  MessageSquare,
  Music2,
  Users,
  Flag,
} from "lucide-react";
import { localDayKey } from "@/lib/day";
import { BOOKS_BY_SLUG } from "@/lib/bible";
import { DAILY_VERSES, dailyIndexFor, inspirationFor } from "@/data/daily-verses";
import { useAdminAlerts } from "@/components/admin/alerts";

const db = supabase as any;

export const Route = createFileRoute("/admin/")({
  head: () => ({ meta: [{ title: "Admin · Manantial" }] }),
  component: AdminDashboard,
});

type Summary = {
  totalUsers: number;
  readingsToday: number;
  activeStreakers: number;
  atRiskCount: number;
};

// Resumen: lo que sale HOY en la app y lo que pide atención, cada cosa con su
// atajo. (Antes eran cuatro cifras que ya estaban en Estadísticas.)
function AdminDashboard() {
  const today = localDayKey();
  const alerts = useAdminAlerts();

  const todayQ = useQuery({
    queryKey: ["admin-today", today],
    queryFn: async () => {
      const [verse, phrase, devo] = await Promise.all([
        db
          .from("scheduled_daily_verses")
          .select("slug, chapter, verse")
          .eq("scheduled_date", today)
          .maybeSingle(),
        db
          .from("scheduled_daily_inspirations")
          .select("phrase")
          .eq("scheduled_date", today)
          .maybeSingle(),
        db
          .from("devotionals")
          .select("title, published_date")
          .eq("is_published", true)
          .or(`published_date.is.null,published_date.lte.${today}`)
          .order("published_date", { ascending: false, nullsFirst: false })
          .limit(1),
      ]);
      return {
        verse: (verse.data ?? null) as { slug: string; chapter: number; verse: number } | null,
        phrase: ((phrase.data?.phrase as string | undefined) ?? null) as string | null,
        devotional: ((devo.data?.[0] ?? null) as { title: string } | null) ?? null,
      };
    },
  });

  const summaryQ = useQuery({
    queryKey: ["admin-summary-lite"],
    staleTime: 60_000,
    queryFn: async (): Promise<Summary> => {
      const { data, error } = await db.rpc("admin_analytics_summary", {
        p_tz_offset_min: -new Date().getTimezoneOffset(),
      });
      if (error) throw error;
      const raw = (data ?? {}) as Partial<Summary>;
      return {
        totalUsers: raw.totalUsers ?? 0,
        readingsToday: raw.readingsToday ?? 0,
        activeStreakers: raw.activeStreakers ?? 0,
        atRiskCount: raw.atRiskCount ?? 0,
      };
    },
  });

  const t = todayQ.data;
  const pending = todayQ.isError ? "—" : "…";
  const rotation = DAILY_VERSES[dailyIndexFor(new Date())];
  const verseRef = (v: { slug: string; chapter: number; verse: number }) =>
    `${BOOKS_BY_SLUG[v.slug]?.name ?? v.slug} ${v.chapter}:${v.verse}`;
  const s = summaryQ.data;
  const num = (n: number | undefined) => (summaryQ.isError ? "—" : (n ?? "…"));

  const attention: {
    to: string;
    icon: ComponentType<{ className?: string; strokeWidth?: number }>;
    text: string;
  }[] = [];
  if (alerts.reportsOpen > 0)
    attention.push({
      to: "/admin/denuncias",
      icon: Flag,
      text:
        alerts.reportsOpen === 1
          ? "1 denuncia por revisar (máx. 24 h)"
          : `${alerts.reportsOpen} denuncias por revisar (máx. 24 h)`,
    });
  if (alerts.feedbackNew > 0)
    attention.push({
      to: "/admin/sugerencias",
      icon: MessageSquare,
      text:
        alerts.feedbackNew === 1
          ? "1 sugerencia nueva"
          : `${alerts.feedbackNew} sugerencias nuevas`,
    });
  if (alerts.musicDown > 0)
    attention.push({
      to: "/admin/musica",
      icon: Music2,
      text:
        alerts.musicDown === 1
          ? "1 canción no se puede reproducir"
          : `${alerts.musicDown} canciones no se pueden reproducir`,
    });
  if (t && !t.devotional)
    attention.push({
      to: "/admin/devocionales",
      icon: BookHeart,
      text: "No hay ningún devocional publicado",
    });
  if (s && s.atRiskCount > 0)
    attention.push({
      to: "/admin/analytics",
      icon: AlertTriangle,
      text:
        s.atRiskCount === 1
          ? "1 racha se rompe si no lee hoy"
          : `${s.atRiskCount} rachas se rompen si no leen hoy`,
    });

  return (
    <div className="max-w-2xl space-y-8">
      <h2 className="font-display italic text-2xl text-foreground">Resumen</h2>

      <section>
        <SectionTitle>Pide tu atención</SectionTitle>
        {attention.length === 0 ? (
          <div className="rounded-2xl bg-card ring-1 ring-border px-4 py-3.5 text-sm text-muted-foreground">
            Todo en orden por ahora.
          </div>
        ) : (
          <div className="rounded-2xl bg-card ring-1 ring-border overflow-hidden divide-y divide-border/60">
            {attention.map((a) => (
              <Link
                key={a.to}
                to={a.to}
                className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50 transition"
              >
                <a.icon className="size-4 shrink-0 text-warning" strokeWidth={1.8} />
                <span className="flex-1 min-w-0 text-sm text-foreground">{a.text}</span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground/50" />
              </Link>
            ))}
          </div>
        )}
      </section>

      <section>
        <SectionTitle>Hoy en la app</SectionTitle>
        <div className="rounded-2xl bg-card ring-1 ring-border overflow-hidden divide-y divide-border/60">
          <TodayRow
            to="/admin/calendario"
            icon={CalendarDays}
            label="Versículo del día"
            value={t ? (t.verse ? verseRef(t.verse) : verseRef(rotation)) : pending}
            note={t ? (t.verse ? "Programado" : "Rotación automática") : undefined}
          />
          <TodayRow
            to="/admin/calendario"
            icon={BookOpen}
            label="Frase del día"
            value={t ? (t.phrase ?? inspirationFor(new Date())) : pending}
            note={t ? (t.phrase ? "Programada" : "Rotación automática") : undefined}
          />
          <TodayRow
            to="/admin/devocionales"
            icon={BookHeart}
            label="Devocional"
            value={t ? (t.devotional?.title ?? "Ninguno publicado") : pending}
            muted={!!t && !t.devotional}
          />
        </div>
      </section>

      <section>
        <SectionTitle>Actividad</SectionTitle>
        <div className="grid grid-cols-2 gap-3">
          <StatLink icon={BookOpen} label="Lecturas hoy" value={num(s?.readingsToday)} />
          <StatLink icon={Flame} label="Con racha activa" value={num(s?.activeStreakers)} />
          <StatLink icon={Users} label="Usuarios" value={num(s?.totalUsers)} to="/admin/usuarios" />
          <StatLink
            icon={MessageSquare}
            label="Sugerencias"
            value={alerts.feedbackTotal}
            to="/admin/sugerencias"
          />
        </div>
      </section>
    </div>
  );
}

function SectionTitle({ children }: { children: string }) {
  return (
    <h3 className="text-xs font-semibold uppercase tracking-label text-muted-foreground mb-2.5">
      {children}
    </h3>
  );
}

function TodayRow({
  to,
  icon: Icon,
  label,
  value,
  note,
  muted,
}: {
  to: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  label: string;
  value: string;
  note?: string;
  muted?: boolean;
}) {
  return (
    <Link to={to} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50 transition">
      <Icon className="size-4 shrink-0 text-primary" strokeWidth={1.6} />
      <div className="flex-1 min-w-0">
        <div className="text-caption text-muted-foreground">
          {label}
          {note && <span className="text-muted-foreground/70"> · {note}</span>}
        </div>
        <div
          className={
            "text-sm truncate " + (muted ? "text-muted-foreground" : "font-medium text-foreground")
          }
        >
          {value}
        </div>
      </div>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground/50" />
    </Link>
  );
}

function StatLink({
  icon: Icon,
  label,
  value,
  to = "/admin/analytics",
}: {
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  label: string;
  value: number | string;
  to?: string;
}) {
  return (
    <Link
      to={to}
      className="rounded-2xl bg-card ring-1 ring-border p-4 flex flex-col gap-1.5 hover:ring-primary/40 transition"
    >
      <Icon className="size-4 text-primary" strokeWidth={1.6} />
      <div className="font-display text-2xl text-foreground leading-none tabular-nums">{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </Link>
  );
}
