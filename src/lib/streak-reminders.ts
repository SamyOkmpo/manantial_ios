/**
 * Textos del aviso de racha (push de la tarde). Rotan cada día y por usuario
 * para que no lleguen siempre iguales. Tono Manantial: invitación, gracia y
 * Palabra; nunca culpa. Marcadores: {n} días de racha, {g} gracias en
 * reserva, {b} racha por recuperar, {d} días que faltan para recuperarla.
 */

export type StreakReminderKind = "risk" | "grace" | "covering" | "repair";

type Msg = { title: string; body: string };

const MESSAGES: Record<StreakReminderKind, Msg[]> = {
  // No ha leído hoy y la racha depende de hoy.
  risk: [
    { title: "El manantial sigue fluyendo", body: "Tus {n} días te esperan: un capítulo basta." },
    {
      title: "«Lámpara es a mis pies tu palabra»",
      body: "¿Le das hoy un momento? Llevas {n} días.",
    },
    {
      title: "Un momento con Dios",
      body: "Hoy aún no has bebido de la Palabra. Unos minutos mantienen viva tu racha.",
    },
    {
      title: "Antes de que acabe el día",
      body: "Un capítulo y tu racha de {n} días sigue encendida.",
    },
    {
      title: "«Venid a mí todos los que estáis trabajados»",
      body: "Descansa un rato en su Palabra. Tu racha de {n} días te espera.",
    },
    {
      title: "Junto a corrientes de aguas",
      body: "Como el árbol del Salmo 1, cada día echa raíz. Llevas {n}: sigue hoy.",
    },
    {
      title: "Su misericordia es nueva hoy",
      body: "Abre la Biblia unos minutos y enciende el día {next}.",
    },
    {
      title: "«Buscad primeramente el reino de Dios»",
      body: "Hazle un hueco hoy: un capítulo y van {next} días.",
    },
    {
      title: "Tu lectura de hoy",
      body: "Donde lo dejaste te espera. Un capítulo y tu racha de {n} días sigue.",
    },
    {
      title: "«Gustad, y ved que es bueno el Señor»",
      body: "Unos minutos en la Palabra antes de dormir. Llevas {n} días.",
    },
  ],
  // No ha leído hoy, pero tiene gracia en reserva.
  grace: [
    {
      title: "«Bástate mi gracia»",
      body: "Si hoy no puedes leer, tu gracia cubrirá el día (2 Co 12:9). Pero si puedes, te esperan {n} días.",
    },
    {
      title: "Tu paloma vela por tu racha",
      body: "Si hoy no alcanzas a leer, cubrirá el día. Te {gtext}.",
    },
    {
      title: "Hay gracia para hoy",
      body: "Tus {n} días están a salvo aunque hoy no leas. Aun así, ¿un capítulo?",
    },
    {
      title: "«Nuevas son cada mañana»",
      body: "Si el día se complica, tu gracia lo cubre. Si tienes un rato, la Palabra te espera.",
    },
  ],
  // Ayer no leyó y la gracia lo está cubriendo: hoy hay que leer.
  covering: [
    {
      title: "Tu gracia cubrió ayer",
      body: "Hoy lee un capítulo para que tus {n} días sigan vivos.",
    },
    {
      title: "«Volveos a mí, y yo me volveré a vosotros»",
      body: "La gracia guardó tu racha de {n} días. Hoy es el día de volver.",
    },
    {
      title: "La racha te espera",
      body: "Faltaste, pero la gracia la sostuvo. Un capítulo hoy y sigue tu racha de {n} días.",
    },
  ],
  // Racha rota con reto de recuperación en marcha.
  repair: [
    {
      title: "«Os restituiré los años»",
      body: "Lee hoy y {dtext} vuelven tus {b} días (Joel 2:25).",
    },
    {
      title: "Tu racha puede volver",
      body: "Un capítulo hoy es el siguiente paso para recuperar tus {b} días.",
    },
    {
      title: "Recupera tus {b} días",
      body: "Vas por buen camino. {dtextCap} recuperas tu racha si lees hoy.",
    },
    {
      title: "«Bueno es el Señor a los que en él esperan»",
      body: "No se perdió todo: lee hoy y sigue recuperando tus {b} días.",
    },
  ],
};

/** Hash estable de un texto (para que cada usuario rote distinto). */
function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function pickStreakReminder(
  kind: StreakReminderKind,
  vars: { n: number; g: number; b: number; d: number },
  dayNum: number,
  userId: string,
): Msg {
  const list = MESSAGES[kind];
  const m = list[(dayNum + hash(userId)) % list.length];
  const dtext = vars.d <= 1 ? "mañana" : `en ${vars.d} días`;
  const fill = (t: string) =>
    t
      .replaceAll("{next}", String(vars.n + 1))
      .replaceAll("{n}", String(vars.n))
      .replaceAll("{b}", String(vars.b))
      .replaceAll("{gtext}", vars.g === 1 ? "queda 1 gracia" : `quedan ${vars.g} gracias`)
      .replaceAll("{dtextCap}", dtext.charAt(0).toUpperCase() + dtext.slice(1))
      .replaceAll("{dtext}", dtext);
  return { title: fill(m.title), body: fill(m.body) };
}

/** Días entre dos claves YYYY-MM-DD (b − a). */
function dayDiff(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

function isoWeekday(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) + 1;
}

export type StreakRow = {
  current_streak: number | null;
  last_active_date: string | null;
  grace_available: number | null;
  broken_streak?: number | null;
  broken_on?: string | null;
  rest_weekday?: number | null;
};

/**
 * Qué aviso toca hoy (día local `today`), o null si no hace falta: ya leyó,
 * hoy es su día de reposo, o la racha ya se perdió sin reto en marcha (no se
 * insiste sobre lo perdido).
 */
export function streakReminderKind(
  s: StreakRow,
  today: string,
): { kind: StreakReminderKind; vars: { n: number; g: number; b: number; d: number } } | null {
  const last = s.last_active_date;
  const n = s.current_streak ?? 0;
  const g = s.grace_available ?? 0;
  if (!last || dayDiff(last, today) <= 0) return null; // ya leyó hoy (o nunca)
  const gap = dayDiff(last, today) - 1; // días sin leer antes de hoy

  // Reto de recuperación: rota hace ≤ 2 días y viene leyendo desde entonces.
  if (s.broken_streak && s.broken_streak >= 3 && s.broken_on && gap === 0) {
    const since = dayDiff(s.broken_on, today);
    if (since >= 1 && since <= 2 && n === since) {
      return { kind: "repair", vars: { n, g, b: s.broken_streak, d: 3 - since } };
    }
  }

  if (n <= 0) return null;
  if (s.rest_weekday && isoWeekday(today) === s.rest_weekday) return null;
  if (gap === 0) return { kind: g > 0 ? "grace" : "risk", vars: { n, g, b: 0, d: 0 } };
  if (gap <= g) return { kind: "covering", vars: { n, g, b: 0, d: 0 } };
  return null;
}
