import { useId } from "react";

/**
 * Paloma de la gracia (con ramita de olivo, Génesis 8:11). Sustituye al emoji
 * 🕊️, que cambia de dibujo en cada sistema y se veía plano junto al resto.
 * `muted` = ficha vacía (gracia aún no ganada).
 */
export function GraceDove({
  size = 20,
  muted = false,
  className,
}: {
  size?: number;
  muted?: boolean;
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  const g = `dove-${id}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden="true"
      className={className}
      style={muted ? { opacity: 0.3, filter: "grayscale(1)" } : undefined}
    >
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#cfdcf4" />
        </linearGradient>
      </defs>
      <g stroke="#4f78b8" strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round">
        <path d="M3.5 31.5 L13.5 27 L12.5 34.5 Z" fill={`url(#${g})`} />
        <path
          d="M11.5 28 C15 22.5 25 21.5 31.5 23.5 C36 25 38.5 28.5 36 31.5 C31.5 36.5 17.5 36.5 11.5 31.5 Z"
          fill={`url(#${g})`}
        />
        <path d="M15.5 27 C15 17 21.5 9.5 31 6 C30.5 13 28.5 19.5 24.5 26 Z" fill={`url(#${g})`} />
        <path d="M20 23 C21 17.5 24 13 28 10" fill="none" opacity={0.55} />
        <circle cx="34.5" cy="21.5" r="4.6" fill={`url(#${g})`} />
        <path d="M38.8 20.6 L43 21.6 L38.8 22.9 Z" fill="#f2a43a" stroke="#d9852a" />
        <path d="M42.5 22 C44 24.5 45 26.5 45.5 29" fill="none" stroke="#5d9a4a" />
      </g>
      <ellipse
        cx="43.2"
        cy="25.4"
        rx="2.4"
        ry="1.1"
        transform="rotate(50 43.2 25.4)"
        fill="#6fae58"
      />
      <ellipse cx="46" cy="27.6" rx="2.2" ry="1" transform="rotate(-30 46 27.6)" fill="#6fae58" />
      <circle cx="35.6" cy="20.6" r="0.95" fill="#2a3f63" />
    </svg>
  );
}

/** Ficha en relieve con la paloma (reserva de gracia). */
export function GraceToken({
  filled,
  size = 30,
  fly = false,
}: {
  filled: boolean;
  size?: number;
  fly?: boolean;
}) {
  return (
    <span
      className={"grace-token" + (filled ? "" : " is-empty") + (fly ? " grace-fly" : "")}
      style={{ width: size, height: size }}
    >
      <GraceDove size={Math.round(size * 0.72)} muted={!filled} />
    </span>
  );
}
