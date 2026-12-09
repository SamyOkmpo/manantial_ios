// ─────────────────────────────────────────────────────────────────────────────
// Configuración de la tarjeta del versículo del día (administrable)
// ─────────────────────────────────────────────────────────────────────────────
// Fuente/estilo del versículo, intensidad del velo y, por cada tema, qué fondo
// usa su tarjeta: la acuarela incluida, el fondo por código (SVG), una imagen
// propia subida por el admin o vidrio (cristal sobre un fondo ambiental del tema). Todo se guarda en `app_config` (clave/valor,
// lectura pública) con el prefijo `verse_`. Las claves ausentes usan el valor por
// defecto de aquí, así que la app funciona igual aunque no haya nada configurado.

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useIsoLayoutEffect } from "@/hooks/useIsoLayoutEffect";
import { isAlwaysGlassTheme, type ThemeId } from "@/lib/themes";

export type VerseBgType = "watercolor" | "code" | "custom" | "glass";

// Fuentes ofrecidas para el versículo. Todas se cargan ya globalmente vía el
// <link> de Google Fonts en __root.tsx (incluidas sus itálicas), así que elegir
// cualquiera no descarga nada nuevo. `italic` es el estilo por defecto sugerido.
export const VERSE_FONTS: {
  id: string;
  label: string;
  sub: string;
  stack: string;
  italic: boolean;
}[] = [
  {
    id: "lora",
    label: "Lora",
    sub: "Serif cálida (actual)",
    stack: '"Lora", "Playfair Display", Georgia, serif',
    italic: true,
  },
  {
    id: "newsreader",
    label: "Newsreader",
    sub: "Editorial, con alma de revista",
    stack: '"Newsreader", Georgia, serif',
    italic: false,
  },
  {
    id: "sourceserif",
    label: "Source Serif 4",
    sub: "Clara y muy legible",
    stack: '"Source Serif 4", Georgia, serif',
    italic: false,
  },
  {
    id: "gentiumbook",
    label: "Gentium Book Plus",
    sub: "Diseñada para textos bíblicos",
    stack: '"Gentium Book Plus", Georgia, serif',
    italic: false,
  },
  {
    id: "fraunces",
    label: "Fraunces",
    sub: "Serif de exhibición, con carácter",
    stack: '"Fraunces", "Playfair Display", serif',
    italic: true,
  },
];

export function verseFontStack(id: string): string {
  return (VERSE_FONTS.find((f) => f.id === id) ?? VERSE_FONTS[0]).stack;
}

// Fondos "por código" que serían SIEMPRE oscuros (texto blanco en ambos modos).
// Ya ninguno: todos los SVG por tema —incluido el relieve de pizarra— tienen
// variante de día y de noche, así que siguen el modo claro/oscuro (fondo claro →
// texto oscuro en modo claro). Se conserva el conjunto por si algún fondo futuro
// quisiera ser oscuro en ambos modos.
export const ALWAYS_DARK_CODE_BG = new Set<ThemeId>([]);

// Acuarelas incluidas por tema (viven en public/verse-bg). Carmesí, Rosa de Sarón y
// Pizarra usan por defecto su dibujo por código, pero pueden volver a acuarela desde el admin.
export const BUILTIN_VERSE_IMAGES: Partial<Record<ThemeId, { light?: string; dark?: string }>> = {
  river: { light: "/verse-bg/river.webp" },
  "deep-blue": { light: "/verse-bg/deep-blue-light.webp", dark: "/verse-bg/deep-blue.webp" },
  olive: { light: "/verse-bg/olive.webp" },
  "bosque-cedros": { light: "/verse-bg/bosque-cedros.webp" },
  "warm-beige": { light: "/verse-bg/warm-beige.webp" },
  "gracia-carmesi": { light: "/verse-bg/gracia-carmesi.webp" },
  "rosa-saron": { light: "/verse-bg/rosa-saron.webp" },
  "piedra-pizarra": {
    light: "/verse-bg/piedra-pizarra-light.webp",
    dark: "/verse-bg/piedra-pizarra.webp",
  },
  "spiritual-purple": { light: "/verse-bg/spiritual-purple.webp" },
};

// Fondo por defecto de cada tema si el admin no ha elegido nada. Carmesí, Rosa de
// Sarón y Pizarra usan su dibujo por código, aurora es vidrio y el resto su acuarela.
const CODE_BY_DEFAULT = new Set<ThemeId>(["gracia-carmesi", "rosa-saron", "piedra-pizarra"]);
export function defaultBgType(theme: ThemeId): VerseBgType {
  if (isAlwaysGlassTheme(theme)) return "glass";
  return CODE_BY_DEFAULT.has(theme) ? "code" : "watercolor";
}

export const VERSE_SIZE_MIN = 18;
export const VERSE_SIZE_MAX = 30;
export const VERSE_SIZE_DEFAULT = 22;
export const VERSE_SCRIM_MIN = 0.5;
export const VERSE_SCRIM_MAX = 1.5;

export type VerseCardConfig = {
  font: string; // id de VERSE_FONTS
  italic: boolean;
  size: number; // px
  scrim: number; // multiplicador del velo (1 = como está hoy)
  bgType: (t: ThemeId) => VerseBgType;
  customImages: (t: ThemeId) => { light?: string; dark?: string };
  raw: Record<string, string>;
  /** false mientras aún no se sabe qué eligió el admin (ni caché ni respuesta):
   *  la tarjeta muestra un fondo neutro en vez de adivinar (antes adivinaba
   *  "acuarela" y se veía un momento el fondo equivocado). */
  ready: boolean;
};

function clampNum(n: number, min: number, max: number, dflt: number): number {
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
}

export function resolveVerseCardConfig(raw: Record<string, string>, ready = true): VerseCardConfig {
  const fontId =
    raw.verse_font && VERSE_FONTS.some((f) => f.id === raw.verse_font) ? raw.verse_font : "lora";
  const font = VERSE_FONTS.find((f) => f.id === fontId) ?? VERSE_FONTS[0];
  const italic = raw.verse_italic != null ? raw.verse_italic === "true" : font.italic;
  return {
    font: fontId,
    italic,
    size: clampNum(parseFloat(raw.verse_size), VERSE_SIZE_MIN, VERSE_SIZE_MAX, VERSE_SIZE_DEFAULT),
    scrim: clampNum(parseFloat(raw.verse_scrim), VERSE_SCRIM_MIN, VERSE_SCRIM_MAX, 1),
    bgType: (t) => {
      const v = raw[`verse_bg_${t}`];
      return v === "watercolor" || v === "code" || v === "custom" || v === "glass"
        ? v
        : defaultBgType(t);
    },
    customImages: (t) => ({
      light: raw[`verse_bg_${t}_light`] || undefined,
      dark: raw[`verse_bg_${t}_dark`] || undefined,
    }),
    raw,
    ready,
  };
}

// ¿Va la app en MODO VIDRIO con este tema? (`data-glass` en <html>: fondo
// ambiental detrás de la app, tarjetas con tinte de cristal; ver styles.css).
// Aurora siempre: el ambiente es la identidad del tema.
export function isGlassMode(theme: ThemeId, cfg: VerseCardConfig): boolean {
  return isAlwaysGlassTheme(theme) || cfg.bgType(theme) === "glass";
}

/** Lo mismo que isGlassMode pero con la config cacheada en localStorage
 *  (síncrono): para aplicar `data-glass` antes de pintar, sin esperar la query.
 *  Misma regla que el script previo al pintado de __root.tsx. */
export function isGlassModeCached(theme: ThemeId): boolean {
  if (isAlwaysGlassTheme(theme)) return true;
  return loadCachedVerseKeys()?.[`verse_bg_${theme}`] === "glass";
}

// ¿La TARJETA del versículo es de vidrio? En aurora sus fondos "acuarela" y
// "código" también lo son (no tiene acuarela y su dibujo es el cristal); solo
// una imagen propia ya subida la sustituye.
export function isGlassCard(theme: ThemeId, cfg: VerseCardConfig): boolean {
  const type = cfg.bgType(theme);
  if (type === "glass") return true;
  if (theme === "custom") return true; // siempre cristal (sin acuarela ni imagen)
  if (theme !== "aurora") return false;
  if (type !== "custom") return true;
  const i = cfg.customImages(theme);
  return !(i.light || i.dark);
}

// ¿La tarjeta lleva un fondo oscuro propio en AMBOS modos? (acuarela, imagen
// propia, o un fondo por código siempre-oscuro como el relieve de pizarra).
// Gobierna el chrome en index.tsx: texto blanco y sin el velo claro/oscuro extra.
export function hasDarkBackdrop(theme: ThemeId, cfg: VerseCardConfig): boolean {
  // Vidrio: sigue el modo (cristal claro con texto oscuro en claro; cristal
  // oscuro con texto blanco en oscuro), así que NO es "oscuro en ambos modos".
  if (isGlassCard(theme, cfg)) return false;
  const type = cfg.bgType(theme);
  if (type === "watercolor") return true;
  if (type === "custom") {
    // "Personalizada" sin imagen subida aún → se comporta como el SVG del tema.
    const i = cfg.customImages(theme);
    return !!(i.light || i.dark);
  }
  return ALWAYS_DARK_CODE_BG.has(theme);
}

// ── Caché síncrona en localStorage ──────────────────────────────────────────
// La config del admin (fondo por tema, fuente, velo) vive en Supabase y se pide
// de forma ASÍNCRONA. En frío (SSR, o relanzar la PWA tras purgarla en segundo
// plano) el primer render no la tiene todavía, así que `bgType` caía al valor por
// defecto (acuarela) y, al resolver la query, saltaba al fondo elegido por el
// admin — ese parpadeo. Guardamos la última config conocida en localStorage y la
// sembramos ANTES del primer pintado (ver useVerseCardConfig). Como es config
// global (igual para todos), no hay problema de privacidad al cachearla.
export const LS_VERSE_CFG = "manantial.verseCardConfig";

function loadCachedVerseKeys(): Record<string, string> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(LS_VERSE_CFG);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    return obj && typeof obj === "object" && !Array.isArray(obj)
      ? (obj as Record<string, string>)
      : null;
  } catch {
    return null;
  }
}

function saveCachedVerseKeys(raw: Record<string, string>): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LS_VERSE_CFG, JSON.stringify(raw));
  } catch {
    /* storage lleno o no disponible: se ignora */
  }
}

async function fetchVerseKeys(): Promise<Record<string, string>> {
  const { data } = await (supabase as any)
    .from("app_config")
    .select("key,value")
    .like("key", "verse_%");
  const map = Object.fromEntries(
    ((data as { key: string; value: string }[]) ?? []).map((r) => [r.key, r.value]),
  );
  // Refresca la caché para que el próximo arranque en frío ya pinte el fondo
  // correcto en el primer frame.
  saveCachedVerseKeys(map);
  return map;
}

/** Si sin caché la config no llega en este tiempo (mala conexión), se usan los
 *  valores por defecto antes que dejar la tarjeta vacía. */
const VERSE_CFG_WAIT_MS = 3000;

export function useVerseCardConfig(): VerseCardConfig {
  const { data, isError, isFetched, fetchStatus } = useQuery({
    queryKey: ["verse-card-config"],
    queryFn: fetchVerseKeys,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  // Semilla desde localStorage para el PRIMER frame mientras la query resuelve.
  // Arranca en null (idéntico en SSR y en el primer render de cliente → sin
  // desajuste de hidratación) y se hidrata en un layout effect, que corre ANTES
  // de pintar: la tarjeta ya aparece con el fondo elegido, sin el salto desde la
  // acuarela. Cuando llega la config fresca del servidor, `data` toma el relevo.
  //
  // Sin caché (primera visita, o iOS purgó los datos de la PWA) NO se adivina:
  // `ready` queda en false y la tarjeta espera con un fondo neutro hasta que
  // llega la config — así nunca asoma un fondo que no es el elegido. Sin conexión
  // (query en pausa), con error o tras VERSE_CFG_WAIT_MS, valores por defecto.
  const [cached, setCached] = useState<Record<string, string> | null>(null);
  const [cacheRead, setCacheRead] = useState(false);
  const [waitedOut, setWaitedOut] = useState(false);
  useIsoLayoutEffect(() => {
    setCached(loadCachedVerseKeys());
    setCacheRead(true);
  }, []);
  useEffect(() => {
    const t = setTimeout(() => setWaitedOut(true), VERSE_CFG_WAIT_MS);
    return () => clearTimeout(t);
  }, []);
  const ready =
    !!data ||
    !!cached ||
    (cacheRead && (isError || isFetched || fetchStatus === "paused" || waitedOut));
  return resolveVerseCardConfig(data ?? cached ?? {}, ready);
}
