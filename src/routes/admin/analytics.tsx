import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Segmented } from "@/components/ui/segmented";
import { localDayKey } from "@/lib/day";
import { API_BIBLE_BOOK_IDS, BOOKS, BOOKS_BY_SLUG, VERSIONS, usfmChapterLabel } from "@/lib/bible";
import { ACHIEVEMENTS_BY_ID } from "@/lib/achievements";
import {
  TrendingUp,
  BookOpen,
  Users,
  Flame,
  BarChart3,
  Bell,
  Trophy,
  AlertTriangle,
  RefreshCw,
  Pencil,
  Gauge,
  Database,
} from "lucide-react";
import { useSheetExit } from "@/hooks/useSheetExit";
import { BottomSheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";

// bibleId (API.Bible id) → short version label ("NTV", "LBLA"...) for the
// usage-cost breakdown.
const VERSION_LABEL_BY_BIBLE_ID: Record<string, string> = Object.fromEntries(
  VERSIONS.filter((v) => v.apiBibleId).map((v) => [v.apiBibleId as string, v.short]),
);

const db = supabase as any;

// USFM id de libro ("PSA") → orden canónico (índice en la lista de 66 libros),
// para ordenar el inventario de caché por libro y capítulo en vez de por fecha.
const BOOK_ORDER_BY_USFM: Record<string, number> = Object.fromEntries(
  API_BIBLE_BOOK_IDS.map((id, i) => [id, i]),
);

// USFM id de libro ("JHN") → nombre completo ("Juan"), para la lista de
// llamadas del día (ahí sí caben nombres largos, a diferencia del inventario
// de caché que va apretado). API_BIBLE_BOOK_IDS y BOOKS están ambos en orden
// canónico, así que el índice i empareja uno con otro.
const BOOK_NAME_BY_USFM: Record<string, string> = Object.fromEntries(
  API_BIBLE_BOOK_IDS.map((id, i) => [id, BOOKS[i]?.name ?? id]),
);

/**
 * Etiqueta legible de una llamada del log: "Juan 3" para un capítulo,
 * “consulta” para una búsqueda, "Lista (spa)" para un catálogo de idioma.
 * `resource` es el campo crudo del log (id USFM, query o código de idioma).
 */
function apiCallLabel(kind: string, resource: string): string {
  if (kind === "chapter") {
    const [abbr, chapter] = resource.split(".");
    const name = BOOK_NAME_BY_USFM[abbr];
    if (name) return chapter ? `${name} ${chapter}` : name;
    return usfmChapterLabel(resource);
  }
  if (kind === "search") return `“${resource}”`;
  return `Lista (${resource})`;
}

export const Route = createFileRoute("/admin/analytics")({
  head: () => ({ meta: [{ title: "Estadísticas · Admin" }] }),
  component: AnalyticsPage,
});

// Todo el agregado pesado vive en la RPC admin_analytics_summary (una sola
// llamada, ~2 KB): antes esta página descargaba tablas completas (streaks,
// user_achievements, push_subscriptions, 5000 lecturas, 10000 filas del log
// de API.Bible) para agregarlas en el cliente, en cada refresco.
type AnalyticsSummaryRpc = {
  totalUsers: number;
  newUsersMonth: number;
  newUsersByDay: Record<string, number>;
  readingsToday: number;
  readingsWeek: number;
  uniqueReaders: number;
  topChapters: { book: string; chapter: number; count: number }[];
  topBooks: { book: string; count: number }[];
  topChapters7d: { book: string; chapter: number; count: number }[];
  topBooks7d: { book: string; count: number }[];
  topChapters30d: { book: string; chapter: number; count: number }[];
  topBooks30d: { book: string; count: number }[];
  /** Personas (sin administradores) detrás de cada «más leídos»; null en
   *  bases que aún no tienen la migración 20261117130000. */
  topReaders: number | null;
  topReaders7d: number | null;
  topReaders30d: number | null;
  activeStreakers: number;
  longestActive: number;
  streakBuckets: Record<string, number>;
  atRiskCount: number;
  atRiskUsers: { name: string; streak: number }[];
  topStreaks: { name: string; streak: number }[];
  topAchievements: { id: string; count: number }[];
  uniqueAchievers: number;
  totalUnlocks: number;
  pushSubscribers: number;
  notifiedToday: number;
  hourBuckets: Record<string, number>;
  notesCount: number;
  highlightsCount: number;
  favoritesCount: number;
  devotionalFavCount: number;
  apiCallsToday: number;
  apiCallsWeek: number;
  apiCallsMonth: number;
  apiBillingResetsOn: string | null;
  apiCallsByDay: Record<string, number>;
  apiCallsByVersion: { bibleId: string; count: number }[];
  apiTopResources: { kind: string; resource: string; bibleId: string; count: number }[];
  apiCacheTotal: number;
  apiCacheFresh: number;
  apiCacheByVersion: { bibleId: string; count: number }[];
};

function chapterEntryLabel(c: { book: string; chapter: number; count: number }) {
  return { label: `${BOOKS_BY_SLUG[c.book]?.name ?? c.book} ${c.chapter}`, count: c.count };
}

function bookEntryLabel(b: { book: string; count: number }) {
  return { label: BOOKS_BY_SLUG[b.book]?.name ?? b.book, count: b.count };
}

async function fetchAnalytics() {
  const now = new Date();
  const { data, error } = await db.rpc("admin_analytics_summary", {
    p_tz_offset_min: -now.getTimezoneOffset(),
  });
  if (error) throw error;
  // OJO con el sesgo de versiones: la RPC desplegada en la base puede ser más
  // vieja que este código (las migraciones corren en su propio workflow), así
  // que TODO campo nuevo debe leerse con default — data.topStreaks.length
  // sobre un summary v1 llegó a tumbar la página entera.
  const raw = (data ?? {}) as Partial<AnalyticsSummaryRpc>;
  const s: AnalyticsSummaryRpc = {
    totalUsers: raw.totalUsers ?? 0,
    newUsersMonth: raw.newUsersMonth ?? 0,
    newUsersByDay: raw.newUsersByDay ?? {},
    readingsToday: raw.readingsToday ?? 0,
    readingsWeek: raw.readingsWeek ?? 0,
    uniqueReaders: raw.uniqueReaders ?? 0,
    topChapters: raw.topChapters ?? [],
    topBooks: raw.topBooks ?? [],
    topChapters7d: raw.topChapters7d ?? [],
    topBooks7d: raw.topBooks7d ?? [],
    topChapters30d: raw.topChapters30d ?? [],
    topBooks30d: raw.topBooks30d ?? [],
    topReaders: raw.topReaders ?? null,
    topReaders7d: raw.topReaders7d ?? null,
    topReaders30d: raw.topReaders30d ?? null,
    activeStreakers: raw.activeStreakers ?? 0,
    longestActive: raw.longestActive ?? 0,
    streakBuckets: raw.streakBuckets ?? {},
    atRiskCount: raw.atRiskCount ?? 0,
    atRiskUsers: raw.atRiskUsers ?? [],
    topStreaks: raw.topStreaks ?? [],
    topAchievements: raw.topAchievements ?? [],
    uniqueAchievers: raw.uniqueAchievers ?? 0,
    totalUnlocks: raw.totalUnlocks ?? 0,
    pushSubscribers: raw.pushSubscribers ?? 0,
    notifiedToday: raw.notifiedToday ?? 0,
    hourBuckets: raw.hourBuckets ?? {},
    notesCount: raw.notesCount ?? 0,
    highlightsCount: raw.highlightsCount ?? 0,
    favoritesCount: raw.favoritesCount ?? 0,
    devotionalFavCount: raw.devotionalFavCount ?? 0,
    apiCallsToday: raw.apiCallsToday ?? 0,
    apiCallsWeek: raw.apiCallsWeek ?? 0,
    apiCallsMonth: raw.apiCallsMonth ?? 0,
    apiBillingResetsOn: raw.apiBillingResetsOn ?? null,
    apiCallsByDay: raw.apiCallsByDay ?? {},
    apiCallsByVersion: raw.apiCallsByVersion ?? [],
    apiTopResources: raw.apiTopResources ?? [],
    apiCacheTotal: raw.apiCacheTotal ?? 0,
    apiCacheFresh: raw.apiCacheFresh ?? 0,
    apiCacheByVersion: raw.apiCacheByVersion ?? [],
  };

  // Series de 14 días: la RPC devuelve mapas día→conteo; aquí solo se rellenan
  // los huecos y se les pone etiqueta. `key` (YYYY-MM-DD local) permite el
  // drill-down por horas al tocar una barra.
  const todayKey = localDayKey(now);
  const dailySeries = (byDay: Record<string, number>) =>
    Array.from({ length: 14 }, (_, i) => {
      const d = new Date(now.getTime() - (13 - i) * 86400000);
      const key = localDayKey(d);
      return {
        key,
        label: `${d.getDate()}/${d.getMonth() + 1}`,
        day: d.getDate(),
        month: d.getMonth() + 1,
        isToday: key === todayKey,
        count: byDay[key] ?? 0,
      };
    });

  return {
    totalUsers: s.totalUsers,
    newUsersMonth: s.newUsersMonth,
    newUsersDaily: dailySeries(s.newUsersByDay),
    readingsToday: s.readingsToday,
    readingsWeek: s.readingsWeek,
    uniqueReaders: s.uniqueReaders,
    // Nombres bonitos del catálogo ("Génesis 1") en vez del slug crudo
    // ("genesis 1"), en el histórico y en las ventanas de tendencia.
    topChapters: s.topChapters.map(chapterEntryLabel),
    topBooks: s.topBooks.map(bookEntryLabel),
    topChapters7d: s.topChapters7d.map(chapterEntryLabel),
    topBooks7d: s.topBooks7d.map(bookEntryLabel),
    topChapters30d: s.topChapters30d.map(chapterEntryLabel),
    topBooks30d: s.topBooks30d.map(bookEntryLabel),
    topReaders: s.topReaders,
    topReaders7d: s.topReaders7d,
    topReaders30d: s.topReaders30d,
    activeStreakers: s.activeStreakers,
    longestActive: s.longestActive,
    streakBuckets: s.streakBuckets,
    atRiskUsers: s.atRiskUsers,
    atRiskCount: s.atRiskCount,
    topStreaks: s.topStreaks,
    topAchievements: s.topAchievements.map((a) => ({
      label: ACHIEVEMENTS_BY_ID[a.id]?.label ?? a.id,
      count: a.count,
    })),
    uniqueAchievers: s.uniqueAchievers,
    totalUnlocks: s.totalUnlocks,
    pushSubscribers: s.pushSubscribers,
    notifiedToday: s.notifiedToday,
    hourBuckets: s.hourBuckets,
    notesCount: s.notesCount,
    highlightsCount: s.highlightsCount,
    favoritesCount: s.favoritesCount,
    devotionalFavCount: s.devotionalFavCount,
    apiCallsToday: s.apiCallsToday,
    apiCallsWeek: s.apiCallsWeek,
    apiCallsMonth: s.apiCallsMonth,
    apiBillingResetsOn: s.apiBillingResetsOn,
    apiCallsDaily: dailySeries(s.apiCallsByDay),
    apiCallsByVersionList: s.apiCallsByVersion.map((v) => ({
      label: VERSION_LABEL_BY_BIBLE_ID[v.bibleId] ?? v.bibleId,
      count: v.count,
    })),
    // "Cantares 2 · NBLA" en vez del id USFM crudo ("SNG.2"): con nombre de
    // libro legible y la versión visible, dos versiones del mismo capítulo ya
    // no parecen un cobro duplicado.
    apiTopResources: s.apiTopResources.map((r) => {
      const what = r.kind === "search" ? `“${r.resource}”` : usfmChapterLabel(r.resource);
      const ver = VERSION_LABEL_BY_BIBLE_ID[r.bibleId];
      return { label: ver ? `${what} · ${ver}` : what, count: r.count };
    }),
    apiCacheTotal: s.apiCacheTotal,
    apiCacheFresh: s.apiCacheFresh,
    apiCacheByVersionList: s.apiCacheByVersion.map((v) => ({
      label: VERSION_LABEL_BY_BIBLE_ID[v.bibleId] ?? v.bibleId,
      count: v.count,
    })),
  };
}

type TopWindow = "all" | "30d" | "7d";

/** Barra del gráfico diario de API (una por día, con clave para el drill). */
type ApiDay = {
  key: string;
  label: string;
  day: number;
  month: number;
  isToday: boolean;
  count: number;
};

/** "2026-08-20" → "20/8/2026" para el aviso de reinicio del cupo. */
function formatResetDate(iso: string | null): string | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  return `${Number(m[3])}/${Number(m[2])}/${m[1]}`;
}

function AnalyticsPage() {
  const [detail, setDetail] = useState<DetailRequest | null>(null);
  const [apiDay, setApiDay] = useState<ApiDay | null>(null);
  const [cacheOpen, setCacheOpen] = useState(false);
  const [topWindow, setTopWindow] = useState<TopWindow>("all");
  const [tab, setTab] = useState<"lectura" | "rachas" | "tecnico">("lectura");
  const { data, isLoading, isError, isFetching, dataUpdatedAt, refetch } = useQuery({
    queryKey: ["admin-analytics"],
    queryFn: fetchAnalytics,
    staleTime: 60_000,
    refetchInterval: 60_000,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="size-6 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
      </div>
    );
  }

  // Sin la RPC admin_analytics_summary (migraciones pendientes de aplicar,
  // p. ej. en un deploy de preview) los datos no se pueden calcular — mejor
  // decirlo claro que pintar el panel entero en cero.
  if (isError && !data) {
    return (
      <div className="max-w-2xl">
        <h2 className="font-display italic text-2xl text-foreground mb-2">Estadísticas</h2>
        <div className="rounded-2xl bg-muted/40 ring-1 ring-border/60 px-5 py-6 text-sm text-muted-foreground">
          <p className="font-medium text-foreground mb-1">No se pudieron cargar las métricas.</p>
          <p>Prueba de nuevo en un momento.</p>
          <button
            onClick={() => refetch()}
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-primary"
          >
            <RefreshCw className="size-3.5" /> Reintentar
          </button>
        </div>
      </div>
    );
  }

  const topChapters =
    (topWindow === "7d"
      ? data?.topChapters7d
      : topWindow === "30d"
        ? data?.topChapters30d
        : data?.topChapters) ?? [];
  const topBooks =
    (topWindow === "7d"
      ? data?.topBooks7d
      : topWindow === "30d"
        ? data?.topBooks30d
        : data?.topBooks) ?? [];
  const topReaders =
    (topWindow === "7d"
      ? data?.topReaders7d
      : topWindow === "30d"
        ? data?.topReaders30d
        : data?.topReaders) ?? null;
  // Con menos de 3 lectores el «top» es lo de una o dos personas: se dice.
  const fewReaders = topReaders !== null && topReaders < MIN_TOP_READERS;
  const maxChapters = Math.max(1, ...topChapters.map((c) => c.count));
  const maxBooks = Math.max(1, ...topBooks.map((c) => c.count));
  const maxAchievements = Math.max(1, ...(data?.topAchievements.map((c) => c.count) ?? [1]));
  const maxStreakBucket = Math.max(1, ...Object.values(data?.streakBuckets ?? {}));
  const maxNewUsersDay = Math.max(1, ...(data?.newUsersDaily.map((d) => d.count) ?? [1]));
  const maxHourBucket = Math.max(1, ...Object.values(data?.hourBuckets ?? {}));
  const maxApiCacheVersion = Math.max(
    1,
    ...(data?.apiCacheByVersionList.map((v) => v.count) ?? [1]),
  );

  return (
    <div className="max-w-2xl">
      <div className="flex items-start justify-between gap-3 mb-1">
        <h2 className="font-display italic text-2xl text-foreground">Estadísticas</h2>
        <button
          onClick={() => refetch()}
          disabled={isFetching}
          className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition rounded-lg px-2 py-1 -mr-2 disabled:opacity-50"
        >
          <RefreshCw className={"size-3.5 " + (isFetching ? "animate-spin" : "")} />
          Actualizar
        </button>
      </div>
      <p className="text-sm text-muted-foreground mb-5">
        Actividad de usuarios y lectura · actualizado{" "}
        {dataUpdatedAt
          ? new Date(dataUpdatedAt).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })
          : "…"}
        , cada 60s.
      </p>

      <Segmented
        label="Bloque"
        className="mb-6"
        value={tab}
        onChange={setTab}
        options={[
          { id: "lectura", label: "Lectura" },
          { id: "rachas", label: "Rachas" },
          { id: "tecnico", label: "Técnico" },
        ]}
      />

      {tab === "lectura" && (
        <>
          {/* KPI row — tocar una tarjeta abre el detalle por usuario */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8">
            <KpiCard icon={Users} label="Usuarios totales" value={data?.totalUsers ?? 0} />
            <KpiCard
              icon={TrendingUp}
              label="Nuevos (30d)"
              value={data?.newUsersMonth ?? 0}
              onClick={() =>
                setDetail({ metric: "new_users_month", title: "Usuarios nuevos (30 días)" })
              }
            />
            <KpiCard
              icon={BookOpen}
              label="Lecturas hoy"
              value={data?.readingsToday ?? 0}
              onClick={() => setDetail({ metric: "readers_today", title: "Quién leyó hoy" })}
            />
            <KpiCard
              icon={BookOpen}
              label="Lecturas (7d)"
              value={data?.readingsWeek ?? 0}
              onClick={() =>
                setDetail({ metric: "readers_week", title: "Lectores últimos 7 días" })
              }
            />
          </div>

          {/* Nuevos usuarios por día */}
          <ChartSection icon={TrendingUp} title="Usuarios nuevos (14 días)">
            <VerticalBars data={data?.newUsersDaily ?? []} max={maxNewUsersDay} />
          </ChartSection>

          {/* Top chapters */}
          <ChartSection
            icon={BarChart3}
            title="Capítulos más leídos"
            action={<WindowToggle value={topWindow} onChange={setTopWindow} />}
          >
            {fewReaders ? (
              <FewReaders n={topReaders!} />
            ) : (
              <>
                <RankedBars items={topChapters} max={maxChapters} />
                <p className="text-caption text-muted-foreground/70 mt-2">
                  Personas que lo terminaron (sin administradores).
                </p>
              </>
            )}
          </ChartSection>

          {/* Top books */}
          <ChartSection
            icon={BookOpen}
            title="Libros más leídos"
            action={<WindowToggle value={topWindow} onChange={setTopWindow} />}
          >
            {fewReaders ? (
              <FewReaders n={topReaders!} />
            ) : (
              <>
                <RankedBars items={topBooks} max={maxBooks} />
                <p className="text-caption text-muted-foreground/70 mt-2">
                  Personas que leyeron algo de él (sin administradores).
                </p>
              </>
            )}
          </ChartSection>

          {/* Content activity */}
          <ChartSection icon={Pencil} title="Actividad de contenido">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <KpiCard
                icon={Pencil}
                label="Notas"
                value={data?.notesCount ?? 0}
                onClick={() => setDetail({ metric: "notes", title: "Notas por usuario" })}
              />
              <KpiCard
                icon={Pencil}
                label="Marcadores"
                value={data?.highlightsCount ?? 0}
                onClick={() => setDetail({ metric: "highlights", title: "Marcadores por usuario" })}
              />
              <KpiCard
                icon={Pencil}
                label="Favoritos"
                value={data?.favoritesCount ?? 0}
                onClick={() => setDetail({ metric: "favorites", title: "Favoritos por usuario" })}
              />
              <KpiCard
                icon={Pencil}
                label="Devocionales guardados"
                value={data?.devotionalFavCount ?? 0}
                onClick={() =>
                  setDetail({
                    metric: "devotional_favs",
                    title: "Devocionales guardados por usuario",
                  })
                }
              />
            </div>
          </ChartSection>
        </>
      )}

      {tab === "rachas" && (
        <>
          {/* Streak KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8">
            <KpiCard
              icon={Flame}
              label="Con racha activa"
              value={data?.activeStreakers ?? 0}
              onClick={() => setDetail({ metric: "active_streaks", title: "Rachas activas" })}
            />
            <KpiCard
              icon={Flame}
              label="Racha más larga"
              value={`${data?.longestActive ?? 0}d`}
              onClick={() => setDetail({ metric: "active_streaks", title: "Rachas activas" })}
            />
            <KpiCard
              icon={Users}
              label="Lectores últimos 7d"
              value={data?.uniqueReaders ?? 0}
              onClick={() =>
                setDetail({ metric: "readers_week", title: "Lectores últimos 7 días" })
              }
            />
            <KpiCard
              icon={AlertTriangle}
              label="Racha en riesgo hoy"
              value={data?.atRiskCount ?? 0}
              onClick={() => setDetail({ metric: "at_risk", title: "Rachas en riesgo" })}
            />
          </div>

          {/* Racha en riesgo */}
          {data && data.atRiskUsers.length > 0 && (
            <ChartSection icon={AlertTriangle} title="Rachas en riesgo de romperse">
              <div className="flex flex-col gap-2">
                {data.atRiskUsers.map((u, i) => (
                  <div key={i} className="flex items-center justify-between text-sm">
                    <span className="text-foreground truncate">{u.name}</span>
                    <span className="text-xs tabular-nums text-streak shrink-0">{u.streak}d</span>
                  </div>
                ))}
              </div>
              <p className="text-caption text-muted-foreground/70 mt-2">
                Si no leen hoy, pierden la racha mañana.
              </p>
            </ChartSection>
          )}

          {/* Top rachas con nombre */}
          {data && data.topStreaks.length > 0 && (
            <ChartSection icon={Flame} title="Rachas activas más largas">
              <div className="flex flex-col gap-2">
                {data.topStreaks.map((u, i) => (
                  <div key={i} className="flex items-center justify-between text-sm">
                    <span className="text-foreground truncate">{u.name}</span>
                    <span className="text-xs tabular-nums text-primary shrink-0">{u.streak}d</span>
                  </div>
                ))}
              </div>
              <p className="text-caption text-muted-foreground/70 mt-2">
                Solo rachas vivas (leer hoy no las rompería).
              </p>
            </ChartSection>
          )}

          {/* Streak distribution */}
          <ChartSection icon={Flame} title="Distribución de rachas activas">
            <div className="flex items-end gap-3 h-24">
              {Object.entries(data?.streakBuckets ?? {}).map(([label, count]) => (
                <div key={label} className="flex-1 flex flex-col items-center gap-1">
                  <span className="text-2xs tabular-nums text-muted-foreground">{count}</span>
                  <div
                    className="w-full rounded-t-md bg-primary/60"
                    style={{
                      height: `${(count / maxStreakBucket) * 72}px`,
                      minHeight: count > 0 ? 4 : 0,
                    }}
                  />
                  <span className="text-2xs text-muted-foreground">{label}</span>
                </div>
              ))}
            </div>
            <p className="text-caption text-muted-foreground/70 mt-2">
              Días consecutivos de racha activa.
            </p>
          </ChartSection>

          {/* Achievements */}
          <ChartSection icon={Trophy} title="Logros más desbloqueados">
            {data?.topAchievements.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4 text-center">Sin datos todavía.</p>
            ) : (
              <>
                <RankedBars items={data?.topAchievements ?? []} max={maxAchievements} />
                <button
                  onClick={() => setDetail({ metric: "achievers", title: "Logros por usuario" })}
                  className="text-caption text-muted-foreground/70 mt-3 underline decoration-dotted underline-offset-2 text-left"
                >
                  {data?.uniqueAchievers ?? 0} usuarios con al menos un logro ·{" "}
                  {data?.totalUnlocks ?? 0} logros desbloqueados en total. Ver por usuario
                </button>
              </>
            )}
          </ChartSection>
        </>
      )}

      {tab === "tecnico" && (
        <>
          {/* Push notifications */}
          <ChartSection icon={Bell} title="Notificaciones push">
            <div className="grid grid-cols-2 gap-3 mb-4">
              <KpiCard
                icon={Bell}
                label={`Suscritos · ${data && data.totalUsers > 0 ? Math.round((data.pushSubscribers / data.totalUsers) * 100) : 0}%`}
                value={data?.pushSubscribers ?? 0}
                onClick={() =>
                  setDetail({ metric: "push_subscribers", title: "Suscritos a notificaciones" })
                }
              />
              <KpiCard
                icon={Bell}
                label="Notificados hoy"
                value={data?.notifiedToday ?? 0}
                onClick={() => setDetail({ metric: "notified_today", title: "Notificados hoy" })}
              />
            </div>
            <VerticalBars
              data={Object.entries(data?.hourBuckets ?? {}).map(([label, count]) => ({
                label,
                count,
              }))}
              max={maxHourBucket}
            />
            <p className="text-caption text-muted-foreground/70 mt-2">
              Horario preferido del recordatorio diario.
            </p>
          </ChartSection>

          {/* API.Bible usage / cost — solo los dos totales; el desglose por
            capítulo/versión vive ahora en "Capítulos en caché", que lo hace mejor. */}
          <ChartSection icon={Gauge} title="Gasto de API.Bible">
            <div className="grid grid-cols-2 gap-3 mb-2">
              <KpiCard
                icon={Gauge}
                label="Llamadas hoy"
                value={data?.apiCallsToday ?? 0}
                onClick={() => {
                  const now = new Date();
                  setApiDay({
                    key: localDayKey(now),
                    label: `${now.getDate()}/${now.getMonth() + 1}`,
                    day: now.getDate(),
                    month: now.getMonth() + 1,
                    isToday: true,
                    count: data?.apiCallsToday ?? 0,
                  });
                }}
              />
              <KpiCard icon={Gauge} label="Llamadas (mes)" value={data?.apiCallsMonth ?? 0} />
            </div>
            {formatResetDate(data?.apiBillingResetsOn ?? null) && (
              <p className="text-caption text-muted-foreground/70">
                El cupo mensual se reinicia el {formatResetDate(data?.apiBillingResetsOn ?? null)}.
                Toca “Llamadas hoy” para ver la lista de llamadas de hoy, en orden.
              </p>
            )}
          </ChartSection>

          {/* Capítulos en caché (inventario real, distinto del gasto) */}
          <ChartSection icon={Database} title="Capítulos en caché (precargados)">
            <div className="grid grid-cols-2 gap-3 mb-4">
              <KpiCard icon={Database} label="En caché ahora" value={data?.apiCacheTotal ?? 0} />
              <KpiCard icon={RefreshCw} label="Frescos (<14d)" value={data?.apiCacheFresh ?? 0} />
            </div>
            {data && data.apiCacheByVersionList.length > 0 ? (
              <>
                <h4 className="text-xs font-medium text-muted-foreground mb-2">Por versión</h4>
                <RankedBars items={data.apiCacheByVersionList} max={maxApiCacheVersion} />
                <button
                  onClick={() => setCacheOpen(true)}
                  className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-primary underline decoration-dotted underline-offset-2"
                >
                  Ver los {data.apiCacheTotal} capítulos precacheados
                </button>
                <p className="text-caption text-muted-foreground/70 mt-3">
                  Capítulos guardados: se sirven sin gastar cupo (caducan a los 30 días).
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground py-2 text-center">
                Aún no hay capítulos guardados.
              </p>
            )}
          </ChartSection>
        </>
      )}

      {detail && <DetailSheet detail={detail} onClose={() => setDetail(null)} />}
      {apiDay && <ApiCallsSheet day={apiDay} onClose={() => setApiDay(null)} />}
      {cacheOpen && <ApiCacheSheet onClose={() => setCacheOpen(false)} />}
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  onClick,
}: {
  icon: typeof Users;
  label: string;
  value: number | string;
  /** Al tocar, abre el detalle por usuario de esta métrica. */
  onClick?: () => void;
}) {
  const inner = (
    <>
      <Icon className="size-4 text-primary" strokeWidth={1.5} />
      <div className="font-display text-2xl text-foreground leading-none">{value}</div>
      <div className="text-caption text-muted-foreground leading-tight">{label}</div>
    </>
  );
  if (!onClick) {
    return (
      <div className="rounded-2xl bg-card ring-1 ring-border p-4 flex flex-col gap-2">{inner}</div>
    );
  }
  return (
    <button
      onClick={onClick}
      className="rounded-2xl bg-card ring-1 ring-border p-4 flex flex-col gap-2 text-left transition hover:ring-primary/40 active:scale-[0.98]"
    >
      {inner}
    </button>
  );
}

// ── Detalle por usuario de una métrica (admin_analytics_detail) ──────────────
// Se pide SOLO al abrir: el detalle no encarece la carga normal del panel.

type DetailRequest = { metric: string; title: string };

function DetailSheet({ detail, onClose }: { detail: DetailRequest; onClose: () => void }) {
  const q = useQuery({
    queryKey: ["admin-analytics-detail", detail.metric],
    queryFn: async () => {
      const { data, error } = await db.rpc("admin_analytics_detail", {
        p_metric: detail.metric,
        p_tz_offset_min: -new Date().getTimezoneOffset(),
      });
      if (error) throw error;
      return (data ?? []) as { name: string; value: string }[];
    },
    staleTime: 60_000,
    retry: false,
  });

  // Hoja común: velo, asa arrastrable y salida animada.
  const sheet = useSheetExit(onClose);

  return (
    <BottomSheet
      sheet={sheet}
      zIndex="z-[100]"
      className="bg-card rounded-t-3xl max-h-[80vh] shadow-2xl"
    >
      <SheetGrabber />
      <div className="px-5 pt-0 pb-3 flex items-center justify-between border-b border-border/40">
        <h3 className="text-sm font-semibold text-foreground">{detail.title}</h3>
        <SheetClose />
      </div>
      <div className="px-5 py-3 overflow-y-auto overscroll-contain">
        {q.isLoading && (
          <div className="flex justify-center py-8">
            <div className="size-5 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
          </div>
        )}
        {q.isError && (
          <p className="text-sm text-muted-foreground py-6 text-center">
            No se pudo cargar. Prueba de nuevo en un momento.
          </p>
        )}
        {q.data && q.data.length === 0 && (
          <p className="text-sm text-muted-foreground py-6 text-center">Sin datos todavía.</p>
        )}
        {q.data && q.data.length > 0 && (
          <div className="flex flex-col divide-y divide-border/40">
            {q.data.map((row, i) => (
              <div key={i} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="text-foreground truncate">{row.name}</span>
                <span className="text-xs tabular-nums text-muted-foreground shrink-0">
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        )}
        <div className="h-[max(env(safe-area-inset-bottom),12px)]" />
      </div>
    </BottomSheet>
  );
}

function ChartSection({
  icon: Icon,
  title,
  action,
  children,
}: {
  icon: typeof BarChart3;
  title: string;
  /** Control opcional alineado a la derecha del título (p. ej. selector de ventana). */
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-6 rounded-2xl bg-card ring-1 ring-border p-5">
      <div className="flex items-center gap-2 mb-4">
        <Icon className="size-4 text-primary" strokeWidth={1.6} />
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {action && <div className="ml-auto">{action}</div>}
      </div>
      {children}
    </div>
  );
}

function WindowToggle({ value, onChange }: { value: TopWindow; onChange: (w: TopWindow) => void }) {
  const options: { id: TopWindow; label: string }[] = [
    { id: "all", label: "Todo" },
    { id: "30d", label: "30d" },
    { id: "7d", label: "7d" },
  ];
  return (
    <div className="flex rounded-full bg-muted/50 p-0.5 gap-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          className={
            "px-2.5 py-1 rounded-full text-caption font-semibold transition " +
            (value === o.id
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground")
          }
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Lista horizontal de barras rankeadas (capítulos, libros, logros...). */
function RankedBars({ items, max }: { items: { label: string; count: number }[]; max: number }) {
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground py-4 text-center">Sin datos todavía.</p>;
  }
  return (
    <div className="flex flex-col gap-2.5">
      {items.map(({ label, count }) => (
        <div key={label} className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground w-28 shrink-0 truncate">{label}</span>
          <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden">
            <div
              className="h-full rounded-full bg-primary/70"
              style={{ width: `${(count / max) * 100}%` }}
            />
          </div>
          <span className="text-xs tabular-nums text-muted-foreground w-6 text-right">{count}</span>
        </div>
      ))}
    </div>
  );
}

/** Barras verticales para series cortas (días, franjas horarias...). */
function VerticalBars({ data, max }: { data: { label: string; count: number }[]; max: number }) {
  return (
    <div className="flex items-end gap-2 h-24">
      {data.map(({ label, count }, i) => (
        <div key={`${label}-${i}`} className="flex-1 flex flex-col items-center gap-1">
          <span className="text-2xs tabular-nums text-muted-foreground">{count}</span>
          <div
            className="w-full rounded-t-md bg-primary/60"
            style={{ height: `${(count / max) * 72}px`, minHeight: count > 0 ? 4 : 0 }}
          />
          <span className="text-micro text-muted-foreground truncate w-full text-center">
            {label}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Una llamada del log de API.Bible, ya con etiqueta y versión resueltas. */
type ApiCall = { time: string; label: string; version: string };

/**
 * Lista de llamadas reales a API.Bible de un día (admin_api_calls_list), en
 * orden de llamada, al tocar "Llamadas hoy". A diferencia de "más consumen"
 * (agregado por capítulo/versión en 14 días), esto es la traza cruda del día:
 * cada llamada con su hora, libro·capítulo (o búsqueda) y versión.
 */
function ApiCallsSheet({ day, onClose }: { day: ApiDay; onClose: () => void }) {
  const q = useQuery({
    queryKey: ["admin-api-calls", day.key],
    queryFn: async () => {
      const { data, error } = await db.rpc("admin_api_calls_list", {
        p_day: day.key,
        p_tz_offset_min: -new Date().getTimezoneOffset(),
      });
      if (error) throw error;
      return (
        (data ?? []) as { time: string; kind: string; bibleId: string; resource: string }[]
      ).map(
        (r): ApiCall => ({
          time: r.time,
          label: apiCallLabel(r.kind, r.resource),
          version: VERSION_LABEL_BY_BIBLE_ID[r.bibleId] ?? r.bibleId,
        }),
      );
    },
    staleTime: 60_000,
    retry: false,
  });

  const calls = q.data ?? [];

  // Hoja común: velo, asa arrastrable y salida animada.
  const sheet = useSheetExit(onClose);

  return (
    <BottomSheet
      sheet={sheet}
      zIndex="z-[100]"
      className="bg-card rounded-t-3xl max-h-[80vh] shadow-2xl"
    >
      <SheetGrabber />
      <div className="px-5 pt-0 pb-3 flex items-center justify-between border-b border-border/40">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            Llamadas · {day.day}/{day.month}
          </h3>
          <p className="text-caption text-muted-foreground">
            {calls.length} llamada{calls.length === 1 ? "" : "s"} ese día · en orden, hora local
          </p>
        </div>
        <SheetClose />
      </div>
      <div className="px-5 py-3 overflow-y-auto overscroll-contain">
        {q.isLoading && (
          <div className="flex justify-center py-8">
            <div className="size-5 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
          </div>
        )}
        {q.isError && (
          <p className="text-sm text-muted-foreground py-6 text-center">
            No se pudo cargar. Prueba de nuevo en un momento.
          </p>
        )}
        {q.data && calls.length === 0 && (
          <p className="text-sm text-muted-foreground py-6 text-center">Sin llamadas ese día.</p>
        )}
        {calls.length > 0 && (
          <div className="flex flex-col divide-y divide-border/40">
            {calls.map((c, i) => (
              <div key={i} className="flex items-center gap-3 py-2.5 text-sm">
                <span className="text-xs tabular-nums text-muted-foreground shrink-0 w-10">
                  {c.time}
                </span>
                <span className="text-foreground truncate flex-1">{c.label}</span>
                <span className="text-xs text-muted-foreground shrink-0">{c.version}</span>
              </div>
            ))}
          </div>
        )}
        <div className="h-[max(env(safe-area-inset-bottom),12px)]" />
      </div>
    </BottomSheet>
  );
}

/**
 * Inventario completo de la caché (admin_api_cache_list): TODOS los capítulos
 * precacheados ahora, no solo el top de gasto. Con buscador porque pueden ser
 * cientos, y con la antigüedad de cada uno (fresco < 14d; luego pendiente de
 * refresco hasta caducar a los 30).
 */
function ApiCacheSheet({ onClose }: { onClose: () => void }) {
  const [filter, setFilter] = useState("");
  const q = useQuery({
    queryKey: ["admin-api-cache-list"],
    queryFn: async () => {
      const { data, error } = await db.rpc("admin_api_cache_list");
      if (error) throw error;
      return ((data ?? []) as { bibleId: string; chapterId: string; ageDays: number }[])
        .map((r) => {
          const [book, chapterStr] = r.chapterId.split(".");
          const version = VERSION_LABEL_BY_BIBLE_ID[r.bibleId] ?? r.bibleId;
          return {
            label: `${usfmChapterLabel(r.chapterId)} · ${version}`,
            ageDays: r.ageDays,
            // Claves de orden canónico: libro (orden bíblico) → capítulo → versión.
            order: BOOK_ORDER_BY_USFM[book] ?? 999,
            chapter: parseInt(chapterStr, 10) || 0,
            version,
          };
        })
        .sort(
          (a, b) =>
            a.order - b.order || a.chapter - b.chapter || a.version.localeCompare(b.version),
        );
    },
    staleTime: 60_000,
    retry: false,
  });

  const rows = q.data ?? [];
  const needle = filter.trim().toLowerCase();
  const shown = needle ? rows.filter((r) => r.label.toLowerCase().includes(needle)) : rows;

  // Hoja común: velo, asa arrastrable y salida animada.
  const sheet = useSheetExit(onClose);

  return (
    <BottomSheet
      sheet={sheet}
      zIndex="z-[100]"
      className="bg-card rounded-t-3xl max-h-[85vh] shadow-2xl"
    >
      <SheetGrabber />
      <div className="px-5 pt-0 pb-3 border-b border-border/40">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Capítulos en caché</h3>
            <p className="text-caption text-muted-foreground">
              {rows.length} precacheado{rows.length === 1 ? "" : "s"} · se sirven sin gastar cupo
            </p>
          </div>
          <SheetClose />
        </div>
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Buscar capítulo o versión…"
          // text-base (16px): por debajo de 16px iOS Safari hace zoom al
          // enfocar el input; con 16px se evita ese zoom molesto en móvil.
          className="w-full rounded-lg bg-muted/50 ring-1 ring-border/60 px-3 py-2 text-base text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:ring-primary/40"
        />
      </div>
      <div className="px-5 py-3 overflow-y-auto overscroll-contain">
        {q.isLoading && (
          <div className="flex justify-center py-8">
            <div className="size-5 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
          </div>
        )}
        {q.isError && (
          <p className="text-sm text-muted-foreground py-6 text-center">
            No se pudo cargar. Prueba de nuevo en un momento.
          </p>
        )}
        {q.data && rows.length === 0 && (
          <p className="text-sm text-muted-foreground py-6 text-center">Nada en caché todavía.</p>
        )}
        {q.data && rows.length > 0 && shown.length === 0 && (
          <p className="text-sm text-muted-foreground py-6 text-center">Sin coincidencias.</p>
        )}
        {shown.length > 0 && (
          <div className="flex flex-col divide-y divide-border/40">
            {shown.map((r, i) => (
              <div key={i} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="text-foreground truncate">{r.label}</span>
                <span
                  className={
                    "text-xs tabular-nums shrink-0 " +
                    (r.ageDays >= 14 ? "text-streak" : "text-muted-foreground")
                  }
                >
                  {r.ageDays >= 30
                    ? `hace ${r.ageDays}d · por purgar`
                    : r.ageDays >= 14
                      ? `hace ${r.ageDays}d · caduca en ${30 - r.ageDays}d`
                      : `hace ${r.ageDays}d`}
                </span>
              </div>
            ))}
          </div>
        )}
        <div className="h-[max(env(safe-area-inset-bottom),12px)]" />
      </div>
    </BottomSheet>
  );
}

const MIN_TOP_READERS = 3;

function FewReaders({ n }: { n: number }) {
  return (
    <p className="text-sm text-muted-foreground py-4 text-center">
      {n === 0
        ? "Aún nadie ha terminado capítulos en este periodo."
        : `Aún pocos lectores para comparar (${n}).`}
    </p>
  );
}
