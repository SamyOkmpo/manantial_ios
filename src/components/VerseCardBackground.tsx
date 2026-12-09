import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useIsDark } from "@/hooks/useIsDark";

export { useIsDark };
import type { ThemeId } from "@/lib/themes";
import {
  ALWAYS_DARK_CODE_BG,
  BUILTIN_VERSE_IMAGES,
  isGlassCard,
  resolveVerseCardConfig,
  type VerseCardConfig,
} from "@/lib/verse-card-config";
import { codeBg } from "@/lib/verse-code-bg";

interface Props {
  theme?: ThemeId;
  dark?: boolean;
  /** Config de la tarjeta (fondo por tema, imágenes propias, velo). Si no se
   *  pasa, se resuelven los valores por defecto. */
  cfg?: VerseCardConfig;
}

// ─────────────────────────────────────────────────────────────────────────────
// Aguas claras — ondas de seda
// ─────────────────────────────────────────────────────────────────────────────
// Capas de olas suaves que se solapan, con un brillo sedoso en las crestas.
// Tiene variante de DÍA (cian claro, texto oscuro) y de NOCHE (océano profundo,
// texto blanco). Los ids de gradiente se namespacen con useId por si el panel
// del admin dibuja varias tarjetas a la vez (o todas tomarían el primer degradado).
function BgRiver({ dark }: { dark: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const c = dark
    ? {
        bg: ["#04141d", "#062633", "#083747"],
        w: ["#0c4559", "#115e76", "#1a7d98", "#2a9dbd"],
        sheen: "#9fe6f8",
      }
    : {
        bg: ["#f4fdff", "#dcf3fb", "#bce6f4"],
        w: ["#a9def0", "#7fcfe9", "#59bbdf", "#8ed7ed"],
        sheen: "#ffffff",
      };
  // Cada ola: curva superior + relleno hasta la base, con opacidad creciente
  // hacia abajo (las capas cercanas pesan más). `top` indexa el color en `c.w`.
  const waves = [
    {
      d: "M0,116 C70,92 140,146 210,122 C280,100 350,146 400,120 L400,280 L0,280 Z",
      top: 0,
      op: dark ? 0.55 : 0.5,
    },
    {
      d: "M0,156 C80,128 150,184 230,156 C300,132 360,178 400,154 L400,280 L0,280 Z",
      top: 1,
      op: dark ? 0.62 : 0.55,
    },
    {
      d: "M0,196 C70,174 150,220 240,194 C310,174 360,212 400,194 L400,280 L0,280 Z",
      top: 2,
      op: dark ? 0.72 : 0.62,
    },
    {
      d: "M0,236 C90,218 160,256 250,234 C320,218 370,248 400,236 L400,280 L0,280 Z",
      top: 3,
      op: dark ? 0.85 : 0.72,
    },
  ];
  // Crestas: la misma curva superior de las tres primeras olas, solo trazo, como
  // el reflejo de luz sobre el filo del agua.
  const crests = [
    "M0,116 C70,92 140,146 210,122 C280,100 350,146 400,120",
    "M0,156 C80,128 150,184 230,156 C300,132 360,178 400,154",
    "M0,196 C70,174 150,220 240,194 C310,174 360,212 400,194",
  ];
  return (
    <svg
      viewBox="0 0 400 280"
      fill="none"
      preserveAspectRatio="xMidYMid slice"
      className="w-full h-full"
      aria-hidden
    >
      <defs>
        {/* Fondo base — diagonal cian */}
        <linearGradient id={`sb-${uid}`} x1="0" y1="0" x2=".4" y2="1">
          <stop offset="0%" stopColor={c.bg[0]} />
          <stop offset="55%" stopColor={c.bg[1]} />
          <stop offset="100%" stopColor={c.bg[2]} />
        </linearGradient>
        {/* Brillo suave — esquina superior-izquierda */}
        <radialGradient id={`sg-${uid}`} cx="22%" cy="14%" r="55%">
          <stop offset="0%" stopColor={c.sheen} stopOpacity={dark ? ".18" : ".60"} />
          <stop offset="100%" stopColor={c.sheen} stopOpacity="0" />
        </radialGradient>
        {/* Un degradado vertical por ola (de su color a la siguiente, más denso) */}
        {waves.map((wv, i) => (
          <linearGradient key={i} id={`sw-${uid}-${i}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={c.w[wv.top]} stopOpacity={wv.op} />
            <stop
              offset="100%"
              stopColor={c.w[Math.min(wv.top + 1, 3)]}
              stopOpacity={Math.min(wv.op + 0.2, 1)}
            />
          </linearGradient>
        ))}
      </defs>

      {/* Base + brillo */}
      <rect width="400" height="280" fill={`url(#sb-${uid})`} />
      <rect width="400" height="280" fill={`url(#sg-${uid})`} />

      {/* Olas apiladas */}
      {waves.map((wv, i) => (
        <path key={i} d={wv.d} fill={`url(#sw-${uid}-${i})`} />
      ))}

      {/* Reflejo sedoso en las crestas */}
      <g
        fill="none"
        stroke={c.sheen}
        strokeOpacity={dark ? 0.22 : 0.55}
        strokeWidth="1"
        strokeLinecap="round"
      >
        {crests.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
    </svg>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Azul profundo — índigo meditativo
// ─────────────────────────────────────────────────────────────────────────────
function BgDeepBlue({ dark }: { dark: boolean }) {
  return (
    <svg
      viewBox="0 0 400 280"
      fill="none"
      preserveAspectRatio="xMidYMid slice"
      className="w-full h-full"
      aria-hidden
    >
      <defs>
        <linearGradient id="db-bg" x1=".2" y1="0" x2=".8" y2="1">
          {dark ? (
            <>
              <stop offset="0%" stopColor="#030712" />
              <stop offset="50%" stopColor="#060f20" />
              <stop offset="100%" stopColor="#0a1530" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#eff6ff" />
              <stop offset="50%" stopColor="#dbeafe" />
              <stop offset="100%" stopColor="#bfdbfe" />
            </>
          )}
        </linearGradient>
        <radialGradient id="db-g1" cx="15%" cy="20%" r="60%">
          <stop
            offset="0%"
            stopColor={dark ? "#1d4ed8" : "#93c5fd"}
            stopOpacity={dark ? ".32" : ".45"}
          />
          <stop offset="100%" stopColor={dark ? "#1d4ed8" : "#93c5fd"} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="db-g2" cx="90%" cy="80%" r="50%">
          <stop
            offset="0%"
            stopColor={dark ? "#1e40af" : "#3b82f6"}
            stopOpacity={dark ? ".38" : ".22"}
          />
          <stop offset="100%" stopColor={dark ? "#1e40af" : "#3b82f6"} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="db-accent" cx="78%" cy="12%" r="25%">
          <stop
            offset="0%"
            stopColor={dark ? "#60a5fa" : "#93c5fd"}
            stopOpacity={dark ? ".45" : ".60"}
          />
          <stop offset="100%" stopColor={dark ? "#60a5fa" : "#93c5fd"} stopOpacity="0" />
        </radialGradient>
        <filter id="db-f">
          <feGaussianBlur stdDeviation="30" />
        </filter>
      </defs>
      <rect width="400" height="280" fill="url(#db-bg)" />
      <ellipse cx="60" cy="55" rx="210" ry="185" fill="url(#db-g1)" filter="url(#db-f)" />
      <ellipse cx="360" cy="210" rx="185" ry="160" fill="url(#db-g2)" filter="url(#db-f)" />
      <ellipse cx="312" cy="32" rx="95" ry="75" fill="url(#db-accent)" filter="url(#db-f)" />
      {/* Luna creciente + estrellas — esquina superior derecha */}
      <defs>
        <mask id="db-crescent">
          <rect width="400" height="280" fill="white" />
          <circle cx="348" cy="26" r="21" fill="black" />
        </mask>
      </defs>
      <circle
        cx="336"
        cy="30"
        r="24"
        fill={dark ? "#60a5fa" : "#1d4ed8"}
        opacity={dark ? ".22" : ".18"}
        mask="url(#db-crescent)"
      />
      <circle
        cx="304"
        cy="18"
        r="2.5"
        fill={dark ? "#93c5fd" : "#1d4ed8"}
        opacity={dark ? ".45" : ".30"}
      />
      <circle
        cx="316"
        cy="8"
        r="2"
        fill={dark ? "#93c5fd" : "#1d4ed8"}
        opacity={dark ? ".38" : ".25"}
      />
      <circle
        cx="292"
        cy="32"
        r="1.8"
        fill={dark ? "#93c5fd" : "#1d4ed8"}
        opacity={dark ? ".32" : ".20"}
      />
    </svg>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Verde oliva — tierra fértil
// ─────────────────────────────────────────────────────────────────────────────
function BgOlive({ dark }: { dark: boolean }) {
  return (
    <svg
      viewBox="0 0 400 280"
      fill="none"
      preserveAspectRatio="xMidYMid slice"
      className="w-full h-full"
      aria-hidden
    >
      <defs>
        <linearGradient id="ol-bg" x1="0" y1="0" x2=".6" y2="1">
          {dark ? (
            <>
              <stop offset="0%" stopColor="#050a02" />
              <stop offset="55%" stopColor="#081004" />
              <stop offset="100%" stopColor="#0c1606" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#f7fee7" />
              <stop offset="55%" stopColor="#ecfccb" />
              <stop offset="100%" stopColor="#d9f99d" />
            </>
          )}
        </linearGradient>
        <radialGradient id="ol-g1" cx="75%" cy="15%" r="52%">
          <stop
            offset="0%"
            stopColor={dark ? "#4d7c0f" : "#bef264"}
            stopOpacity={dark ? ".38" : ".55"}
          />
          <stop offset="100%" stopColor={dark ? "#4d7c0f" : "#bef264"} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="ol-g2" cx="12%" cy="85%" r="48%">
          <stop
            offset="0%"
            stopColor={dark ? "#365314" : "#84cc16"}
            stopOpacity={dark ? ".45" : ".28"}
          />
          <stop offset="100%" stopColor={dark ? "#365314" : "#84cc16"} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="ol-glow" cx="75%" cy="12%" r="22%">
          <stop
            offset="0%"
            stopColor={dark ? "#a3e635" : "#d9f99d"}
            stopOpacity={dark ? ".40" : ".70"}
          />
          <stop offset="100%" stopColor={dark ? "#a3e635" : "#d9f99d"} stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ol-bot" x1="0" y1="0" x2="0" y2="1">
          <stop offset="65%" stopColor={dark ? "#1a2d08" : "#65a30d"} stopOpacity="0" />
          <stop
            offset="100%"
            stopColor={dark ? "#1a2d08" : "#65a30d"}
            stopOpacity={dark ? ".18" : ".12"}
          />
        </linearGradient>
        <filter id="ol-f">
          <feGaussianBlur stdDeviation="30" />
        </filter>
      </defs>
      <rect width="400" height="280" fill="url(#ol-bg)" />
      <ellipse cx="300" cy="42" rx="195" ry="170" fill="url(#ol-g1)" filter="url(#ol-f)" />
      <ellipse cx="48" cy="220" rx="170" ry="145" fill="url(#ol-g2)" filter="url(#ol-f)" />
      <ellipse cx="300" cy="34" rx="85" ry="65" fill="url(#ol-glow)" filter="url(#ol-f)" />
      <rect width="400" height="280" fill="url(#ol-bot)" />
      {/* Rama de olivo — esquina superior derecha */}
      <g opacity={dark ? ".32" : ".25"} transform="translate(312, 18) rotate(35)">
        <line
          x1="0"
          y1="0"
          x2="0"
          y2="110"
          stroke={dark ? "#84cc16" : "#4d7c0f"}
          strokeWidth="1.8"
        />
        <ellipse
          cx="-11"
          cy="22"
          rx="10"
          ry="5"
          fill={dark ? "#84cc16" : "#4d7c0f"}
          transform="rotate(-30,-11,22)"
        />
        <ellipse
          cx="11"
          cy="34"
          rx="10"
          ry="5"
          fill={dark ? "#84cc16" : "#4d7c0f"}
          transform="rotate(30,11,34)"
        />
        <ellipse
          cx="-11"
          cy="50"
          rx="10"
          ry="5"
          fill={dark ? "#84cc16" : "#4d7c0f"}
          transform="rotate(-30,-11,50)"
        />
        <ellipse
          cx="11"
          cy="62"
          rx="10"
          ry="5"
          fill={dark ? "#84cc16" : "#4d7c0f"}
          transform="rotate(30,11,62)"
        />
        <ellipse
          cx="-11"
          cy="78"
          rx="10"
          ry="5"
          fill={dark ? "#84cc16" : "#4d7c0f"}
          transform="rotate(-30,-11,78)"
        />
        <ellipse
          cx="11"
          cy="90"
          rx="10"
          ry="5"
          fill={dark ? "#84cc16" : "#4d7c0f"}
          transform="rotate(30,11,90)"
        />
      </g>
    </svg>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Beige cálido — pergamino antiguo
// ─────────────────────────────────────────────────────────────────────────────
function BgWarmBeige({ dark }: { dark: boolean }) {
  return (
    <svg
      viewBox="0 0 400 280"
      fill="none"
      preserveAspectRatio="xMidYMid slice"
      className="w-full h-full"
      aria-hidden
    >
      <defs>
        <linearGradient id="bg-bg" x1="0" y1="0" x2=".8" y2="1">
          {dark ? (
            <>
              <stop offset="0%" stopColor="#130e08" />
              <stop offset="50%" stopColor="#1c1508" />
              <stop offset="100%" stopColor="#221a0c" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#fdf8f0" />
              <stop offset="50%" stopColor="#f8f0e3" />
              <stop offset="100%" stopColor="#f0e6d0" />
            </>
          )}
        </linearGradient>
        <radialGradient id="bg-g1" cx="25%" cy="22%" r="55%">
          <stop
            offset="0%"
            stopColor={dark ? "#78502a" : "#e8c89a"}
            stopOpacity={dark ? ".42" : ".48"}
          />
          <stop offset="100%" stopColor={dark ? "#78502a" : "#e8c89a"} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="bg-g2" cx="82%" cy="82%" r="50%">
          <stop
            offset="0%"
            stopColor={dark ? "#5c3c1e" : "#d4a472"}
            stopOpacity={dark ? ".48" : ".30"}
          />
          <stop offset="100%" stopColor={dark ? "#5c3c1e" : "#d4a472"} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="bg-warm" cx="62%" cy="8%" r="28%">
          <stop
            offset="0%"
            stopColor={dark ? "#d4a472" : "#f0d0a0"}
            stopOpacity={dark ? ".40" : ".55"}
          />
          <stop offset="100%" stopColor={dark ? "#d4a472" : "#f0d0a0"} stopOpacity="0" />
        </radialGradient>
        <filter id="bg-f">
          <feGaussianBlur stdDeviation="32" />
        </filter>
      </defs>
      <rect width="400" height="280" fill="url(#bg-bg)" />
      <ellipse cx="100" cy="58" rx="205" ry="180" fill="url(#bg-g1)" filter="url(#bg-f)" />
      <ellipse cx="328" cy="220" rx="180" ry="150" fill="url(#bg-g2)" filter="url(#bg-f)" />
      <ellipse cx="248" cy="22" rx="105" ry="75" fill="url(#bg-warm)" filter="url(#bg-f)" />
      {/* Espigas de trigo — esquina inferior derecha */}
      <g opacity={dark ? ".30" : ".22"} transform="translate(318, 155)">
        {[
          [-24, 100, -18, -8],
          [-8, 100, -2, -12],
          [8, 100, 14, -8],
          [24, 100, 30, -5],
        ].map(([x1, y1, x2, y2], i) => {
          const c = dark ? "#d4a472" : "#92400e";
          const tx = x2 as number,
            ty = y2 as number;
          return (
            <g key={i}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={c} strokeWidth="1.4" />
              <ellipse cx={tx} cy={ty} rx="4.5" ry="10" fill={c} />
              <ellipse
                cx={tx - 5}
                cy={ty + 8}
                rx="3.5"
                ry="7"
                fill={c}
                transform={`rotate(-22,${tx - 5},${ty + 8})`}
              />
              <ellipse
                cx={tx + 5}
                cy={ty + 8}
                rx="3.5"
                ry="7"
                fill={c}
                transform={`rotate(22,${tx + 5},${ty + 8})`}
              />
            </g>
          );
        })}
      </g>
    </svg>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Relieve facetado (compartido) — piedra pizarra y morado espiritual
// ─────────────────────────────────────────────────────────────────────────────
// Geometría común de la piedra facetada. La usan "piedra-pizarra" y
// "spiritual-purple" con distinta paleta (día/noche cada uno). Los ids de
// gradiente se hacen ÚNICOS con useId: la vista previa del admin dibuja varios
// reliefs a la vez y no deben compartir ids (o todos tomarían el primer degradado).
const FACET_POLYS = [
  "0,0 150,0 64,120 0,150",
  "150,0 300,0 216,92 64,120",
  "300,0 400,0 400,118 216,92",
  "0,150 64,120 150,214 0,280",
  "64,120 216,92 262,206 150,214",
  "216,92 400,118 400,280 262,206",
  "150,214 262,206 300,280 64,280",
  "262,206 400,280 300,280",
];
const FACET_EDGES_LIGHT = [
  "M150,0 L64,120 L150,214",
  "M300,0 L216,92 L262,206",
  "M0,150 L64,120 L216,92 L400,118",
  "M64,120 L150,214 L262,206",
];
const FACET_EDGES_SHADOW = ["M150,214 L262,206 L400,280", "M262,206 L300,280"];

type FacetPalette = {
  bg: [string, string, string];
  facets: string[]; // 8, en el orden de FACET_POLYS
  edgeLight: string;
  edgeLightOp: number;
  edgeShadow: string;
  edgeShadowOp: number;
  glow: string;
  glowOp: number;
  vig: string;
  vigOp: number;
};

function FacetedRelief({ palette: P }: { palette: FacetPalette }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const bg = `fr-bg-${uid}`,
    glow = `fr-glow-${uid}`,
    vig = `fr-vig-${uid}`;
  return (
    <svg
      viewBox="0 0 400 280"
      fill="none"
      preserveAspectRatio="xMidYMid slice"
      className="w-full h-full"
      aria-hidden
    >
      <defs>
        <linearGradient id={bg} x1="0" y1="0" x2=".55" y2="1">
          <stop offset="0%" stopColor={P.bg[0]} />
          <stop offset="55%" stopColor={P.bg[1]} />
          <stop offset="100%" stopColor={P.bg[2]} />
        </linearGradient>
        <radialGradient id={glow} cx="24%" cy="14%" r="60%">
          <stop offset="0%" stopColor={P.glow} stopOpacity={P.glowOp} />
          <stop offset="100%" stopColor={P.glow} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={vig} cx="88%" cy="92%" r="62%">
          <stop offset="0%" stopColor={P.vig} stopOpacity={P.vigOp} />
          <stop offset="100%" stopColor={P.vig} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="400" height="280" fill={`url(#${bg})`} />
      <g>
        {FACET_POLYS.map((pts, i) => (
          <polygon key={i} points={pts} fill={P.facets[i]} />
        ))}
      </g>
      <g stroke={P.edgeLight} strokeOpacity={P.edgeLightOp} fill="none" strokeWidth="1">
        {FACET_EDGES_LIGHT.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
      <g stroke={P.edgeShadow} strokeOpacity={P.edgeShadowOp} fill="none" strokeWidth="1">
        {FACET_EDGES_SHADOW.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
      <rect width="400" height="280" fill={`url(#${glow})`} />
      <rect width="400" height="280" fill={`url(#${vig})`} />
    </svg>
  );
}

// Morado: misma piedra, teñida al hue del tema (índigo-violeta).
const PURPLE_DARK: FacetPalette = {
  bg: ["#171029", "#100a20", "#08040f"],
  facets: ["#3a2a63", "#281b49", "#2f2154", "#1b1032", "#2a1d4d", "#170d2c", "#22163e", "#130a26"],
  edgeLight: "#b9a7f2",
  edgeLightOp: 0.16,
  edgeShadow: "#08040f",
  edgeShadowOp: 0.32,
  glow: "#c4b5f5",
  glowOp: 0.2,
  vig: "#08040f",
  vigOp: 0.5,
};
const PURPLE_LIGHT: FacetPalette = {
  bg: ["#f6f3ff", "#ece6ff", "#e0d7fb"],
  facets: ["#efeafe", "#dfd6fa", "#e7e0fc", "#cbbdf3", "#e2dafb", "#c4b4f1", "#d6cbf7", "#bcaaef"],
  edgeLight: "#ffffff",
  edgeLightOp: 0.55,
  edgeShadow: "#6d4fb0",
  edgeShadowOp: 0.18,
  glow: "#ffffff",
  glowOp: 0.5,
  vig: "#a58fd8",
  vigOp: 0.22,
};

// ─────────────────────────────────────────────────────────────────────────────
// Morado espiritual — relieve facetado en morado (misma estética que pizarra)
// ─────────────────────────────────────────────────────────────────────────────
function BgSpiritualPurple({ dark }: { dark: boolean }) {
  return <FacetedRelief palette={dark ? PURPLE_DARK : PURPLE_LIGHT} />;
}

// ─────────────────────────────────────────────────────────────────────────────
// Bosque de cedros — cedro del Líbano
// ─────────────────────────────────────────────────────────────────────────────
function BgBosqueCedros({ dark }: { dark: boolean }) {
  return (
    <svg
      viewBox="0 0 400 280"
      fill="none"
      preserveAspectRatio="xMidYMid slice"
      className="w-full h-full"
      aria-hidden
    >
      <defs>
        <linearGradient id="bc-bg" x1="0" y1="0" x2=".5" y2="1">
          {dark ? (
            <>
              <stop offset="0%" stopColor="#020a04" />
              <stop offset="55%" stopColor="#061208" />
              <stop offset="100%" stopColor="#0a1a0c" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#f0fdf4" />
              <stop offset="55%" stopColor="#dcfce7" />
              <stop offset="100%" stopColor="#bbf7d0" />
            </>
          )}
        </linearGradient>
        <radialGradient id="bc-g1" cx="70%" cy="12%" r="55%">
          <stop
            offset="0%"
            stopColor={dark ? "#166534" : "#86efac"}
            stopOpacity={dark ? ".40" : ".55"}
          />
          <stop offset="100%" stopColor={dark ? "#166534" : "#86efac"} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="bc-g2" cx="15%" cy="85%" r="50%">
          <stop
            offset="0%"
            stopColor={dark ? "#14532d" : "#4ade80"}
            stopOpacity={dark ? ".45" : ".28"}
          />
          <stop offset="100%" stopColor={dark ? "#14532d" : "#4ade80"} stopOpacity="0" />
        </radialGradient>
        <filter id="bc-f">
          <feGaussianBlur stdDeviation="28" />
        </filter>
      </defs>
      <rect width="400" height="280" fill="url(#bc-bg)" />
      <ellipse cx="280" cy="32" rx="200" ry="170" fill="url(#bc-g1)" filter="url(#bc-f)" />
      <ellipse cx="60" cy="220" rx="170" ry="145" fill="url(#bc-g2)" filter="url(#bc-f)" />
      {/* Cedro en esquina inferior derecha */}
      <g
        opacity={dark ? ".32" : ".22"}
        fill={dark ? "#4ade80" : "#166534"}
        transform="translate(320, 280) scale(1,-1)"
      >
        <polygon points="0,0 -28,50 28,50" />
        <polygon points="0,44 -36,90 36,90" />
        <polygon points="0,82 -44,138 44,138" />
        <rect x="-5" y="138" width="10" height="28" />
      </g>
      {/* Cedro pequeño esquina sup-izq */}
      <g
        opacity={dark ? ".20" : ".14"}
        fill={dark ? "#4ade80" : "#166534"}
        transform="translate(40, 100) scale(0.5,-0.5)"
      >
        <polygon points="0,0 -28,50 28,50" />
        <polygon points="0,44 -36,90 36,90" />
        <polygon points="0,82 -44,138 44,138" />
        <rect x="-5" y="138" width="10" height="28" />
      </g>
    </svg>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Gracia carmesí · Rosa de Sarón · Piedra pizarra — SVG en data-URI
// ─────────────────────────────────────────────────────────────────────────────
// El dibujo sale de `codeBg` (src/lib/verse-code-bg.ts) y se pinta como imagen de
// fondo: se rasteriza una vez y no recalcula nada al desplazar. Día y noche se
// eligen por CSS (`dark:`), igual que las acuarelas, para no parpadear al cargar.
function codeSvgBg(theme: ThemeId) {
  return function BgCodeSvg(_props: { dark: boolean }) {
    const l = codeBg(theme, false)!,
      d = codeBg(theme, true)!;
    const style = (v: { uri: string; base: string }) => ({
      backgroundColor: v.base,
      backgroundImage: `url("${v.uri}")`,
    });
    return (
      <>
        <div className="absolute inset-0 bg-cover bg-center dark:hidden" style={style(l)} />
        <div className="absolute inset-0 bg-cover bg-center hidden dark:block" style={style(d)} />
      </>
    );
  };
}
const BgGraciaCarmesi = codeSvgBg("gracia-carmesi");
const BgRosaSaron = codeSvgBg("rosa-saron");
const BgPiedraPizarra = codeSvgBg("piedra-pizarra");

// ─────────────────────────────────────────────────────────────────────────────
// Vidrio — tarjeta de cristal (aurora y cualquier tema con fondo «Vidrio»)
// ─────────────────────────────────────────────────────────────────────────────
// No es un SVG: es un panel de cristal (.verse-glass, teñido con el matiz del
// tema) sobre el fondo ambiental del modo vidrio. Sigue el modo claro/oscuro.
function BgGlass(_props: { dark: boolean }) {
  return <div className="verse-glass" aria-hidden />;
}

// ─────────────────────────────────────────────────────────────────────────────
// Theme → background component map
// ─────────────────────────────────────────────────────────────────────────────
const THEME_BG: Record<ThemeId, (props: { dark: boolean }) => React.ReactElement> = {
  river: BgRiver,
  "deep-blue": BgDeepBlue,
  olive: BgOlive,
  "bosque-cedros": BgBosqueCedros,
  "warm-beige": BgWarmBeige,
  "gracia-carmesi": BgGraciaCarmesi,
  "rosa-saron": BgRosaSaron,
  "piedra-pizarra": BgPiedraPizarra,
  "spiritual-purple": BgSpiritualPurple,
  aurora: BgGlass,
  custom: BgGlass,
};

// Tinte del degradado por tema (el color más profundo de cada paleta). El scrim
// es SIEMPRE oscuro —el texto va blanco en ambos modos— pero tintado, para que
// se funda con la acuarela en vez de "ensuciarla" con negro puro.
const SCRIM_TINT: Partial<Record<ThemeId, string>> = {
  river: "6,24,40",
  "deep-blue": "8,16,42",
  olive: "18,24,6",
  "bosque-cedros": "6,26,14",
  "warm-beige": "38,24,8",
  "gracia-carmesi": "40,8,12",
  "rosa-saron": "42,8,26",
  "piedra-pizarra": "12,18,26",
  "spiritual-purple": "24,10,44",
};

// Degradado de legibilidad estilo editorial: firme arriba (zona del versículo),
// casi transparente en el centro (la escena respira) y un apoyo abajo para la
// fila de referencia + acciones. `scale` (config del admin) multiplica los alfas
// para oscurecer más o menos el fondo bajo el texto (1 = como está hoy).
function imageScrim(theme: ThemeId, scale = 1): string {
  const t = SCRIM_TINT[theme] ?? "10,14,22";
  const a = (v: number) => Math.max(0, Math.min(1, v * scale)).toFixed(3);
  return [
    `linear-gradient(176deg, rgba(${t},${a(0.62)}) 0%, rgba(${t},${a(0.44)}) 30%, rgba(${t},${a(0.16)}) 52%, rgba(${t},${a(0.06)}) 66%)`,
    `linear-gradient(to top, rgba(${t},${a(0.52)}) 0%, rgba(${t},${a(0.2)}) 18%, rgba(${t},0) 34%)`,
  ].join(", ");
}

// Color medio de cada acuarela incluida (precalculado de public/verse-bg):
// es la BASE mientras la foto carga. Antes la base era el tinte del velo, casi
// negro, y al entrar a Inicio se veía un instante una tarjeta oscura antes de
// la acuarela (sobre todo en claro). Con el color medio, la foto «aparece» sobre
// un color casi igual. Si se cambia una acuarela, recalcular:
//   python3 -c "from PIL import Image; print(Image.open(F).convert('RGB').resize((1,1),Image.LANCZOS).getpixel((0,0)))"
const IMG_AVG: Record<string, string> = {
  "/verse-bg/bosque-cedros.webp": "148,156,131",
  "/verse-bg/deep-blue-light.webp": "146,177,201",
  "/verse-bg/deep-blue.webp": "66,92,150",
  "/verse-bg/gracia-carmesi.webp": "200,91,105",
  "/verse-bg/olive.webp": "175,160,106",
  "/verse-bg/piedra-pizarra-light.webp": "108,116,120",
  "/verse-bg/piedra-pizarra.webp": "85,95,124",
  "/verse-bg/river.webp": "153,187,208",
  "/verse-bg/rosa-saron.webp": "194,109,136",
  "/verse-bg/spiritual-purple.webp": "139,84,159",
  "/verse-bg/warm-beige.webp": "200,159,114",
};

// Imágenes ya mostradas en esta sesión: al volver a Inicio salen al instante,
// sin fundido (antes el `complete` del ref casi nunca llegaba a tiempo y la
// foto se fundía en CADA visita, dejando ver la base un momento).
const shownImages = new Set<string>();

// Imagen con aparición suave: entra con fundido SOLO la primera vez que se
// muestra en la sesión. Si falla la descarga se desmonta y queda el SVG.
function FadeImg({
  src,
  className = "",
  onFail,
}: {
  src: string;
  className?: string;
  onFail?: () => void;
}) {
  const [loaded, setLoaded] = useState(() => shownImages.has(src));
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  const known = shownImages.has(src);
  return (
    <img
      src={src}
      alt=""
      aria-hidden
      draggable={false}
      decoding={known ? "sync" : "async"}
      onLoad={() => {
        shownImages.add(src);
        setLoaded(true);
      }}
      onError={() => {
        shownImages.delete(src);
        setFailed(true);
        onFail?.();
      }}
      ref={(el) => {
        if (el?.complete && el.naturalWidth > 0) {
          shownImages.add(src);
          setLoaded(true);
        }
      }}
      className={
        `absolute inset-0 h-full w-full object-cover ` +
        (known ? "" : "transition-opacity duration-300 ") +
        (loaded ? "opacity-100 " : "opacity-0 ") +
        className
      }
    />
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// VerseCardBackground — main export
// ─────────────────────────────────────────────────────────────────────────────
export function VerseCardBackground({ theme = "deep-blue", dark: darkProp, cfg: cfgProp }: Props) {
  const autoDark = useIsDark();
  const isDark = darkProp !== undefined ? darkProp : autoDark;
  const Bg = THEME_BG[theme] ?? BgRiver;
  const cfg = cfgProp ?? resolveVerseCardConfig({});

  // Tipo de fondo elegido por el admin para este tema:
  //   watercolor → acuarela incluida · custom → imagen propia subida · code → SVG
  //   glass → cristal (.verse-glass)
  const type = cfg.bgType(theme);
  const glass = isGlassCard(theme, cfg);
  const customImgs = cfg.customImages(theme);
  const hasCustom = !!(customImgs.light || customImgs.dark);
  const imgSet = glass
    ? undefined
    : type === "custom"
      ? hasCustom
        ? customImgs
        : undefined // "personalizada" sin imagen aún → se ve el SVG del tema
      : type === "watercolor"
        ? BUILTIN_VERSE_IMAGES[theme]
        : undefined; // code → sin foto, se ve el SVG

  // La variante día/noche se decide por CSS (`dark:`), no por estado de React:
  // así el primer render ya es correcto y no hay parpadeo de hidratación al
  // cargar Inicio en modo oscuro.
  const lightSrc = imgSet ? (imgSet.light ?? imgSet.dark ?? null) : null;
  const darkSrc = imgSet ? (imgSet.dark ?? imgSet.light ?? null) : null;

  // Velo tintado: siempre para fotos (acuarela/propia) y para fondos por código
  // siempre-oscuros (relieve de pizarra), donde el texto va blanco.
  const showScrim = !!imgSet || ALWAYS_DARK_CODE_BG.has(theme);

  // La foto no se pudo cargar (sin conexión y aún no guardada en caché): en vez
  // de un tinte plano, el dibujo del tema debajo del velo (texto sigue blanco).
  const [imgFailed, setImgFailed] = useState(false);
  const onImgFail = useCallback(() => setImgFailed(true), []);

  // Fundido solo cuando el fondo CAMBIA estando ya en pantalla (llega una config
  // nueva del admin), no en cada visita a Inicio: antes todo el fondo entraba
  // desde transparente en 500 ms cada vez.
  const bgKey = `${cfg.ready ? "r" : "w"}|${cfg.bgType(theme)}|${theme}`;
  const shownKey = useRef<string | null>(null);
  const animateIn = shownKey.current !== null && shownKey.current !== bgKey;
  useEffect(() => {
    if (cfg.ready) shownKey.current = bgKey;
  });

  // Aún no se sabe qué fondo eligió el admin: fondo neutro (nunca uno que
  // podría no ser el elegido). Ver `ready` en useVerseCardConfig.
  if (!cfg.ready) {
    return (
      <div className="absolute inset-0 pointer-events-none select-none overflow-hidden rounded-3xl bg-foreground/[0.06] animate-pulse" />
    );
  }

  // Cambia la clave cuando cambia el fondo (p. ej. la caché local era vieja y
  // llega la config nueva del admin): el nuevo entra con un fundido en vez de
  // un salto seco.
  const imgKey = `${type}|${lightSrc ?? ""}|${darkSrc ?? ""}`;
  const tint = SCRIM_TINT[theme] ?? "10,14,22";
  const baseLight = (lightSrc && IMG_AVG[lightSrc]) || tint;
  const baseDark = (darkSrc && IMG_AVG[darkSrc]) || tint;

  return (
    <div
      key={imgKey}
      className={
        "absolute inset-0 pointer-events-none select-none overflow-hidden rounded-3xl" +
        (animateIn ? " animate-in fade-in duration-500" : "")
      }
    >
      {/* Base:
          - Con acuarela/imagen propia → un color plano: el color medio de la
            acuarela (IMG_AVG) o, en imágenes propias, el tinte del tema (NO el
            arte por código). Así, mientras la foto carga, no se asoma el fondo "código"
            de debajo; una vez cargada, se ve SOLO la acuarela. Si la foto falla,
            queda el tinte + el velo, no un dibujo a medias.
          - Sin imagen (fondo "código") → el SVG del tema es el fondo. */}
      {glass ? (
        <BgGlass dark={isDark} />
      ) : imgSet && !imgFailed ? (
        <>
          <div
            className={"absolute inset-0 " + (baseDark !== baseLight ? "dark:hidden" : "")}
            style={{ background: `rgb(${baseLight})` }}
          />
          {baseDark !== baseLight && (
            <div
              className="absolute inset-0 hidden dark:block"
              style={{ background: `rgb(${baseDark})` }}
            />
          )}
        </>
      ) : (
        <Bg dark={isDark} />
      )}

      {lightSrc && (
        <FadeImg
          src={lightSrc}
          className={darkSrc !== lightSrc ? "dark:hidden" : ""}
          onFail={onImgFail}
        />
      )}
      {darkSrc && darkSrc !== lightSrc && (
        <FadeImg src={darkSrc} className="hidden dark:block" onFail={onImgFail} />
      )}

      {showScrim && (
        <div className="absolute inset-0" style={{ background: imageScrim(theme, cfg.scrim) }} />
      )}
    </div>
  );
}
