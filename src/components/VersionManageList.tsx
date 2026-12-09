// ── Gestión de versiones (activar/desactivar + reordenar arrastrando) ─────────
// Lista editable que se usa dentro del selector principal. Reordena con @dnd-kit
// (mismo stack que Comparar), activa/desactiva versiones (ocultarlas en TODAS
// las superficies) y deja tocar el color. Persiste vía callbacks del padre.
import { GripVertical } from "lucide-react";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { BibleVersionId } from "@/lib/bible";
import type { MergedVersion } from "@/hooks/useBibleVersionsConfig";
import { badgeStyle, hexToRgba } from "@/lib/version-colors";
import { versionColor } from "@/lib/parallel-reading";

function Row({
  v,
  hidden,
  userColors,
  onToggle,
  onColor,
}: {
  v: MergedVersion;
  hidden: boolean;
  userColors: Record<string, string>;
  onToggle: () => void;
  onColor: (hex: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: v.id,
  });
  const hex = versionColor(v.id, userColors);
  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : hidden ? 0.55 : 1,
        zIndex: isDragging ? 10 : undefined,
      }}
      className="flex items-center gap-2.5 py-2 px-2.5 rounded-2xl ring-1 ring-border/60 bg-card glass-flat"
    >
      {/* Asa de arrastre */}
      <button
        {...attributes}
        {...listeners}
        aria-label="Arrastrar para ordenar"
        className="touch-none shrink-0 text-muted-foreground/40 hover:text-muted-foreground cursor-grab active:cursor-grabbing"
      >
        <GripVertical className="size-4" />
      </button>

      {/* Color editable */}
      <label
        aria-label={`Color de ${v.short}`}
        className="relative shrink-0 cursor-pointer active:scale-90 transition-transform"
        style={{
          width: 16,
          height: 16,
          borderRadius: 9999,
          backgroundColor: hex,
          boxShadow: `0 0 0 2px ${hexToRgba(hex, 0.35)}`,
        }}
      >
        <input
          type="color"
          value={hex}
          onChange={(e) => onColor(e.target.value)}
          className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
        />
      </label>

      <span
        className="text-micro uppercase tracking-label px-2 py-0.5 rounded-full font-bold shrink-0"
        style={badgeStyle(hex)}
      >
        {v.short}
      </span>

      <div className="flex-1 min-w-0">
        <div className="text-footnote font-medium text-foreground truncate">{v.label}</div>
        {v.sub && <div className="text-caption text-muted-foreground/60 truncate">{v.sub}</div>}
      </div>

      {/* Activar / desactivar (ocultar en todas partes) */}
      <button
        role="switch"
        aria-checked={!hidden}
        aria-label={hidden ? `Activar ${v.short}` : `Desactivar ${v.short}`}
        onClick={onToggle}
        className={
          "relative w-[38px] h-[22px] rounded-full shrink-0 transition-colors " +
          (hidden ? "bg-muted-foreground/25" : "bg-primary")
        }
      >
        <span
          className={
            "absolute top-[2px] left-[2px] size-[18px] rounded-full bg-white shadow transition-transform " +
            (hidden ? "translate-x-0" : "translate-x-[16px]")
          }
        />
      </button>
    </div>
  );
}

export function VersionManageList({
  versions,
  hiddenIds,
  userColors,
  onReorder,
  onToggleHidden,
  onSetColor,
}: {
  /** Todas las versiones del idioma (incl. ocultas), en el orden actual. */
  versions: MergedVersion[];
  hiddenIds: BibleVersionId[];
  userColors: Record<string, string>;
  onReorder: (orderedIds: BibleVersionId[]) => void;
  onToggleHidden: (id: BibleVersionId) => void;
  onSetColor: (id: BibleVersionId, hex: string) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  );
  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const ids = versions.map((v) => v.id);
    const oi = ids.indexOf(active.id as BibleVersionId);
    const ni = ids.indexOf(over.id as BibleVersionId);
    if (oi < 0 || ni < 0) return;
    onReorder(arrayMove(ids, oi, ni));
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={versions.map((v) => v.id)} strategy={verticalListSortingStrategy}>
        <div className="space-y-2">
          {versions.map((v) => (
            <Row
              key={v.id}
              v={v}
              hidden={hiddenIds.includes(v.id)}
              userColors={userColors}
              onToggle={() => onToggleHidden(v.id)}
              onColor={(hex) => onSetColor(v.id, hex)}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}
