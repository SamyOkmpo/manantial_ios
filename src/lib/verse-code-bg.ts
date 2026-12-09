// ─────────────────────────────────────────────────────────────────────────────
// Fondos «por código» de la tarjeta del versículo, como SVG en data-URI
// ─────────────────────────────────────────────────────────────────────────────
// Gracia carmesí, Rosa de Sarón y Piedra pizarra. Cada dibujo se genera UNA vez
// por modo (función pura y determinista → igual en SSR y en cliente) y se pinta
// como `background-image`: el navegador lo rasteriza una sola vez, desplazar no
// lo recalcula y, al no ir en el DOM, no hay choques de ids de gradiente aunque
// el admin dibuje varias tarjetas. Sin filtros. Pesan ~8–19 KB cada uno.
//
// El texto encima va oscuro en claro y blanco en oscuro (sin velo de imagen),
// así que cada SVG lleva su propio velo suave: firme arriba (versículo), casi
// nada en el centro y un apoyo abajo (cita y botones).

import type { ThemeId } from "@/lib/themes";

const W = 350;
const H = 290;
const NEGRO = "#05060a";

type Pal = {
  dark: boolean;
  bg0: string;
  bg1: string;
  m1: string;
  m2: string;
  deep: string;
  hl: string;
  velo: string;
};

// ── color ──
const hx = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (c: number[]) =>
  "#" +
  c
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
const mix = (a: string, b: string, t: number) => {
  const A = hx(a),
    B = hx(b);
  return toHex(A.map((v, i) => v + (B[i] - v) * t));
};

function paleta([p0, p1, p2]: [string, string, string], dark: boolean): Pal {
  if (!dark)
    return {
      dark,
      bg0: mix(p0, "#ffffff", 0.3),
      bg1: mix(p0, p1, 0.42),
      m1: mix(p1, p0, 0.35),
      m2: mix(p1, p2, 0.35),
      deep: mix(p2, p1, 0.2),
      hl: "#ffffff",
      velo: mix(p0, "#ffffff", 0.45),
    };
  return {
    dark,
    bg0: mix(p2, NEGRO, 0.66),
    bg1: mix(p2, NEGRO, 0.28),
    m1: mix(p1, p2, 0.45),
    m2: mix(p2, p1, 0.18),
    deep: mix(p2, NEGRO, 0.48),
    hl: mix(p0, p1, 0.22),
    velo: mix(p2, NEGRO, 0.74),
  };
}

// ── SVG ──
type Stop = [number, string, number?];
const f = (n: number) => Math.round(n * 10) / 10;
const op = (a: number) => +a.toFixed(3);
const stops = (s: Stop[]) =>
  s
    .map(
      ([o, c, a]) =>
        `<stop offset="${o}" stop-color="${c}"${a != null && a !== 1 ? ` stop-opacity="${op(a)}"` : ""}/>`,
    )
    .join("");
const lg = (id: string, x1: number, y1: number, x2: number, y2: number, s: Stop[]) =>
  `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops(s)}</linearGradient>`;
const rgU = (id: string, cx: number, cy: number, r: number, s: Stop[]) =>
  `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}" gradientUnits="userSpaceOnUse">${stops(s)}</radialGradient>`;
const rgB = (id: string, s: Stop[]) => `<radialGradient id="${id}">${stops(s)}</radialGradient>`;

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rnd = () => number;

/** Fondo + brillo, el dibujo y, encima, el velo de legibilidad. */
function svg(P: Pal, gx: number, gy: number, defs: string, body: string): string {
  const v = P.velo;
  const velo =
    lg("vt", 0, 0, 0, 1, [
      [0, v, 0.8],
      [0.32, v, 0.66],
      [0.5, v, 0.32],
      [0.64, v, 0.05],
      [0.78, v, 0.08],
      [1, v, 0.5],
    ]) +
    rgU("g", gx, gy, 280, [
      [0, P.hl, P.dark ? 0.2 : 0.85],
      [1, P.hl, 0],
    ]);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">` +
    `<defs>${lg("b", 0, 0, 0, 1, [
      [0, P.bg0],
      [1, P.bg1],
    ])}${velo}${defs}</defs>` +
    `<rect width="${W}" height="${H}" fill="url(#b)"/><rect width="${W}" height="${H}" fill="url(#g)"/>` +
    body +
    `<rect width="${W}" height="${H}" fill="url(#vt)"/></svg>`
  );
}

function estrellas(r: Rnd, n: number, ymax: number, col: string, amin: number, amax: number) {
  let s = "";
  for (let i = 0; i < n; i++)
    s += `<circle cx="${f(r() * W)}" cy="${f(r() * ymax)}" r="${f(0.3 + r() * r() * 1.1)}" fill="${col}" opacity="${(amin + r() * (amax - amin)).toFixed(2)}"/>`;
  return s;
}

// ── Gracia carmesí: cintas de grana que suben y se vuelven blancas (Is 1:18) ──
const CARMESI: [string, string, string] = ["#fff1f2", "#e05c6c", "#7f1d1d"];
function carmesi(P: Pal, r: Rnd): string {
  const roja = P.dark ? mix(CARMESI[1], CARMESI[2], 0.3) : CARMESI[2];
  const lana: Stop[] = [
    [0, P.hl, P.dark ? 0.2 : 1],
    [0.65, P.hl, P.dark ? 0.12 : 0.75],
    [1, P.hl, 0],
  ];
  const d =
    lg("rb", 0, 0, 1, 0, [
      [0, roja, 0.95],
      [0.4, CARMESI[1], P.dark ? 0.85 : 0.8],
      [0.78, P.hl, P.dark ? 0.25 : 0.4],
      [1, P.hl, 0],
    ]) + rgB("w", lana);
  let b = "";
  const cinta = (yL: number, yR: number, amp: number, th0: number, ph: number) => {
    const top: string[] = [],
      bot: string[] = [];
    for (let x = -20; x <= W + 20; x += 10) {
      const t = (x + 20) / (W + 40);
      const yc = yL + (yR - yL) * t + amp * Math.sin(t * Math.PI * 1.7 + ph);
      const th = th0 * (1 - 0.65 * t) * (0.25 + 0.75 * Math.abs(Math.cos(t * Math.PI * 1.25 + ph)));
      top.push(`${f(x)} ${f(yc - th / 2)}`);
      bot.unshift(`${f(x)} ${f(yc + th / 2)}`);
    }
    return { area: `M${top.join("L")}L${bot.join("L")}Z`, filo: `M${top.join("L")}` };
  };
  (
    [
      [300, 168, 18, 40, 0],
      [306, 206, 13, 28, 1.4],
      [290, 236, 9, 18, 2.5],
    ] as const
  ).forEach((a) => {
    const c = cinta(a[0], a[1], a[2], a[3], a[4]);
    b += `<path d="${c.area}" fill="url(#rb)"/><path d="${c.filo}" fill="none" stroke="${P.hl}" stroke-opacity="${P.dark ? 0.25 : 0.5}" stroke-width=".7"/>`;
  });
  (
    [
      [240, 46, 5],
      [300, 30, 4],
      [120, 26, 4],
      [40, 60, 3],
    ] as const
  ).forEach(([cx, cy, n]) => {
    for (let i = 0; i < n * 3; i++) {
      const ang = r() * Math.PI * 2,
        dist = r() * n * 7;
      b += `<circle cx="${f(cx + Math.cos(ang) * dist * 1.6)}" cy="${f(cy + Math.sin(ang) * dist * 0.6)}" r="${f(9 + r() * 14)}" fill="url(#w)"/>`;
    }
  });
  b += estrellas(r, P.dark ? 30 : 18, H, P.hl, 0.2, 0.8);
  return svg(P, 260, 20, d, b);
}

// ── Rosa de Sarón: rosa abierta vista desde arriba, un capullo y pétalos sueltos (Cnt 2:1) ──
function rosa(P: Pal, r: Rnd): string {
  const d = lg("pt", 0, 1, 0, 0, [
    [0, P.deep, P.dark ? 0.95 : 0.85],
    [0.7, P.m2, P.dark ? 0.85 : 0.75],
    [1, P.m1, P.dark ? 0.75 : 0.6],
  ]);
  let b = P.dark ? estrellas(r, 24, 150, P.hl, 0.15, 0.5) : "";
  const hoja = (x: number, y: number, rot: number, L: number) =>
    `<path d="M0 0Q${L * 0.5} ${-L * 0.28} ${L} 0Q${L * 0.5} ${L * 0.28} 0 0Z" transform="translate(${x} ${y}) rotate(${rot})" fill="${P.deep}" fill-opacity="${P.dark ? 0.6 : 0.35}"/>`;
  const flor = (cx: number, cy: number, s: number, anillos: number[][]) => {
    let g = `<g transform="translate(${cx} ${cy}) scale(${s})">`;
    anillos.forEach(([R, w, n, a0]) => {
      for (let i = 0; i < n; i++) {
        const a = a0 + (i * 360) / n + (r() - 0.5) * 10;
        g += `<path d="M0 0C${-w} ${f(-R * 0.22)} ${f(-w * 0.9)} ${-R} 0 ${-R}C${f(w * 0.9)} ${-R} ${w} ${f(-R * 0.22)} 0 0Z" transform="rotate(${f(a)})" fill="url(#pt)" stroke="${P.hl}" stroke-opacity="${P.dark ? 0.18 : 0.55}" stroke-width="${f(0.9 / s)}"/>`;
      }
    });
    return (
      g +
      `<path d="M-6 0a6 6 0 0 1 12 0a4.5 4.5 0 0 1 -9 0a3 3 0 0 1 6 0" fill="none" stroke="${P.hl}" stroke-opacity=".45" stroke-width="${f(1 / s)}"/></g>`
    );
  };
  b += hoja(250, 250, -150, 70) + hoja(300, 200, -100, 60);
  b += flor(298, 262, 1, [
    [104, 64, 5, 0],
    [82, 52, 5, 36],
    [60, 40, 5, 14],
    [40, 28, 4, 52],
    [22, 16, 3, 20],
  ]);
  b += hoja(54, 262, -30, 48);
  b += flor(22, 292, 0.55, [
    [90, 50, 5, 10],
    [64, 38, 4, 40],
    [38, 24, 3, 0],
  ]);
  (
    [
      [70, 214, 30, 14],
      [150, 256, -20, 12],
      [22, 176, 60, 10],
      [212, 136, 10, 9],
    ] as const
  ).forEach(([x, y, a, L]) => {
    b += `<path d="M0 0C${-L * 0.8} ${-L * 0.3} ${-L * 0.7} ${-L} 0 ${-L}C${L * 0.7} ${-L} ${L * 0.8} ${-L * 0.3} 0 0Z" transform="translate(${x} ${y}) rotate(${a})" fill="${P.m1}" fill-opacity="${P.dark ? 0.35 : 0.4}"/>`;
  });
  return svg(P, 40, 20, d, b);
}

// ── Piedra pizarra: dos tablas labradas sobre roca estratificada, con un haz de luz ──
function pizarra(P: Pal, r: Rnd): string {
  const d =
    lg("tb", 0, 0, 0, 1, [
      [0, mix(P.m1, P.hl, P.dark ? 0.15 : 0.35), 0.95],
      [1, P.m2, 0.95],
    ]) +
    lg("hz", 0, 0, 1, 1, [
      [0, P.hl, P.dark ? 0.2 : 0.7],
      [1, P.hl, 0],
    ]);
  let b = "";
  for (let i = 0; i < 7; i++) {
    const y = i * 44 - 10,
      h = 30 + r() * 20;
    b += `<path d="M-10 ${y}C120 ${y - 14} 230 ${y + 16} 360 ${y - 8}V${f(y + h)}C230 ${f(y + h + 14)} 120 ${f(y + h - 12)} -10 ${f(y + h)}Z" fill="${i % 2 ? P.m1 : P.m2}" fill-opacity="${op((P.dark ? 0.08 : 0.06) + r() * 0.06)}"/>`;
  }
  for (let i = 0; i < 160; i++)
    b += `<circle cx="${f(r() * W)}" cy="${f(r() * H)}" r="${f(0.3 + r() * 0.7)}" fill="${r() < 0.5 ? P.hl : P.deep}" opacity="${(0.12 + r() * 0.25).toFixed(2)}"/>`;
  const tabla = (x: number, y: number, w: number, h: number, rot: number) => {
    const forma = (i: number) =>
      `M${x + i} ${y + h}V${f(y + w / 2)}A${f(w / 2 - i)} ${f(w / 2 - i)} 0 0 1 ${x + w - i} ${f(y + w / 2)}V${y + h}`;
    let s = `<g transform="rotate(${rot} ${x + w / 2} ${y + h})"><path d="${forma(0)}Z" transform="translate(5 6)" fill="${P.dark ? "#000" : P.deep}" fill-opacity="${P.dark ? 0.4 : 0.22}"/>`;
    s += `<path d="${forma(0)}Z" fill="url(#tb)"/><path d="${forma(6)}" fill="none" stroke="${P.hl}" stroke-opacity="${P.dark ? 0.2 : 0.6}" stroke-width="1"/><path d="${forma(6)}" fill="none" stroke="${P.deep}" stroke-opacity="${P.dark ? 0.35 : 0.25}" stroke-width="1" transform="translate(.8 1)"/>`;
    for (let i = 0; i < 9; i++) {
      const yy = y + w * 0.52 + i * 13,
        x0 = x + 14,
        x1 = x + w - 14 - r() * 16;
      s += `<path d="M${x0} ${f(yy)}H${f(x1)}" stroke="${P.deep}" stroke-opacity="${P.dark ? 0.5 : 0.35}" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="${f(4 + r() * 8)} 3 ${f(2 + r() * 5)} 3"/><path d="M${x0} ${f(yy + 1.3)}H${f(x1)}" stroke="${P.hl}" stroke-opacity="${P.dark ? 0.15 : 0.55}" stroke-width=".7"/>`;
    }
    return s + "</g>";
  };
  b += tabla(190, 146, 76, 180, -5) + tabla(272, 140, 76, 186, 4);
  b += `<path d="M220 -20L320 -20L170 ${H + 20}L40 ${H + 20}Z" fill="url(#hz)"/>`;
  return svg(P, 175, -30, d, b);
}

const DIBUJOS: Partial<
  Record<ThemeId, { p: [string, string, string]; draw: (P: Pal, r: Rnd) => string }>
> = {
  "gracia-carmesi": { p: CARMESI, draw: carmesi },
  "rosa-saron": { p: ["#fff0f6", "#d6749c", "#7c1d4a"], draw: rosa },
  "piedra-pizarra": { p: ["#f1f5f9", "#64748b", "#1e293b"], draw: pizarra },
};

const uri = (s: string) =>
  "data:image/svg+xml," +
  s
    .replace(/"/g, "'")
    .replace(/%/g, "%25")
    .replace(/#/g, "%23")
    .replace(/</g, "%3C")
    .replace(/>/g, "%3E");

const cache = new Map<string, { uri: string; base: string }>();

/** Fondo por código del tema como data-URI (y su color base, para pintar debajo
 *  mientras se decodifica), o null si el tema no tiene este tipo de dibujo. */
export function codeBg(theme: ThemeId, dark: boolean): { uri: string; base: string } | null {
  const def = DIBUJOS[theme];
  if (!def) return null;
  const k = theme + (dark ? ":d" : ":l");
  let v = cache.get(k);
  if (!v) {
    const P = paleta(def.p, dark);
    v = { uri: uri(def.draw(P, rng(theme.length * 977 + 13))), base: P.bg1 };
    cache.set(k, v);
  }
  return v;
}
