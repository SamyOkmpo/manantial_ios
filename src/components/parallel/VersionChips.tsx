// Lectura paralela: fila de chips con las versiones abiertas + "Añadir". Es la
// MISMA en Columnas e Intercalado. En Columnas (móvil) hace de pestañas del
// carrusel: el chip de la columna visible lleva el filo de su color.
import { ChevronDown, Plus } from "lucide-react";
import { hexToRgba } from "@/lib/version-colors";

export type VersionChipItem = {
  key: string;
  short: string;
  hex: string;
  /** Columna visible del carrusel (filo de su color). */
  active: boolean;
  /** Referencia corta ("Gn 1") si la columna va por otro capítulo. */
  sub?: string;
};

export function VersionChips({
  items,
  onTap,
  onAdd,
}: {
  items: VersionChipItem[];
  onTap: (index: number) => void;
  /** Sin "Añadir" cuando ya no caben más columnas. */
  onAdd?: () => void;
}) {
  return (
    <div className="flex items-center gap-1.5 px-3 pb-2 overflow-x-auto [scrollbar-width:none]">
      {items.map((c, i) => (
        <button
          key={c.key}
          onClick={() => onTap(i)}
          aria-current={c.active ? "true" : undefined}
          aria-label={c.active ? `Opciones de ${c.short}` : `Ver ${c.short}`}
          className="flex items-center gap-1 shrink-0 rounded-full pl-1.5 pr-2 py-1 ring-1 ring-border/60 active:scale-95 transition"
          style={
            c.active
              ? { boxShadow: `inset 0 0 0 1.5px ${c.hex}`, backgroundColor: hexToRgba(c.hex, 0.08) }
              : undefined
          }
        >
          <span className="size-2.5 rounded-full" style={{ backgroundColor: c.hex }} />
          <span className="text-2xs uppercase tracking-label font-bold" style={{ color: c.hex }}>
            {c.short}
          </span>
          {c.sub && <span className="text-2xs font-medium text-muted-foreground">· {c.sub}</span>}
          <ChevronDown className="size-3 text-muted-foreground" />
        </button>
      ))}
      {onAdd && (
        <button
          onClick={onAdd}
          aria-label="Añadir versión"
          className="flex items-center gap-1 shrink-0 rounded-full px-2 py-1 ring-1 ring-dashed ring-border text-muted-foreground hover:text-primary hover:ring-primary/50 active:scale-95 transition"
        >
          <Plus className="size-3.5" />
          <span className="text-caption font-semibold">Añadir</span>
        </button>
      )}
    </div>
  );
}
