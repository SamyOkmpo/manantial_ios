import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";

// Copia de lo que mostró el Inicio HOY (frase, versículo programado, texto del
// versículo y devocional) en una COOKIE pequeña, para que el servidor pinte el
// Inicio ya con su contenido (nov. 2026).
//
// Antes el HTML salía con esqueletos (la frase en blanco, tres barras en el
// versículo, sin devocional) y, al llegar los datos, cada bloque cambiaba de
// alto y empujaba lo de abajo: el Inicio «se armaba» a saltos. Con la copia,
// quien ya abrió la app hoy la ve completa desde el primer pintado; la red la
// renueva por detrás sin mover nada. Mismo patrón que `prefs-cookie.ts`.
//
// Solo vale el MISMO DÍA local: la cookie guarda el desfase horario (`o`) y el
// servidor calcula con él el día de quien abre. El primer acceso de cada día
// sale con esqueletos (como antes) y no muestra nunca el contenido de ayer.
// Va en cookie y no en localStorage porque el servidor tiene que leerla; es
// pequeña (el devocional va recortado) y caduca en 2 días.

export const HOME_COOKIE = "mn_home";

export type SnapEntry = { slug: string; chapter: number; verse: number; category?: string };
export type SnapDevo = {
  id: string;
  title: string;
  content: string;
  scripture_ref: string;
  scripture_text: string | null;
  category: string;
  repaso?: boolean;
};

export type HomeSnapshot = {
  /** Día local (YYYY-MM-DD) al que corresponde la copia. */
  d: string;
  /** getTimezoneOffset() del teléfono, para que el servidor sepa su día. */
  o: number;
  /** Frase del día (null = no hay programada: se usa la automática). */
  p?: string | null;
  /** Versículo programado (null = rotación automática). */
  sv?: SnapEntry | null;
  /** Texto del versículo: `k` = versión|libro|capítulo|versículo. */
  v?: { k: string; t: string };
  /** Devocional (null = hoy no hay). */
  dv?: SnapDevo | null;
  /** ¿Sale «Tu lectura de hoy»? false = sin lectura previa (no se reserva hueco). */
  r?: boolean;
};

const MAX_COOKIE = 3500;

function dayKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
    d.getUTCDate(),
  ).padStart(2, "0")}`;
}

/** Día local de quien tiene ese desfase horario (getTimezoneOffset, en minutos). */
export function dayForOffset(offsetMin: number, now = Date.now()): string {
  return dayKey(new Date(now - offsetMin * 60_000));
}

function parse(raw: string | undefined | null): HomeSnapshot | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(decodeURIComponent(raw)) as HomeSnapshot;
    if (typeof s?.d !== "string" || typeof s.o !== "number") return null;
    return s;
  } catch {
    return null;
  }
}

function readClientCookie(): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${HOME_COOKIE}=([^;]*)`));
  return m ? m[1] : null;
}

/** La copia de HOY, o null (de otro día solo se conserva `r`). En el servidor lee la cookie de la petición; en el
 *  navegador, document.cookie (síncrono: nunca espera a nada). */
export const readHomeSnapshot = createIsomorphicFn()
  .server((): HomeSnapshot | null => onlyToday(parse(getCookie(HOME_COOKIE)), (s) => s.o))
  .client((): HomeSnapshot | null => {
    try {
      return onlyToday(parse(readClientCookie()), () => new Date().getTimezoneOffset());
    } catch {
      return null;
    }
  });

/** De otro día solo vale `r` (si hay lectura previa no depende del día). */
function onlyToday(
  s: HomeSnapshot | null,
  offset: (s: HomeSnapshot) => number,
): HomeSnapshot | null {
  if (!s) return null;
  return s.d === dayForOffset(offset(s)) ? s : { d: s.d, o: s.o, r: s.r };
}

/** Guarda (mezcla) una parte de la copia de hoy. */
export function writeHomeSnapshot(day: string, part: Partial<Omit<HomeSnapshot, "d" | "o">>) {
  if (typeof document === "undefined") return;
  try {
    const prev = parse(readClientCookie());
    const base: HomeSnapshot =
      prev && prev.d === day ? prev : { d: day, o: new Date().getTimezoneOffset(), r: prev?.r };
    const next: HomeSnapshot = { ...base, ...part, o: new Date().getTimezoneOffset() };
    let value = encodeURIComponent(JSON.stringify(next));
    // Tope de tamaño: si no cabe, se suelta lo más largo (el devocional y
    // luego el versículo); esos bloques saldrán con esqueleto, como antes.
    if (value.length > MAX_COOKIE) {
      delete next.dv;
      value = encodeURIComponent(JSON.stringify(next));
    }
    if (value.length > MAX_COOKIE) {
      delete next.v;
      value = encodeURIComponent(JSON.stringify(next));
    }
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${HOME_COOKIE}=${value}; Max-Age=172800; Path=/; SameSite=Lax${secure}`;
  } catch {
    /* cookies no disponibles: el Inicio sale con esqueletos, como antes */
  }
}
