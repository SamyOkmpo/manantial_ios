import { useSyncExternalStore } from "react";

// Texto del devocional (dic. 2026): tamaño y tipo de letra propios, aparte del
// lector de la Biblia (el devocional es prosa larga; quien lo lee en el
// teléfono suele querer la letra más grande). Preferencia del dispositivo.
// En el servidor y al hidratar se usa el valor por defecto
// (useSyncExternalStore con getServerSnapshot): sin desajuste de hidratación.

export const DEVO_SIZES = [15, 17, 19, 21, 23] as const;
export type DevoFont = "sans" | "serif";
export type DevoTextPrefs = { size: number; font: DevoFont };

const KEY = "manantial.devoText";
const EVT = "manantial:devo-text";
const DEFAULT: DevoTextPrefs = { size: 1, font: "sans" };

let cached: DevoTextPrefs | null = null;

function read(): DevoTextPrefs {
  if (cached) return cached;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    const size = Number(raw?.size);
    cached = {
      size: Number.isInteger(size) && size >= 0 && size < DEVO_SIZES.length ? size : DEFAULT.size,
      font: raw?.font === "serif" ? "serif" : "sans",
    };
  } catch {
    cached = DEFAULT;
  }
  return cached;
}

export function setDevoTextPrefs(patch: Partial<DevoTextPrefs>): void {
  cached = { ...read(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(cached));
  } catch {
    /* sin almacenamiento: dura esta sesión */
  }
  window.dispatchEvent(new Event(EVT));
}

function subscribe(cb: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cached = null;
      cb();
    }
  };
  window.addEventListener(EVT, cb);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVT, cb);
    window.removeEventListener("storage", onStorage);
  };
}

export function useDevoTextPrefs(): DevoTextPrefs {
  return useSyncExternalStore(subscribe, read, () => DEFAULT);
}

/** Estilo del cuerpo del devocional según la preferencia. */
export function devoTextStyle(p: DevoTextPrefs): React.CSSProperties {
  const px = DEVO_SIZES[p.size] ?? 17;
  return {
    fontSize: `${px}px`,
    lineHeight: p.font === "serif" ? 1.8 : 1.75,
    fontFamily: p.font === "serif" ? 'Lora, "Source Serif 4", Georgia, serif' : undefined,
  };
}

/** Minutos de lectura (≈ 200 palabras por minuto, mínimo 1). */
export function readingMinutes(...texts: (string | null | undefined)[]): number {
  const words = texts
    .filter(Boolean)
    .join(" ")
    .replace(/<[^>]+>/g, " ")
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}
