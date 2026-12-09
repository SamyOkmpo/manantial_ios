import { createFileRoute, Link } from "@tanstack/react-router";
import { StreakRulesSheet } from "@/components/streak/StreakRulesSheet";
import { WeeklyGoalSummary } from "@/components/streak/WeeklyGoal";
import { GraceReserve } from "@/components/streak/GraceReserve";
import type { CoveredKind } from "@/lib/bible.functions";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Sparkles,
  Flame,
  Trophy,
  BookOpen,
  Library,
  Lock,
  Droplets,
  Highlighter,
  PenLine,
  Star,
  Heart,
  Sunrise,
  Moon,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Check,
  Clock,
} from "lucide-react";
import { Segmented } from "@/components/ui/segmented";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useEntranceFloat } from "@/hooks/useEntranceFloat";
import { AppShell } from "@/components/AppShell";
import { GlyphIcon } from "@/components/streak/GlyphIcon";
import { ACHIEVEMENT_ICONS } from "@/components/streak/achievement-icons";
import { tierBarBackground, tierTileStyle } from "@/components/streak/tier-style";
import { PageHeader } from "@/components/PageParts";
import { CaminoIcon } from "@/components/streak/CaminoIcon";
import { GuestNudge } from "@/components/GuestNudge";
import { useIsGuest } from "@/hooks/useIsGuest";
import { useSession } from "@/hooks/useSession";
import {
  READING_STATS_STALE_MS,
  fetchReadingStats,
  useDailyActivity,
} from "@/hooks/useDailyActivity";
import { BOOKS, BOOKS_BY_SLUG } from "@/lib/bible";
import { localDayKey } from "@/lib/day";
import {
  MILESTONES,
  READING_ACHIEVEMENTS,
  ACHIEVEMENT_FAMILIES,
  ACHIEVEMENT_SECTIONS,
  computeCamino,
  computeFamilyState,
  ACHIEVEMENTS_BY_ID,
  CAMINO_STAGES,
  tierOf,
  tierHex,
  TIER_META,
  type AchievementIconKey,
  type AchievementTier,
  type CaminoState,
  type FamilyState,
  type FamilyLevelState,
  type ReadingStatsInput,
} from "@/lib/achievements";
import { markAchievementsSeen, listEarnedAchievements } from "@/lib/achievements.functions";
import { getReadingTime } from "@/lib/reading-time.functions";
import {
  ShareAchievementSheet,
  type ShareAchievementData,
} from "@/components/ShareAchievementSheet";
import { challengeForDate, challengeValue, daysLeftInMonth, monthName } from "@/lib/challenges";
import { Share2 } from "lucide-react";
import { useOpenPassage } from "@/hooks/useOpenPassage";

export const Route = createFileRoute("/logros")({
  head: () => ({ meta: [{ title: "Constancia · Manantial" }] }),
  component: LogrosPage,
});

// Achievement definitions live in src/lib/achievements.ts (shared with the
// home chips and the server-side unlock persistence). Celebrations happen in
// the reader at the moment of unlock — this page is the status overview.
const ICONS = ACHIEVEMENT_ICONS;

// Emoji para la tarjeta de compartir de los logros de lectura (que usan icono
// lucide, no emoji, a diferencia de los hitos de racha).
const ICON_EMOJI: Record<AchievementIconKey, string> = {
  sparkles: "✨",
  flame: "🔥",
  trophy: "🏆",
  book: "📖",
  library: "📚",
  droplets: "💧",
  highlighter: "🖍️",
  pen: "✍️",
  star: "⭐",
  heart: "❤️",
  sunrise: "🌅",
  moon: "🌙",
  calendar: "📅",
  bookHeart: "🙏",
  headphones: "🎧",
  users: "🤝",
  message: "💬",
};

const BIBLE_TOTAL_CHAPTERS = BOOKS.reduce((sum, b) => sum + b.chapters, 0);

type Tab = "hitos" | "lectura";

// ── Main page ────────────────────────────────────────────────────────────────
function LogrosPage() {
  // Entrada solo la 1.ª visita de la sesión (ver useEntranceFloat).
  const float = useEntranceFloat("logros");
  const [tab, setTab] = useState<Tab>("hitos");
  const [rulesOpen, setRulesOpen] = useState(false);
  const isGuest = useIsGuest();
  const { user } = useSession();
  const qc = useQueryClient();

  // Visiting this screen is what clears the "logro nuevo" badge shown
  // elsewhere (perfil, home) — it's the moment the user actually looked.
  useEffect(() => {
    if (!user) return;
    void markAchievementsSeen().then(() => {
      qc.invalidateQueries({ queryKey: ["achievements-unseen"] });
    });
  }, [user, qc]);

  const {
    streak: current,
    longestStreak: longest,
    todayCompleted,
    graceAvailable,
    graceCap,
    daysToNextGrace,
    coveredDays,
    restWeekday,
    activeDays,
    dailyGoal,
    meetsGoal,
  } = useDailyActivity();
  const statsQ = useQuery({
    queryKey: ["reading-stats"],
    queryFn: fetchReadingStats,
    enabled: !!user,
    retry: false,
    staleTime: READING_STATS_STALE_MS,
  });
  const stats = statsQ.data;

  const timeQ = useQuery({
    queryKey: ["reading-time"],
    queryFn: () => getReadingTime(),
    enabled: !!user,
    retry: false,
    staleTime: 60_000,
  });

  // Ids ya ganados (persistidos). Se fusionan con el cálculo en vivo para que un
  // logro conseguido antes SIEMPRE aparezca, aunque los datos hayan cambiado.
  // Clave "v2": antes la caché (persistida) guardaba solo ids; ahora lleva
  // también la fecha, y una clave nueva evita leer la forma vieja.
  const earnedQ = useQuery({
    queryKey: ["achievements-earned", "v2"],
    queryFn: () => listEarnedAchievements(),
    enabled: !!user,
    retry: false,
    staleTime: 60_000,
  });
  const earned = useMemo(() => new Set((earnedQ.data ?? []).map((a) => a.id)), [earnedQ.data]);
  const earnedAt = useMemo(
    () => new Map((earnedQ.data ?? []).map((a) => [a.id, a.unlockedAt])),
    [earnedQ.data],
  );

  const next = MILESTONES.find((m) => m.d > current);
  // After a broken streak the next target by current-streak may already be
  // unlocked (milestones persist by longest). Different copy, honest bar.
  const nextIsRecovery = !!next && longest >= next.d;
  const progress = next ? Math.min(100, (current / next.d) * 100) : 100;

  // El Camino: nivel espiritual derivado de capítulos + mejor racha + logros
  // (en vivo o ya ganados).
  const achievementsUnlocked =
    MILESTONES.filter((m) => longest >= m.d || earned.has(m.id)).length +
    READING_ACHIEVEMENTS.filter((a) => a.unlocked(stats) || earned.has(a.id)).length;
  const camino = computeCamino({
    uniqueChapters: stats?.uniqueChapters ?? 0,
    longestStreak: longest,
    achievementsUnlocked,
  });

  // Compartir logro / etapa como imagen (hoja con canvas). null = cerrada.
  const [shareData, setShareDataRaw] = useState<ShareAchievementData | null>(null);
  // Añade la fecha REAL en que se ganó (si ya está persistido) a la imagen.
  const setShareData = useCallback(
    (d: ShareAchievementData | null) => {
      if (!d) return setShareDataRaw(null);
      const at = d.achievementId ? earnedAt.get(d.achievementId) : undefined;
      setShareDataRaw({
        ...d,
        date: d.date ?? (at ? `Conseguido el ${formatLongDate(at)}` : undefined),
      });
    },
    [earnedAt],
  );

  const TAB_LABELS: Record<Tab, string> = { hitos: "Hitos", lectura: "Lectura" };

  return (
    <AppShell wide>
      {/* Vidrio en tarjetas y botones (ver .glass-surface en styles.css). */}
      <div className="glass-surface contents">
        {isGuest && <GuestNudge />}

        {/* ── Header ── */}
        <PageHeader
          className={float}
          eyebrow="Racha y logros"
          title="Constancia"
          subtitle="Tu lectura de cada día, paso a paso."
        />

        {/* PC (lg+): racha y calendario a la izquierda; camino, reto y
            recorrido a la derecha. En el teléfono, display:contents: el
            orden de siempre. */}
        <div className="contents lg:grid lg:grid-cols-2">
          {/* Filas emparejadas: racha | camino y calendario | reto + recorrido,
              cada pareja con el MISMO alto (antes eran dos columnas sueltas y
              la racha y el camino no medían igual). */}
          <div className="contents">
            {/* ── Racha: la tarjeta principal ── */}
            <section className={`px-5 mt-5 lg:col-start-1 lg:row-start-1 lg:[&>*]:h-full ${float}`}>
              <StreakHero
                current={current}
                longest={longest}
                next={next}
                nextIsRecovery={nextIsRecovery}
                todayCompleted={todayCompleted}
                graceAvailable={graceAvailable}
                graceCap={graceCap}
                daysToNextGrace={daysToNextGrace}
                onRules={() => setRulesOpen(true)}
              />
            </section>

            {/* ── Calendario + meta semanal ── */}
            <section className={`px-5 mt-3 lg:col-start-1 lg:row-start-2 lg:[&>*]:h-full ${float}`}>
              <MonthCalendar
                readDayKeys={stats?.readDayKeys}
                coveredDays={coveredDays}
                footer={
                  <WeeklyGoalSummary
                    readDayKeys={stats?.readDayKeys}
                    isMet={meetsGoal}
                    dailyGoal={dailyGoal}
                  />
                }
              />
            </section>
          </div>
          <div className="contents">
            {/* ── El Camino ── */}
            <section
              className={`px-5 mt-3 lg:mt-5 lg:col-start-2 lg:row-start-1 lg:[&>*]:h-full ${float}`}
            >
              <CaminoCard
                camino={camino}
                onShare={() =>
                  setShareData({
                    eyebrow: "Mi camino",
                    title: camino.stage.name,
                    subtitle: camino.stage.blurb,
                    emoji: camino.stage.emoji,
                    accent: "#34d399",
                    stat: {
                      value: formatCount(stats?.uniqueChapters ?? 0),
                      label:
                        (stats?.uniqueChapters ?? 0) === 1 ? "capítulo leído" : "capítulos leídos",
                    },
                    levels: CAMINO_STAGES.map((_, i) => ({
                      reached: i <= camino.stageIndex,
                      hex: "#34d399",
                    })),
                    levelLabel: `Etapa ${camino.stageIndex + 1} de ${CAMINO_STAGES.length}`,
                    detail: `${camino.stage.blurb} · mejor racha: ${formatCount(longest)} ${longest === 1 ? "día" : "días"}`,
                  })
                }
              />
            </section>

            <div className="contents lg:flex lg:flex-col lg:col-start-2 lg:row-start-2">
              {/* ── Reto del mes ── */}
              <section className={`px-5 mt-3 ${float}`}>
                <RetoCard stats={stats} />
              </section>

              {/* ── Tu lectura: recorrido de la Biblia + cifras + tiempo ──
          El contador REAL de tiempo solo existe desde 2026-08 y se mide en el
          lector; con mucho historial previo saldría casi en cero. Se muestra un
          PISO estimado desde los capítulos (~3,5 min/cap.) y el real se impone
          en cuanto lo supera (max, no suma → nunca cuenta doble). */}
              <section className={`px-5 mt-3 lg:flex-1 lg:[&>*]:h-full ${float}`}>
                {(() => {
                  const chaptersRead = (stats?.booksProgress ?? []).reduce(
                    (sum, b) => sum + (b.chaptersRead ?? 0),
                    0,
                  );
                  const estimateSeconds = chaptersRead * 210;
                  const displaySeconds = Math.max(timeQ.data?.totalSeconds ?? 0, estimateSeconds);
                  return (
                    <ReadingSummary
                      stats={stats}
                      activeDays={activeDays}
                      totalSeconds={displaySeconds}
                      timeLoading={timeQ.isLoading || statsQ.isLoading}
                    />
                  );
                })()}
              </section>
            </div>
          </div>
        </div>

        {/* ── Logros ── */}
        <section className={`px-5 mt-6 ${float}`}>
          <Segmented
            label="Vista de logros"
            value={tab}
            onChange={setTab}
            options={(["hitos", "lectura"] as Tab[]).map((t) => ({ id: t, label: TAB_LABELS[t] }))}
          />
        </section>

        {/* ── Hitos tab ── */}
        {tab === "hitos" && (
          <section className={`px-5 mt-3 pb-8 ${float}`}>
            <MilestonesList
              current={current}
              longest={longest}
              earned={earned}
              onShare={setShareData}
            />
          </section>
        )}

        {/* ── Lectura tab ── */}
        {tab === "lectura" && (
          <section className={`px-5 mt-3 pb-8 ${float}`}>
            <ReadingAchievements stats={stats} earned={earned} onShare={setShareData} />
            <div className="mt-5">
              <BooksInProgress booksProgress={stats?.booksProgress} />
            </div>
          </section>
        )}

        {rulesOpen && (
          <StreakRulesSheet restWeekday={restWeekday} onClose={() => setRulesOpen(false)} />
        )}

        {shareData && (
          <ShareAchievementSheet open onClose={() => setShareData(null)} {...shareData} />
        )}
      </div>
    </AppShell>
  );
}

// Material ÚNICO de las tarjetas de Constancia, el mismo del Inicio: tarjeta
// lisa con filo. El color lo ponen los iconos y las barras (racha naranja,
// camino verde, reto dorado, rareza en los logros), nunca el fondo: antes unas
// tarjetas iban teñidas de azul, otras de verde y otras neutras.
const CARD = "rounded-3xl bg-card ring-1 ring-border/60";

/** Rótulo de tarjeta (mismo en todas). */
function CardEyebrow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={
        "block text-2xs font-semibold uppercase tracking-eyebrow-wide text-muted-foreground/70 " +
        className
      }
    >
      {children}
    </span>
  );
}

/** Barra de progreso común: fina, del color de lo que mide. */
function Bar({ pct, color, className = "" }: { pct: number; color: string; className?: string }) {
  return (
    <div
      className={"h-[5px] rounded-full overflow-hidden " + className}
      style={{ backgroundColor: `color-mix(in oklab, ${color} 14%, transparent)` }}
    >
      <div
        className="h-full rounded-full transition-[width] duration-1000"
        style={{
          width: `${Math.max(0, Math.min(100, pct))}%`,
          background: tierBarBackground(color),
        }}
      />
    </div>
  );
}

/** Cuadrito con el icono de un logro/hito, teñido con su color de rareza. */
function TierTile({
  hex,
  size = 40,
  children,
}: {
  hex: string;
  size?: number;
  children: ReactNode;
}) {
  return (
    <span
      className="grid shrink-0 place-items-center rounded-2xl"
      style={{ width: size, height: size, ...tierTileStyle(hex) }}
    >
      {children}
    </span>
  );
}

// ── Racha ────────────────────────────────────────────────────────────────────
function StreakHero({
  current,
  longest,
  next,
  nextIsRecovery,
  todayCompleted,
  graceAvailable,
  graceCap,
  daysToNextGrace,
  onRules,
}: {
  current: number;
  longest: number;
  next: (typeof MILESTONES)[number] | undefined;
  nextIsRecovery: boolean;
  todayCompleted: boolean;
  graceAvailable: number | null;
  graceCap: number;
  daysToNextGrace: number | null;
  onRules: () => void;
}) {
  const nextHex = next ? tierHex(next.id) : null;
  return (
    <div className={CARD + " px-5 pt-5 pb-4"}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <CardEyebrow className="flex items-center gap-1.5">
            <Flame className="size-3.5 text-streak" strokeWidth={2} fill="currentColor" />
            Racha actual
          </CardEyebrow>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className="font-display text-[64px] font-medium leading-none text-foreground tabular-nums"
              style={{ letterSpacing: "-0.02em" }}
            >
              {current}
            </span>
            <span className="text-footnote text-muted-foreground">
              {current === 1 ? "día" : "días"}
            </span>
          </div>
        </div>
        <div className="text-right pt-0.5">
          <CardEyebrow>Récord</CardEyebrow>
          <p className="mt-1 inline-flex items-center gap-1 font-display text-[1.35rem] font-medium leading-none text-foreground tabular-nums">
            <Trophy className="size-4 text-gold" strokeWidth={1.9} />
            {longest}
          </p>
        </div>
      </div>

      {next && nextHex ? (
        <div className="mt-4">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
              <GlyphIcon emoji={next.emoji} size={14} className="shrink-0" />
              <span className="truncate">
                {nextIsRecovery ? "Recuperando" : "Próximo hito"}:{" "}
                <span className="font-semibold text-foreground">{next.label}</span>
              </span>
            </span>
            <span
              className="shrink-0 text-caption font-semibold tabular-nums"
              style={{ color: nextHex }}
            >
              {next.d - current === 1 ? "¡mañana!" : `faltan ${next.d - current}`}
            </span>
          </div>
          <Bar pct={(current / next.d) * 100} color={nextHex} />
        </div>
      ) : (
        <p className="mt-3 text-label font-semibold text-gold">¡Todos los hitos conseguidos!</p>
      )}

      <div className="mt-3.5 flex items-center gap-2">
        <span
          className={
            "inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-2xs font-semibold " +
            (todayCompleted ? "bg-streak/12 text-streak" : "bg-warning/12 text-warning")
          }
        >
          <Flame
            className="size-3"
            strokeWidth={2}
            fill={todayCompleted ? "currentColor" : "none"}
          />
          {todayCompleted
            ? "Hoy completado"
            : current > 0
              ? "Lee hoy para mantenerla"
              : "Lee hoy para empezarla"}
        </span>
        <button
          type="button"
          onClick={onRules}
          className="raised ml-auto inline-flex items-center px-2.5 py-1 rounded-full text-2xs font-semibold text-foreground/75"
        >
          ¿Cómo funciona?
        </button>
      </div>

      {graceAvailable !== null && (
        <div className="mt-3 rounded-2xl bg-muted/40 px-3 py-2.5">
          <GraceReserve available={graceAvailable} cap={graceCap} daysToNext={daysToNextGrace} />
        </div>
      )}
    </div>
  );
}

// ── El Camino ────────────────────────────────────────────────────────────────
// El "nivel" espiritual: etapas de crecimiento (semilla → roble junto al río),
// no puntos. Verde, como sus dibujos.
const CAMINO_GREEN = "var(--success)";

function CaminoCard({ camino, onShare }: { camino: CaminoState; onShare: () => void }) {
  const { stage, next, progressPct, toNext, stageIndex } = camino;
  return (
    <div className={CARD + " px-5 py-4"}>
      <div className="flex items-center justify-between">
        <CardEyebrow>Tu camino</CardEyebrow>
        <button
          onClick={onShare}
          className="-mr-2 grid size-8 place-items-center rounded-full text-muted-foreground hover:text-foreground transition"
          aria-label="Compartir mi camino"
        >
          <Share2 className="size-4" strokeWidth={1.8} />
        </button>
      </div>
      <div className="flex items-center gap-3.5">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-success/10">
          <CaminoIcon stage={stage} size={38} />
        </span>
        <div className="min-w-0">
          <p className="font-display italic text-[22px] leading-tight text-foreground">
            {stage.name}
          </p>
          <p className="text-caption text-muted-foreground leading-snug">{stage.blurb}</p>
        </div>
      </div>

      {/* Recorrido: las seis etapas en fila, con la barra hasta la siguiente. */}
      <div className="mt-4 flex items-center justify-between px-1">
        {CAMINO_STAGES.map((s, i) => (
          <span
            key={s.name}
            title={s.name}
            className={
              "grid place-items-center rounded-full " +
              (i === stageIndex ? "size-8 bg-success/12 ring-1 ring-success/40" : "size-8")
            }
          >
            <CaminoIcon stage={i} size={i === stageIndex ? 22 : 18} muted={i > stageIndex} />
          </span>
        ))}
      </div>
      {next ? (
        <>
          <Bar pct={progressPct} color={CAMINO_GREEN} className="mt-2" />
          <p className="mt-1.5 text-caption text-muted-foreground">
            <span className="font-semibold text-foreground tabular-nums">{toNext} pts</span> para{" "}
            {next.name}
          </p>
        </>
      ) : (
        <p className="mt-3 text-label font-semibold text-success">Plantado junto a las aguas</p>
      )}
    </div>
  );
}

// ── Reto del mes ─────────────────────────────────────────────────────────────
// Objetivo temporal que rota por mes (src/lib/challenges.ts). Dorado.
function RetoCard({ stats }: { stats: ReadingStatsInput | undefined }) {
  const now = new Date();
  const challenge = challengeForDate(now);
  const value = challengeValue(challenge.metric, stats, now);
  const pct = (value / challenge.target) * 100;
  const done = value >= challenge.target;
  const daysLeft = daysLeftInMonth(now);

  return (
    <div className={CARD + " px-5 py-4"}>
      <div className="flex items-center gap-3.5">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gold/12">
          <GlyphIcon emoji={challenge.emoji} size={22} className="text-gold" />
        </span>
        <div className="min-w-0 flex-1">
          <CardEyebrow>Reto de {monthName(now)}</CardEyebrow>
          <p className="font-display italic text-[19px] leading-tight text-foreground mt-0.5">
            {challenge.title}
          </p>
          <p className="text-caption text-muted-foreground leading-snug">{challenge.desc}</p>
        </div>
      </div>
      <Bar pct={pct} color={done ? "var(--success)" : "var(--gold)"} className="mt-3.5" />
      <div className="mt-1.5 flex items-center justify-between text-caption">
        <span className={done ? "font-semibold text-success" : "text-muted-foreground"}>
          {done ? "¡Reto completado!" : `${daysLeft} día${daysLeft !== 1 ? "s" : ""} para terminar`}
        </span>
        <span className="font-semibold text-foreground tabular-nums">
          {Math.min(value, challenge.target)}/{challenge.target}
        </span>
      </div>
    </div>
  );
}

// ── Tu lectura ───────────────────────────────────────────────────────────────
// Una sola tarjeta para «¿cuánto he leído?»: la Biblia recorrida y cuatro
// cifras (antes eran dos tarjetas, con líneas entre las cifras).
function ReadingSummary({
  stats,
  activeDays,
  totalSeconds,
  timeLoading,
}: {
  stats: ReadingStatsInput | undefined;
  activeDays: number;
  totalSeconds: number;
  timeLoading: boolean;
}) {
  const chapters = stats?.uniqueChapters ?? 0;
  const books = stats?.uniqueBooks ?? 0;
  const pct = (chapters / BIBLE_TOTAL_CHAPTERS) * 100;
  // "<1%" beats a discouraging "0%" for a new reader with a few chapters.
  const pctLabel = chapters === 0 ? "0" : pct < 1 ? "<1" : pct.toFixed(pct < 10 ? 1 : 0);
  const time = formatReadingTime(totalSeconds);

  return (
    <div className={CARD + " px-5 py-4"}>
      <div className="flex items-baseline justify-between">
        <CardEyebrow>Tu recorrido de la Biblia</CardEyebrow>
        <span className="text-label font-semibold text-primary tabular-nums">{pctLabel}%</span>
      </div>
      <Bar pct={chapters > 0 ? Math.max(1.5, pct) : 0} color="var(--primary)" className="mt-2" />

      <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3.5">
        <Figure
          icon={BookOpen}
          value={formatCount(chapters)}
          label={`de ${formatCount(BIBLE_TOTAL_CHAPTERS)} capítulos`}
        />
        <Figure icon={Library} value={String(books)} label="de 66 libros" />
        <Figure
          icon={CalendarCheck}
          value={formatCount(activeDays)}
          label={activeDays === 1 ? "día de lectura" : "días de lectura"}
        />
        <Figure
          icon={Clock}
          value={timeLoading ? "…" : time.value}
          label={time.unit ? `${time.unit} leyendo` : "leyendo"}
        />
      </div>
    </div>
  );
}

function Figure({
  icon: Icon,
  value,
  label,
}: {
  icon: typeof BookOpen;
  value: string;
  label: string;
}) {
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10">
        <Icon className="size-[17px] text-primary" strokeWidth={1.8} />
      </span>
      <div className="min-w-0">
        <p className="font-display text-[1.2rem] font-medium leading-none text-foreground tabular-nums truncate">
          {value}
        </p>
        <p className="mt-1 text-2xs text-muted-foreground leading-tight truncate">{label}</p>
      </div>
    </div>
  );
}

/** 12500 → "12.500" (norma española: con 4 cifras no lleva punto, "1024"). */
function formatCount(n: number): string {
  return n.toLocaleString("es-ES");
}

/** ISO → "3 de septiembre de 2026" (en el huso del usuario). */
function formatLongDate(iso: string): string {
  return new Date(iso).toLocaleDateString("es-ES", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatReadingTime(totalSeconds: number): { value: string; unit: string } {
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 1) return { value: "<1", unit: "minuto" };
  const hours = Math.floor(minutes / 60);
  const restMin = minutes % 60;
  if (hours < 1) return { value: String(minutes), unit: minutes === 1 ? "minuto" : "minutos" };
  if (restMin === 0) return { value: String(hours), unit: hours === 1 ? "hora" : "horas" };
  return { value: `${hours} h ${restMin} min`, unit: "" };
}

// ── Calendario del mes ───────────────────────────────────────────────────────
// Con el MISMO lenguaje que la semana del Inicio (StreakWeek): los días leídos
// son puntos de fuego y los seguidos se unen con una banda; la gracia va a
// rayas azules y el reposo con borde verde. El número del día siempre se ve.
const WEEK_LETTERS = ["L", "M", "X", "J", "V", "S", "D"];

type CalState = "read" | "grace" | "rest" | "today" | "past" | "future";

function MonthCalendar({
  readDayKeys,
  coveredDays,
  footer,
}: {
  readDayKeys?: string[];
  coveredDays: Map<string, CoveredKind>;
  footer?: ReactNode;
}) {
  const readDays = useMemo(() => new Set(readDayKeys ?? []), [readDayKeys]);
  // 0 = mes actual, 1 = anterior… solo hasta el mes del primer día leído.
  const [monthOffset, setMonthOffset] = useState(0);

  const today = new Date();
  const todayKey = localDayKey(today);
  const shown = new Date(today.getFullYear(), today.getMonth() - monthOffset, 1);
  const year = shown.getFullYear();
  const month = shown.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const leadBlanks = (new Date(year, month, 1).getDay() + 6) % 7;
  const rawLabel = shown.toLocaleDateString("es-ES", { month: "long", year: "numeric" });
  const monthLabel = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);

  const oldestKey = useMemo(() => {
    let min: string | null = null;
    for (const k of readDays) if (min === null || k < min) min = k;
    return min;
  }, [readDays]);
  const canGoBack =
    !!oldestKey && localDayKey(new Date(year, month, 1)) > `${oldestKey.slice(0, 7)}-01`;
  const canGoForward = monthOffset > 0;

  const cells = Array.from({ length: daysInMonth }).map((_, i) => {
    const day = i + 1;
    const key = localDayKey(new Date(year, month, day));
    const covered = coveredDays.get(key) ?? null;
    const state: CalState = readDays.has(key)
      ? "read"
      : covered === "rest"
        ? "rest"
        : covered
          ? "grace"
          : key === todayKey
            ? "today"
            : key > todayKey
              ? "future"
              : "past";
    return { day, key, state, today: key === todayKey, col: (leadBlanks + i) % 7 };
  });
  const linked = (s: CalState | undefined) => s === "read" || s === "grace" || s === "rest";
  const readCount = cells.filter((c) => c.state === "read").length;
  const has = (s: CalState) => cells.some((c) => c.state === s);

  return (
    <div className={CARD + " px-4 pt-3.5 pb-4"}>
      <div className="flex items-center justify-between mb-3">
        <button
          onClick={() => canGoBack && setMonthOffset((o) => o + 1)}
          disabled={!canGoBack}
          aria-label="Mes anterior"
          className="grid size-8 place-items-center rounded-full text-muted-foreground hover:text-foreground disabled:opacity-25 disabled:pointer-events-none transition"
        >
          <ChevronLeft className="size-4" />
        </button>
        <div className="text-center">
          <p className="text-footnote font-semibold text-foreground leading-tight">{monthLabel}</p>
          <p className="text-2xs text-muted-foreground">
            {readCount} día{readCount !== 1 ? "s" : ""} de lectura
          </p>
        </div>
        <button
          onClick={() => canGoForward && setMonthOffset((o) => o - 1)}
          disabled={!canGoForward}
          aria-label="Mes siguiente"
          className="grid size-8 place-items-center rounded-full text-muted-foreground hover:text-foreground disabled:opacity-25 disabled:pointer-events-none transition"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-y-1.5">
        {WEEK_LETTERS.map((l) => (
          <span key={l} className="pb-0.5 text-center text-micro text-muted-foreground/50">
            {l}
          </span>
        ))}
        {Array.from({ length: leadBlanks }).map((_, i) => (
          <span key={`blank-${i}`} />
        ))}
        {cells.map((c, i) => {
          const next = cells[i + 1];
          // Banda hacia el día siguiente (misma fila de la semana).
          const linkNext = linked(c.state) && c.col < 6 && linked(next?.state);
          const dashed = linkNext && (c.state !== "read" || next?.state !== "read");
          return (
            <div key={c.key} className="relative flex h-8 items-center justify-center">
              {linkNext && <i className={"cal-link" + (dashed ? " is-dash" : "")} />}
              <span
                className={"cal-day is-" + c.state + (c.today ? " is-now" : "")}
                title={
                  c.state === "rest"
                    ? "Día de reposo"
                    : c.state === "grace"
                      ? coveredDays.get(c.key) === "repair"
                        ? "Cubierto al recuperar la racha"
                        : "Cubierto con gracia"
                      : undefined
                }
              >
                {c.day}
              </span>
            </div>
          );
        })}
      </div>

      {/* Leyenda: solo lo que aparece este mes (antes, siempre las tres). */}
      {(has("grace") || has("rest")) && (
        <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1 text-micro text-muted-foreground">
          {has("read") && (
            <span className="inline-flex items-center gap-1.5">
              <span className="cal-day is-read is-legend" /> Leído
            </span>
          )}
          {has("grace") && (
            <span className="inline-flex items-center gap-1.5">
              <span className="cal-day is-grace is-legend" /> Gracia
            </span>
          )}
          {has("rest") && (
            <span className="inline-flex items-center gap-1.5">
              <span className="cal-day is-rest is-legend" /> Reposo
            </span>
          )}
        </div>
      )}

      {footer && <div className="mt-3.5 rounded-2xl bg-muted/40 px-3.5 py-2.5">{footer}</div>}
    </div>
  );
}

// ── Hitos de racha ───────────────────────────────────────────────────────────
// Cada hito lleva el COLOR DE SU RAREZA (verde, azul, violeta, dorado: el mismo
// de las insignias del perfil y de la imagen que se comparte). Tres estados:
// conseguido (icono en su color), el PRÓXIMO (tarjeta con barra) y bloqueado
// (candado, apagado). Sin pastillas «Logrado»: el color ya lo dice.
function MilestonesList({
  current,
  longest,
  earned,
  onShare,
}: {
  current: number;
  longest: number;
  earned: ReadonlySet<string>;
  onShare: (d: ShareAchievementData) => void;
}) {
  const next = MILESTONES.find((m) => m.d > current);
  const reachedCount = MILESTONES.filter((m) => longest >= m.d || earned.has(m.id)).length;

  return (
    <div>
      <ListTitle count={`${reachedCount} de ${MILESTONES.length}`}>Hitos de racha</ListTitle>
      <div className="flex flex-col gap-2 stagger lg:grid lg:grid-cols-2 lg:items-start">
        {MILESTONES.map((m) => {
          const reached = longest >= m.d || earned.has(m.id);
          const isNextTarget = next?.d === m.d;
          const daysLeft = m.d - current;
          const tier = tierOf(m.id);
          const tm = TIER_META[tier];
          const days = m.d === 1 ? "Completa tu primer día de lectura" : `Lee ${m.d} días seguidos`;

          if (isNextTarget) {
            return (
              <div
                key={m.d}
                className={CARD + " px-4 py-3.5 lg:col-span-2"}
                style={{
                  boxShadow: `inset 0 0 0 1.5px color-mix(in oklab, ${tm.hex} 45%, transparent)`,
                }}
              >
                <div className="flex items-center gap-3">
                  <TierTile hex={tm.hex}>
                    <GlyphIcon emoji={m.emoji} size={19} />
                  </TierTile>
                  <div className="flex-1 min-w-0">
                    <p className="text-body-sm font-semibold text-foreground leading-snug">
                      {m.label}
                    </p>
                    <p className="text-caption text-muted-foreground mt-0.5">
                      {reached ? "Recuperando tu récord" : "Tu próximo hito"} · {days}
                    </p>
                  </div>
                  <span
                    className="text-label font-semibold tabular-nums shrink-0"
                    style={{ color: tm.hex }}
                  >
                    {daysLeft === 1 ? "¡Mañana!" : `faltan ${daysLeft}`}
                  </span>
                </div>
                <Bar pct={(current / m.d) * 100} color={tm.hex} className="mt-3" />
              </div>
            );
          }

          return (
            <AchievementRow
              key={m.d}
              reached={reached}
              hex={tm.hex}
              icon={<GlyphIcon emoji={m.emoji} size={18} />}
              title={m.label}
              sub={days}
              tierLabel={tm.label}
              right={
                reached ? undefined : (
                  <span className="text-caption text-muted-foreground/60 tabular-nums">
                    faltan {daysLeft}
                  </span>
                )
              }
              onShare={
                reached
                  ? () =>
                      onShare({
                        eyebrow: "Racha alcanzada",
                        title: m.label,
                        subtitle: `${m.d} días seguidos`,
                        emoji: m.emoji,
                        tierLabel: tier !== "comun" ? tm.label : undefined,
                        accent: tm.hex,
                        achievementId: m.id,
                        stat: {
                          value: formatCount(m.d),
                          label: m.d === 1 ? "día de lectura" : "días seguidos leyendo",
                        },
                        detail: `Mejor racha: ${formatCount(longest)} ${longest === 1 ? "día" : "días"}`,
                      })
                  : undefined
              }
            />
          );
        })}
      </div>
    </div>
  );
}

/** Título de lista (Hitos, Logros de lectura, Libros). */
function ListTitle({ children, count }: { children: ReactNode; count?: string }) {
  return (
    <div className="flex items-baseline justify-between mb-2.5 px-1">
      <p className="text-2xs uppercase tracking-eyebrow-wide text-muted-foreground/70 font-semibold">
        {children}
      </p>
      {count && <p className="text-caption text-muted-foreground tabular-nums">{count}</p>}
    </div>
  );
}

/** Fila de hito o logro: icono en el color de su rareza si se consiguió (y se
 *  toca para compartir), candado apagado si no. */
function AchievementRow({
  reached,
  hex,
  icon,
  title,
  sub,
  tierLabel,
  right,
  onShare,
  children,
}: {
  reached: boolean;
  hex: string;
  icon: ReactNode;
  title: string;
  sub: string;
  tierLabel?: string;
  right?: ReactNode;
  onShare?: () => void;
  children?: ReactNode;
}) {
  const Tag = onShare ? "button" : "div";
  return (
    <Tag
      type={onShare ? "button" : undefined}
      onClick={onShare}
      className={
        CARD +
        " w-full text-left px-3.5 py-3 " +
        (onShare ? "press active:scale-[0.99] transition-transform" : "") +
        (reached ? "" : " opacity-90")
      }
    >
      <div className="flex items-center gap-3">
        {/* Bloqueado: su icono y su color ya asoman, apagados (se ve la
            escala de rarezas que espera), con un candadito encima. */}
        <span className={"relative " + (reached ? "" : "opacity-45 saturate-50")}>
          <TierTile hex={hex} size={38}>
            {icon}
          </TierTile>
          {!reached && (
            <span className="absolute -bottom-1 -right-1 grid size-4 place-items-center rounded-full bg-card ring-1 ring-border">
              <Lock className="size-2.5 text-muted-foreground" strokeWidth={2.2} />
            </span>
          )}
        </span>
        <div className="flex-1 min-w-0">
          <p
            className={
              "text-footnote font-semibold leading-snug truncate " +
              (reached ? "text-foreground" : "text-muted-foreground")
            }
          >
            {title}
          </p>
          <p className="text-2xs mt-0.5 text-muted-foreground line-clamp-2">
            {sub}
            {tierLabel && (
              <>
                {" · "}
                <span
                  className="font-semibold"
                  style={{
                    color: reached
                      ? hex
                      : `color-mix(in oklab, ${hex} 65%, var(--muted-foreground))`,
                  }}
                >
                  {tierLabel}
                </span>
              </>
            )}
          </p>
        </div>
        <span className="shrink-0 inline-flex items-center gap-2">
          {right}
          {onShare && <Share2 className="size-3.5 text-muted-foreground/50" />}
        </span>
      </div>
      {children}
    </Tag>
  );
}

// ── Logros de lectura ───────────────────────────────────────────────────────
// Por SECCIONES (ACHIEVEMENT_SECTIONS: recorrer, libros, estudio, devocional,
// ritmo). En cada una: vitrina con lo CONSEGUIDO (insignias, como en el
// perfil), filas con lo que está EN CURSO ordenado por cercanía, y lo que aún
// no se ha empezado, plegado. Arriba, «Casi lo logras» con lo más cercano de
// todas. Antes era una sola lista de ~30 filas sin orden.
type Entry =
  | { kind: "family"; id: string; fs: FamilyState; pct: number }
  | {
      kind: "single";
      id: string;
      a: (typeof READING_ACHIEVEMENTS)[number];
      reached: boolean;
      pct: number;
    };

const READING_BY_ID = Object.fromEntries(READING_ACHIEVEMENTS.map((a) => [a.id, a]));
const FAMILY_BY_ID = Object.fromEntries(ACHIEVEMENT_FAMILIES.map((f) => [f.id, f]));

const TIER_ORDER: Record<AchievementTier, number> = {
  comun: 0,
  raro: 1,
  epico: 2,
  legendario: 3,
  celestial: 4,
};

/** Rareza con la que se pinta una familia en una fila: la de su META (el
 *  siguiente nivel), porque toda fila describe lo que se persigue; completa,
 *  la del último nivel. */
function familyTier(fs: FamilyState): AchievementTier {
  return fs.next?.tier ?? fs.current?.tier ?? "comun";
}
/** Avance hacia la meta, con las MISMAS cifras que se muestran («6/10»). */
function familyPct(fs: FamilyState): number {
  return fs.next ? (fs.value / fs.next.target) * 100 : 100;
}
function entryTier(e: Entry): AchievementTier {
  return e.kind === "family" ? familyTier(e.fs) : tierOf(e.a.id);
}
/** Común → Celestial (como en Hitos), y dentro de cada rareza lo más cercano
 *  primero. Ordenar solo por cercanía salteaba los colores. */
function byTier(x: Entry, y: Entry): number {
  return TIER_ORDER[entryTier(x)] - TIER_ORDER[entryTier(y)] || y.pct - x.pct;
}

function entryDone(e: Entry): boolean {
  return e.kind === "family" ? e.fs.maxed : e.reached;
}
function entryStarted(e: Entry, stats: ReadingStatsInput | undefined): boolean {
  if (e.kind === "family") return e.fs.value > 0;
  return e.a.progress(stats).current > 0;
}

function levelShare(fs: FamilyState, lv: FamilyLevelState): ShareAchievementData {
  const { family, value, levels } = fs;
  const tm = TIER_META[lv.tier];
  const idx = levels.findIndex((l) => l.id === lv.id);
  return {
    eyebrow: family.title,
    title: lv.label,
    subtitle: "",
    emoji: family.emoji,
    tierLabel: lv.tier !== "comun" ? tm.label : undefined,
    accent: tm.hex,
    achievementId: lv.id,
    stat: { value: formatCount(value), label: value === 1 ? family.unit[0] : family.unit[1] },
    levels: levels.map((l) => ({ reached: l.reached, hex: TIER_META[l.tier].hex })),
    levelLabel: `Nivel ${idx + 1} de ${levels.length}`,
    detail: ACHIEVEMENTS_BY_ID[lv.id]?.desc,
  };
}

function singleShare(a: (typeof READING_ACHIEVEMENTS)[number]): ShareAchievementData {
  const tier = tierOf(a.id);
  const tm = TIER_META[tier];
  return {
    eyebrow: "Logro desbloqueado",
    title: a.label,
    subtitle: a.desc,
    emoji: ICON_EMOJI[a.icon],
    tierLabel: tier !== "comun" ? tm.label : undefined,
    accent: tm.hex,
    achievementId: a.id,
  };
}

function ReadingAchievements({
  stats,
  earned,
  onShare,
}: {
  stats: ReadingStatsInput | undefined;
  earned: ReadonlySet<string>;
  onShare: (d: ShareAchievementData) => void;
}) {
  const sections = useMemo(
    () =>
      ACHIEVEMENT_SECTIONS.map((sec) => {
        const entries: Entry[] = sec.items.flatMap((id): Entry[] => {
          const fam = FAMILY_BY_ID[id];
          if (fam) {
            const fs = computeFamilyState(fam, stats, earned);
            return [{ kind: "family", id, fs, pct: familyPct(fs) }];
          }
          const a = READING_BY_ID[id];
          if (!a) return [];
          const { current, target } = a.progress(stats);
          const reached = a.unlocked(stats) || earned.has(a.id);
          return [
            { kind: "single", id, a, reached, pct: reached ? 100 : (current / target) * 100 },
          ];
        });
        const reachedCount = entries.reduce(
          (n, e) => n + (e.kind === "family" ? e.fs.reachedCount : e.reached ? 1 : 0),
          0,
        );
        const total = entries.reduce(
          (n, e) => n + (e.kind === "family" ? e.fs.levels.length : 1),
          0,
        );
        return { ...sec, entries, reachedCount, total };
      }),
    [stats, earned],
  );

  const reachedTotal = sections.reduce((n, s) => n + s.reachedCount, 0);
  const total = sections.reduce((n, s) => n + s.total, 0);
  const nearly = sections
    .flatMap((s) => s.entries)
    .filter((e) => !entryDone(e) && e.pct >= 50 && e.pct < 100)
    .sort((x, y) => y.pct - x.pct)
    .slice(0, 3);

  const row = (e: Entry) =>
    e.kind === "family" ? (
      <FamilyCard key={e.id} fs={e.fs} onShare={onShare} />
    ) : (
      <StandaloneRow key={e.id} a={e.a} reached={e.reached} stats={stats} onShare={onShare} />
    );

  return (
    <div className="flex flex-col gap-7">
      <p className="px-1 -mb-4 text-caption text-muted-foreground">
        <span className="font-semibold text-foreground tabular-nums">{reachedTotal}</span> de{" "}
        {total} logros conseguidos
      </p>

      {nearly.length > 0 && <NearlyCard entries={nearly} stats={stats} />}

      {sections.map((sec) => (
        <AchievementSectionView
          key={sec.id}
          title={sec.title}
          count={`${sec.reachedCount} de ${sec.total}`}
          entries={sec.entries}
          stats={stats}
          row={row}
          onShare={onShare}
        />
      ))}
    </div>
  );
}

/** «Casi lo logras»: los tres logros más cercanos de todas las secciones, en
 *  UNA tarjeta compacta (filas enteras repetían lo que sale justo debajo). */
function NearlyCard({
  entries,
  stats,
}: {
  entries: Entry[];
  stats: ReadingStatsInput | undefined;
}) {
  return (
    <div className={CARD + " px-4 py-3.5"}>
      <CardEyebrow>Casi lo logras</CardEyebrow>
      <div className="mt-2.5 flex flex-col gap-3">
        {entries.map((e) => {
          const info =
            e.kind === "family"
              ? {
                  title: e.fs.next?.label ?? e.fs.family.title,
                  icon: e.fs.family.icon,
                  hex: TIER_META[familyTier(e.fs)].hex,
                  cur: e.fs.value,
                  target: e.fs.next?.target ?? e.fs.value,
                }
              : {
                  title: e.a.label,
                  icon: e.a.icon,
                  hex: TIER_META[tierOf(e.a.id)].hex,
                  ...(() => {
                    const p = e.a.progress(stats);
                    return { cur: p.current, target: p.target };
                  })(),
                };
          const Icon = ICONS[info.icon];
          const left = Math.max(0, info.target - info.cur);
          return (
            <div key={e.id} className="flex items-center gap-3">
              <TierTile hex={info.hex} size={32}>
                <Icon className="size-4" strokeWidth={1.8} />
              </TierTile>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate text-footnote font-semibold text-foreground">
                    {info.title}
                  </p>
                  <span
                    className="shrink-0 text-2xs font-semibold tabular-nums"
                    style={{ color: info.hex }}
                  >
                    {left === 1 ? "falta 1" : `faltan ${formatCount(left)}`}
                  </span>
                </div>
                <Bar pct={e.pct} color={info.hex} className="mt-1.5" />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AchievementSectionView({
  title,
  count,
  entries,
  stats,
  row,
  onShare,
}: {
  title: string;
  count: string;
  entries: Entry[];
  stats: ReadingStatsInput | undefined;
  row: (e: Entry) => ReactNode;
  onShare: (d: ShareAchievementData) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  // Vitrina: cada logro conseguido, también cada nivel de una familia (antes
  // solo salían las familias completas y «Escriba» no aparecía en ningún sitio).
  const badges = entries
    .flatMap((e) =>
      e.kind === "family"
        ? e.fs.levels
            .filter((lv) => lv.reached)
            .map((lv) => ({
              id: lv.id,
              label: lv.label,
              tier: lv.tier,
              icon: e.fs.family.icon,
              share: levelShare(e.fs, lv),
            }))
        : e.reached
          ? [
              {
                id: e.id,
                label: e.a.label,
                tier: tierOf(e.a.id),
                icon: e.a.icon,
                share: singleShare(e.a),
              },
            ]
          : [],
    )
    .sort((x, y) => TIER_ORDER[x.tier] - TIER_ORDER[y.tier]);
  const inProgress = entries.filter((e) => !entryDone(e) && entryStarted(e, stats)).sort(byTier);
  const notStarted = entries.filter((e) => !entryDone(e) && !entryStarted(e, stats)).sort(byTier);

  return (
    <div>
      <ListTitle count={count}>{title}</ListTitle>

      {badges.length > 0 && (
        <div className={CARD + " grid grid-cols-4 gap-x-1 gap-y-4 px-2 py-4 mb-2"}>
          {badges.map((bdg) => {
            const Icon = ICONS[bdg.icon];
            return (
              <button
                key={bdg.id}
                type="button"
                onClick={() => onShare(bdg.share)}
                className="press flex flex-col items-center text-center px-0.5"
              >
                <span
                  className="grid size-12 place-items-center rounded-full"
                  style={tierTileStyle(TIER_META[bdg.tier].hex)}
                >
                  <Icon className="size-5" strokeWidth={1.8} />
                </span>
                <span className="mt-1.5 text-2xs font-medium leading-tight text-foreground/85 line-clamp-2">
                  {bdg.label}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {inProgress.length > 0 && (
        <div className="flex flex-col gap-2 lg:grid lg:grid-cols-2 lg:items-start">
          {inProgress.map(row)}
        </div>
      )}

      {notStarted.length > 0 &&
        (showAll ? (
          <div className="mt-2 flex flex-col gap-2 lg:grid lg:grid-cols-2 lg:items-start">
            {notStarted.map(row)}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="mt-2 w-full rounded-2xl border border-dashed border-border py-2.5 text-caption font-medium text-muted-foreground"
          >
            {notStarted.length === 1 ? "1 por empezar" : `${notStarted.length} por empezar`}
          </button>
        ))}
    </div>
  );
}

// Familia: la fila es su SIGUIENTE nivel, con el mismo formato que un logro
// suelto (nombre · qué hay que hacer · rareza · «6/10»). Los niveles ya
// conseguidos están en la vitrina. «Nivel 2/5» recuerda que es una escalera.
function FamilyCard({ fs }: { fs: FamilyState; onShare: (d: ShareAchievementData) => void }) {
  const { family, value, levels, next } = fs;
  if (!next) return null; // completa: solo vitrina
  const Icon = ICONS[family.icon];
  const tm = TIER_META[next.tier];
  return (
    <AchievementRow
      reached={false}
      hex={tm.hex}
      icon={<Icon className="size-[18px]" strokeWidth={1.8} />}
      title={next.label}
      sub={ACHIEVEMENTS_BY_ID[next.id]?.desc ?? family.title}
      tierLabel={tm.label}
      right={
        <span className="flex flex-col items-end leading-tight">
          <span className="text-caption text-muted-foreground/60 tabular-nums">
            {formatCount(value)}/{formatCount(next.target)}
          </span>
          <span className="text-micro text-muted-foreground/60 tabular-nums">
            Nivel {fs.reachedCount + 1}/{levels.length}
          </span>
        </span>
      }
    >
      {value > 0 && <Bar pct={familyPct(fs)} color={tm.hex} className="mt-2.5 ml-[50px]" />}
    </AchievementRow>
  );
}

// Logro único (misión / secreto / ritmo).
function StandaloneRow({
  a,
  reached,
  stats,
  onShare,
}: {
  a: (typeof READING_ACHIEVEMENTS)[number];
  reached: boolean;
  stats: ReadingStatsInput | undefined;
  onShare: (d: ShareAchievementData) => void;
}) {
  const { current, target } = a.progress(stats);
  const Icon = ICONS[a.icon];
  const tier = tierOf(a.id);
  const tm = TIER_META[tier];
  return (
    <AchievementRow
      reached={reached}
      hex={tm.hex}
      icon={<Icon className="size-[18px]" strokeWidth={1.8} />}
      title={a.label}
      sub={a.desc}
      tierLabel={tm.label}
      right={
        reached ? undefined : (
          <span className="text-caption text-muted-foreground/60 tabular-nums">
            {current}/{target}
          </span>
        )
      }
      onShare={reached ? () => onShare(singleShare(a)) : undefined}
    >
      {!reached && current > 0 && (
        <Bar pct={(current / target) * 100} color={tm.hex} className="mt-2.5 ml-[50px]" />
      )}
    </AchievementRow>
  );
}

// ── Books in progress ────────────────────────────────────────────────────────
type BookProgress = {
  book: string;
  chaptersRead: number;
  lastReadChapter: number;
  readChaptersList: number[];
};

function BooksInProgress({ booksProgress }: { booksProgress?: BookProgress[] }) {
  // Otro libro que no es la lectura actual: SALTO (pestaña de consulta).
  const { prepare: preparePassage } = useOpenPassage();
  if (!booksProgress || booksProgress.length === 0) {
    return (
      <div className="text-center py-12">
        <BookOpen className="size-8 text-muted-foreground/30 mx-auto mb-2" strokeWidth={1.3} />
        <p className="text-footnote text-muted-foreground/50">Aún no has leído ningún capítulo.</p>
      </div>
    );
  }

  // Completed books last — the list is for continuing, not contemplating.
  const sorted = [...booksProgress].sort((a, b) => {
    const doneA = a.chaptersRead >= (BOOKS_BY_SLUG[a.book]?.chapters ?? 1) ? 1 : 0;
    const doneB = b.chaptersRead >= (BOOKS_BY_SLUG[b.book]?.chapters ?? 1) ? 1 : 0;
    if (doneA !== doneB) return doneA - doneB;
    return b.chaptersRead - a.chaptersRead;
  });

  return (
    <div>
      <ListTitle>Libros en progreso</ListTitle>
      <div className="flex flex-col gap-2 lg:grid lg:grid-cols-2 lg:items-start">
        {sorted.map(({ book, chaptersRead, lastReadChapter }) => {
          const meta = BOOKS_BY_SLUG[book];
          const totalChapters = meta?.chapters ?? 1;
          const done = chaptersRead >= totalChapters;
          const pct = Math.min(100, Math.round((chaptersRead / totalChapters) * 100));
          const bookName = meta?.name ?? book;

          return (
            <Link
              key={book}
              to="/biblia/$book/$chapter"
              params={{ book, chapter: String(lastReadChapter) }}
              search={{ verse: undefined, openNotes: false }}
              onClick={() => preparePassage({ book, chapter: lastReadChapter })}
              className={CARD + " press flex flex-col gap-2 px-4 py-3 transition-all group"}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-body-sm font-semibold text-foreground group-hover:text-primary transition-colors truncate">
                  {bookName}
                </span>
                {done ? (
                  <span className="inline-flex items-center gap-1 text-caption font-semibold text-success shrink-0">
                    <Check className="size-3" strokeWidth={2.5} />
                    Completado
                  </span>
                ) : (
                  <span className="text-label font-semibold tabular-nums text-primary shrink-0">
                    {chaptersRead}/{totalChapters} cap.
                  </span>
                )}
              </div>
              <Bar pct={pct} color={done ? "var(--success)" : "var(--primary)"} />
            </Link>
          );
        })}
      </div>
    </div>
  );
}
