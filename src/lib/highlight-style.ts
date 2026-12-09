// ── Pintado de resaltados (compartido) ─────────────────────────────────────
// Helpers de color/estilo de los resaltados, extraídos del lector para que la
// LECTURA PARALELA los pinte EXACTAMENTE igual (mismo brocha/línea/fondo, misma
// pre-mezcla contra el fondo). Fuente única de verdad: cualquier ajuste al look
// del resaltador vive aquí y se refleja en el lector y en el paralelo.
import type React from "react";

export type HighlightStyle = "brush" | "line" | "bg";

/** Ascendente/descendente (em) de la caja de texto de la fuente en uso
 *  (ver useFontMetrics). */
export type FontMetrics = { ascent: number; descent: number };

// Geometría de la brocha respecto a la LÍNEA BASE, en em (la que tenía con
// Manrope, la fuente por defecto): la imagen empieza 1,002 em por encima y
// mide 1,2725 em. Así es idéntica en todas las fuentes.
const BRUSH_TOP_EM = 1.002;
const BRUSH_H_EM = 1.2725;
const BRUSH_PAD_EM = 0.04;
// La franja llena del trazo (el SVG la pinta entre el 16 % y el 86 % de su
// alto), en em respecto a la línea base (negativo = por encima).
const BAND_TOP_EM = -BRUSH_TOP_EM + 0.16 * BRUSH_H_EM;
const BAND_BOTTOM_EM = -BRUSH_TOP_EM + 0.86 * BRUSH_H_EM;
/** Intensidad de la brocha en oscuro (pre-mezclada con el fondo REAL). 0,52
 *  quedó demasiado brillante; con el fondo de respaldo (gris) 0,45 se veía
 *  apagado. */
const BRUSH_ALPHA_DARK = 0.4;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

// Nombres antiguos de color guardados antes de migrar a hex. Se mapean a hex
// para que se rendericen como cualquier color personalizado.
export const PRESET_HEX: Record<string, string> = {
  aqua: "#a5dff5",
  blue: "#93b8e8",
  mint: "#a8e8d0",
  sage: "#b9e3bc",
  lavender: "#d4c2ee",
  pink: "#f6c2d2",
  coral: "#ffb5b0",
  vanilla: "#f6e596",
  peach: "#f9c9a8",
  red: "#ffaaaa",
  gray: "#c8c8d8",
};

export function isPresetColor(c: string) {
  return c in PRESET_HEX;
}

/** Formato guardado: "colorId|style" o "colorId" (brush = por defecto) */
export function parseHL(stored: string): { color: string; style: HighlightStyle } {
  const idx = stored.lastIndexOf("|");
  if (idx === -1) return { color: stored, style: "brush" };
  const s = stored.slice(idx + 1);
  const style = s === "line" || s === "bg" ? s : "brush";
  return { color: stored.slice(0, idx), style };
}
export function encodeHL(color: string, style: HighlightStyle): string {
  return style === "brush" ? color : `${color}|${style}`;
}

// ── Agrupación de versículos contiguos del mismo color ──────────────────────
export type GroupPos = "solo" | "first" | "middle" | "last";

export function getGroupPos(vNum: number, hlMap: Map<number, string>): GroupPos {
  const cur = hlMap.get(vNum);
  if (!cur) return "solo";
  const prev = hlMap.get(vNum - 1) === cur;
  const next = hlMap.get(vNum + 1) === cur;
  if (prev && next) return "middle";
  if (prev) return "last";
  if (next) return "first";
  return "solo";
}

// ---- Pintado opaco de resaltados -----------------------------------------
// Las brochas semitransparentes se duplican donde dos pinceladas se solapan:
// versículos contiguos del mismo color, fragmentos de línea clonados en iOS, o
// la caja de línea más alta alrededor del número de versículo. Pre-mezclar el
// color contra el fondo de la página da el MISMO pixel sobre el fondo sólido del
// lector pero totalmente opaco — los solapes se vuelven invisibles.

export type RGB = [number, number, number];

// ≈ oklch(0.16 0.018 250) / oklch(0.985 0.003 240) — los fondos por defecto del
// tema, usados hasta medir el fondo real del body en cliente.
export const FALLBACK_BG_DARK: RGB = [30, 36, 50];
export const FALLBACK_BG_LIGHT: RGB = [249, 250, 252];

export function hexToRgb(hex: string): RGB | null {
  let h = hex.replace("#", "");
  if (h.length === 3)
    h = h
      .split("")
      .map((c) => c + c)
      .join("");
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function rgbToHex([r, g, b]: RGB): string {
  return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
}

/** Color CSS calculado → RGB. Los navegadores actuales devuelven los colores
 *  de los temas TAL CUAL se escribieron (`oklch(0.14 0.025 260)`), no en
 *  `rgb(…)`: antes solo se entendía `rgb(…)`, la medida fallaba SIEMPRE y los
 *  subrayados se mezclaban con el fondo de respaldo (gris azulado, más claro
 *  que el real): en oscuro salían grisáceos y apagados. Cualquier otro formato
 *  se convierte pintándolo en un lienzo de 1 px. */
export function parseCssRgb(c: string): RGB | null {
  const m = c.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  if (typeof document === "undefined" || !c) return null;
  try {
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.fillStyle = "#000";
    ctx.fillStyle = c; // si no lo entiende, se queda en negro: se descarta abajo
    if (ctx.fillStyle === "#000000" && !/^(#000|black|rgb\(0)/i.test(c)) return null;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return a === 0 ? null : [r, g, b];
  } catch {
    return null;
  }
}

/**
 * Fondo REAL de la página para pre-mezclar los resaltados. El de <body> si es
 * opaco; si es transparente (vidrio), la variable --background. Antes se leía solo el body y, transparente,
 * "rgba(0, 0, 0, 0)" se tomaba como NEGRO.
 */
export function measurePageBg(): RGB | null {
  if (typeof document === "undefined") return null;
  const opaque = (c: string) => {
    const alpha = c.match(/rgba\([^)]*,\s*([\d.]+)\s*\)/) ?? c.match(/\/\s*([\d.]+)%?\s*\)$/);
    return !!c && c !== "transparent" && !(alpha && Number(alpha[1]) === 0);
  };
  const body = getComputedStyle(document.body).backgroundColor;
  if (opaque(body)) {
    const rgb = parseCssRgb(body);
    if (rgb) return rgb;
  }
  // En vidrio el <body> es transparente. NO se lee el de <html>: lo tiñe la
  // barra de estado (y se oscurece con una hoja abierta). El color de la
  // página es --background (como pageBackgroundColor en reading-tabs).
  const v = getComputedStyle(document.documentElement).getPropertyValue("--background").trim();
  return v ? parseCssRgb(v) : null;
}

/**
 * El color opaco que resulta de pintar `hex` con `alpha` sobre `bg`
 * (screen-blended primero si `screen`, replicando el viejo look de modo oscuro
 * con `mix-blend-mode: screen`).
 */
export function flattenOverBg(hex: string, alpha: number, bg: RGB, screen: boolean): string {
  const fg = hexToRgb(hex);
  if (!fg) return hex;
  return rgbToHex(
    bg.map((b, i) => {
      const f = fg[i];
      const painted = screen ? 255 - ((255 - b) * (255 - f)) / 255 : f;
      return Math.round(alpha * painted + (1 - alpha) * b);
    }) as RGB,
  );
}

export function buildBrushSVG(hex: string, opacity: number, pos: GroupPos): string {
  // Cada variante de path es un viewBox 200×50.
  // "first"  — borde izquierdo orgánico, derecho plano  (continúa al siguiente)
  // "last"   — borde izquierdo plano, derecho orgánico  (continúa del anterior)
  // "middle" — rectángulo plano que iguala el rango-y de first/last
  // "solo"   — mancha totalmente orgánica (original)
  const paths: Record<GroupPos, string> = {
    solo: "M4 14 C 30 6 65 10 105 9 S 170 6 195 16 C 199 26 195 36 178 40 C 132 43 82 41 42 42 C 20 42 4 38 2 30 C 0 22 2 17 4 14 Z",
    first:
      "M4 14 C 30 6 65 10 105 9 L 200 8 L 200 43 C 132 43 82 41 42 42 C 20 42 4 38 2 30 C 0 22 2 17 4 14 Z",
    last: "M0 8 L 105 9 S 170 6 195 16 C 199 26 195 36 178 40 C 132 43 82 41 42 42 L 0 43 Z",
    middle: "M0 8 L 200 8 L 200 43 L 0 43 Z",
  };
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 50' preserveAspectRatio='none'><path d='${paths[pos]}' fill='${hex}' opacity='${opacity}'/></svg>`;
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
}

export function customHighlightStyle(
  hex: string,
  style: HighlightStyle = "brush",
  isDark = false,
  pos: GroupPos = "solo",
  pageBg?: RGB,
  /** Sangría (em) del bloque poético que contiene al versículo (modo
   *  Lectura: q1 1.1, q2 2.2; ver `blockIndentEm`). Solo afecta a "bg". */
  indentEm = 0,
  /** "bg": la barra y el fondo salen al margen izquierdo (como el corchete de
   *  selección del lector, 12 px) y el TEXTO se queda donde estaba sin
   *  subrayar. Sin esto el versículo con fondo empezaba ~13 px más adentro que
   *  los demás. La lectura paralela (columnas estrechas) no lo usa. */
  hang = false,
  /** Métricas reales de la fuente (useFontMetrics). Sin ellas la brocha se
   *  ajusta a la caja que declare la fuente (bien con Manrope, fina y como
   *  tachada con fuentes de caja baja como Stanberry). */
  metrics?: FontMetrics,
): React.CSSProperties {
  const bg = pageBg ?? (isDark ? FALLBACK_BG_DARK : FALLBACK_BG_LIGHT);
  if (style === "line") {
    // Color opaco pre-mezclado: los subrayados de versículos contiguos pueden
    // tocarse o solaparse un par de px (márgenes negativos), lo que duplicaría
    // un borde translúcido en una costura más oscura.
    const line = flattenOverBg(hex, isDark ? 0.8 : 0.73, bg, false);
    const desc = metrics?.descent ?? 0.3;
    return {
      borderBottom: `2.5px solid ${line}`,
      paddingBottom: "1px",
      // Tramo que el margen negativo de una línea poética deja sin subrayar
      // (ver Spacer en VerseText): misma línea, 1 px + 2,5 px bajo la caja.
      "--hl-ext-bg": line,
      "--hl-ext-h": "2.5px",
      "--hl-ext-va": `calc(-${r3(desc)}em - 3.5px)`,
    } as React.CSSProperties;
  }
  if (style === "bg") {
    const radMap: Record<GroupPos, string> = {
      solo: "0 12px 12px 0",
      first: "0 12px 0 0",
      middle: "0",
      last: "0 0 12px 0",
    };
    const top = pos === "solo" || pos === "first" ? "4px" : "0";
    const bottom = pos === "solo" || pos === "last" ? "4px" : "0";
    // En una línea poética (bloque con padding + sangría francesa) la caja
    // saca la barra al borde del texto (margen negativo) y devuelve esa
    // sangría como padding, con la misma sangría francesa: así las líneas
    // internas del versículo (que se colocan respecto al borde del bloque)
    // caen DENTRO de la caja. Antes la 2.ª línea se salía a la izquierda de
    // la barra y la 1.ª quedaba sangrada de más.
    const poetry = indentEm > 0;
    const gutter = hang ? "0.75rem" : "0px";
    // Tarjeta teñida (nov. 2026; antes un gris plano al 9 % que se veía pobre):
    // barra del color pleno, velo del color que se desvanece hacia la derecha
    // y un filo de luz arriba. Los versículos unidos (first/middle/last)
    // comparten el degradado horizontal, así que empalman sin costuras.
    const a = (o: number) =>
      Math.round(o * 255)
        .toString(16)
        .padStart(2, "0");
    const strong = isDark ? 0.24 : 0.3;
    const soft = isDark ? 0.08 : 0.12;
    // SOLO propiedades largas (marginLeft, paddingLeft…), nunca `margin`: el
    // lector pone encima marginLeft/marginTop al SELECCIONAR el versículo y, al
    // quitar la selección, React borra esas largas sin volver a aplicar la
    // abreviada → la caja perdía su margen negativo y quedaba descuadrada
    // (corrida 1.1em a la derecha) hasta recargar.
    return {
      display: "block",
      borderLeft: `3px solid ${hex}${isDark ? "d9" : "e6"}`,
      backgroundColor: "transparent",
      backgroundImage: `linear-gradient(90deg, ${hex}${a(strong)}, ${hex}${a(soft)} 75%)`,
      boxShadow:
        pos === "solo" || pos === "first"
          ? `inset 0 1px 0 ${hex}${a(isDark ? 0.14 : 0.22)}`
          : undefined,
      paddingLeft: hang
        ? `calc(${gutter} - 3px + ${indentEm}em)`
        : poetry
          ? `calc(0.6rem + ${indentEm}em)`
          : "0.6rem",
      paddingRight: "0.5rem",
      paddingTop: pos === "solo" || pos === "first" ? "0.18em" : 0,
      paddingBottom: pos === "solo" || pos === "last" ? "0.18em" : 0,
      borderRadius: radMap[pos],
      marginTop: top,
      marginRight: 0,
      marginBottom: bottom,
      marginLeft: `calc(-${gutter} - ${indentEm}em)`,
      // Un bloque dentro de un párrafo con sangría (modo Lectura) heredaría el
      // text-indent y desalinearía su primera línea.
      textIndent: poetry ? "-1.1em" : 0,
    } as React.CSSProperties;
  }
  // brush — todas las posiciones usan SVG para que la altura sea consistente.
  // El padding se quita en los bordes planos (de unión) para evitar solape del
  // fondo entre spans contiguos de un grupo del mismo color.
  // El trazo se pinta OPACO con el color pre-mezclado (el look viejo era 0.45 de
  // opacidad + screen-blend en oscuro, 0.78 en claro): donde dos trazos se
  // solapan —versículos unidos, fragmentos de línea envuelta en iOS, la caja más
  // alta del número de versículo— los pixeles ahora coinciden en vez de
  // duplicarse en un parche más claro/oscuro.
  // Oscuro: ver BRUSH_ALPHA_DARK.
  const fill = flattenOverBg(hex, isDark ? BRUSH_ALPHA_DARK : 0.78, bg, isDark);
  const paddingMap: Record<GroupPos, string> = {
    solo: "0.04em 0.28em",
    first: "0.04em 0 0.04em 0.28em",
    middle: "0.04em 0",
    last: "0.04em 0.28em 0.04em 0",
  };
  const base: React.CSSProperties = {
    backgroundImage: buildBrushSVG(fill, 1, pos),
    backgroundColor: "transparent",
    backgroundRepeat: "no-repeat",
    backgroundSize: "100% 88%",
    backgroundPosition: "0 60%",
    padding: paddingMap[pos],
    borderRadius: "0.18em",
    // Tramo que el margen negativo de una línea poética deja sin pintar (ver
    // Spacer en VerseText): la franja central del trazo, del mismo color.
    "--hl-ext-bg": fill,
    "--hl-ext-h": `${r3(BAND_BOTTOM_EM - BAND_TOP_EM)}em`,
    "--hl-ext-va": `${r3(-BAND_BOTTOM_EM)}em`,
  } as React.CSSProperties;
  if (!metrics) return base;
  // Caja ajustada a la geometría fija: el relleno vertical alarga la caja lo
  // que haga falta para contener la brocha (no cambia el alto de la línea) y
  // la imagen se coloca en em desde la línea base. Con Manrope da EXACTAMENTE
  // lo mismo que antes (0,04 em arriba y abajo, 88 % al 60 %).
  const padTop = Math.max(BRUSH_PAD_EM, BRUSH_TOP_EM - metrics.ascent);
  const padBottom = Math.max(BRUSH_PAD_EM, BRUSH_H_EM - BRUSH_TOP_EM - metrics.descent);
  const padX =
    pos === "solo"
      ? ["0.28em", "0.28em"]
      : pos === "first"
        ? ["0", "0.28em"]
        : pos === "last"
          ? ["0.28em", "0"]
          : ["0", "0"];
  // Solo longhands (sin `padding`): mezclar abreviada y largas entre renders
  // hace que React deje la caja descuadrada (ver «Fondo» más arriba).
  const { padding: _shorthand, ...rest } = base;
  return {
    ...rest,
    paddingTop: `${r3(padTop)}em`,
    paddingRight: padX[0],
    paddingBottom: `${r3(padBottom)}em`,
    paddingLeft: padX[1],
    backgroundSize: `100% ${BRUSH_H_EM}em`,
    backgroundPosition: `0 ${r3(metrics.ascent + padTop - BRUSH_TOP_EM)}em`,
  };
}

// ── Paleta y preferencias del resaltador (compartidas lector ↔ paralelo) ─────
// Colores por defecto de la paleta. El usuario puede añadir personalizados y
// ocultar algunos por defecto; todo se comparte entre el lector y el paralelo.
export const HIGHLIGHT_COLORS: { id: string; cls: string }[] = [
  { id: "#FDE68A", cls: "" }, // amarillo
  { id: "#FEB43F", cls: "" }, // naranja
  { id: "#6EE7B7", cls: "" }, // verde
  { id: "#01C7FC", cls: "" }, // azul
  { id: "#A78BFA", cls: "" }, // morado
  { id: "#F9A8D4", cls: "" }, // rosa
];

const LS_LAST_COLOR = "manantial.lastHighlightColor";
const LS_HIGHLIGHT_STYLE = "manantial.highlightStyle";
const LS_COLOR_ORDER = "manantial.colorOrder";
const LS_HIDDEN_DEFAULTS = "manantial.hiddenDefaultColors";

export function loadHighlightStyle(): HighlightStyle {
  try {
    const v = localStorage.getItem(LS_HIGHLIGHT_STYLE);
    if (v === "brush" || v === "line" || v === "bg") return v;
  } catch {}
  return "brush";
}
export function saveHighlightStyle(s: HighlightStyle) {
  try {
    localStorage.setItem(LS_HIGHLIGHT_STYLE, s);
  } catch {}
}

export function loadLastColor(): string | null {
  try {
    return localStorage.getItem(LS_LAST_COLOR);
  } catch {
    return null;
  }
}
export function saveLastColor(color: string) {
  try {
    localStorage.setItem(LS_LAST_COLOR, color);
  } catch {}
}

export function loadColorOrder(): string[] {
  try {
    const v = localStorage.getItem(LS_COLOR_ORDER);
    return v ? JSON.parse(v) : [];
  } catch {
    return [];
  }
}
export function saveColorOrder(order: string[]) {
  try {
    localStorage.setItem(LS_COLOR_ORDER, JSON.stringify(order));
  } catch {}
}

/** Colores por defecto que el usuario ocultó de su paleta (en mayúsculas). */
export function loadHiddenDefaults(): string[] {
  try {
    const v = localStorage.getItem(LS_HIDDEN_DEFAULTS);
    return v ? JSON.parse(v) : [];
  } catch {
    return [];
  }
}
export function saveHiddenDefaults(hidden: string[]) {
  try {
    localStorage.setItem(LS_HIDDEN_DEFAULTS, JSON.stringify(hidden));
  } catch {}
}

/** Colores por defecto + personalizados ordenados por uso reciente. */
export function sortedColors(
  usageOrder: string[],
  customColors: { id: string; hex: string }[] = [],
  hiddenDefaults: string[] = [],
): { id: string; cls: string }[] {
  const hiddenSet = new Set(hiddenDefaults.map((h) => h.toUpperCase()));
  const custom = customColors.map((c) => ({ id: c.hex.toUpperCase(), cls: "" }));
  const all = [
    ...HIGHLIGHT_COLORS.filter((d) => !hiddenSet.has(d.id.toUpperCase())),
    ...custom.filter((c) => !HIGHLIGHT_COLORS.some((d) => d.id.toUpperCase() === c.id)),
  ];
  const usageMap = new Map(usageOrder.map((id, i) => [id.toUpperCase(), i]));
  return all.sort((a, b) => {
    const ai = usageMap.has(a.id) ? usageMap.get(a.id)! : Infinity;
    const bi = usageMap.has(b.id) ? usageMap.get(b.id)! : Infinity;
    return ai - bi;
  });
}
