/**
 * Reto del mes: un objetivo temporal que rota por mes del calendario para dar
 * un motivo fresco de volver, sin persistencia nueva. El progreso se deriva de
 * las stats que ya se calculan:
 *  - "chaptersThisMonth": capítulos leídos este mes (get_engagement_stats).
 *  - "daysThisMonth": días con lectura este mes (readDayKeys, en el cliente).
 * No es un logro permanente (esos viven en achievements.ts): es una tarjeta
 * motivacional que se reinicia cada mes.
 */

export type ChallengeMetric = "chaptersThisMonth" | "daysThisMonth";

export type MonthlyChallenge = {
  /** Id estable (mes-tema); no se persiste, pero útil para analytics futuras. */
  id: string;
  title: string;
  desc: string;
  emoji: string;
  metric: ChallengeMetric;
  target: number;
};

// Índice = mes del calendario (0 = enero … 11 = diciembre).
export const MONTHLY_CHALLENGES: MonthlyChallenge[] = [
  {
    id: "ene-ano-nuevo",
    title: "Año nuevo en la Palabra",
    desc: "Lee 20 días este mes",
    emoji: "📖",
    metric: "daysThisMonth",
    target: 20,
  },
  {
    id: "feb-corazon-constante",
    title: "Corazón constante",
    desc: "Lee 20 días este mes",
    emoji: "💛",
    metric: "daysThisMonth",
    target: 20,
  },
  {
    id: "mar-raices",
    title: "Raíces profundas",
    desc: "Lee 40 capítulos este mes",
    emoji: "🌿",
    metric: "chaptersThisMonth",
    target: 40,
  },
  {
    id: "abr-resurreccion",
    title: "Camino de resurrección",
    desc: "Lee 40 capítulos este mes",
    emoji: "🌅",
    metric: "chaptersThisMonth",
    target: 40,
  },
  {
    id: "may-rio",
    title: "Río que no cesa",
    desc: "Lee 25 días este mes",
    emoji: "🌊",
    metric: "daysThisMonth",
    target: 25,
  },
  {
    id: "jun-roble",
    title: "Firme como el roble",
    desc: "Lee 45 capítulos este mes",
    emoji: "🌳",
    metric: "chaptersThisMonth",
    target: 45,
  },
  {
    id: "jul-luz",
    title: "Luz de verano",
    desc: "Lee 50 capítulos este mes",
    emoji: "☀️",
    metric: "chaptersThisMonth",
    target: 50,
  },
  {
    id: "ago-perseverancia",
    title: "Perseverancia",
    desc: "Lee 25 días este mes",
    emoji: "🔥",
    metric: "daysThisMonth",
    target: 25,
  },
  {
    id: "sep-siembra",
    title: "Siembra de otoño",
    desc: "Lee 45 capítulos este mes",
    emoji: "🌱",
    metric: "chaptersThisMonth",
    target: 45,
  },
  {
    id: "oct-cosecha",
    title: "Cosecha",
    desc: "Lee 50 capítulos este mes",
    emoji: "🍂",
    metric: "chaptersThisMonth",
    target: 50,
  },
  {
    id: "nov-gratitud",
    title: "Gratitud diaria",
    desc: "Lee 25 días este mes",
    emoji: "🙏",
    metric: "daysThisMonth",
    target: 25,
  },
  {
    id: "dic-esperanza",
    title: "Esperanza que nace",
    desc: "Lee 40 capítulos este mes",
    emoji: "⭐",
    metric: "chaptersThisMonth",
    target: 40,
  },
];

export function challengeForDate(now: Date = new Date()): MonthlyChallenge {
  return MONTHLY_CHALLENGES[now.getMonth()];
}

/** Nombre del mes en curso, para el encabezado ("Reto de septiembre"). */
export function monthName(now: Date = new Date()): string {
  return now.toLocaleDateString("es", { month: "long" });
}

type ChallengeStats = { chaptersThisMonth?: number; readDayKeys?: string[] };

/** Valor actual del reto según su métrica. */
export function challengeValue(
  metric: ChallengeMetric,
  stats: ChallengeStats | undefined,
  now: Date = new Date(),
): number {
  if (metric === "chaptersThisMonth") return stats?.chaptersThisMonth ?? 0;
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  return (stats?.readDayKeys ?? []).filter((k) => k.startsWith(ym)).length;
}

/** Días que quedan del mes, hoy incluido (para el aviso de urgencia). */
export function daysLeftInMonth(now: Date = new Date()): number {
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return lastDay - now.getDate() + 1;
}
