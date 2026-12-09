export type ThemeId =
  // Azules
  | "river"
  | "deep-blue"
  // Verdes
  | "olive"
  | "bosque-cedros"
  // Tierra cálida
  | "warm-beige"
  // Rojos / rosas
  | "gracia-carmesi"
  | "rosa-saron"
  // Neutros
  | "piedra-pizarra"
  // Morado
  | "spiritual-purple"
  // Premium vidrioso
  | "aurora"
  // Personalizado (EN PRUEBAS, solo administradores): tono elegido + vidrio
  | "custom";

export const THEMES: {
  id: ThemeId;
  label: string;
  sub: string;
  swatch: [string, string, string];
  /** Solo lo ven los administradores (temas en pruebas). */
  adminOnly?: boolean;
}[] = [
  // ── Azules ──────────────────────────────────────────────────────────────────
  // "Manantial" es ahora el azul profundo (default y cara de la marca). El cian
  // brillante original se conserva como "Aguas claras" — quien lo eligió lo
  // mantiene; su id sigue siendo "river" para no romper preferencias guardadas.
  {
    id: "deep-blue",
    label: "Manantial",
    sub: "Aguas profundas y serenas",
    swatch: ["#dbeafe", "#3b82f6", "#1e3a8a"],
  },
  {
    id: "river",
    label: "Aguas claras",
    sub: "Río de aguas vivas",
    swatch: ["#e0f2fe", "#38bdf8", "#0c4a6e"],
  },
  // ── Verdes ──────────────────────────────────────────────────────────────────
  {
    id: "olive",
    label: "Verde oliva",
    sub: "Tierra fértil",
    swatch: ["#ecfccb", "#84cc16", "#3f6212"],
  },
  {
    id: "bosque-cedros",
    label: "Bosque de cedros",
    sub: "Cedros del Líbano",
    swatch: ["#e7f5ee", "#4a7c59", "#14532d"],
  },
  // ── Tierra cálida ───────────────────────────────────────────────────────────
  {
    id: "warm-beige",
    label: "Beige cálido",
    sub: "Pergamino antiguo",
    swatch: ["#f5f0e8", "#c9b99a", "#8b6f5e"],
  },
  // ── Neutros ─────────────────────────────────────────────────────────────────
  // (Orden de la cuadrícula de 2 columnas del Perfil: Beige | Piedra y
  //  Rosa | Gracia, a petición del dueño.)
  {
    id: "piedra-pizarra",
    label: "Piedra pizarra",
    sub: "Tablas de piedra",
    swatch: ["#f1f5f9", "#64748b", "#1e293b"],
  },
  // ── Rojos / rosas ───────────────────────────────────────────────────────────
  {
    id: "rosa-saron",
    label: "Rosa de Sarón",
    sub: "Rosa de Sarón · Cnt 2:1",
    swatch: ["#fff0f6", "#d6749c", "#7c1d4a"],
  },
  {
    id: "gracia-carmesi",
    label: "Gracia carmesí",
    sub: "Rojo escarlata · Is 1:18",
    swatch: ["#fff1f2", "#e05c6c", "#7f1d1d"],
  },
  // ── Morado ──────────────────────────────────────────────────────────────────
  {
    id: "spiritual-purple",
    label: "Morado espiritual",
    sub: "Contemplación profunda",
    swatch: ["#ede9fe", "#8b5cf6", "#4c1d95"],
  },
  // ── Premium vidrioso ─────────────────────────────────────────────────────────
  // Tema especial: además de los colores, va siempre en MODO VIDRIO (fondo
  // ambiental de aurora + tarjeta del versículo de cristal; ver styles.css,
  // «Modo VIDRIO»). Cualquier otro tema puede ir así con el fondo «Vidrio».
  {
    id: "aurora",
    label: "Aurora",
    sub: "Vidrio premium · cielo boreal",
    swatch: ["#c7d2ff", "#7c6cf0", "#160f3a"],
  },
  // ── Personalizado (EN PRUEBAS) ───────────────────────────────────────────────
  // Todos sus colores salen de UN tono (--cu-h) y una intensidad (--cu-k) que
  // se fijan en <html> (applyCustomPalette): styles.css calcula con ellos el
  // mismo juego de variables que los demás temas y el tinte del vidrio. Va
  // siempre en modo vidrio, como Aurora. Las muestras usan las variables, así
  // el servidor y el navegador pintan lo mismo (sin desajuste al hidratar).
  {
    id: "custom",
    label: "Personalizado",
    sub: "Tu tono, en vidrio",
    swatch: [
      "oklch(0.93 calc(0.05 * var(--cu-k)) var(--cu-h))",
      "oklch(0.68 calc(0.15 * var(--cu-k)) var(--cu-h))",
      "oklch(0.36 calc(0.12 * var(--cu-k)) var(--cu-h))",
    ],
    adminOnly: true,
  },
];

/** Temas que van SIEMPRE en modo vidrio (fondo ambiental y tarjeta de cristal). */
export function isAlwaysGlassTheme(theme: string): boolean {
  return theme === "aurora" || theme === "custom";
}

// ─── Tema personalizado: tono + intensidad ───────────────────────────────────
// Tonos elegidos a mano (no un selector libre): con cualquier tono algunos
// colores (amarillo claro, lima) dejaban texto y botones ilegibles.
export const CUSTOM_HUES = [
  { id: "azul", label: "Azul", h: 258 },
  { id: "celeste", label: "Celeste", h: 232 },
  { id: "turquesa", label: "Turquesa", h: 200 },
  { id: "esmeralda", label: "Esmeralda", h: 165 },
  { id: "verde", label: "Verde", h: 140 },
  { id: "oliva", label: "Oliva", h: 118 },
  { id: "ambar", label: "Ámbar", h: 75 },
  { id: "terracota", label: "Terracota", h: 45 },
  { id: "coral", label: "Coral", h: 22 },
  { id: "rosa", label: "Rosa", h: 355 },
  { id: "magenta", label: "Magenta", h: 328 },
  { id: "violeta", label: "Violeta", h: 295 },
] as const;
export const CUSTOM_INTENSITIES = [
  { id: "suave", label: "Suave", k: 0.65 },
  { id: "normal", label: "Normal", k: 1 },
  { id: "viva", label: "Viva", k: 1.3 },
] as const;
export type CustomPalette = { h: number; k: number };
export const DEFAULT_CUSTOM_PALETTE: CustomPalette = { h: 200, k: 1 };
export const LS_CUSTOM_THEME = "manantial.customTheme";

export function loadCustomPalette(): CustomPalette {
  if (typeof window === "undefined") return DEFAULT_CUSTOM_PALETTE;
  try {
    const o = JSON.parse(localStorage.getItem(LS_CUSTOM_THEME) || "null");
    if (o && Number.isFinite(o.h) && Number.isFinite(o.k)) {
      return { h: Math.round(o.h) % 360, k: Math.min(1.5, Math.max(0.4, o.k)) };
    }
  } catch {
    /* sin almacenamiento: el de fábrica */
  }
  return DEFAULT_CUSTOM_PALETTE;
}

/** Fija el tono en <html> (lo usa styles.css en [data-theme="custom"]). */
export function applyCustomPalette(p: CustomPalette) {
  if (typeof document === "undefined") return;
  const root = document.documentElement.style;
  root.setProperty("--cu-h", String(p.h));
  root.setProperty("--cu-k", String(p.k));
  syncThemeColorMeta();
}

export function saveCustomPalette(p: CustomPalette) {
  try {
    localStorage.setItem(LS_CUSTOM_THEME, JSON.stringify(p));
  } catch {
    /* sin almacenamiento: se aplica solo en esta sesión */
  }
  applyCustomPalette(p);
}

export type ColorMode = "light" | "dark" | "system";

// El script pre-pintado (__root.tsx) fija un background-color INLINE en <html>
// con el modo del ARRANQUE, solo para el primer frame antes de que cargue el
// CSS. Un estilo inline gana al CSS: si se quedaba, el fondo raíz seguía con el
// color del arranque al cambiar de modo (en Aurora, donde body y .theme-fade son
// transparentes, se veía en toda la página: texto oscuro sobre fondo oscuro).
// Con la app ya montada el CSS (html { background-color: var(...) }) manda.
function releaseBootBackground() {
  document.documentElement.style.removeProperty("background-color");
}

export function applyTheme(theme: ThemeId) {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", theme);
  releaseBootBackground();
  syncThemeColorMeta();
}

export function applyMode(mode: ColorMode) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const resolved =
    mode === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : mode;
  root.classList.toggle("dark", resolved === "dark");
  root.setAttribute("data-mode", mode);
  // Mantener el color-scheme inline en sincronía con el modo resuelto: el
  // script pre-pintado lo fija al arrancar y aquí se actualiza en cada cambio,
  // para que el lienzo raíz que pinta el navegador (overscroll, y el repintado
  // al volver de segundo plano) nunca muestre el negro por defecto.
  root.style.colorScheme = resolved === "dark" ? "dark" : "light";
  releaseBootBackground();
  syncThemeColorMeta();
}

// Re-sincroniza SOLO lo derivado (color-scheme inline + meta theme-color) a
// partir de la clase `.dark` que YA está en <html>, SIN volver a consultar
// matchMedia ni togglear la clase. Se usa en el montaje cuando el modo es
// "system": el script pre-pintado ya resolvió y aplicó el esquema correcto
// ANTES del primer frame, y en iOS `matchMedia('(prefers-color-scheme: dark)')`
// puede reportar el esquema equivocado un instante al RELANZAR la PWA desde
// segundo plano. Re-resolver ahí quitaba `.dark` un frame → tarjetas en blanco
// (--card claro) sobre el fondo oscuro ya fijado inline. Los cambios reales del
// sistema siguen llegando por el listener de matchMedia, que llama a applyMode.
export function syncModeArtifacts() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const dark = root.classList.contains("dark");
  root.style.colorScheme = dark ? "dark" : "light";
  releaseBootBackground();
  syncThemeColorMeta();
}

// Reads the resolved app background for the active theme + mode and writes it to
// the <meta name="theme-color">. Uses --chrome-base (styles.css, «Barra de
// estado»): the theme background, or the top of the ambient background in glass
// mode outside the reader, so the status bar blends with what is under it. This tints the system UI (Android status bar,
// Safari's top/bottom chrome, PWA task switcher) so it always matches the theme
// and light/dark mode instead of staying a fixed color.
let themeColorFrame = 0;

/**
 * Copia el color de la barra (--chrome-base) a <meta name="theme-color">. Se
 * agrupa en UN cuadro: leer el color calculado obliga al navegador a calcular
 * los estilos de toda la página y, llamado en pleno arranque (varios
 * componentes lo piden al montar), alargaba la hidratación en gama baja. El
 * script previo al pintado ya deja un color correcto, así que un cuadro de
 * retraso no se ve.
 */
export function syncThemeColorMeta() {
  if (typeof document === "undefined") return;
  if (themeColorFrame) return;
  themeColorFrame = requestAnimationFrame(() => {
    themeColorFrame = 0;
    applyThemeColorMeta();
  });
}

// ── La franja de la hora con una hoja abierta ──
// Con una hoja abierta, theme-color pasa al color de la barra oscurecido por el
// velo (--chrome-base con --scrim encima) y vuelve al empezar a cerrarse. Probado
// en Sabidú (iPhone, iOS 26, nov. 2026): la franja se oscurece con el velo. NO es
// lo que se probó antes y salió mal (oscurecer <html> o una tira fija arriba):
// solo cambia la theme-color. Con varias hojas, la franja vuelve al cerrar la
// última (si no, cerrarlas en otro orden la dejaba oscura).
let sheetsOpen = 0;
let sheetMix: string | null = null;

/** "rgb(0 0 0 / 0.35)" o "rgba(0, 0, 0, 0.35)" → el color sin alfa y cuánto tapa (%). */
function parseScrim(c: string): { rgb: string; pct: number } | null {
  const m = c.match(
    /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[,/]\s*([\d.]+%?))?\s*\)/i,
  );
  if (!m) return null;
  const a = m[4] == null ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  return { rgb: `rgb(${m[1]} ${m[2]} ${m[3]})`, pct: Math.round(a * 1000) / 10 };
}

/**
 * Oscurece la franja de la hora mientras `scrim` (el velo de una hoja) esté
 * abierto. Devuelve cómo deshacerlo (se puede llamar más de una vez).
 */
export function dimStatusBarForSheet(scrim: HTMLElement): () => void {
  if (typeof document === "undefined" || !document.body) return () => {};
  // El tono del velo en reposo: el velo recién montado todavía está entrando
  // (su --scrim va de transparente a su color), así que se lee de una copia quieta.
  const probe = document.createElement("div");
  probe.className = scrim.className;
  probe.style.cssText =
    "position:fixed;left:-9999px;top:0;width:1px;height:1px;animation:none;pointer-events:none;";
  document.body.appendChild(probe);
  const tone = parseScrim(
    getComputedStyle(probe).getPropertyValue("--scrim").trim() ||
      getComputedStyle(probe).backgroundColor,
  );
  probe.remove();
  if (!tone || tone.pct <= 0) return () => {};
  sheetsOpen++;
  sheetMix = `color-mix(in srgb, var(--chrome-base, var(--background)) ${100 - tone.pct}%, ${tone.rgb})`;
  applyThemeColorMeta();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--sheetsOpen === 0) sheetMix = null;
    applyThemeColorMeta();
  };
}

/** "color(srgb 0.96 0.97 0.98)" o "rgb(245, 247, 250)" → "#f5f7fa" (null si no se entiende). */
function toHex(c: string): string | null {
  const srgb = c.match(/color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)/i);
  const rgb = c.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  const parts = srgb
    ? srgb.slice(1, 4).map((v) => parseFloat(v) * 255)
    : rgb
      ? rgb.slice(1, 4).map(parseFloat)
      : null;
  if (!parts || parts.some((v) => Number.isNaN(v))) return null;
  return `#${parts
    .map((v) =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function applyThemeColorMeta() {
  if (!document.body) return;
  // A probe with no CSS transition resolves --background to a concrete color
  // immediately (the body itself animates its background over 400ms).
  const probe = document.createElement("span");
  probe.style.cssText =
    "position:fixed;left:-9999px;top:0;width:1px;height:1px;pointer-events:none;";
  // Siempre mezclado «in srgb»: el navegador lo devuelve como color(srgb …) o
  // rgb(…), que se pasa a #rrggbb. Antes la meta quedaba en oklch(…) (los
  // colores del tema), un formato que la theme-color de iOS puede no entender.
  probe.style.backgroundColor =
    sheetMix ?? "color-mix(in srgb, var(--chrome-base, var(--background)) 100%, transparent)";
  document.body.appendChild(probe);
  const color = toHex(getComputedStyle(probe).backgroundColor);
  probe.remove();
  if (!color) return;
  let meta = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("name", "theme-color");
    document.head.appendChild(meta);
  }
  meta.setAttribute("content", color);
}

export const LS_THEME = "manantial.theme";
export const LS_MODE = "manantial.mode";
export const LS_VERSION = "manantial.version";
export const LS_READER_FONT = "manantial.reader.font";
export const LS_READER_SIZE = "manantial.reader.size";
export const LS_READER_LAYOUT = "manantial.reader.layout";
export const LS_RED_LETTERS = "manantial.reader.redLetters";

export type ReaderFontId =
  | "manrope"
  | "bricolage"
  | "gentiumbook"
  | "sourceserif"
  | "newsreader"
  | "maritime"
  | "stanberry";

export const READER_FONTS: {
  id: ReaderFontId;
  label: string;
  sub: string;
  stack: string;
}[] = [
  {
    id: "manrope",
    label: "Manrope",
    sub: "Sans moderna y limpia",
    stack: '"Manrope", system-ui, sans-serif',
  },
  {
    id: "bricolage",
    label: "Bricolage Grotesque",
    sub: "Grotesque contemporánea",
    stack: '"Bricolage Grotesque", "Manrope", sans-serif',
  },
  {
    id: "gentiumbook",
    label: "Gentium Book Plus",
    sub: "Diseñada para textos bíblicos",
    stack: '"Gentium Book Plus", Georgia, serif',
  },
  {
    id: "sourceserif",
    label: "Source Serif 4",
    sub: "Clara, neutral y muy legible",
    stack: '"Source Serif 4", Georgia, serif',
  },
  {
    id: "newsreader",
    label: "Newsreader",
    sub: "Editorial con alma de revista",
    stack: '"Newsreader", Georgia, serif',
  },
  {
    id: "maritime",
    label: "Maritime Tropical Neue",
    sub: "Evocadora y tropical",
    stack: '"Maritime Tropical Neue", Georgia, serif',
  },
  {
    id: "stanberry",
    label: "Stanberry",
    sub: "Elegante con carácter propio",
    stack: '"Stanberry", Georgia, serif',
  },
];

export const DEFAULT_READER_FONT: ReaderFontId = "manrope";
export const DEFAULT_READER_SIZE = 19;
export const READER_SIZE_MIN = 15;
export const READER_SIZE_MAX = 32;

export function loadStoredReaderFont(): ReaderFontId {
  if (typeof window === "undefined") return DEFAULT_READER_FONT;
  const v = localStorage.getItem(LS_READER_FONT) as ReaderFontId | null;
  if (!v) return DEFAULT_READER_FONT;
  // Custom user-uploaded fonts have ids like "custom-<timestamp>-<random>" — allow them through
  if (v.startsWith("custom-")) return v;
  return READER_FONTS.some((f) => f.id === v) ? v : DEFAULT_READER_FONT;
}
export function loadStoredReaderSize(): number {
  if (typeof window === "undefined") return DEFAULT_READER_SIZE;
  const n = parseInt(localStorage.getItem(LS_READER_SIZE) ?? "", 10);
  if (!Number.isFinite(n)) return DEFAULT_READER_SIZE;
  return Math.min(READER_SIZE_MAX, Math.max(READER_SIZE_MIN, n));
}

// How verses are laid out in the reader:
//   "flowing"   — verses run continuously as prose (default)
//   "paragraph" — each verse starts on its own line
export type VerseLayout = "flowing" | "paragraph";
export const DEFAULT_VERSE_LAYOUT: VerseLayout = "flowing";
// Palabras de Jesús en rojo: activado por defecto; solo se guarda el "0" de
// quien lo apaga.
export function loadStoredRedLetters(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(LS_RED_LETTERS) !== "0";
  } catch {
    return true;
  }
}

export function loadStoredVerseLayout(): VerseLayout {
  if (typeof window === "undefined") return DEFAULT_VERSE_LAYOUT;
  return localStorage.getItem(LS_READER_LAYOUT) === "paragraph"
    ? "paragraph"
    : DEFAULT_VERSE_LAYOUT;
}

// Default = "deep-blue" (etiquetado "Manantial"). Quien nunca eligió tema no
// tiene LS_THEME guardado (solo se persiste una elección explícita), así que
// pasa automáticamente al nuevo azul de marca; quien eligió "river" lo conserva.
export function loadStoredTheme(): ThemeId {
  if (typeof window === "undefined") return "deep-blue";
  return (localStorage.getItem(LS_THEME) as ThemeId) || "deep-blue";
}
export function loadStoredMode(): ColorMode {
  if (typeof window === "undefined") return "system";
  return (localStorage.getItem(LS_MODE) as ColorMode) || "system";
}

// ─── Font stack resolver (shared) ────────────────────────────────────────────
// Resolves the CSS font-family string for a given font ID + custom font list.
// Used both in ThemeProvider (to set --reader-font CSS var) and in individual
// components that need an explicit inline style.
import type { CustomFont } from "@/lib/custom-fonts";

export function resolveReaderFontStack(
  fontId: ReaderFontId | string,
  customFonts: CustomFont[],
): string {
  const custom = customFonts.find((f) => f.id === fontId);
  if (custom) return `"${custom.family}", Georgia, serif`;
  const builtin = READER_FONTS.find((f) => f.id === fontId);
  if (builtin) return builtin.stack;
  // Una id "custom-…" cuya fuente aún no está en `customFonts` (p. ej. antes de
  // que ThemeProvider hidrate la lista) NO debe caer a Manrope: eso hacía que la
  // fuente elegida se viera un instante como la sans por defecto. Mejor una
  // serif neutral hasta que la fuente real esté disponible.
  if (typeof fontId === "string" && fontId.startsWith("custom-")) return "Georgia, serif";
  return READER_FONTS[0].stack;
}

// Fuentes propias empaquetadas (viven en /public/fonts). Se declaran también en
// styles.css con @font-face; este mapa permite volver a cargarlas por la API de
// Font Loading si esa carga del CSS nunca llegó a resolver.
const BUNDLED_FONT_FILES: Record<string, string> = {
  Stanberry: "/fonts/Stanberry.woff2",
  "Maritime Tropical Neue": "/fonts/MaritimeTropicalNeue.woff2",
};

// Familia CSS principal (la primera entrecomillada) de un stack resuelto.
function primaryFamily(stack: string): string | null {
  const m = stack.match(/^\s*"([^"]+)"/);
  return m ? m[1] : null;
}

/**
 * Asegura que la fuente del lector esté realmente cargada y disponible.
 *
 * `font-display: swap` muestra la fuente de reserva mientras la propia carga,
 * pero si la descarga del .woff2 falla en frío (o el @font-face quedó en estado
 * de error) el navegador NO reintenta y el texto se queda con la reserva — se
 * veía como si la tipografía elegida "no cargara". Forzamos la carga con la API
 * de Font Loading y, para las fuentes propias, reintentamos con un FontFace
 * nuevo (descarga limpia) si sigue sin estar disponible.
 */
export async function ensureReaderFontLoaded(
  fontId: ReaderFontId | string,
  customFonts: CustomFont[],
): Promise<void> {
  if (typeof document === "undefined") return;
  const fontSet: FontFaceSet | undefined = (document as unknown as { fonts?: FontFaceSet }).fonts;
  if (!fontSet) return;
  const family = primaryFamily(resolveReaderFontStack(fontId, customFonts));
  if (!family) return;
  const spec = `1em "${family}"`;
  const isLoaded = () =>
    fontSet.check(spec) &&
    // `check()` también da true si NINGUNA cara coincide o si la del CSS quedó
    // en error; exigimos una cara de esa familia realmente cargada.
    Array.from(fontSet as unknown as Iterable<FontFace>).some(
      (f) => f.family.replace(/["']/g, "") === family && f.status === "loaded",
    );
  try {
    if (isLoaded()) return;
    await fontSet.load(spec);
    if (isLoaded()) return;
  } catch {
    /* seguimos al reintento de las fuentes propias */
  }
  const url = BUNDLED_FONT_FILES[family];
  if (!url) return;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      // Primero los BYTES desde la Cache API (el SW la precachea): no depende
      // de cómo resuelva el navegador la petición de la fuente. En iPhone, sin
      // conexión, la carga desde el CSS fallaba y Stanberry caía a Georgia.
      const source = (await cachedFontBytes(url)) ?? `url(${url}) format("woff2")`;
      const ff = new FontFace(family, source);
      await ff.load();
      fontSet.add(ff);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
  }
}

/** Bytes de una fuente propia guardada en la Cache API (precache del SW, cuya
 *  clave lleva ?__WB_REVISION__=…, de ahí ignoreSearch). */
async function cachedFontBytes(url: string): Promise<ArrayBuffer | null> {
  try {
    if (typeof caches === "undefined") return null;
    const res = await caches.match(url, { ignoreSearch: true, ignoreVary: true });
    return res && res.ok ? await res.arrayBuffer() : null;
  } catch {
    return null;
  }
}

// ─── Favorites (fonts) ────────────────────────────────────────────────────────
export const LS_FONT_FAVORITES = "manantial.reader.fontFavorites";

export function loadFontFavorites(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(LS_FONT_FAVORITES);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveFontFavorites(ids: string[]): void {
  localStorage.setItem(LS_FONT_FAVORITES, JSON.stringify(ids));
}

export function toggleFontFavorite(id: string, current: string[]): string[] {
  return current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
}

// ─── Favorites (versions) ────────────────────────────────────────────────────
export const LS_VERSION_FAVORITES = "manantial.versionFavorites";

export function loadVersionFavorites(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(LS_VERSION_FAVORITES);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveVersionFavorites(ids: string[]): void {
  localStorage.setItem(LS_VERSION_FAVORITES, JSON.stringify(ids));
}

export function toggleVersionFavorite(id: string, current: string[]): string[] {
  return current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
}
