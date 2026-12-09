// Lectura paralela: hoja de ajustes (vista, tamaño de letra y "Recordar"). Se abre desde el
// icono de ajustes o tocando el modo bajo el título. Mismos controles que antes
// estaban fijos en la cabecera, para dejarla solo con título y versiones.
import { Columns2, Rows3, Minus, Plus, History } from "lucide-react";
import { useSheetExit } from "@/hooks/useSheetExit";
import { Segmented } from "@/components/ui/segmented";
import { BottomSheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";
import { PARALLEL_FONT_MIN, PARALLEL_FONT_MAX, type ParallelMode } from "@/lib/parallel-reading";

export function ParallelSettingsSheet({
  mode,
  onChangeMode,
  fontSize,
  onChangeFont,
  remember,
  onToggleRemember,
  onClose,
}: {
  mode: ParallelMode;
  onChangeMode: (mode: ParallelMode) => void;
  fontSize: number;
  onChangeFont: (delta: number) => void;
  /** "Recordar dónde iba cada columna" (apagado por defecto). */
  remember: boolean;
  onToggleRemember: () => void;
  onClose: () => void;
}) {
  const sheet = useSheetExit(onClose);
  return (
    <BottomSheet
      sheet={sheet}
      zIndex="z-[100]"
      maxWidth="sm:max-w-[520px]"
      label="Ajustes de la lectura paralela"
      className="sm:mb-6 sm:rounded-3xl bg-card rounded-t-3xl overflow-hidden shadow-2xl"
      style={{ paddingBottom: "max(env(safe-area-inset-bottom), 1rem)" }}
    >
      <SheetGrabber />
      <div className="flex items-center gap-2 px-4 pt-1 pb-2.5">
        <span className="flex-1 text-callout font-semibold">Ajustes</span>
        <SheetClose />
      </div>

      <div className="px-4 pb-2 space-y-4">
        <div>
          <p className="text-label font-semibold text-muted-foreground mb-1.5">Vista</p>
          <Segmented
            label="Vista"
            value={mode}
            onChange={onChangeMode}
            options={[
              { id: "columns", label: "Columnas", icon: <Columns2 className="size-3.5" /> },
              { id: "interlinear", label: "Intercalado", icon: <Rows3 className="size-3.5" /> },
            ]}
          />
          <p className="text-caption text-muted-foreground/80 mt-1.5 leading-snug">
            {mode === "columns"
              ? "Cada versión en su columna; cada una puede ir a otro capítulo."
              : "Versículo por versículo, todas las versiones en el mismo capítulo."}
          </p>
        </div>

        <div>
          <p className="text-label font-semibold text-muted-foreground mb-1.5">Tamaño de letra</p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => onChangeFont(-1)}
              disabled={fontSize <= PARALLEL_FONT_MIN}
              aria-label="Reducir letra"
              className="grid place-items-center h-10 w-12 rounded-xl bg-muted/60 text-foreground hover:bg-muted transition active:scale-95 disabled:opacity-40"
            >
              <Minus className="size-4" />
            </button>
            <span className="flex-1 text-center text-body-sm font-semibold tabular-nums">
              {fontSize}
            </span>
            <button
              onClick={() => onChangeFont(1)}
              disabled={fontSize >= PARALLEL_FONT_MAX}
              aria-label="Aumentar letra"
              className="grid place-items-center h-10 w-12 rounded-xl bg-muted/60 text-foreground hover:bg-muted transition active:scale-95 disabled:opacity-40"
            >
              <Plus className="size-4" />
            </button>
          </div>
        </div>

        {/* Mismo interruptor que "Otros idiomas" en el selector de versiones. */}
        <div className="flex items-center gap-3 p-3 rounded-2xl bg-muted/20 ring-1 ring-border">
          <div className={"p-2 rounded-xl " + (remember ? "bg-primary/15" : "bg-muted")}>
            <History
              className={"size-4 " + (remember ? "text-primary" : "text-muted-foreground")}
            />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-footnote font-medium text-foreground">
              Recordar dónde iba cada columna
            </p>
            <p className="text-caption text-muted-foreground leading-tight">
              {remember
                ? "Al volver, cada columna sigue en su libro y capítulo, aunque cierres la app."
                : "Al abrirla desde otro capítulo, las columnas empiezan en el del lector."}
            </p>
          </div>
          <button
            role="switch"
            aria-checked={remember}
            aria-label="Recordar dónde iba cada columna"
            onClick={onToggleRemember}
            className={
              "relative w-[38px] h-[22px] rounded-full shrink-0 transition-colors " +
              (remember ? "bg-primary" : "bg-muted-foreground/25")
            }
          >
            <span
              className={
                "absolute top-[2px] left-[2px] size-[18px] rounded-full bg-white shadow transition-transform " +
                (remember ? "translate-x-[16px]" : "translate-x-0")
              }
            />
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}
