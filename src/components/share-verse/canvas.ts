// Lienzo de "Compartir versículo": tipos, configuración por defecto, fondos
// predefinidos y el dibujo en canvas. Sin React, reutilizable (GRAD_PRESETS lo
// usan también las tarjetas de estudio y de notas).

import { groupContiguous, type SharedVerse } from "@/lib/share-verse";

// ─── Types ────────────────────────────────────────────────────────────────────

export type FontId =
  | "Lora"
  | "Playfair Display"
  | "DM Serif Display"
  | "IM Fell English"
  | "Dancing Script"
  | "Cardo"
  | "Public Sans"
  | "Manrope";

export type AspectRatio = "1:1" | "4:5" | "9:16";
export type TextAlign = "left" | "center" | "right";
export type TextPos = "top" | "middle" | "bottom";
export type Frame = "none" | "thin" | "thick" | "corners";
export type DecoStyle = "none" | "circles" | "dots" | "diagonals" | "diamonds";
export type GradDir = "V" | "H" | "D1" | "D2" | "R";
export type BgMode = "preset" | "custom" | "solid" | "image";
export type Tab = "fondo" | "texto" | "diseno" | "formato";

export interface Cfg {
  bgMode: BgMode;
  gradIdx: number;
  gradFrom: string;
  gradTo: string;
  gradDir: GradDir;
  solidBg: string;

  font: FontId;
  fontSizeMult: number;
  bold: boolean;
  italic: boolean;
  textColor: string;
  textAlign: TextAlign;
  textPos: TextPos;
  offsetX: number;
  offsetY: number;
  lineH: number;
  quotes: boolean;
  /** Números volados de versículo cuando se comparten varios. */
  verseNums: boolean;

  accent: string;
  showBrand: boolean;
  showRef: boolean;
  decoStyle: DecoStyle;
  frame: Frame;
  imgOverlay: number;
  vignette: boolean;
  vigAmt: number;

  aspect: AspectRatio;
  subtitle: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────

export const GRAD_PRESETS: Array<{
  label: string;
  from: string;
  to: string;
  fg: string;
  accent: string;
}> = [
  { label: "Amanecer", from: "#ff9a9e", to: "#fecfef", fg: "#4a1a2c", accent: "#c05070" },
  { label: "Oceánico", from: "#a1c4fd", to: "#c2e9fb", fg: "#0c2a4a", accent: "#2a7ac0" },
  { label: "Bosque", from: "#d4efdf", to: "#a9cce3", fg: "#1a3a2a", accent: "#2d8055" },
  { label: "Noche", from: "#0f2027", to: "#203a43", fg: "#e8f0fe", accent: "#7eb6ff" },
  { label: "Dorado", from: "#f6d365", to: "#fda085", fg: "#3d1500", accent: "#c05010" },
  { label: "Cielo", from: "#89f7fe", to: "#66a6ff", fg: "#0a2040", accent: "#1060c0" },
  { label: "Malva", from: "#a18cd1", to: "#fbc2eb", fg: "#2d0a4a", accent: "#8030b0" },
  { label: "Desierto", from: "#f5f0e8", to: "#e0c9a6", fg: "#3d2e22", accent: "#8b6f5e" },
  { label: "Brasa", from: "#f7971e", to: "#ffd200", fg: "#3d1000", accent: "#c04000" },
  { label: "Aurora", from: "#4facfe", to: "#00f2fe", fg: "#001a2a", accent: "#0090c0" },
  { label: "Selva", from: "#134e5e", to: "#71b280", fg: "#e8f5e9", accent: "#80d090" },
  { label: "Tinta", from: "#1a1a1a", to: "#2d2d2d", fg: "#fafafa", accent: "#d4a44c" },
];

export const FONTS: Array<{ id: FontId; label: string; sample: string }> = [
  { id: "Lora", label: "Lora", sample: "italic 600" },
  { id: "Playfair Display", label: "Playfair", sample: "italic 600" },
  { id: "DM Serif Display", label: "DM Serif", sample: "italic 400" },
  { id: "IM Fell English", label: "Fell", sample: "italic 400" },
  { id: "Dancing Script", label: "Dancing", sample: "normal 600" },
  { id: "Cardo", label: "Cardo", sample: "italic 400" },
  { id: "Public Sans", label: "Sans", sample: "normal 400" },
  { id: "Manrope", label: "Manrope", sample: "normal 500" },
];

export const ASPECT_DIMS: Record<AspectRatio, [number, number]> = {
  "1:1": [1080, 1080],
  "4:5": [1080, 1350],
  "9:16": [1080, 1920],
};

export const GRAD_DIRS: Array<{ id: GradDir; label: string; symbol: string }> = [
  { id: "V", label: "Vertical", symbol: "↓" },
  { id: "H", label: "Horizontal", symbol: "→" },
  { id: "D1", label: "Diagonal ↘", symbol: "↘" },
  { id: "D2", label: "Diagonal ↙", symbol: "↙" },
  { id: "R", label: "Radial", symbol: "◎" },
];

export const DEFAULT_CFG: Cfg = {
  bgMode: "preset",
  gradIdx: 0,
  gradFrom: "#a1c4fd",
  gradTo: "#c2e9fb",
  gradDir: "D1",
  solidBg: "#e0f2fe",

  font: "Lora",
  fontSizeMult: 1.0,
  bold: false,
  italic: true,
  textColor: "",
  textAlign: "left",
  textPos: "middle",
  offsetX: 0,
  offsetY: 0,
  lineH: 1.28,
  quotes: true,
  verseNums: true,

  accent: "",
  showBrand: true,
  showRef: true,
  decoStyle: "circles",
  frame: "none",
  imgOverlay: 0,
  vignette: false,
  vigAmt: 0.4,

  aspect: "1:1",
  subtitle: "",
};

export const STORAGE_KEY = "manantial-share-cfg-v2";

// ─── Canvas helpers ───────────────────────────────────────────────────────────

export function effectiveFg(cfg: Cfg): string {
  if (cfg.textColor) return cfg.textColor;
  if (cfg.bgMode === "preset") return GRAD_PRESETS[cfg.gradIdx].fg;
  return "#1a1a1a";
}

export function effectiveAccent(cfg: Cfg): string {
  if (cfg.accent) return cfg.accent;
  if (cfg.bgMode === "preset") return GRAD_PRESETS[cfg.gradIdx].accent;
  return "#0284c7";
}

export function makeGrad(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  dir: GradDir,
  from: string,
  to: string,
): CanvasGradient {
  let g: CanvasGradient;
  switch (dir) {
    case "V":
      g = ctx.createLinearGradient(0, 0, 0, H);
      break;
    case "H":
      g = ctx.createLinearGradient(0, 0, W, 0);
      break;
    case "D1":
      g = ctx.createLinearGradient(0, 0, W, H);
      break;
    case "D2":
      g = ctx.createLinearGradient(W, 0, 0, H);
      break;
    case "R":
      g = ctx.createRadialGradient(W * 0.5, H * 0.4, 0, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
      break;
  }
  g.addColorStop(0, from);
  g.addColorStop(1, to);
  return g;
}

// Manually render letter-spaced text (canvas doesn't support letterSpacing well across all browsers)
export function fillSpacedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  spacing = 3,
) {
  let cx = x;
  for (const ch of text) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + spacing;
  }
}

// ─── Texto por fichas (palabras + número de versículo volado) ─────────────────
// Con varios versículos, cada uno lleva su número pequeño en el color de
// acento (como en una Biblia impresa) para poder seguir el pasaje en la imagen.
// El número va pegado a la primera palabra: nunca queda solo al final de línea.
export type Token = { pre?: string; num?: string; word: string };

export function verseTokens(
  verses: SharedVerse[],
  cfg: Pick<Cfg, "quotes" | "verseNums">,
): Token[] {
  const showNums = cfg.verseNums && verses.length > 1;
  const tokens: Token[] = [];
  groupContiguous(verses).forEach((group, gi) => {
    // Hueco entre tramos no consecutivos (Juan 3:16,18): se marca con "…".
    if (gi > 0) tokens.push({ word: "…" });
    for (const verse of group) {
      const words = verse.t.trim().split(/\s+/).filter(Boolean);
      words.forEach((word, wi) =>
        tokens.push(wi === 0 && showNums ? { num: String(verse.v), word } : { word }),
      );
    }
  });
  if (cfg.quotes && tokens.length > 0) {
    // Algunas versiones (VBL) ya traen comillas de diálogo al inicio/fin del
    // versículo: no se duplican ("“16 “Porque…").
    if (!/^[“"«]/.test(tokens[0].word)) tokens[0] = { ...tokens[0], pre: "“" };
    const last = tokens.length - 1;
    if (!/[”"»]$/.test(tokens[last].word))
      tokens[last] = { ...tokens[last], word: `${tokens[last].word}”` };
  }
  return tokens;
}

function numGap(fontSize: number) {
  return fontSize * 0.1;
}

function tokenWidth(
  ctx: CanvasRenderingContext2D,
  t: Token,
  verseFont: string,
  numFont: string,
  fontSize: number,
): number {
  let w = 0;
  ctx.font = verseFont;
  if (t.pre) w += ctx.measureText(t.pre).width;
  w += ctx.measureText(t.word).width;
  if (t.num) {
    ctx.font = numFont;
    w += ctx.measureText(t.num).width + numGap(fontSize);
  }
  return w;
}

export function wrapTokens(
  ctx: CanvasRenderingContext2D,
  tokens: Token[],
  maxWidth: number,
  verseFont: string,
  numFont: string,
  fontSize: number,
): Token[][] {
  ctx.font = verseFont;
  const space = ctx.measureText(" ").width;
  const lines: Token[][] = [];
  let line: Token[] = [];
  let lineW = 0;
  for (const t of tokens) {
    const w = tokenWidth(ctx, t, verseFont, numFont, fontSize);
    const next = line.length ? lineW + space + w : w;
    if (next > maxWidth && line.length) {
      lines.push(line);
      line = [t];
      lineW = w;
    } else {
      line.push(t);
      lineW = next;
    }
  }
  if (line.length) lines.push(line);
  return lines;
}

function drawTokenLine(
  ctx: CanvasRenderingContext2D,
  line: Token[],
  o: {
    x: number;
    y: number;
    align: TextAlign;
    fontSize: number;
    verseFont: string;
    numFont: string;
    fg: string;
    accent: string;
  },
) {
  ctx.font = o.verseFont;
  const space = ctx.measureText(" ").width;
  const widths = line.map((t) => tokenWidth(ctx, t, o.verseFont, o.numFont, o.fontSize));
  const total = widths.reduce((a, b) => a + b, 0) + space * (line.length - 1);
  let cx = o.align === "center" ? o.x - total / 2 : o.align === "right" ? o.x - total : o.x;
  ctx.textAlign = "left";
  line.forEach((t, i) => {
    if (t.pre) {
      ctx.font = o.verseFont;
      ctx.fillStyle = o.fg;
      ctx.fillText(t.pre, cx, o.y);
      cx += ctx.measureText(t.pre).width;
    }
    if (t.num) {
      ctx.font = o.numFont;
      ctx.fillStyle = o.accent;
      ctx.fillText(t.num, cx, o.y - o.fontSize * 0.36);
      cx += ctx.measureText(t.num).width + numGap(o.fontSize);
    }
    ctx.font = o.verseFont;
    ctx.fillStyle = o.fg;
    ctx.fillText(t.word, cx, o.y);
    cx += ctx.measureText(t.word).width;
    if (i < line.length - 1) cx += space;
  });
}

export function drawCanvas(
  canvas: HTMLCanvasElement | null,
  verses: SharedVerse[],
  reference: string,
  cfg: Cfg,
  bgImage?: HTMLImageElement | null,
  version?: string,
) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const [W, H] = ASPECT_DIMS[cfg.aspect];
  canvas.width = W;
  canvas.height = H;

  const fg = effectiveFg(cfg);
  const accent = effectiveAccent(cfg);

  // All sizes based on W (constant 1080px) — keeps visual weight equal across ratios.
  const margin = Math.round(W * 0.072);
  const brandFontSize = Math.round(W * 0.024);

  // ── 1. Background ──────────────────────────────────────────────────────────
  if (cfg.bgMode === "image" && bgImage) {
    // Draw image cover-fit
    const scale = Math.max(W / bgImage.naturalWidth, H / bgImage.naturalHeight);
    const sw = bgImage.naturalWidth * scale;
    const sh = bgImage.naturalHeight * scale;
    ctx.drawImage(bgImage, (W - sw) / 2, (H - sh) / 2, sw, sh);
    if (cfg.imgOverlay > 0) {
      ctx.fillStyle = `rgba(0,0,0,${cfg.imgOverlay})`;
      ctx.fillRect(0, 0, W, H);
    }
  } else if (cfg.bgMode === "solid") {
    ctx.fillStyle = cfg.solidBg;
    ctx.fillRect(0, 0, W, H);
  } else {
    const [from, to] =
      cfg.bgMode === "preset"
        ? [GRAD_PRESETS[cfg.gradIdx].from, GRAD_PRESETS[cfg.gradIdx].to]
        : [cfg.gradFrom, cfg.gradTo];
    ctx.fillStyle = makeGrad(ctx, W, H, cfg.gradDir, from, to);
    ctx.fillRect(0, 0, W, H);
  }

  // ── 2. Decorations ────────────────────────────────────────────────────────
  if (cfg.decoStyle === "circles") {
    ctx.fillStyle = accent + "25";
    ctx.beginPath();
    ctx.arc(W * 0.86, H * 0.11, W * 0.23, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = accent + "1a";
    ctx.beginPath();
    ctx.arc(W * 0.07, H * 0.93, W * 0.29, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = accent + "12";
    ctx.beginPath();
    ctx.arc(W * 0.48, H * 0.04, W * 0.055, 0, Math.PI * 2);
    ctx.fill();
  } else if (cfg.decoStyle === "dots") {
    const dotR = W * 0.012;
    const cols = 6,
      rows = 6;
    const gapX = W * 0.11,
      gapY = W * 0.11;
    // top-right cluster
    ctx.fillStyle = accent + "35";
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        ctx.beginPath();
        ctx.arc(W - W * 0.06 - c * gapX, H * 0.04 + r * gapY, dotR, 0, Math.PI * 2);
        ctx.fill();
      }
    // bottom-left cluster (smaller, more faded)
    ctx.fillStyle = accent + "22";
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 4; c++) {
        ctx.beginPath();
        ctx.arc(W * 0.04 + c * gapX, H - H * 0.03 - r * gapY, dotR * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
  } else if (cfg.decoStyle === "diagonals") {
    ctx.strokeStyle = accent + "28";
    ctx.lineWidth = W * 0.006;
    ctx.lineCap = "round";
    const gap = W * 0.085;
    const len = W * 0.28;
    // top-left fan
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      const ox = -W * 0.06 + i * gap;
      ctx.moveTo(ox, 0);
      ctx.lineTo(ox + len, len);
      ctx.stroke();
    }
    // bottom-right fan
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      const ox = W + W * 0.06 - i * gap;
      ctx.moveTo(ox, H);
      ctx.lineTo(ox - len, H - len);
      ctx.stroke();
    }
  } else if (cfg.decoStyle === "diamonds") {
    const drawDiamond = (cx: number, cy: number, size: number, alpha: string) => {
      ctx.fillStyle = accent + alpha;
      ctx.beginPath();
      ctx.moveTo(cx, cy - size);
      ctx.lineTo(cx + size, cy);
      ctx.lineTo(cx, cy + size);
      ctx.lineTo(cx - size, cy);
      ctx.closePath();
      ctx.fill();
    };
    drawDiamond(W * 0.88, H * 0.08, W * 0.075, "30");
    drawDiamond(W * 0.78, H * 0.14, W * 0.038, "1e");
    drawDiamond(W * 0.12, H * 0.92, W * 0.09, "28");
    drawDiamond(W * 0.22, H * 0.86, W * 0.045, "1a");
    drawDiamond(W * 0.5, H * 0.03, W * 0.028, "18");
  }

  // ── 3. Vignette ────────────────────────────────────────────────────────────
  if (cfg.vignette) {
    const g = ctx.createRadialGradient(
      W / 2,
      H / 2,
      Math.min(W, H) * 0.28,
      W / 2,
      H / 2,
      Math.max(W, H) * 0.76,
    );
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, `rgba(0,0,0,${cfg.vigAmt})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  // ── 4. Brand ───────────────────────────────────────────────────────────────
  if (cfg.showBrand) {
    ctx.fillStyle = accent;
    ctx.font = `500 ${brandFontSize}px 'Public Sans', sans-serif`;
    ctx.textAlign = "left";
    fillSpacedText(ctx, "MANANTIAL", margin, margin + brandFontSize * 1.1, 3.5);
  }

  // ── 5. Verse text (font size scales with H, not fixed) ────────────────────
  const maxWidth = W - margin * 2;
  // Reserve ~20% top (brand) + ~12% bottom (reference + subtitle)
  const maxBlockH = H * 0.64;
  const fontStyle = cfg.italic ? "italic" : "normal";
  const fontWeight = cfg.bold ? "700" : "600";
  const tokens = verseTokens(verses, cfg);

  // Font size based on W (always 1080) so text looks the same across all ratios.
  // W * 0.059 ≈ 64px at 1080 — same as original square behavior.
  let fontSize = Math.round(W * 0.059 * cfg.fontSizeMult);
  const minFontSize = Math.round(W * 0.02);
  let lines: Token[][] = [];
  let lineH = 0;
  const verseFont = (size: number) =>
    `${fontStyle} ${fontWeight} ${size}px '${cfg.font}', Georgia, serif`;
  const numFont = (size: number) => `700 ${Math.round(size * 0.52)}px 'Public Sans', sans-serif`;

  while (fontSize >= minFontSize) {
    lineH = Math.round(fontSize * cfg.lineH);
    lines = wrapTokens(ctx, tokens, maxWidth, verseFont(fontSize), numFont(fontSize), fontSize);
    if (lines.length * lineH <= maxBlockH) break;
    fontSize -= Math.max(2, Math.round(fontSize * 0.05));
  }

  const blockH = lines.length * lineH;

  // Center zone: between 20% and 80% of H
  const zoneTop = H * 0.2;
  const zoneBot = H * 0.8;
  const zoneH = zoneBot - zoneTop;

  let blockY: number;
  if (cfg.textPos === "top") blockY = zoneTop + lineH * 0.82;
  else if (cfg.textPos === "bottom") blockY = zoneBot - blockH + lineH * 0.82;
  else blockY = zoneTop + (zoneH - blockH) / 2 + lineH * 0.82;
  blockY += cfg.offsetY;

  let textX: number;
  if (cfg.textAlign === "center") textX = W / 2 + cfg.offsetX;
  else if (cfg.textAlign === "right") textX = W - margin + cfg.offsetX;
  else textX = margin + cfg.offsetX;

  lines.forEach((line, i) =>
    drawTokenLine(ctx, line, {
      x: textX,
      y: blockY + i * lineH,
      align: cfg.textAlign,
      fontSize,
      verseFont: verseFont(fontSize),
      numFont: numFont(fontSize),
      fg,
      accent,
    }),
  );

  // ── 6. Reference ───────────────────────────────────────────────────────────
  if (cfg.showRef) {
    const refFontSize = Math.round(W * 0.03);
    ctx.font = `600 ${refFontSize}px 'Public Sans', sans-serif`;
    ctx.fillStyle = accent;
    ctx.textAlign = cfg.textAlign;

    let refY: number;
    if (cfg.textPos === "bottom") refY = blockY - lineH * 0.7;
    else refY = Math.min(H - margin - refFontSize * 2.5, blockY + blockH + refFontSize * 1.4);

    const refText = version
      ? `${reference.toUpperCase()}  ·  ${version.toUpperCase()}`
      : reference.toUpperCase();
    ctx.fillText(refText, textX, refY);
  }

  // ── 7. Subtitle ────────────────────────────────────────────────────────────
  if (cfg.subtitle) {
    const subFontSize = Math.round(W * 0.024);
    ctx.font = `400 ${subFontSize}px 'Public Sans', sans-serif`;
    ctx.fillStyle = fg + "99";
    ctx.textAlign = cfg.textAlign;
    ctx.fillText(cfg.subtitle, textX, H - margin - subFontSize * 0.3);
  }

  // ── 8. Frame ───────────────────────────────────────────────────────────────
  if (cfg.frame !== "none") {
    const pad = 32;
    ctx.strokeStyle = accent;
    ctx.lineJoin = "round";
    if (cfg.frame === "thin") {
      ctx.lineWidth = 3;
      ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);
    } else if (cfg.frame === "thick") {
      ctx.lineWidth = 10;
      ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);
    } else if (cfg.frame === "corners") {
      const L = 90;
      ctx.lineWidth = 5;
      const x0 = pad,
        y0 = pad,
        x1 = W - pad,
        y1 = H - pad;
      ctx.beginPath();
      ctx.moveTo(x0 + L, y0);
      ctx.lineTo(x0, y0);
      ctx.lineTo(x0, y0 + L);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x1 - L, y0);
      ctx.lineTo(x1, y0);
      ctx.lineTo(x1, y0 + L);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x0 + L, y1);
      ctx.lineTo(x0, y1);
      ctx.lineTo(x0, y1 - L);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x1 - L, y1);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x1, y1 - L);
      ctx.stroke();
    }
  }
}

// ─── Main component ───────────────────────────────────────────────────────────
