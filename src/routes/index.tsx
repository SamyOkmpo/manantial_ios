import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ActivityBell } from "@/components/community/ActivityBell";
import { StreakWeek } from "@/components/streak/StreakWeek";
import { GraceToken } from "@/components/streak/GraceDove";
import { RepairStreakCard } from "@/components/streak/RepairStreakCard";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
  Share2,
  Heart,
  BookOpen,
  PenLine,
  Flame,
  Trophy,
  ChevronRight,
  Sunrise,
  Sun,
  Moon,
} from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { GlyphIcon } from "@/components/streak/GlyphIcon";
import { InstallPrompt } from "@/components/InstallPrompt";
import { useTheme } from "@/components/ThemeProvider";
import { useSession } from "@/hooks/useSession";
import {
  CATEGORY_LABEL,
  DAILY_VERSES,
  dailyEntryFor,
  inspirationFor,
  todayLabel,
  type DailyCategory,
} from "@/data/daily-verses";
import { BOOKS_BY_SLUG, refLabel, getVersion } from "@/lib/bible";
import { chapterQueryOptions } from "@/lib/chapter-query";
import { reportFums } from "@/lib/fums";
import { toggleFavorite, listVerseNotes } from "@/lib/bible.functions";
import { ensureUser } from "@/lib/guest";
import { toast } from "sonner";
import { ShareVerseSheet } from "@/components/ShareVerseSheet";
import { useDailyActivity } from "@/hooks/useDailyActivity";
import { STREAK_LOOK } from "@/lib/streak-style";
import { useUnseenAchievements } from "@/hooks/useUnseenAchievements";
import {
  MILESTONES,
  READING_ACHIEVEMENTS,
  TIER_META,
  computeUnlockedIds,
  tierHex,
} from "@/lib/achievements";
import { AchievementGlyph } from "@/components/streak/AchievementGlyph";
import { tierBarBackground, tierTileStyle } from "@/components/streak/tier-style";
import { VerseCardBackground, useIsDark } from "@/components/VerseCardBackground";
import {
  useVerseCardConfig,
  hasDarkBackdrop,
  isGlassCard,
  verseFontStack,
} from "@/lib/verse-card-config";
import { useAppConfig } from "@/hooks/useAppConfig";
import { supabase } from "@/integrations/supabase/client";
import { richTextToPlain } from "@/lib/utils";
import { readHomeSnapshot, writeHomeSnapshot, type SnapDevo } from "@/lib/home-snapshot";
import { pickLastRead } from "@/lib/last-read";
import { useIsoLayoutEffect } from "@/hooks/useIsoLayoutEffect";
import { useEntranceFloat } from "@/hooks/useEntranceFloat";
import { haptic } from "@/lib/haptics";
import { useOpenPassage } from "@/hooks/useOpenPassage";
import { toLocalDayKey } from "@/lib/day";
import { pickRepaso } from "@/lib/devotional-repaso";

type DevotionalPreview = {
  id: string;
  title: string;
  content: string;
  scripture_ref: string;
  scripture_text: string | null;
  category: string;
  /** Devocional anterior mostrado de repaso (día sin devocional nuevo). */
  repaso?: boolean;
};

const DEVO_PREVIEW_COLS = "id, title, content, scripture_ref, scripture_text, category";

/** Hueco del devocional mientras se sabe si hoy hay uno (misma altura que DevoWidget). */
function DevoSkeleton() {
  const bar = "inline-block rounded-full bg-muted/50 animate-pulse";
  return (
    <div className="flex items-stretch rounded-3xl bg-card ring-1 ring-border/70 overflow-hidden">
      <div className="w-[3px] shrink-0 bg-gold/20 rounded-l-3xl" />
      <div className="flex-1 px-4 py-3.5 min-w-0">
        <p className="text-2xs mb-1.5">
          <span className={`${bar} w-28`}>&nbsp;</span>
        </p>
        <p className="text-callout leading-snug mb-1">
          <span className={`${bar} w-48`}>&nbsp;</span>
        </p>
        <p className="text-label">
          <span className={`${bar} w-20`}>&nbsp;</span>
        </p>
        <p className="text-footnote leading-relaxed mt-1.5">
          <span className={`${bar} w-full`}>&nbsp;</span>
          <br />
          <span className={`${bar} w-4/5`}>&nbsp;</span>
        </p>
        <p className="mt-2.5 text-label">
          <span className={`${bar} w-36`}>&nbsp;</span>
        </p>
      </div>
    </div>
  );
}

export const Route = createFileRoute("/")({
  // Copia de lo que mostró el Inicio hoy (cookie, ver home-snapshot.ts): el
  // servidor pinta ya la frase, el versículo y el devocional y no hay saltos.
  loader: () => ({ snap: readHomeSnapshot() }),
  head: () => ({
    meta: [
      // Keep the home title short: browsers that fall back to a plain shortcut
      // (no valid manifest) label the icon with the page title.
      { title: "Manantial" },
      {
        name: "description",
        content: "Tu rincón espiritual diario. Versículo del día, lectura tranquila y constancia.",
      },
    ],
  }),
  component: Index,
});

function Index() {
  const { user } = useSession();
  const { version, theme } = useTheme();
  const isDark = useIsDark();
  const navigate = useNavigate();
  // Versículo del día → SALTO (pestaña de consulta); "Continuar leyendo" no.
  const { open: openPassage } = useOpenPassage();
  const [shareOpen, setShareOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  // Layout effect (no useEffect): el flip a "mounted" ocurre en el mismo frame
  // de la hidratación, ANTES de pintar — el saludo/fecha reales aparecen de
  // inmediato en vez de mostrar el fallback y reemplazarlo con un parpadeo.
  useIsoLayoutEffect(() => {
    setMounted(true);
  }, []);
  // Entrada animada solo en la primera visita de la sesión: re-animar todas
  // las secciones en cada vuelta a Inicio parpadea.
  const float = useEntranceFloat("home");

  const { data: appConfig, isFetched: appConfigFetched } = useAppConfig(); // banner/ai/devocional flags

  // todayISO updates automatically at midnight so scheduled content switches without a reload
  const [todayISO, setTodayISO] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  });
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      setTodayISO((prev) => (prev !== iso ? iso : prev));
    };
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, []);

  const today = new Date(todayISO + "T00:00:00");
  const { snap } = Route.useLoaderData();
  const autoEntry = dailyEntryFor(today);
  const autoInspiration = inspirationFor(today);
  const scheduledVerseQ = useQuery({
    queryKey: ["scheduled-verse-today", todayISO],
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("scheduled_daily_verses")
        .select("slug,chapter,verse")
        .eq("scheduled_date", todayISO)
        .maybeSingle();
      return data ?? null;
    },
    staleTime: 10 * 60 * 1000,
    retry: false,
    // Un refetch al volver el foco podría CAMBIAR el versículo delante del
    // usuario; el contenido del día no necesita esa frescura.
    refetchOnWindowFocus: false,
  });
  // No mostrar NINGÚN versículo hasta saber si hay uno programado: antes se
  // pintaba el de rotación automática y, al resolver la query, se reemplazaba
  // por el programado — el "versículo que cambia solo" delante del usuario.
  // La copia de hoy (snap) ya lo sabe desde el primer pintado.
  const snapSv = snap?.sv;
  const scheduledVerse = scheduledVerseQ.isFetched ? scheduledVerseQ.data : snapSv;
  const scheduledReady = scheduledVerseQ.isFetched || snapSv !== undefined;
  useEffect(() => {
    if (scheduledVerseQ.isSuccess)
      writeHomeSnapshot(todayISO, { sv: scheduledVerseQ.data ?? null });
  }, [scheduledVerseQ.isSuccess, scheduledVerseQ.data, todayISO]);

  const scheduledInspQ = useQuery({
    queryKey: ["scheduled-inspiration-today", todayISO],
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("scheduled_daily_inspirations")
        .select("phrase")
        .eq("scheduled_date", todayISO)
        .maybeSingle();
      return data?.phrase ?? null;
    },
    staleTime: 10 * 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  // Frases: programada → rotación automática (nada hasta resolver, misma
  // razón que el versículo: no pintar una frase y cambiarla al instante).
  const inspiration = scheduledInspQ.isFetched
    ? (scheduledInspQ.data ?? autoInspiration)
    : snap?.p !== undefined
      ? (snap.p ?? autoInspiration)
      : null;
  useEffect(() => {
    if (scheduledInspQ.isSuccess) writeHomeSnapshot(todayISO, { p: scheduledInspQ.data ?? null });
  }, [scheduledInspQ.isSuccess, scheduledInspQ.data, todayISO]);

  // Prioridad: versículo programado → rotación automática
  const entry = scheduledVerse
    ? {
        slug: scheduledVerse.slug,
        chapter: scheduledVerse.chapter,
        verse: scheduledVerse.verse,
        category: autoEntry.category,
      }
    : autoEntry;

  // La tarjeta del versículo del día se muestra en la versión que el usuario
  // está leyendo, incluidas las de API.Bible. Se reutiliza la query de capítulo
  // compartida con el lector (misma clave ["chapter", …] y caché) y se extrae el
  // versículo con `select`. Antes se forzaba la versión local por cuota, pero la
  // referencia del día es la MISMA para todos (rotación determinista o versículo
  // programado): la caché de capítulos de API.Bible en Supabase absorbe el costo
  // —a lo sumo una llamada por versión cada 14 días entre TODOS los usuarios— y,
  // si el usuario ya abrió ese capítulo en el lector, no se pide de nuevo.
  const vMeta = getVersion(version);
  const verseQ = useQuery({
    ...chapterQueryOptions(version, entry.slug, entry.chapter),
    placeholderData: keepPreviousData,
    select: (ch) => ch?.verses.find((v) => v.v === entry.verse) ?? null,
    // Espera a saber cuál es el versículo del día definitivo: así nunca se
    // descarga (ni se muestra) el de rotación para reemplazarlo al instante.
    enabled: scheduledReady,
  });
  // Texto del versículo: el de la red o, mientras llega, la copia de hoy (si es
  // el mismo versículo en la misma versión).
  const verseKey = `${version}|${entry.slug}|${entry.chapter}|${entry.verse}`;
  const snapVerseText = scheduledReady && snap?.v?.k === verseKey ? snap.v.t : undefined;
  const snapVerse = useMemo(
    () => (snapVerseText ? { v: entry.verse, t: snapVerseText } : undefined),
    [snapVerseText, entry.verse],
  );
  const verseData = verseQ.data ?? snapVerse;
  useEffect(() => {
    if (verseQ.data && !verseQ.isPlaceholderData)
      writeHomeSnapshot(todayISO, { v: { k: verseKey, t: verseQ.data.t } });
  }, [verseQ.data, verseQ.isPlaceholderData, verseKey, todayISO]);
  // Versículo largo: en Inicio se recorta y se abre entero al tocarlo.
  const [verseOpen, setVerseOpen] = useState(false);
  const verseLong = (verseData?.t.length ?? 0) > 190;
  // FUMS (API.Bible): el versículo del día en una versión de API cuenta como
  // vista. Misma clave de query que arriba → sin petición extra.
  const verseFumsQ = useQuery({
    ...chapterQueryOptions(version, entry.slug, entry.chapter),
    select: (ch) => ch?.fums ?? null,
    enabled: scheduledReady,
  });
  useEffect(() => {
    if (verseQ.data) reportFums(verseFumsQ.data);
  }, [verseQ.data, verseFumsQ.data]);
  // Estable entre renders: la hoja de compartir redibuja el lienzo al cambiar.
  const shareVerses = useMemo(() => (verseData ? [verseData] : []), [verseData]);

  const {
    streak,
    longestStreak,
    todayCompleted,
    weekDays,
    lastRead,
    chaptersReadByBook,
    graceAvailable,
    graceCap,
    repairOffer,
    pendingTodaySync,
    isLoading: streakLoading,
    statsLoading,
    dailyGoal,
    chaptersToday,
  } = useDailyActivity();
  const unseenAchievements = useUnseenAchievements();

  const [localLastRead, setLocalLastRead] = useState<{
    book: string;
    chapter: number;
    at?: number;
  } | null>(null);
  // Layout effect: el respaldo local está disponible antes del primer pintado
  // del cliente, así la tarjeta "Tu lectura de hoy" no aparece tarde empujando
  // el resto del contenido hacia abajo.
  useIsoLayoutEffect(() => {
    try {
      const raw = localStorage.getItem("manantial.lastRead");
      if (raw) {
        const parsed = JSON.parse(raw) as { book: string; chapter: number; at?: number };
        if (parsed?.book && parsed?.chapter) setLocalLastRead(parsed);
      }
    } catch {
      /* ignore */
    }
  }, []);
  // Manda la copia local salvo lectura posterior en otro dispositivo (margen
  // por desfase de relojes y guardados en vuelo; ver src/lib/last-read.ts).
  const effectiveLastRead = pickLastRead(lastRead, localLastRead);
  // Apunta en la copia de hoy si hay lectura previa: sin ella, quien no ha
  // leído nada veía en CADA visita el hueco reservado cerrarse al cargar.
  const hasReading = !!effectiveLastRead;
  useEffect(() => {
    if (mounted && !statsLoading) writeHomeSnapshot(todayISO, { r: hasReading });
  }, [mounted, statsLoading, hasReading, todayISO]);

  // ── Devocional del día ────────────────────────────────────────────────────────
  const devotionalsRepeat = appConfig?.devotionals_repeat === true;
  const devoQ = useQuery({
    queryKey: ["today-devotional", todayISO, devotionalsRepeat],
    queryFn: async () => {
      const db = supabase as any;
      // La fecha de publicación es la agenda: si hay uno con published_date =
      // hoy se elige primero (es la fecha máxima ≤ hoy), si no, el publicado
      // más reciente con fecha ≤ hoy.
      const { data: byDate } = await db
        .from("devotionals")
        .select(`${DEVO_PREVIEW_COLS}, published_date, created_at`)
        .eq("is_published", true)
        .lte("published_date", todayISO)
        .order("published_date", { ascending: false })
        .limit(1)
        .maybeSingle();
      // Fallback: una publicada SIN fecha agendada (publicación inmediata). No
      // se toca una programada a futuro (published_date > hoy): esa debe
      // esperar a su día aunque sea la única publicada.
      let latest = byDate as
        | (DevotionalPreview & { published_date: string | null; created_at: string })
        | null;
      if (!latest) {
        const { data: any_ } = await db
          .from("devotionals")
          .select(`${DEVO_PREVIEW_COLS}, published_date, created_at`)
          .eq("is_published", true)
          .is("published_date", null)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        latest = any_ ?? null;
      }
      const isNewToday =
        !!latest &&
        (latest.published_date === todayISO ||
          (!latest.published_date && toLocalDayKey(latest.created_at) === todayISO));
      if (!devotionalsRepeat || isNewToday) return latest as DevotionalPreview | null;

      // Día sin devocional nuevo (o ninguno en vivo) y el admin activó
      // "Repetir": uno anterior de repaso, rotando por los que YA salieron —
      // los archivados (el panel archiva los demás al publicar uno: quedan con
      // is_published = false pero conservan su fecha pasada) y el en vivo. El
      // mismo para todos ese día; se salta el en vivo para no repetirlo seguido.
      const { data: archive } = await db
        .from("devotionals")
        .select("id, published_date, created_at")
        .or(`published_date.lte.${todayISO},and(is_published.eq.true,published_date.is.null)`);
      // El que lleva más tiempo sin salir (ver devotional-repaso.ts): estable
      // aunque se publiquen nuevos, sin saltos ni repeticiones seguidas.
      const pickId = pickRepaso(
        (
          (archive ?? []) as { id: string; published_date: string | null; created_at: string }[]
        ).map((d) => ({ id: d.id, day: d.published_date ?? toLocalDayKey(d.created_at) })),
        todayISO,
      );
      if (!pickId) return latest as DevotionalPreview | null;
      const { data: repaso } = await db
        .from("devotionals")
        .select(DEVO_PREVIEW_COLS)
        .eq("id", pickId)
        .maybeSingle();
      return repaso
        ? ({ ...(repaso as DevotionalPreview), repaso: true } as DevotionalPreview)
        : (latest as DevotionalPreview | null);
    },
    // Espera a la config: sin ella se pediría primero sin "repetir" y el
    // widget cambiaría de devocional al llegar.
    enabled: appConfigFetched,
    staleTime: 10 * 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    if (!devoQ.isSuccess) return;
    const d = devoQ.data ?? null;
    // Solo lo que pinta la tarjeta: la cookie viaja en cada petición.
    const slim: SnapDevo | null = d
      ? { ...d, content: richTextToPlain(d.content).slice(0, 140), scripture_text: null }
      : null;
    writeHomeSnapshot(todayISO, { dv: slim });
  }, [devoQ.isSuccess, devoQ.data, todayISO]);
  // undefined = aún no se sabe (se reserva el hueco con un esqueleto);
  // null = hoy no hay devocional (sin hueco). Mientras llega la red, la copia
  // de hoy (snap) ya lo sabe.
  const todayDevotional: DevotionalPreview | null | undefined = devoQ.isSuccess
    ? (devoQ.data ?? null)
    : snap && snap.dv !== undefined
      ? snap.dv
      : devoQ.isError
        ? null
        : undefined;

  const fav = useServerFn(toggleFavorite);
  const [favored, setFavored] = useState(false);
  const [favBurst, setFavBurst] = useState(false);

  async function onFavorite() {
    if (!verseData) return;
    const wasOn = favored;
    setFavored((f) => !f);
    // Micro-interacción + háptica: al AÑADIR (no al quitar) brotan chispas y
    // vibra en "éxito"; al quitar, un toque ligero.
    haptic(wasOn ? "light" : "success");
    if (!wasOn) {
      setFavBurst(true);
      setTimeout(() => setFavBurst(false), 700);
    }
    try {
      // Sin sesión: guardar el primer favorito crea el invitado (src/lib/guest.ts).
      await ensureUser();
      await fav({
        data: {
          book: entry.slug,
          chapter: entry.chapter,
          verse: entry.verse,
          reference: refLabel(entry.slug, entry.chapter, entry.verse),
          text: verseData.t,
          version,
        },
      });
    } catch (err) {
      console.error("toggleFavorite (daily) failed", err);
      setFavored(wasOn);
      toast.error("No se pudo guardar el favorito. Intenta de nuevo.");
    }
  }

  // Hora REAL del dispositivo: `today` se construye sobre la medianoche del
  // día (T00:00:00), así que today.getHours() siempre era 0 y el saludo decía
  // "Buenos días" a cualquier hora.
  const greeting = (() => {
    if (!mounted) return "Hola";
    const h = new Date().getHours();
    if (h < 12) return "Buenos días";
    if (h < 19) return "Buenas tardes";
    return "Buenas noches";
  })();

  // Icono del saludo (antes un emoji: cada sistema lo dibujaba distinto).
  const GreetingIcon = (() => {
    if (!mounted) return null;
    const h = new Date().getHours();
    if (h < 12) return Sunrise;
    if (h < 19) return Sun;
    return Moon;
  })();

  const firstName = mounted
    ? (user?.user_metadata?.display_name?.split(" ")[0] ?? user?.email?.split("@")[0] ?? "")
    : "";

  const reference = refLabel(entry.slug, entry.chapter, entry.verse);

  // ── Constancia: aro de progreso hacia el próximo hito ──────────────────────
  // Un solo dato visual funde la racha y el siguiente hito real (mismo dato que
  // la lista de /logros), en vez de un número suelto + una fila de insignias
  // fijas. Tras romper la racha el próximo por racha actual puede ya estar
  // logrado (los hitos persisten por récord); el aro mide siempre por racha
  // actual, honesto sobre lo que falta HOY.
  const RING_R = 49;
  const RING_CIRC = 2 * Math.PI * RING_R;
  const nextMilestone = MILESTONES.find((m) => m.d > streak) ?? null;
  const ringPct = nextMilestone ? Math.min(1, streak / nextMilestone.d) : 1;
  const ringOffset = RING_CIRC * (1 - ringPct);
  const daysToNext = nextMilestone ? nextMilestone.d - streak : 0;

  // ── Logros: conteo real desbloqueado / total ───────────────────────────────
  // uniqueChapters equivale a la suma de capítulos por libro (cada uno es
  // distinto dentro de su libro), así el conteo se calcula sin otra consulta:
  // reutiliza chaptersReadByBook que ya trae useDailyActivity.
  const unlockedCount = useMemo(() => {
    const booksProgress = Object.entries(chaptersReadByBook).map(([book, chaptersRead]) => ({
      book,
      chaptersRead,
    }));
    return computeUnlockedIds({
      longestStreak,
      stats: {
        uniqueChapters: booksProgress.reduce((s, b) => s + b.chaptersRead, 0),
        uniqueBooks: booksProgress.length,
        booksProgress,
      },
    }).length;
  }, [chaptersReadByBook, longestStreak]);
  const totalAchievements = MILESTONES.length + READING_ACHIEVEMENTS.length;
  const newestUnseen = unseenAchievements[0] ?? null;
  // Colores de rareza del recuadro «Logros» (mismo color que en Constancia).
  const newHex = newestUnseen ? TIER_META[newestUnseen.tier].hex : TIER_META.comun.hex;
  const nextHex = nextMilestone ? tierHex(nextMilestone.id) : TIER_META.legendario.hex;

  // ── Reflexión: ¿ya escribió una nota en el versículo del día? ───────────────
  // Solo si el versículo del día apunta a un versículo concreto (no un capítulo
  // entero); reusa la misma tabla `notes` que el lector, cacheada.
  const dailyNoteQ = useQuery({
    queryKey: ["daily-verse-note", entry.slug, entry.chapter, entry.verse],
    queryFn: () =>
      listVerseNotes({
        data: { book: entry.slug, chapter: entry.chapter, verse: entry.verse as number },
      }),
    enabled: !!user && typeof entry.verse === "number",
    staleTime: 60 * 1000,
    retry: false,
  });
  const dailyNote = dailyNoteQ.data?.[0] ?? null;
  const dailyNoteExcerpt = dailyNote
    ? (() => {
        const plain = richTextToPlain(dailyNote.note).trim();
        return plain.slice(0, 64).trimEnd() + (plain.length > 64 ? "…" : "");
      })()
    : "";

  // Con acuarela, la tarjeta lleva SIEMPRE chrome "sobre oscuro" (texto blanco
  // sobre el degradado tintado del fondo), igual en modo claro y oscuro: se ve
  // elegante y el primer render ya es el definitivo (sin flash al hidratar).
  // Config administrable de la tarjeta (fuente, fondo por tema, velo).
  const verseCfg = useVerseCardConfig();
  // Tarjetas con fondo oscuro propio (acuarela, imagen propia o relieve de
  // pizarra): chrome "sobre oscuro" en ambos modos → texto blanco, sin velo
  // claro/oscuro extra.
  const imgCard = hasDarkBackdrop(theme, verseCfg);
  const cardDark = isDark || imgCard;
  const cardAccent = cardDark ? themeAccentDark(theme) : themeAccentLight(theme);

  const progressBook = effectiveLastRead?.book ?? null;
  const progressChaptersRead = progressBook ? (chaptersReadByBook[progressBook] ?? 1) : 1;
  const progressTotal = progressBook ? (BOOKS_BY_SLUG[progressBook]?.chapters ?? 1) : 1;
  const progressPct = Math.round((progressChaptersRead / progressTotal) * 100);

  // "Prendida": la racha está viva y asegurada HOY. Es la señal que gobierna el
  // color cálido del aro/llama; apagada (racha en riesgo, aún sin leer, o sin
  // racha) se pinta en frío para que no parezca activa cuando no lo está.
  const streakLit = streak > 0 && todayCompleted;

  const look = STREAK_LOOK;

  const streakMotivation = (() => {
    // Lectura de hoy leída sin conexión y aún sin sincronizar: tranquilizar al
    // usuario de que SÍ contó (su racha se aplicará al reconectar) en vez de
    // pedirle que lea de nuevo.
    if (pendingTodaySync) return "Lectura de hoy guardada · se sincroniza al reconectar";
    if (streak === 0) return "Lee un capítulo hoy para plantar tu primer día.";
    // Loss-aversion nudge: la racha solo sobrevive hoy si se lee hoy. El mensaje
    // nombra lo que hay en juego (los N días) en vez de un "lee hoy" genérico.
    if (!todayCompleted && streak === 1) return `Leíste ayer — vuelve hoy y enciende tu racha`;
    if (!todayCompleted) return `No pierdas tus ${streak} días · te falta la de hoy`;
    if (streak < 7) return `¡Hoy completado! ${streak} día${streak !== 1 ? "s" : ""} y creciendo`;
    if (streak < 30) return `¡Hoy completado! ${streak} días seguidos, vas firme`;
    if (streak < 100) return `¡Hoy completado! ${streak} días — constancia de roble`;
    return `¡Hoy completado! ${streak} días. Plantado junto a las aguas`;
  })();

  return (
    <AppShell wide>
      {/* Marca de página del Inicio (display:contents, no cambia el layout): da
          PROFUNDIDAD a las tarjetas en todos los temas y, en modo vidrio (aurora
          o un tema con fondo «Vidrio»), las convierte en vidrio (ver .home-surface en styles.css). */}
      <div className="home-surface contents">
        {/* ── Header ──────────────────────────────────────────────────────── */}
        <header
          className={`relative px-6 pb-2 ${float}`}
          style={{ paddingTop: "max(calc(env(safe-area-inset-top) + 0.75rem), 2rem)" }}
        >
          {/* Actividad (me gusta y respuestas): en absoluto, no mueve el saludo. */}
          <ActivityBell className="!absolute right-5 top-5" />
          <div className="flex items-center gap-2 mb-0.5 h-[18px]">
            <span className="text-2xs font-medium uppercase tracking-eyebrow-wide text-muted-foreground/60">
              {mounted ? todayLabel(today) : "\u00A0"}
            </span>
            {GreetingIcon && (
              <GreetingIcon className="size-3.5 text-gold" strokeWidth={1.8} aria-hidden="true" />
            )}
          </div>
          <h1 className="page-title-sm">
            {greeting}, {firstName || "amigo"}
          </h1>
          {/* Frase del día: cita breve con un filo dorado y serif (la letra de
              lectura), en tinta casi plena. Antes era gris al 75 % y, en
              frases de tres líneas, costaba leerla sobre el vidrio. nbsp
              mantiene la altura de línea mientras la frase resuelve. */}
          <p className="mt-2.5 border-l-2 border-gold/60 pl-3 font-serif italic text-callout leading-relaxed text-foreground/80 text-pretty">
            {inspiration ?? "\u00A0"}
          </p>
        </header>

        {/* Onboarding para instalar la PWA (discreto: se auto-oculta si ya esta
          instalada, en la primera visita, o si el usuario lo cerro). */}
        <InstallPrompt />

        {/* PC (lg+): dos columnas. Lo diario (versículo, lectura, devocional) a
            la izquierda y la constancia y los logros a la derecha. En el
            teléfono los dos bloques son display:contents: mismo orden y mismo
            layout que siempre. */}
        <div className="contents lg:grid lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_400px] lg:gap-x-1">
          {/* PC: filas emparejadas. Versículo | constancia con el MISMO alto
              y debajo dos columnas que terminan a la misma altura (el último
              bloque de cada una crece). En el teléfono todo es display:contents
              y el orden es el de siempre. */}
          <div className="contents">
            {/* ── Versículo del día — HERO ────────────────────────────────────── */}
            <section
              className={`px-5 mt-4 lg:col-start-1 lg:row-start-1 lg:[&>*]:h-full ${float}`}
              style={{ animationDelay: "40ms" }}
            >
              <div className="verse-card relative rounded-3xl overflow-hidden">
                {/* Theme-driven background */}
                <VerseCardBackground theme={theme} cfg={verseCfg} />

                {/* Legibility overlay — solo para fondos SVG claros/oscuros. Con foto o
              relieve oscuro, VerseCardBackground trae su scrim (no duplicar).
              En vidrio el propio cristal da el contraste, sin velo. */}
                {verseCfg.ready &&
                  !isGlassCard(theme, verseCfg) &&
                  !hasDarkBackdrop(theme, verseCfg) && (
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background: isDark
                          ? "linear-gradient(to bottom, rgba(0,0,0,0.38) 0%, rgba(0,0,0,0.18) 52%, rgba(0,0,0,0.06) 100%)"
                          : "linear-gradient(to bottom, rgba(255,255,255,0.48) 0%, rgba(255,255,255,0.22) 52%, rgba(255,255,255,0.06) 100%)",
                      }}
                    />
                  )}

                {/* Content — oculto mientras no se sabe el fondo (sus colores
                dependen de él); con la caché local eso es 0 ms. */}
                <div
                  className="relative z-10 px-5 pt-5 pb-4 transition-opacity duration-300"
                  style={{ opacity: verseCfg.ready ? 1 : 0 }}
                >
                  {/* Label row */}
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-1.5">
                      <span className="text-caption" style={{ color: cardAccent }}>
                        ✦
                      </span>
                      <span
                        className="text-2xs tracking-eyebrow uppercase font-semibold drop-shadow-sm"
                        style={{ color: cardAccent }}
                      >
                        Versículo del día
                      </span>
                    </div>
                  </div>

                  {/* Verse block — Lora, protagonista. Inicio más corto (nov. 2026):
                  un versículo largo llenaba la primera pantalla y dejaba la
                  racha y el devocional fuera de la vista. Ahora se recorta a
                  5 líneas y se abre entero al tocarlo; los cortos no cambian. */}
                  <div className="mb-4">
                    {verseData ? (
                      <>
                        <p
                          onClick={verseLong && !verseOpen ? () => setVerseOpen(true) : undefined}
                          className={
                            "text-pretty content-fade" +
                            (verseLong && !verseOpen ? " line-clamp-5 cursor-pointer" : "")
                          }
                          style={{
                            fontFamily: verseFontStack(verseCfg.font),
                            fontStyle: verseCfg.italic ? "italic" : "normal",
                            fontSize: `${verseCfg.size}px`,
                            lineHeight: 1.55,
                            color: cardDark ? "rgba(255,255,255,0.97)" : "rgba(22,15,10,0.90)",
                            textShadow: imgCard
                              ? "0 1px 2px rgba(6,10,18,0.55), 0 2px 18px rgba(6,10,18,0.38)"
                              : cardDark
                                ? "0 1px 6px rgba(0,0,0,0.55), 0 0 20px rgba(0,0,0,0.25)"
                                : "0 1px 3px rgba(255,255,255,0.60)",
                          }}
                        >
                          {verseData.t}
                        </p>
                        {verseLong && !verseOpen && (
                          <button
                            type="button"
                            onClick={() => setVerseOpen(true)}
                            className="mt-2 text-label font-semibold underline decoration-dotted underline-offset-4"
                            style={{
                              color: cardDark ? "rgba(255,255,255,0.88)" : "rgba(22,15,10,0.72)",
                              textShadow: cardDark ? "0 1px 3px rgba(0,0,0,0.6)" : undefined,
                            }}
                          >
                            Leer completo
                          </button>
                        )}
                      </>
                    ) : !verseQ.isError ? (
                      // Esqueleto también mientras se resuelve el versículo
                      // programado (la query aún deshabilitada no está "isLoading")
                      <div className="space-y-2.5">
                        <div
                          className={`h-5 rounded-full animate-pulse w-full ${cardDark ? "bg-white/20" : "bg-foreground/7"}`}
                        />
                        <div
                          className={`h-5 rounded-full animate-pulse w-[88%] ${cardDark ? "bg-white/20" : "bg-foreground/7"}`}
                        />
                        <div
                          className={`h-5 rounded-full animate-pulse w-[74%] ${cardDark ? "bg-white/20" : "bg-foreground/7"}`}
                        />
                      </div>
                    ) : (
                      <p
                        className={`text-sm ${cardDark ? "text-white/75" : "text-muted-foreground"}`}
                      >
                        No fue posible cargar el versículo.
                      </p>
                    )}
                  </div>

                  {/* Bottom row: reference pill (izq) + botones de acción (der) */}
                  <div
                    className="flex items-center justify-between pt-3.5"
                    style={{
                      borderTop: `1px solid ${cardDark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.08)"}`,
                    }}
                  >
                    {/* Reference — destacada, con ícono en cuadro */}
                    <button
                      onClick={() =>
                        openPassage({
                          book: entry.slug,
                          chapter: entry.chapter,
                          verse: entry.verse,
                        })
                      }
                      className="flex items-center gap-2.5 transition active:scale-[0.98]"
                      aria-label={`Abrir ${reference}`}
                    >
                      <span
                        className="flex size-8 shrink-0 items-center justify-center rounded-xl"
                        style={{
                          background: cardDark ? "rgba(0,0,0,0.36)" : "rgba(255,255,255,0.72)",
                          border: cardDark
                            ? "1px solid rgba(255,255,255,0.16)"
                            : "1px solid rgba(0,0,0,0.08)",
                        }}
                      >
                        <BookOpen
                          className="size-4"
                          strokeWidth={1.9}
                          style={{ color: cardAccent }}
                        />
                      </span>
                      <span className="flex flex-col items-start gap-0.5 leading-none">
                        <span
                          className="text-footnote font-bold tracking-wide"
                          style={{
                            color: cardDark ? "rgba(255,255,255,0.94)" : "rgba(28,22,16,0.88)",
                            textShadow: cardDark
                              ? "0 1px 3px rgba(0,0,0,0.65)"
                              : "0 1px 2px rgba(255,255,255,0.75)",
                          }}
                        >
                          {scheduledReady ? reference : "\u00A0"}
                        </span>
                        {vMeta?.short && (
                          <span
                            className="text-2xs font-bold uppercase tracking-label"
                            style={{
                              color: cardDark ? "rgba(255,255,255,0.82)" : "rgba(28,22,16,0.75)",
                              textShadow: cardDark
                                ? "0 1px 3px rgba(0,0,0,0.7)"
                                : "0 1px 2px rgba(255,255,255,0.85)",
                            }}
                          >
                            {vMeta.short}
                          </span>
                        )}
                      </span>
                    </button>

                    {/* Action circles. Estos círculos, la ficha de la cita y la
                    píldora de categoría van SIN backdrop-blur (medido, oct.
                    2026): se recalculaba en cada cuadro al desplazar (~1,5 ms)
                    y sobre el fondo de la tarjeta no se notaba; un tinte algo
                    más opaco da el mismo cuerpo. */}
                    <div className="flex items-center gap-2">
                      <button
                        onClick={onFavorite}
                        className="press relative size-9 rounded-full flex items-center justify-center"
                        style={{
                          background: cardDark ? "rgba(0,0,0,0.36)" : "rgba(255,255,255,0.72)",
                          border: cardDark
                            ? "1px solid rgba(255,255,255,0.16)"
                            : "1px solid rgba(0,0,0,0.08)",
                          boxShadow: "0 1px 8px rgba(0,0,0,0.18)",
                        }}
                        aria-label="Guardar"
                      >
                        {favBurst && (
                          <span className="pointer-events-none absolute inset-0" aria-hidden>
                            {Array.from({ length: 6 }).map((_, i) => {
                              const a = (Math.PI * 2 * i) / 6;
                              return (
                                <span
                                  key={i}
                                  className="fav-spark"
                                  style={{
                                    background: cardAccent,
                                    ["--sx" as string]: `${Math.cos(a) * 20}px`,
                                    ["--sy" as string]: `${Math.sin(a) * 20}px`,
                                  }}
                                />
                              );
                            })}
                          </span>
                        )}
                        <Heart
                          className={
                            "size-4 transition-transform duration-300 " +
                            (favored ? "fill-current scale-110" : "")
                          }
                          style={{
                            color: cardAccent,
                            transitionTimingFunction: "var(--ease-spring)",
                          }}
                          strokeWidth={1.5}
                        />
                      </button>
                      <button
                        onClick={() => setShareOpen(true)}
                        className="size-9 rounded-full flex items-center justify-center transition"
                        style={{
                          background: cardDark ? "rgba(0,0,0,0.36)" : "rgba(255,255,255,0.72)",
                          border: cardDark
                            ? "1px solid rgba(255,255,255,0.16)"
                            : "1px solid rgba(0,0,0,0.08)",
                          boxShadow: "0 1px 8px rgba(0,0,0,0.18)",
                        }}
                        aria-label="Compartir"
                      >
                        <Share2
                          className="size-4"
                          style={{ color: cardAccent }}
                          strokeWidth={1.5}
                        />
                      </button>
                      <button
                        onClick={() =>
                          openPassage({
                            book: entry.slug,
                            chapter: entry.chapter,
                            verse: entry.verse,
                          })
                        }
                        className="size-9 rounded-full flex items-center justify-center transition hover:opacity-85 shadow-md"
                        style={{
                          background: cardDark ? "rgba(255,255,255,0.88)" : "rgba(22,15,10,0.84)",
                          backdropFilter: "blur(8px)",
                        }}
                        aria-label="Abrir"
                      >
                        <ArrowRight
                          className="size-4"
                          style={{ color: cardDark ? "#1a1612" : "rgba(255,255,255,0.92)" }}
                          strokeWidth={2.2}
                        />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </section>
            <div className="contents lg:flex lg:flex-col lg:col-start-1 lg:row-start-2 lg:[&>section:last-child]:flex-1 lg:[&>section:last-child>*]:h-full">
              {/* ── Progreso de lectura ───────────────────────────────────────────
          El hueco se reserva SIEMPRE mientras no se sepa si hay lectura
          previa (esqueleto con la misma altura): antes la tarjeta aparecía
          al llegar los datos y empujaba todo el inicio hacia abajo. Solo un
          usuario nuevo de verdad (sin lectura local ni en servidor) ve
          colapsar la sección, una única vez. */}
              {!effectiveLastRead && snap?.r !== false && (mounted ? statsLoading : true) && (
                <section className="px-5 mt-3" aria-hidden>
                  <div className="flex items-center gap-4 px-5 py-4 rounded-3xl bg-card ring-1 ring-border/60">
                    <BookOpen className="size-4 text-primary/30 shrink-0" strokeWidth={1.5} />
                    <div className="flex-1 min-w-0">
                      <div className="h-[15px] w-24 rounded-full bg-muted/50 animate-pulse mb-0.5" />
                      <div className="h-[21px] w-40 rounded-full bg-muted/50 animate-pulse" />
                      <div className="mt-2 h-[3px] rounded-full bg-primary/10" />
                    </div>
                    <div className="shrink-0 flex flex-col items-end">
                      <div className="h-[21px] w-10 rounded-full bg-muted/50 animate-pulse" />
                      <div className="h-[15px] w-14 rounded-full bg-muted/50 animate-pulse mt-0.5" />
                    </div>
                  </div>
                </section>
              )}
              {effectiveLastRead && (
                <section className={`px-5 mt-3 ${float}`} style={{ animationDelay: "80ms" }}>
                  <Link
                    to="/biblia/$book/$chapter"
                    params={{
                      book: effectiveLastRead.book,
                      chapter: String(effectiveLastRead.chapter),
                    }}
                    search={{ verse: undefined, openNotes: false }}
                    className="press flex items-center gap-4 px-5 py-4 rounded-3xl bg-card ring-1 ring-border/60 hover:ring-primary/25 transition-all"
                  >
                    <BookOpen className="size-4 text-primary/70 shrink-0" strokeWidth={1.5} />
                    <div className="flex-1 min-w-0">
                      <p className="text-2xs uppercase tracking-eyebrow text-muted-foreground/60 mb-0.5">
                        Tu lectura de hoy
                      </p>
                      <p className="text-callout font-medium text-foreground truncate">
                        {BOOKS_BY_SLUG[effectiveLastRead.book]?.name ?? effectiveLastRead.book}{" "}
                        {effectiveLastRead.chapter}
                      </p>
                      <div className="mt-2 h-[3px] rounded-full bg-primary/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-primary/60 transition-all duration-700"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-callout font-semibold text-primary">
                        {progressPct}%
                      </span>
                      <p className="text-2xs text-muted-foreground mt-0.5">
                        {progressChaptersRead} de {progressTotal} cap.
                      </p>
                    </div>
                  </Link>
                </section>
              )}

              {/* ── Devocional del día ─────────────────────────────────────────────
          Mientras no se sabe si hoy hay devocional, el hueco se reserva con un
          esqueleto del mismo tamaño (ver devoCache): al llegar la red solo
          cambia el contenido, no se empuja lo de abajo. */}
              {todayDevotional ? (
                <section className={`px-5 mt-3 ${float}`} style={{ animationDelay: "100ms" }}>
                  <DevoWidget devotional={todayDevotional} />
                </section>
              ) : todayDevotional === undefined ? (
                <section className="px-5 mt-3" aria-hidden>
                  <DevoSkeleton />
                </section>
              ) : null}
            </div>
          </div>
          <div className="contents">
            {/* ── Constancia — hero de ancho completo ──────────────────────────────
          El aro naranja alrededor de la racha ES el progreso hacia el próximo
          hito; la semana y los estados (hoy, gracia, récord) viven dentro en
          vez de repartidos. Toca para ir a /logros. */}
            <section
              className={`px-5 mt-6 lg:mt-4 lg:col-start-2 lg:row-start-1 ${float}`}
              style={{ animationDelay: "120ms" }}
            >
              <button
                onClick={() => navigate({ to: "/logros" })}
                className="press w-full text-left rounded-3xl bg-card ring-1 ring-border/60 p-4 relative overflow-hidden lg:h-full lg:flex lg:flex-col lg:justify-center"
              >
                <div className="relative flex items-center gap-3.5">
                  {/* Aro de racha — el LARGO sigue siendo el progreso al próximo hito;
                el COLOR es ahora la señal de racha viva: cálido (ámbar→naranja
                con leve resplandor) cuando está prendida hoy, frío/neutro cuando
                está apagada, para que un aro lleno no aparente estar viva. */}
                  <div className="relative size-[72px] shrink-0">
                    <svg viewBox="0 0 112 112" className="size-[72px] -rotate-90">
                      <defs>
                        <linearGradient id="streakLit" x1="0" y1="0" x2="1" y2="1">
                          <stop offset="0%" stopColor={look.gradFrom} />
                          <stop offset="100%" stopColor={look.gradTo} />
                        </linearGradient>
                      </defs>
                      <circle
                        cx="56"
                        cy="56"
                        r={RING_R}
                        fill="none"
                        strokeWidth="7"
                        className="stroke-primary/10"
                      />
                      <circle
                        cx="56"
                        cy="56"
                        r={RING_R}
                        fill="none"
                        strokeWidth="7"
                        strokeLinecap="round"
                        className={
                          "transition-all duration-1000 " +
                          (streakLit ? "" : "stroke-muted-foreground/30")
                        }
                        stroke={streakLit ? "url(#streakLit)" : undefined}
                        style={
                          streakLit ? { filter: `drop-shadow(0 0 5px ${look.glow})` } : undefined
                        }
                        strokeDasharray={RING_CIRC}
                        strokeDashoffset={streakLoading ? RING_CIRC : ringOffset}
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span
                        className={
                          "font-display text-[24px] font-medium leading-none tabular-nums " +
                          (streakLit ? "text-foreground" : "text-muted-foreground")
                        }
                      >
                        {streakLoading ? "—" : streak}
                      </span>
                      <span className="text-micro text-muted-foreground mt-0.5">
                        {streak === 1 ? "día" : "días"}
                      </span>
                    </div>
                  </div>

                  {/* Info del próximo hito */}
                  <div className="flex-1 min-w-0">
                    {/* Una sola línea de estado (gracia y récord) junto al rótulo, en
                  vez de 3 chips de anchos distintos que se partían en dos filas
                  y agrandaban la tarjeta. «Hoy completado» ya lo dicen el texto
                  de abajo y el día de hoy encendido en la semana. */}
                    <div className="flex items-center gap-1.5 mb-1">
                      <Flame
                        className={
                          "size-3.5 shrink-0 " +
                          (streakLit
                            ? look.litText + " " + look.litFill
                            : "text-muted-foreground/50")
                        }
                        strokeWidth={1.8}
                      />
                      <span className="text-2xs uppercase tracking-eyebrow text-primary font-semibold truncate">
                        Tu constancia
                      </span>
                      <span className="ml-auto flex items-center gap-2 shrink-0">
                        {/* Meta diaria (Perfil → Mi racha): aro «1/2» de hoy. Solo
                      con meta de 2–3; tras montar (dato del cliente). */}
                        {mounted && dailyGoal > 1 && (
                          <DailyGoalRing done={chaptersToday} goal={dailyGoal} />
                        )}
                        {graceAvailable !== null && streak > 0 && (
                          <span
                            className="inline-flex items-center -space-x-1"
                            aria-label={`${graceAvailable} de ${graceCap} gracias`}
                          >
                            {Array.from({ length: Math.max(graceCap, graceAvailable) }).map(
                              (_, i) => (
                                <GraceToken key={i} filled={i < graceAvailable} size={18} />
                              ),
                            )}
                          </span>
                        )}
                        {longestStreak > 0 && (
                          <span
                            className="inline-flex items-center gap-0.5 text-caption font-semibold text-muted-foreground tabular-nums"
                            aria-label={`Récord ${longestStreak} días`}
                          >
                            <Trophy className="size-3 text-gold" strokeWidth={2} />
                            {longestStreak}
                          </span>
                        )}
                      </span>
                    </div>
                    {nextMilestone ? (
                      <p className="text-body-sm font-semibold text-foreground leading-snug">
                        {/* Color de la rareza del hito, igual que en «Logros». */}
                        <span style={{ color: nextHex }}>
                          <GlyphIcon
                            emoji={nextMilestone.emoji}
                            size={15}
                            className="mr-1 -mt-0.5"
                          />
                        </span>
                        {nextMilestone.label}{" "}
                        <span className="text-muted-foreground font-normal">
                          · {nextMilestone.d} {nextMilestone.d === 1 ? "día" : "días"}
                        </span>
                      </p>
                    ) : (
                      <p className="text-body-sm font-semibold text-foreground leading-snug">
                        Todos los hitos logrados
                      </p>
                    )}
                    <p className="text-caption text-muted-foreground/80 mt-0.5 leading-snug line-clamp-2">
                      {streakMotivation}
                    </p>
                  </div>
                </div>

                {/* Semana como cadena (src/components/streak/StreakWeek.tsx) */}
                <div className="relative mt-3 pt-3 border-t border-border/40">
                  {mounted ? (
                    <StreakWeek days={weekDays} size={26} />
                  ) : (
                    <div className="h-[44px]" />
                  )}
                </div>
              </button>
            </section>
            <div className="contents lg:flex lg:flex-col lg:col-start-2 lg:row-start-2 lg:[&>section:last-child]:flex-1">
              {/* Reto para recuperar la racha: DEBAJO de la constancia (antes iba
            encima y, al llegar los datos de la racha, la empujaba). */}
              {repairOffer && (
                <section className={`px-5 mt-3 ${float}`} style={{ animationDelay: "125ms" }}>
                  <RepairStreakCard offer={repairOffer} />
                </section>
              )}

              {/* ── Logros (vitrina) + Reflexión — 2 columnas ────────────────────────
          Logros deja de ser 3 insignias fijas: muestra el último logro sin ver
          como medallón (halo dorado + "N nuevos"), o el próximo hito con su
          barra si no hay novedades. Reflexión refleja el estado real: nota ya
          escrita en el versículo del día (✓ con extracto) o pendiente. */}
              <section
                className={`px-5 mt-3 grid grid-cols-2 gap-3 items-stretch ${float}`}
                style={{ animationDelay: "150ms" }}
              >
                {/* Logros */}
                {newestUnseen ? (
                  // Con logro nuevo, TODO en el color de SU rareza (filo, «nuevo»,
                  // icono): antes era siempre dorado y chocaba con los legendarios.
                  <button
                    onClick={() => navigate({ to: "/logros" })}
                    className="press text-left rounded-3xl bg-card p-4 flex flex-col ring-1 relative overflow-hidden"
                    style={
                      {
                        "--tw-ring-color": `color-mix(in oklab, ${newHex} 45%, transparent)`,
                      } as React.CSSProperties
                    }
                  >
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background: `linear-gradient(to bottom, color-mix(in oklab, ${newHex} 12%, transparent), transparent 60%)`,
                      }}
                    />
                    <div className="relative flex items-center justify-between mb-3">
                      <span className="text-micro uppercase tracking-eyebrow text-muted-foreground/60 font-semibold">
                        Logros
                      </span>
                      <span
                        className="text-micro font-bold tracking-wide px-2 py-0.5 rounded-full"
                        style={{
                          color: newHex,
                          backgroundColor: `color-mix(in oklab, ${newHex} 12%, transparent)`,
                          boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${newHex} 40%, transparent)`,
                        }}
                      >
                        {unseenAchievements.length} nuevo
                        {unseenAchievements.length !== 1 ? "s" : ""}
                      </span>
                    </div>
                    <div
                      className="relative mx-auto mb-2.5 size-14 rounded-2xl flex items-center justify-center"
                      style={tierTileStyle(newHex)}
                    >
                      <AchievementGlyph id={newestUnseen.id} size={26} />
                    </div>
                    <p className="text-center text-footnote font-bold text-foreground leading-snug">
                      {newestUnseen.label}
                    </p>
                    <p className="text-center text-2xs text-muted-foreground mt-0.5 line-clamp-1">
                      {newestUnseen.desc}
                    </p>
                    <div className="mt-auto pt-3 flex items-center justify-between text-2xs">
                      <span className="text-muted-foreground tabular-nums">
                        <span className="text-foreground font-semibold">{unlockedCount}</span> de{" "}
                        {totalAchievements}
                      </span>
                      <span className="font-bold" style={{ color: newHex }}>
                        Ver todos →
                      </span>
                    </div>
                  </button>
                ) : (
                  <button
                    onClick={() => navigate({ to: "/logros" })}
                    className="press text-left rounded-3xl bg-card p-4 flex flex-col ring-1 ring-border/60"
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-micro uppercase tracking-eyebrow text-muted-foreground/60 font-semibold">
                        Logros
                      </span>
                      <Trophy className="size-3.5 text-gold" strokeWidth={1.8} />
                    </div>
                    {/* Próximo hito, en el color de SU rareza (como en Constancia). */}
                    <div
                      className="mx-auto mb-2.5 size-14 rounded-2xl flex items-center justify-center"
                      style={tierTileStyle(nextHex)}
                    >
                      {nextMilestone ? (
                        <AchievementGlyph id={nextMilestone.id} size={26} />
                      ) : (
                        <Trophy className="size-[26px]" strokeWidth={1.8} />
                      )}
                    </div>
                    {nextMilestone ? (
                      <>
                        <p className="text-center text-footnote font-bold text-foreground leading-snug">
                          {nextMilestone.label}
                        </p>
                        <p className="text-center text-2xs text-muted-foreground mt-0.5">
                          {daysToNext === 1 ? "¡Mañana!" : `Faltan ${daysToNext} días`}
                        </p>
                        <div
                          className="mt-2.5 h-[3px] rounded-full overflow-hidden"
                          style={{
                            backgroundColor: `color-mix(in oklab, ${nextHex} 16%, transparent)`,
                          }}
                        >
                          <div
                            className="h-full rounded-full transition-all duration-1000"
                            style={{
                              width: `${Math.round(ringPct * 100)}%`,
                              background: tierBarBackground(nextHex),
                            }}
                          />
                        </div>
                      </>
                    ) : (
                      <p className="text-center text-label font-semibold text-foreground">
                        ¡Todos logrados!
                      </p>
                    )}
                    <div className="mt-auto pt-3 flex items-center justify-between text-2xs">
                      <span className="text-muted-foreground tabular-nums">
                        <span className="text-foreground font-semibold">{unlockedCount}</span> de{" "}
                        {totalAchievements}
                      </span>
                      <span className="text-foreground/70 font-bold">Ver todos →</span>
                    </div>
                  </button>
                )}

                {/* Reflexión */}
                <div className="rounded-3xl bg-card ring-1 ring-border/60 p-4 flex flex-col">
                  <div className="flex items-center gap-1.5 mb-3">
                    <PenLine className="size-3.5 text-primary/70" strokeWidth={1.6} />
                    <span className="text-micro uppercase tracking-eyebrow text-muted-foreground/60 font-semibold">
                      Reflexiona hoy
                    </span>
                  </div>
                  <p className="font-display italic text-callout leading-snug text-foreground flex-1">
                    {dailyNote ? `«${dailyNoteExcerpt}»` : "¿Qué enseñanza te deja este versículo?"}
                  </p>
                  <p className="text-caption font-semibold text-primary/70 mt-2">{reference}</p>
                  <p className="text-caption text-muted-foreground/70 mt-1 mb-3 flex items-center gap-1">
                    {dailyNote ? (
                      <span className="text-primary font-semibold">Reflexión guardada ✓</span>
                    ) : (
                      "Aún sin escribir hoy"
                    )}
                  </p>
                  <button
                    onClick={() =>
                      openPassage({
                        book: entry.slug,
                        chapter: entry.chapter,
                        verse: entry.verse,
                        openNotes: true,
                      })
                    }
                    className="press self-start inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-primary/8 text-label font-medium text-primary hover:bg-primary/14 transition"
                  >
                    <PenLine className="size-3" />
                    {dailyNote ? "Editar reflexión" : "Escribir reflexión"}
                  </button>
                </div>
              </section>
            </div>
          </div>
        </div>

        {/* ── Por temas ───────────────────────────────────────────────────── */}
        {/* El tema destacado rota a diario con la lista elegida a mano (los
            versículos programados ya no llevan categoría, nov. 2026). */}
        <ThemeExplorer featuredCategory={autoEntry.category} />

        {verseData && (
          <ShareVerseSheet
            open={shareOpen}
            onClose={() => setShareOpen(false)}
            verses={shareVerses}
            reference={reference}
            version={version}
            book={entry.slug}
            chapter={entry.chapter}
          />
        )}
      </div>
    </AppShell>
  );
}

// La tarjeta es solo la puerta de entrada: la lectura completa (versículo,
// reflexión, oración, guardar) vive en su propia página /devocional/:id.
function DevoWidget({ devotional }: { devotional: DevotionalPreview }) {
  // El contenido puede ser HTML del editor enriquecido — el extracto siempre
  // se muestra como texto plano.
  const plain = richTextToPlain(devotional.content);
  const excerpt = plain.slice(0, 120).trimEnd() + (plain.length > 120 ? "…" : "");

  return (
    <Link
      to="/devocional/$id"
      params={{ id: devotional.id }}
      viewTransition
      className="vt-devo press flex items-stretch rounded-3xl bg-card ring-1 ring-border/70 overflow-hidden transition-all hover:ring-primary/25"
    >
      {/* Franja dorada lateral */}
      <div className="w-[3px] shrink-0 bg-gradient-to-b from-gold to-gold/20 rounded-l-3xl" />

      <div className="flex-1 px-4 py-3.5 min-w-0">
        <div className="flex items-center justify-between mb-1.5">
          <div className="flex items-center gap-1.5">
            <span className="size-[5px] rounded-full bg-gold shrink-0" />
            <span className="text-2xs font-bold tracking-label uppercase text-gold">
              {devotional.repaso ? "Devocional de repaso" : "Devocional de hoy"}
            </span>
          </div>
        </div>

        <p className="text-callout font-semibold text-foreground leading-snug mb-1">
          {devotional.title}
        </p>
        {devotional.scripture_ref && (
          <p className="text-label font-semibold text-primary/70">{devotional.scripture_ref}</p>
        )}
        <p className="text-footnote text-muted-foreground/80 leading-relaxed mt-1.5 line-clamp-2">
          {excerpt}
        </p>

        <span className="inline-flex items-center gap-1 mt-2.5 text-label font-medium text-primary">
          Leer devocional completo
          <ChevronRight className="size-3.5" strokeWidth={2} />
        </span>
      </div>
    </Link>
  );
}

// Color de acento por tema — para texto y UI elements de la tarjeta del versículo
function themeAccentLight(theme: string): string {
  const map: Record<string, string> = {
    river: "#0284c7",
    "deep-blue": "#1d4ed8",
    olive: "#4d7c0f",
    "bosque-cedros": "#14532d",
    "warm-beige": "#92400e",
    "gracia-carmesi": "#7f1d1d",
    "rosa-saron": "#7c1d4a",
    "piedra-pizarra": "#1e293b",
    "spiritual-purple": "#7e22ce",
    aurora: "#6d4fd0",
    // Personalizado: su propio primario (variable CSS, sigue el tono elegido).
    custom: "var(--primary)",
  };
  return map[theme] ?? "#404040";
}
function themeAccentDark(theme: string): string {
  const map: Record<string, string> = {
    river: "#38bdf8",
    "deep-blue": "#60a5fa",
    olive: "#84cc16",
    "bosque-cedros": "#4ade80",
    "warm-beige": "#d4a472",
    "gracia-carmesi": "#f87171",
    "rosa-saron": "#f9a8d4",
    "piedra-pizarra": "#94a3b8",
    "spiritual-purple": "#a855f7",
    aurora: "#c7b6ff",
    custom: "var(--primary)",
  };
  return map[theme] ?? "#a3a3a3";
}

// ── Tema destacado + explorador con búsqueda ────────────────────────────────

const CATEGORY_META: Record<DailyCategory, { color: string; icon: React.ReactNode }> = {
  paz: {
    color: "#63b3ed",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <path d="M12 2a10 10 0 0 1 0 20M12 2a10 10 0 0 0 0 20M12 2v20M2 12h20" />
      </svg>
    ),
  },
  esperanza: {
    color: "#f59e0b",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M2 12h2M20 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
      </svg>
    ),
  },
  fe: {
    color: "#8b5cf6",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <path d="M12 2v8M8 6h8M9 22V12h6v10" />
      </svg>
    ),
  },
  ansiedad: {
    color: "#34d399",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <path d="M12 22c4.97 0 9-3.13 9-7 0-1.8-.87-3.43-2.31-4.67C17.54 9.15 16 8 16 6a4 4 0 0 0-8 0c0 2-1.54 3.15-2.69 4.33C3.87 11.57 3 13.2 3 15c0 3.87 4.03 7 9 7z" />
      </svg>
    ),
  },
  fortaleza: {
    color: "#f97316",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3m10 0h3a2 2 0 0 0 2-2v-3" />
        <path d="M12 8v8M8 12h8" />
      </svg>
    ),
  },
  gratitud: {
    color: "#ec4899",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
      </svg>
    ),
  },
  motivacion: {
    color: "#eab308",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
      </svg>
    ),
  },
  oracion: {
    color: "#6366f1",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <path d="M18 8h1a4 4 0 0 1 0 8h-1M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8zM6 1v3M10 1v3M14 1v3" />
      </svg>
    ),
  },
  amor: {
    color: "#ef4444",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
      </svg>
    ),
  },
  sabiduria: {
    color: "#10b981",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5A2.5 2.5 0 0 0 6.5 22H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15z" />
      </svg>
    ),
  },
  perdon: {
    color: "#fb923c",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      </svg>
    ),
  },
  familia: {
    color: "#3b82f6",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
  },
  proposito: {
    color: "#a855f7",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <circle cx="12" cy="12" r="10" />
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
      </svg>
    ),
  },
  identidad: {
    color: "#14b8a6",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
        <circle cx="12" cy="7" r="4" />
      </svg>
    ),
  },
  sufrimiento: {
    color: "#64748b",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <path d="M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0M12 8v4M12 16h.01" />
      </svg>
    ),
  },
  provision: {
    color: "#22c55e",
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <path d="M12 2a7 7 0 0 1 7 7c0 5.25-7 13-7 13S5 14.25 5 9a7 7 0 0 1 7-7z" />
        <circle cx="12" cy="9" r="2.5" />
      </svg>
    ),
  },
};

const ALL_CATEGORIES = Object.keys(CATEGORY_LABEL) as DailyCategory[];
const VERSE_COUNTS = ALL_CATEGORIES.reduce<Record<string, number>>((acc, cat) => {
  acc[cat] = DAILY_VERSES.filter((v) => v.category === cat).length;
  return acc;
}, {});

function ThemeExplorer({ featuredCategory }: { featuredCategory: DailyCategory }) {
  const [query, setQuery] = useState("");
  const float = useEntranceFloat("home");
  const featuredMeta = CATEGORY_META[featuredCategory] ?? CATEGORY_META["paz"];
  const { color: featuredColor, icon: featuredIcon } = featuredMeta;
  const featuredCount = VERSE_COUNTS[featuredCategory] ?? 0;

  const filtered = query.trim()
    ? ALL_CATEGORIES.filter((c) => CATEGORY_LABEL[c].toLowerCase().includes(query.toLowerCase()))
    : ALL_CATEGORIES;

  const rest = query.trim() ? filtered : filtered.filter((c) => c !== featuredCategory);

  return (
    <section className={`px-5 mt-6 mb-8 ${float}`} style={{ animationDelay: "180ms" }}>
      <p className="text-2xs uppercase tracking-eyebrow-wide text-muted-foreground/60 font-medium mb-4">
        Explorar por tema
      </p>

      {/* Búsqueda */}
      <div className="relative mb-4">
        <svg
          className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground/50 pointer-events-none"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.35-4.35" />
        </svg>
        <input
          type="text"
          placeholder="Buscar tema…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full pl-9 pr-4 h-10 rounded-xl bg-card ring-1 ring-border/60 text-base text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-primary/40 transition"
        />
        {query && (
          <button
            onClick={() => setQuery("")}
            className="absolute right-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground/50 hover:text-foreground transition"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>

      {/* Tema destacado del día (oculto durante búsqueda) */}
      {!query.trim() && (
        <Link
          to="/temas/$cat"
          params={{ cat: featuredCategory }}
          className="press flex items-center gap-4 px-4 py-4 rounded-2xl bg-card ring-1 ring-border/60 mb-3 hover:ring-primary/30 transition-all group"
        >
          <div
            className="size-12 rounded-xl flex items-center justify-center shrink-0"
            style={{
              background: `color-mix(in srgb, ${featuredColor} 14%, transparent)`,
              color: featuredColor,
            }}
          >
            {featuredIcon}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-2xs uppercase tracking-eyebrow text-muted-foreground/75 font-semibold mb-0.5">
              Tema de hoy
            </p>
            <p className="font-sans font-medium text-headline text-foreground/80 leading-tight group-hover:text-primary transition">
              {CATEGORY_LABEL[featuredCategory] ?? featuredCategory}
            </p>
            <p className="text-label text-muted-foreground/70 mt-0.5">{featuredCount} versículos</p>
          </div>
          <ChevronRight className="size-4 text-muted-foreground/40 group-hover:text-primary transition shrink-0" />
        </Link>
      )}

      {/* Grid Opción A — 3 columnas, ícono con fondo de color + nombre + conteo */}
      {filtered.length === 0 ? (
        <p className="text-footnote text-muted-foreground/60 text-center py-6">Sin resultados</p>
      ) : (
        <div className="grid grid-cols-3 xl:grid-cols-5 gap-2.5">
          {rest.map((c) => {
            const meta = CATEGORY_META[c];
            if (!meta) return null;
            const { color, icon } = meta;
            const count = VERSE_COUNTS[c] ?? 0;
            return (
              <Link
                key={c}
                to="/temas/$cat"
                params={{ cat: c }}
                className="press px-3 py-4 rounded-2xl bg-card ring-1 ring-border/50 flex flex-col items-start gap-2 hover:ring-primary/30 hover:bg-primary/3 transition-all group"
              >
                <div
                  className="size-9 rounded-lg flex items-center justify-center"
                  style={{ background: `color-mix(in srgb, ${color} 13%, transparent)`, color }}
                >
                  {icon}
                </div>
                <span className="font-sans font-medium text-body-sm text-foreground/80 leading-tight group-hover:text-primary transition">
                  {CATEGORY_LABEL[c]}
                </span>
                <span className="text-caption text-muted-foreground/70 leading-none">
                  {count} versículos
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** Aro pequeño con la meta diaria de hoy («1/2»); verde al cumplirla. */
function DailyGoalRing({ done, goal }: { done: number; goal: number }) {
  const r = 7;
  const c = 2 * Math.PI * r;
  const p = Math.min(1, done / goal);
  const met = done >= goal;
  return (
    <span
      className={
        "inline-flex items-center gap-1 text-caption font-semibold tabular-nums " +
        (met ? "text-success" : "text-muted-foreground")
      }
      aria-label={`Meta de hoy: ${Math.min(done, goal)} de ${goal} capítulos`}
    >
      <svg className="size-[18px] -rotate-90" viewBox="0 0 18 18" aria-hidden="true">
        <circle
          cx="9"
          cy="9"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.2"
          strokeWidth="2.5"
        />
        <circle
          cx="9"
          cy="9"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - p)}
        />
      </svg>
      {Math.min(done, goal)}/{goal}
    </span>
  );
}
