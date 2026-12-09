import { Minus, Plus } from "lucide-react";
import { Sheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";
import { Segmented } from "@/components/ui/segmented";
import { KeepAwakeRow } from "@/components/reader/KeepAwakeRow";
import {
  DEVO_SIZES,
  devoTextStyle,
  setDevoTextPrefs,
  useDevoTextPrefs,
  type DevoFont,
} from "@/lib/devo-text";

/** «Aa» del devocional: tamaño y tipo de letra + pantalla encendida. */
export function DevoTextSheet({ onClose }: { onClose: () => void }) {
  const prefs = useDevoTextPrefs();
  const max = DEVO_SIZES.length - 1;
  return (
    <Sheet
      onClose={onClose}
      label="Texto del devocional"
      className="glass-surface verse-sheet sheet-solid px-5"
      style={{ paddingBottom: "max(env(safe-area-inset-bottom), 1.25rem)" }}
    >
      <SheetGrabber className="-mx-5" />
      <div className="flex items-center justify-between mb-3">
        <span className="text-caption uppercase tracking-eyebrow text-primary">Texto</span>
        <SheetClose />
      </div>

      {/* Vista previa con el ajuste actual */}
      <p
        className="rounded-2xl bg-foreground/[0.03] ring-1 ring-border/50 px-4 py-3 text-foreground/90"
        style={devoTextStyle(prefs)}
      >
        Cuando el día pesa, la Palabra nos recuerda dónde descansar.
      </p>

      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => setDevoTextPrefs({ size: Math.max(0, prefs.size - 1) })}
          disabled={prefs.size === 0}
          aria-label="Letra más pequeña"
          className="icon-raised size-11 rounded-2xl grid place-items-center text-foreground disabled:opacity-40"
        >
          <Minus className="size-4" />
        </button>
        <div className="flex-1 flex items-center justify-center gap-2" aria-hidden>
          {DEVO_SIZES.map((_, i) => (
            <span
              key={i}
              className={
                "rounded-full transition-colors " +
                (i <= prefs.size ? "bg-primary" : "bg-foreground/15")
              }
              style={{ width: 6 + i * 2, height: 6 + i * 2 }}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={() => setDevoTextPrefs({ size: Math.min(max, prefs.size + 1) })}
          disabled={prefs.size === max}
          aria-label="Letra más grande"
          className="icon-raised size-11 rounded-2xl grid place-items-center text-foreground disabled:opacity-40"
        >
          <Plus className="size-4" />
        </button>
      </div>

      <Segmented<DevoFont>
        className="mt-4"
        label="Tipo de letra"
        value={prefs.font}
        onChange={(font) => setDevoTextPrefs({ font })}
        options={[
          { id: "sans", label: "Moderna" },
          { id: "serif", label: <span style={{ fontFamily: "Lora, Georgia, serif" }}>Libro</span> },
        ]}
      />

      <KeepAwakeRow />
    </Sheet>
  );
}
