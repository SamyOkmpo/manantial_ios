import type { CSSProperties, ReactNode } from "react";

// Segmentado COMÚN (pestañas de una sola elección): carril hundido + opción
// elegida en relieve, como una tecla (`.seg-track` / `.seg-btn` en styles.css).
// Es el control de AT/NT del selector de libros, generalizado. Sustituye a las
// pestañas de «vidrio lechoso» (`.glass-pill`) de Explorar, Logros, Guardados,
// el modo del Perfil y las hojas de compartir.
//   · size "sm" (h-8) · "md" (h-[34px]) · "tall" (icono encima del texto)
//   · el icono de la elegida toma el color primario; el texto, el del cuerpo.
//   · TODAS las opciones miden lo mismo (basis-0 + min-w-0): la lámina
//     `.seg-ind` se coloca por índice; un texto largo que ensanchaba su botón
//     la dejaba descuadrada y desbordaba (admin → Contenido diario). Un texto
//     que no cabe se corta con «…»: usar nombres cortos.

/** Lámina que se desliza bajo la opción elegida (`.seg-ind`). Va como PRIMER
 *  hijo de un `.seg-track` con botones `.seg-btn` (p-1, gap-0.5). Solo
 *  transform: animarla no repinta. */
export function SegIndicator({ index, count }: { index: number; count: number }) {
  if (index < 0) return null;
  return (
    <span
      className="seg-ind"
      aria-hidden="true"
      style={{ "--i": index, "--n": count } as CSSProperties}
    />
  );
}

export type SegmentedOption<T extends string> = {
  id: T;
  label: ReactNode;
  icon?: ReactNode;
  /** Contador opcional (placa pequeña, azul en la elegida). */
  count?: number;
  ariaLabel?: string;
};

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  label,
  className = "",
}: {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (id: T) => void;
  size?: "sm" | "md" | "tall";
  /** Nombre accesible del grupo. */
  label?: string;
  className?: string;
}) {
  const btn =
    size === "tall"
      ? "min-w-0 flex-col gap-1 py-2 px-1 text-caption"
      : size === "sm"
        ? "h-8 px-2 text-caption"
        : "h-[34px] px-2.5 text-label";
  return (
    <div
      className={`seg-track flex gap-0.5 p-1 rounded-2xl ${className}`}
      role="group"
      aria-label={label}
    >
      <SegIndicator index={options.findIndex((o) => o.id === value)} count={options.length} />
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          aria-pressed={value === o.id}
          aria-label={o.ariaLabel}
          className={`seg-btn flex-1 basis-0 min-w-0 inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold tracking-[0.005em] ${btn}`}
        >
          {o.icon}
          <span className="min-w-0 truncate">{o.label}</span>
          {o.count != null && <span className="seg-count">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}
