import { GlyphIcon } from "@/components/streak/GlyphIcon";
import { useEffect, useMemo, useRef, useState } from "react";
import { Flame } from "lucide-react";
import { haptic } from "@/lib/haptics";
import { MILESTONES } from "@/lib/achievements";
import { useDailyActivity, type WeekDay } from "@/hooks/useDailyActivity";
import type { StreakDayResult } from "@/hooks/useCelebrationQueue";
import { useSheetExit } from "@/hooks/useSheetExit";
import { BottomSheet, SheetGrabber } from "@/components/ui/bottom-sheet";
import { BodyPortal } from "@/components/ui/body-portal";
import { StreakWeek } from "@/components/streak/StreakWeek";
import { GraceDove, GraceToken } from "@/components/streak/GraceDove";

/**
 * Celebración al completar el día. El mensaje depende de lo que pasó (lo
 * devuelve bump_streak): primer día, regreso tras romperla (con el reto para
 * recuperarla), gracia usada (nombra los días), gracia ganada, racha
 * recuperada, cerca de un logro, hito o récord.
 *  · Días normales: hoja inferior compacta que no tapa la lectura.
 *  · Hitos (7, 30, 100…), récord y racha recuperada: pantalla completa con
 *    confeti. El logro del hito (con su botón de compartir) llega detrás en
 *    la cola (AchievementCelebration): aquí no se duplica.
 * El número sube de N−1 a N y la semana se ve dentro con hoy encendiéndose.
 */

const DAILY_VERSES: { text: string; ref: string }[] = [
  { text: "Las misericordias del Señor son nuevas cada mañana.", ref: "Lamentaciones 3:22-23" },
  {
    text: "No nos cansemos, pues, de hacer bien; porque a su tiempo segaremos.",
    ref: "Gálatas 6:9",
  },
  { text: "Lámpara es a mis pies tu palabra, y lumbrera a mi camino.", ref: "Salmos 119:105" },
  { text: "Todo lo puedo en Cristo que me fortalece.", ref: "Filipenses 4:13" },
  { text: "Será como árbol plantado junto a corrientes de aguas.", ref: "Salmos 1:3" },
  {
    text: "Como el ciervo brama por las corrientes de las aguas, así clama por ti mi alma.",
    ref: "Salmos 42:1",
  },
  { text: "Tu palabra he guardado en mi corazón, para no pecar contra ti.", ref: "Salmos 119:11" },
  { text: "Esfuérzate y sé valiente; no temas ni desmayes.", ref: "Josué 1:9" },
  { text: "La palabra de Dios es viva y eficaz.", ref: "Hebreos 4:12" },
  { text: "Corramos con paciencia la carrera que tenemos por delante.", ref: "Hebreos 12:1" },
  { text: "El Señor es mi pastor; nada me faltará.", ref: "Salmos 23:1" },
  {
    text: "Estad firmes y constantes, creciendo en la obra del Señor siempre.",
    ref: "1 Corintios 15:58",
  },
];

// Versículos para cuando la racha se rompió o se recuperó: gracia, no culpa.
const RETURN_VERSE = {
  text: "Bueno es el Señor a los que en él esperan, al alma que le busca.",
  ref: "Lamentaciones 3:25",
};
const REPAIR_VERSE = {
  text: "Os restituiré los años que comió la oruga.",
  ref: "Joel 2:25",
};
const GRACE_VERSE = {
  text: "Bástate mi gracia; porque mi poder se perfecciona en la debilidad.",
  ref: "2 Corintios 12:9",
};

const COMPACT_MS = 5600;
const BIG_MS = 7500;

const WEEKDAY_NAMES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

function dayName(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return WEEKDAY_NAMES[new Date(y, m - 1, d).getDay()];
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return names.slice(0, -1).join(", ") + " y el " + names[names.length - 1];
}

type Look = "flame" | "gold" | "dove" | "ember";

type Message = {
  eyebrow: string;
  text: string;
  look: Look;
  big: boolean;
  verse: { text: string; ref: string };
  /** Próximo logro cercano (≤ 3 días). */
  near?: { label: string; emoji: string; left: number; progress: number };
  /** Mostrar las fichas de gracia (con la nueva entrando volando). */
  graceTokens?: { available: number; cap: number; fly: boolean };
};

function buildMessage(info: StreakDayResult): Message {
  const s = info.streak;
  const verse = DAILY_VERSES[s % DAILY_VERSES.length];
  const milestone = MILESTONES.find((m) => m.d === s && m.d >= 7);
  const isRecord =
    (info.previousLongest ?? 0) > 0 && s > (info.previousLongest ?? 0) && s === info.longestStreak;
  const cap = s >= 30 ? 2 : 1;
  const graceTokens = info.graceEarned
    ? {
        available: info.graceAvailable ?? 1,
        cap: Math.max(cap, info.graceAvailable ?? 1),
        fly: true,
      }
    : undefined;
  const read = info.readLabel ? `Leíste ${info.readLabel}. ` : "";

  if (info.streakRepaired) {
    return {
      eyebrow: "Racha recuperada",
      text: `Volvió tu racha: ${s} días. Los días que faltaste quedan cubiertos.`,
      look: "gold",
      big: true,
      verse: REPAIR_VERSE,
    };
  }
  if (info.streakBroken && (info.previousStreak ?? 0) >= 3) {
    return {
      eyebrow: "Volviste",
      text: info.repairOffer
        ? `Empiezas de nuevo. Lee también mañana y pasado y recuperas tus ${info.previousStreak} días.`
        : `Empiezas de nuevo. Tu récord sigue en ${info.longestStreak ?? info.previousStreak} días.`,
      look: "ember",
      big: false,
      verse: RETURN_VERSE,
    };
  }
  if (s === 1) {
    return {
      eyebrow: "Primer día",
      text: `${read}Has comenzado. Vuelve mañana para seguir.`,
      look: "flame",
      big: false,
      verse,
    };
  }
  if (milestone || isRecord) {
    return {
      eyebrow: isRecord ? "¡Nuevo récord!" : milestone!.label,
      text: isRecord
        ? "Nunca habías leído tantos días seguidos."
        : s === 30
          ? "Un mes en la Palabra. Desde hoy tu reserva sube a 2 gracias."
          : info.graceEarned
            ? "Ganaste una gracia: si un día no puedes leer, cubre tu racha."
            : "Cada día en la Palabra echa raíz. Sigue así.",
      look: "gold",
      big: true,
      verse,
      graceTokens,
    };
  }
  if (info.graceConsumed) {
    const days = (info.graceDays ?? []).map(dayName);
    return {
      eyebrow: "Racha protegida",
      text: days.length
        ? `Tu gracia cubrió el ${joinNames(days)}. Se repone con cada semana completa.`
        : "Tu gracia cubrió los días que faltaste. Se repone con cada semana completa.",
      look: "dove",
      big: false,
      verse: GRACE_VERSE,
    };
  }
  if (info.graceEarned) {
    return {
      eyebrow: "Semana completa",
      text: "Ganaste una gracia: si un día no puedes leer, cubre tu racha.",
      look: "flame",
      big: false,
      verse,
      graceTokens,
    };
  }
  const next = MILESTONES.find((m) => m.d > s);
  if (next && next.d - s <= 3) {
    const prev = [...MILESTONES].reverse().find((m) => m.d <= s)?.d ?? 0;
    return {
      eyebrow: "Día completado",
      text:
        read +
        `${next.d - s === 1 ? "Te falta 1 día" : `Te faltan ${next.d - s} días`} para «${next.label}».`,
      look: "flame",
      big: false,
      verse,
      near: {
        label: next.label,
        emoji: next.emoji,
        left: next.d - s,
        progress: (s - prev) / (next.d - prev),
      },
    };
  }
  return {
    eyebrow: "Día completado",
    text: read ? `${read}Mañana sigues.` : "Mañana sigues.",
    look: "flame",
    big: false,
    verse,
  };
}

function useCountUp(from: number, to: number, delay = 450) {
  const [n, setN] = useState(from);
  useEffect(() => {
    if (from === to) return;
    const t = setTimeout(() => setN(to), delay);
    return () => clearTimeout(t);
  }, [from, to, delay]);
  return n;
}

export function StreakCelebration({ info, onDone }: { info: StreakDayResult; onDone: () => void }) {
  const msg = useMemo(() => buildMessage(info), [info]);
  const { weekDays } = useDailyActivity();

  // La semana se dibuja con hoy ya leído y los días recién cubiertos unidos:
  // la query de la racha todavía se está volviendo a pedir.
  const days: WeekDay[] = useMemo(() => {
    const covered = new Set(info.graceDays ?? []);
    const broken = !!info.streakBroken;
    return weekDays.map((d) => ({
      ...d,
      read: d.today ? true : d.read,
      inChain: d.today ? true : broken ? false : d.inChain || covered.has(d.key),
      covered: covered.has(d.key) ? "grace" : d.covered,
      restToday: false,
    }));
  }, [weekDays, info.graceDays, info.streakBroken]);

  const from =
    info.streakRepaired || info.streakBroken ? info.streak : Math.max(0, info.streak - 1);
  const shown = useCountUp(from, info.streak);

  useEffect(() => {
    haptic("success");
  }, []);

  return (
    <BodyPortal>
      {msg.big ? (
        <BigCelebration msg={msg} days={days} shown={shown} onDone={onDone} />
      ) : (
        <CompactCelebration msg={msg} days={days} shown={shown} onDone={onDone} />
      )}
    </BodyPortal>
  );
}

function Icon({ look, big }: { look: Look; big?: boolean }) {
  const size = big ? "size-[72px] rounded-3xl" : "size-14 rounded-2xl";
  if (look === "dove") {
    return (
      <div
        className={`${size} mx-auto flex items-center justify-center grace-token animate-[celebFlame_1.6s_ease-in-out_0.4s_infinite]`}
      >
        <GraceDove size={big ? 52 : 40} />
      </div>
    );
  }
  const bg =
    look === "gold"
      ? "from-[#f7d06a] to-gold shadow-gold/30"
      : look === "ember"
        ? "from-muted-foreground/50 to-streak/80 shadow-streak/20"
        : "from-streak/80 to-streak shadow-streak/30";
  return (
    <div
      className={`${size} mx-auto flex items-center justify-center bg-gradient-to-br shadow-lg ${bg} animate-[celebFlame_1.6s_ease-in-out_0.4s_infinite]`}
    >
      <Flame
        className={(big ? "size-9" : "size-7") + " text-white"}
        strokeWidth={1.7}
        fill="currentColor"
      />
    </div>
  );
}

function Body({
  msg,
  days,
  shown,
  big,
}: {
  msg: Message;
  days: WeekDay[];
  shown: number;
  big?: boolean;
}) {
  return (
    <>
      <p
        className={
          "mt-3 text-2xs uppercase tracking-eyebrow-wide font-semibold " +
          (msg.look === "dove"
            ? "text-primary"
            : msg.look === "gold"
              ? "text-warning"
              : "text-streak")
        }
      >
        {msg.eyebrow}
      </p>
      <div className="flex items-baseline justify-center gap-1.5">
        <span
          key={shown}
          className={
            "font-display font-medium leading-none text-foreground tabular-nums streak-pop " +
            (big ? "text-[72px]" : "text-[52px]")
          }
        >
          {shown}
        </span>
        <span className="text-footnote text-muted-foreground">
          {shown === 1 ? "día" : "días seguidos"}
        </span>
      </div>
      <p className="mt-2 mx-auto max-w-[30ch] text-label leading-snug text-foreground/85 text-balance">
        {msg.text}
      </p>

      <div className="mt-4 mx-auto max-w-[320px]">
        <StreakWeek days={days} animateToday size={28} />
      </div>

      {msg.graceTokens && (
        <div className="mt-3 flex justify-center gap-1.5">
          {Array.from({ length: msg.graceTokens.cap }).map((_, i) => (
            <GraceToken
              key={i}
              filled={i < msg.graceTokens!.available}
              fly={msg.graceTokens!.fly && i === msg.graceTokens!.available - 1}
              size={30}
            />
          ))}
        </div>
      )}

      {msg.near && (
        <div className="mt-3 flex items-center justify-center gap-2.5 text-caption text-muted-foreground">
          <span>
            <GlyphIcon emoji={msg.near.emoji} size={13} className="mr-1 -mt-0.5 text-streak" />
            {msg.near.label}
          </span>
          <span className="h-1.5 w-28 rounded-full bg-border/60 overflow-hidden">
            <NearBar progress={msg.near.progress} />
          </span>
        </div>
      )}

      <div className="mt-4 border-t border-border/50 pt-3.5">
        <p className="font-serif italic text-body leading-normal text-foreground">
          «{msg.verse.text}»
        </p>
        <p className="mt-1 text-caption text-muted-foreground">{msg.verse.ref}</p>
      </div>
      <p className="mt-3 text-2xs text-muted-foreground/50">Toca para continuar</p>
    </>
  );
}

function NearBar({ progress }: { progress: number }) {
  const [w, setW] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setW(progress), 350);
    return () => clearTimeout(t);
  }, [progress]);
  return (
    <i
      className="block h-full rounded-full bg-gold transition-[width] duration-700"
      style={{ width: `${w * 100}%` }}
    />
  );
}

function CompactCelebration({
  msg,
  days,
  shown,
  onDone,
}: {
  msg: Message;
  days: WeekDay[];
  shown: number;
  onDone: () => void;
}) {
  const sheet = useSheetExit(onDone);
  const dismissRef = useRef(sheet.dismiss);
  dismissRef.current = sheet.dismiss;
  useEffect(() => {
    const t = setTimeout(() => dismissRef.current(), COMPACT_MS);
    return () => clearTimeout(t);
  }, []);
  return (
    <BottomSheet
      sheet={sheet}
      label="Día completado"
      zIndex="z-[120]"
      scrimClassName="celebration-scrim"
      className="celebration-glass rounded-t-4xl px-6 pt-2 text-center"
      style={{ paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}
    >
      <SheetGrabber />
      <div onClick={() => sheet.dismiss()} className="pt-2">
        <Icon look={msg.look} />
        <Body msg={msg} days={days} shown={shown} />
      </div>
      <CelebrationKeyframes />
    </BottomSheet>
  );
}

function BigCelebration({
  msg,
  days,
  shown,
  onDone,
}: {
  msg: Message;
  days: WeekDay[];
  shown: number;
  onDone: () => void;
}) {
  useEffect(() => {
    const t = setTimeout(onDone, BIG_MS);
    return () => clearTimeout(t);
  }, [onDone]);

  const confetti = useMemo(
    () =>
      Array.from({ length: 30 }, (_, i) => {
        const a = (i / 30) * Math.PI * 2 + (i % 3) * 0.2;
        const r = 110 + (i % 5) * 28;
        const colors = [
          "var(--streak)",
          "var(--gold)",
          "var(--primary)",
          "var(--success)",
          "#a78bfa",
        ];
        return {
          x: Math.cos(a) * r,
          y: Math.sin(a) * r,
          c: colors[i % colors.length],
          d: 0.35 + (i % 6) * 0.05,
        };
      }),
    [],
  );

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center px-7"
      onClick={onDone}
      role="dialog"
      aria-label={msg.eyebrow}
    >
      {/* Fondo OPACO y toca el borde de arriba, así iOS
          tiñe la franja de la hora con él (con el velo salía una franja oscura). */}
      <div className="absolute inset-0 bg-card animate-[celebFadeIn_0.25s_ease]">
        <div className="absolute inset-0 bg-gradient-to-b from-streak/15 via-gold/5 to-transparent" />
      </div>
      {confetti.map((p, i) => (
        <i
          key={i}
          className="celeb-confetti absolute left-1/2 top-[38%] size-2 rounded-[2px] pointer-events-none"
          style={{
            background: p.c,
            animation: `celebConfetti 1.5s ${p.d}s cubic-bezier(0.2,0.7,0.3,1) both`,
            ["--tx" as string]: `${p.x}px`,
            ["--ty" as string]: `${p.y}px`,
          }}
        />
      ))}
      <div
        className="relative w-full max-w-[360px] text-center animate-[celebPop_0.45s_cubic-bezier(0.34,1.56,0.64,1)_both]"
        style={{ animationDelay: "0.08s" }}
      >
        <Icon look={msg.look} big />
        <Body msg={msg} days={days} shown={shown} big />
      </div>
      <CelebrationKeyframes />
    </div>
  );
}

function CelebrationKeyframes() {
  return (
    <style>{`
      @keyframes celebFadeIn { from { opacity: 0 } to { opacity: 1 } }
      @keyframes celebPop {
        0%   { transform: scale(0.7) translateY(12px); opacity: 0; }
        100% { transform: scale(1) translateY(0); opacity: 1; }
      }
      @keyframes celebFlame { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.06); } }
      @keyframes celebConfetti {
        0%   { transform: translate(-50%, -50%) scale(1) rotate(0); opacity: 1; }
        100% { transform: translate(calc(-50% + var(--tx)), calc(-50% + var(--ty))) scale(0.5) rotate(260deg); opacity: 0; }
      }
    `}</style>
  );
}
