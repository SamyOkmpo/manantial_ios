import { CAMINO_STAGES, type CaminoStage } from "@/lib/achievements";

// Dibujos propios de las seis etapas de «Tu camino» (nov. 2026), con el mismo
// trazo y relleno suave que la paloma de la gracia. Sustituyen a los emojis
// (🌱 🌿 🍃 🌳 🌲 🌊): cada sistema los dibuja distinto, el «frondoso» salía
// como un pino y el «Roble junto al río» como una ola. Los colores salen de
// variables (`--cam-*`, en styles.css) para claro y oscuro.
// El emoji de `CAMINO_STAGES` se conserva solo para el TEXTO que se comparte.

const S = {
  stroke: "var(--cam-stroke)",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};
const leaf = { ...S, fill: "var(--cam-leaf)" };
const leaf2 = { ...S, fill: "var(--cam-leaf-2)" };
const trunk = { ...S, fill: "var(--cam-trunk)" };
const soil = { ...S, fill: "var(--cam-soil)" };
const line = { ...S, fill: "none" };
const water = { ...line, stroke: "var(--cam-water)", strokeWidth: 1.8 };
const fruit = { fill: "var(--cam-fruit)" };

const ART = [
  // Semilla
  <>
    <path {...soil} d="M6 37c8-5 28-5 36 0v3H6z" />
    <ellipse {...trunk} cx="24" cy="33" rx="5" ry="3.6" />
    <path {...line} d="M24 29.5V20" />
    <path {...leaf} d="M24 21c-1-5-5-7-9-6.5.5 4.5 4 7 9 6.5z" />
    <path {...leaf2} d="M24 20c.5-5 4-7.500 8.500-7.500 0 4.500-3.500 7.500-8.500 7.500z" />
  </>,
  // Raíz que bebe
  <>
    <path {...line} d="M5 27c9-3 29-3 38 0" />
    <path {...line} d="M24 27c0 5-5 6-8 11M24 27c0 6 0 8 1 13M24 27c0 5 5 6 8 10" />
    <path
      {...S}
      fill="var(--cam-water)"
      d="M36 33c2 2.600 3 4 3 5.500a3 3 0 0 1-6 0c0-1.500 1-2.900 3-5.500z"
    />
    <path {...line} d="M24 27V14" />
    <path {...leaf} d="M24 19c-2-5.500-6.500-7-11-6 1 5 5 7.500 11 6z" />
    <path {...leaf2} d="M24 16c1-5.500 5-8 10-7.500-.5 5-4 8-10 7.500z" />
  </>,
  // Brote verde
  <>
    <path {...line} d="M8 40c7-3 25-3 32 0" />
    <path {...line} d="M24 40V10" />
    <path {...leaf} d="M24 33c-3-5-8-6-12-4.500 1.500 5 6 7 12 4.500z" />
    <path {...leaf2} d="M24 27c3-5 8-6 12-4.500-1.500 5-6 7-12 4.500z" />
    <path {...leaf} d="M24 21c-3-4.500-7-5.500-11-4 1.500 4.500 5.500 6.500 11 4z" />
    <path {...leaf2} d="M24 14c1-4.500 4-7 8-7.500.5 4.500-2.500 7.500-8 7.500z" />
  </>,
  // Árbol joven
  <>
    <path {...line} d="M8 41c7-3 25-3 32 0" />
    <path {...trunk} d="M22 41c.5-6 .5-10 0-15h4c-.5 5-.5 9 0 15z" />
    <circle {...leaf} cx="24" cy="17" r="11" />
    <path {...line} d="M19 15c1.500-2 3.500-3 6-3" />
    <circle {...fruit} cx="28" cy="20" r="1.8" />
  </>,
  // Árbol frondoso
  <>
    <path {...line} d="M6 42c8-3 28-3 36 0" />
    <path {...trunk} d="M20 42c1-6 1-9 0-14h8c-1 5-1 8 0 14z" />
    <path {...leaf2} d="M12 28a8 8 0 0 1-2-13 9 9 0 0 1 14-8 9 9 0 0 1 14 8 8 8 0 0 1-2 13z" />
    <path {...leaf} d="M16 24a6 6 0 0 1 1-10 7 7 0 0 1 13-1 6 6 0 0 1 2 11z" />
    <circle {...fruit} cx="18" cy="20" r="1.8" />
    <circle {...fruit} cx="29" cy="18" r="1.8" />
    <circle {...fruit} cx="24" cy="23" r="1.8" />
  </>,
  // Roble junto al río
  <>
    <path {...trunk} d="M19 35c1.500-5 1.500-7 0-11h10c-1.500 4-1.500 6 0 11z" />
    <path
      {...leaf2}
      d="M9 25a8 8 0 0 1-1-12 9 9 0 0 1 13-7 9 9 0 0 1 16 2 8 8 0 0 1 2 15 6 6 0 0 1-4 2z"
    />
    <path {...leaf} d="M15 21a6 6 0 0 1 1-9 7 7 0 0 1 12-2 6 6 0 0 1 5 9 5 5 0 0 1-3 2z" />
    <path {...line} d="M10 35h28" />
    <path {...water} d="M5 40c3-2 6-2 9 0s6 2 9 0 6-2 9 0 6 2 9 0" />
    <path {...water} d="M9 45c3-2 6-2 9 0s6 2 9 0 6-2 9 0" />
  </>,
];

export function CaminoIcon({
  stage,
  size = 24,
  muted = false,
  className,
}: {
  /** La etapa, o su posición (0–5) en `CAMINO_STAGES`. */
  stage: CaminoStage | number;
  size?: number;
  /** Etapa aún no alcanzada. */
  muted?: boolean;
  className?: string;
}) {
  const i =
    typeof stage === "number" ? stage : CAMINO_STAGES.findIndex((s) => s.name === stage.name);
  const art = ART[Math.min(Math.max(i, 0), ART.length - 1)];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden="true"
      className={className}
      style={muted ? { opacity: 0.32, filter: "grayscale(1)" } : undefined}
    >
      {art}
    </svg>
  );
}
