// Lectura paralela: hoja para elegir y ordenar las versiones (columnas).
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
  horizontalListSortingStrategy,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Globe, BookOpen, Check, Trash2, GripHorizontal } from "lucide-react";
import { useSheetExit } from "@/hooks/useSheetExit";
import { BottomSheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";
import { hexToRgba, badgeStyle, LANG_LABELS } from "@/lib/version-colors";
import { type BibleVersionId, type LanguageId } from "@/lib/bible";
import { type MergedVersion } from "@/hooks/useBibleVersionsConfig";
import { versionColor } from "@/lib/parallel-reading";

// ── Chip de columna reordenable (arrastrar para acomodar) ────────────────────
function SortableColumnChip({
  id,
  version,
  hex,
}: {
  id: string;
  version: MergedVersion;
  hex: string;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });
  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
        zIndex: isDragging ? 10 : undefined,
      }}
      {...attributes}
      {...listeners}
      className="touch-none flex items-center gap-1.5 shrink-0 rounded-full pl-2 pr-2.5 py-1.5 ring-1 ring-border/60 bg-card cursor-grab active:cursor-grabbing select-none"
    >
      <GripHorizontal className="size-3.5 text-muted-foreground/50" />
      <span className="size-2.5 rounded-full" style={{ backgroundColor: hex }} />
      <span className="text-2xs uppercase tracking-label font-bold" style={{ color: hex }}>
        {version.short}
      </span>
    </div>
  );
}

// ── Selector de VERSIÓN por columna ──────────────────────────────────────────
// Hoja inferior estilo iOS (asa, deslizable para cerrar) para ELEGIR qué versión
// va en una columna — en vez de solo "activar/desactivar" en una lista global.
// Sirve tanto para reemplazar la versión de una columna existente como para
// elegir la de una nueva. En modo reemplazar añade acciones de gestión de la
// columna (mover, abrir en el lector, quitar), para que administrar y acomodar
// las columnas quede todo en un mismo sitio.
export function VersionChooserSheet({
  pool,
  language,
  crossLang,
  onToggleCrossLang,
  currentId,
  usedIds,
  userColors,
  onSetColor,
  primaryVersion,
  columns,
  onReorder,
  canRemove,
  onPick,
  onRemove,
  onOpenInReader,
  onClose,
}: {
  pool: MergedVersion[];
  language: LanguageId;
  crossLang: boolean;
  onToggleCrossLang: () => void;
  /** Versión actual de la columna (modo reemplazar) o null (modo añadir). */
  currentId: BibleVersionId | null;
  /** Versiones abiertas en OTRAS columnas (se pueden repetir; solo se avisa). */
  usedIds: BibleVersionId[];
  userColors: Record<string, string>;
  /** Personaliza el color de una versión (compartido con Comparar). */
  onSetColor: (id: string, hex: string) => void;
  primaryVersion: BibleVersionId;
  /** Columnas actuales en orden, con su clave (una versión puede repetirse). */
  columns: Array<{ key: string; meta: MergedVersion }>;
  /** Nuevo orden de columnas (claves) tras arrastrar. */
  onReorder: (keys: string[]) => void;
  canRemove: boolean;
  onPick: (id: BibleVersionId) => void;
  onRemove?: () => void;
  onOpenInReader?: () => void;
  onClose: () => void;
}) {
  // Reordenar columnas arrastrando (mismo stack @dnd-kit que Comparar). Con
  // TouchSensor de retardo, arrastrar reordena y un toque rápido no interfiere.
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  );
  function handleReorderEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const keys = columns.map((c) => c.key);
    const oi = keys.indexOf(String(active.id));
    const ni = keys.indexOf(String(over.id));
    if (oi < 0 || ni < 0) return;
    onReorder(arrayMove(keys, oi, ni));
  }
  // Agrupación por idioma (el idioma actual primero), igual que el panel de
  // ajustes.
  const langGroups: Array<{ lang: string; versions: MergedVersion[] }> = crossLang
    ? [
        { lang: language, versions: pool.filter((v) => v.language === language) },
        ...Object.entries(
          pool
            .filter((v) => v.language !== language)
            .reduce<Record<string, MergedVersion[]>>((acc, v) => {
              (acc[v.language] ??= []).push(v);
              return acc;
            }, {}),
        ).map(([lang, versions]) => ({ lang, versions })),
      ]
    : [{ lang: language, versions: pool }];

  // Hoja común: velo, asa arrastrable (asa + cabecera) y salida animada.
  const sheet = useSheetExit(onClose);

  const showManage = currentId != null;

  return (
    <BottomSheet
      sheet={sheet}
      zIndex="z-[100]"
      maxWidth="sm:max-w-[520px]"
      label={showManage ? "Elegir versión de la columna" : "Añadir versión"}
      className="h-[85dvh] sm:h-auto sm:max-h-[80dvh] sm:mb-6 sm:rounded-3xl bg-card rounded-t-3xl overflow-hidden shadow-2xl"
      style={{ paddingBottom: "max(env(safe-area-inset-bottom), 0.4rem)" }}
    >
      {/* Asa + cabecera = zona de arrastre para cerrar. */}
      <div className="shrink-0" {...sheet.grabProps}>
        <SheetGrabber />
        <div className="flex items-center gap-2 px-4 pt-1 pb-2.5">
          <span className="flex-1 text-callout font-semibold truncate">
            {showManage ? "Elegir versión" : "Añadir versión"}
          </span>
          <SheetClose />
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-1 pb-4">
        {/* Otros idiomas — para llegar a EN/HE/EL sin salir del selector. */}
        <div className="flex items-center gap-3 p-3 rounded-2xl bg-muted/20 ring-1 ring-border mb-3">
          <div className={"p-2 rounded-xl " + (crossLang ? "bg-primary/15" : "bg-muted")}>
            <Globe className={"size-4 " + (crossLang ? "text-primary" : "text-muted-foreground")} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-footnote font-medium text-foreground">Otros idiomas</p>
            <p className="text-caption text-muted-foreground leading-tight">
              Inglés, hebreo y griego
            </p>
          </div>
          <button
            role="switch"
            aria-checked={crossLang}
            aria-label="Otros idiomas"
            onClick={onToggleCrossLang}
            className={
              "relative w-[38px] h-[22px] rounded-full shrink-0 transition-colors " +
              (crossLang ? "bg-primary" : "bg-muted-foreground/25")
            }
          >
            <span
              className={
                "absolute top-[2px] left-[2px] size-[18px] rounded-full bg-white shadow transition-transform " +
                (crossLang ? "translate-x-[16px]" : "translate-x-0")
              }
            />
          </button>
        </div>

        {/* Acomodar columnas: arrastra los chips para cambiar su orden. */}
        {columns.length > 1 && (
          <div className="mb-3">
            <p className="text-caption text-muted-foreground/70 mb-1.5">
              Arrastra para acomodar el orden de las columnas
            </p>
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleReorderEnd}
            >
              <SortableContext
                items={columns.map((c) => c.key)}
                strategy={horizontalListSortingStrategy}
              >
                <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
                  {columns.map((c) => (
                    <SortableColumnChip
                      key={c.key}
                      id={c.key}
                      version={c.meta}
                      hex={versionColor(c.meta.id, userColors)}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          </div>
        )}

        {langGroups.map(({ lang, versions }, gi) => (
          <div key={lang}>
            {crossLang && (
              <div className="flex items-center gap-2.5 py-1.5">
                <div className="h-px flex-1 bg-primary/25" />
                <span className="text-caption text-primary uppercase tracking-widest font-bold shrink-0">
                  {LANG_LABELS[lang] ?? lang}
                </span>
                <div className="h-px flex-1 bg-primary/25" />
              </div>
            )}
            <div className={crossLang && gi > 0 ? "mt-1 space-y-1.5" : "space-y-1.5 mb-1"}>
              {versions.map((v) => {
                const hex = versionColor(v.id, userColors);
                const isCurrent = v.id === currentId;
                // Ya está en OTRA columna: se puede repetir (p. ej. para leer
                // otro capítulo en la misma versión); solo se avisa.
                const usedElsewhere = !isCurrent && usedIds.includes(v.id);
                const isPrimary = v.id === primaryVersion;
                return (
                  <div
                    key={v.id}
                    className={
                      "w-full flex items-center gap-2.5 py-2 px-3 rounded-2xl transition-colors ring-1 " +
                      (isCurrent ? "ring-primary/40 bg-primary/5" : "ring-border/50")
                    }
                  >
                    {/* Círculo de color EDITABLE (toca para personalizar). */}
                    <label
                      aria-label={`Color de ${v.short}`}
                      title="Personalizar color"
                      className="relative shrink-0 cursor-pointer active:scale-90 transition-transform"
                      style={{
                        width: 17,
                        height: 17,
                        borderRadius: "50%",
                        backgroundColor: hex,
                        boxShadow: `0 0 0 2px ${hexToRgba(hex, 0.35)}`,
                      }}
                    >
                      <input
                        type="color"
                        value={hex}
                        onChange={(e) => onSetColor(v.id, e.target.value)}
                        className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
                      />
                    </label>

                    <button
                      onClick={() => onPick(v.id)}
                      aria-current={isCurrent ? "true" : undefined}
                      className="flex-1 min-w-0 flex items-center gap-2.5 text-left py-0.5 active:scale-[0.99] transition-transform"
                    >
                      <span
                        className="text-micro uppercase tracking-label px-2 py-0.5 rounded-full font-bold shrink-0"
                        style={badgeStyle(hex)}
                      >
                        {v.short}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-footnote text-foreground truncate">
                          {v.label}
                          {isPrimary && (
                            <span className="ml-1.5 text-2xs text-primary font-medium">
                              · actual
                            </span>
                          )}
                        </span>
                        {(v.sub || usedElsewhere) && (
                          <span
                            className={
                              "block text-caption truncate " +
                              (usedElsewhere ? "text-primary/80" : "text-muted-foreground/60")
                            }
                          >
                            {usedElsewhere ? "También en otra columna" : v.sub}
                          </span>
                        )}
                      </span>
                      {isCurrent && <Check className="size-4 text-primary shrink-0" />}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Acciones de la versión elegida (solo al reemplazar): abrir, quitar. */}
      {showManage && (
        <div className="shrink-0 border-t border-border/40 px-4 pt-2.5 pb-1 flex items-center gap-2">
          {onOpenInReader && (
            <button
              onClick={onOpenInReader}
              className="flex items-center gap-1.5 h-9 px-3 rounded-xl bg-muted/60 text-foreground hover:bg-muted transition active:scale-95 text-label font-semibold"
            >
              <BookOpen className="size-4" /> Abrir en el lector
            </button>
          )}
          {onRemove && canRemove && (
            <button
              onClick={onRemove}
              className="ml-auto flex items-center gap-1.5 h-9 px-3 rounded-xl bg-destructive/10 text-destructive hover:bg-destructive/20 transition active:scale-95 text-label font-semibold"
            >
              <Trash2 className="size-4" /> Quitar
            </button>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
