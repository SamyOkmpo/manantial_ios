import { useRef, type ChangeEvent } from "react";
import { Check, Star, Trash2, Upload } from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useSheetExit } from "@/hooks/useSheetExit";
import { BottomSheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";
import {
  READER_FONTS,
  READER_SIZE_MAX,
  READER_SIZE_MIN,
  resolveReaderFontStack,
} from "@/lib/themes";
import { addCustomFontFromFile, removeCustomFont } from "@/lib/custom-fonts";

// Ajustes de lectura del lector (tamaño, modo de lectura y tipografía). Lee y
// escribe las preferencias directamente del ThemeProvider, así que el lector
// solo tiene que abrirlo y cerrarlo. Se monta solo mientras está abierto.

// Divisor de sección estilo "otros idiomas" de Lectura paralela: etiqueta
// centrada en color primario con una línea a cada lado.
function SettingsDivider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2.5 py-1.5">
      <div className="h-px flex-1 bg-primary/25" />
      <span className="text-caption text-primary uppercase tracking-widest font-bold shrink-0">
        {label}
      </span>
      <div className="h-px flex-1 bg-primary/25" />
    </div>
  );
}

// Fila de una fuente incluida (integrada), reutilizada en Favoritas y Todas.
function BuiltinFontRow({
  label,
  sub,
  stack,
  active,
  isFav,
  onSelect,
  onToggleFav,
}: {
  label: string;
  sub: string;
  stack: string;
  active: boolean;
  isFav: boolean;
  onSelect: () => void;
  onToggleFav: () => void;
}) {
  return (
    <button
      onClick={onSelect}
      // Ficha en relieve; la activa, con filo primario (como en el selector).
      data-state={active ? "current" : undefined}
      className="raised w-full p-3 rounded-2xl flex items-center gap-2 text-left"
    >
      <div className="flex-1 min-w-0">
        <div className="text-base text-foreground truncate" style={{ fontFamily: stack }}>
          {label} — Aa Bb Cc
        </div>
        <div className="text-2xs text-muted-foreground truncate">{sub}</div>
      </div>
      <span
        role="button"
        tabIndex={0}
        onClick={(e) => {
          e.stopPropagation();
          onToggleFav();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.stopPropagation();
            e.preventDefault();
            onToggleFav();
          }
        }}
        className="p-1.5 rounded-full hover:bg-muted shrink-0 cursor-pointer"
        aria-label="Marcar como favorita"
      >
        <Star
          className={
            "size-3.5 " + (isFav ? "fill-primary text-primary" : "text-muted-foreground/40")
          }
        />
      </span>
      {active && <Check className="size-4 text-primary shrink-0" />}
    </button>
  );
}

export function ReaderSettingsSheet({ onClose }: { onClose: () => void }) {
  // Cierre animado (la hoja baja y el velo se apaga) en vez de un corte seco.
  const sheet = useSheetExit(onClose);
  const { dismiss } = sheet;
  const {
    readerFont,
    readerSize,
    verseLayout,
    setReaderFont,
    setReaderSize,
    setVerseLayout,
    redLetters,
    setRedLetters,
    customFonts,
    refreshCustomFonts,
    fontFavorites,
    toggleFontFav,
  } = useTheme();
  const fontStack = resolveReaderFontStack(readerFont, customFonts);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function handleFontUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const font = await addCustomFontFromFile(file);
      refreshCustomFonts();
      setReaderFont(font.id as any);
    } catch (err: any) {
      alert(err?.message ?? "No se pudo añadir la fuente");
    }
  }

  function handleRemoveCustomFont(id: string) {
    removeCustomFont(id);
    if (readerFont === id) setReaderFont(READER_FONTS[0].id);
    refreshCustomFonts();
  }

  return (
    // Hoja de VIDRIO, como el selector de libros: .glass-surface hace que los
    // bg-card de dentro tomen el material de la pestaña Biblia. max-h en dvh +
    // cuerpo desplazable: en pantallas bajas la parte de arriba se salía.
    <BottomSheet
      sheet={sheet}
      label="Ajustes de lectura"
      className="glass-surface verse-sheet sheet-solid max-h-[88dvh] overflow-hidden"
      style={{ maxHeight: "90dvh" }}
    >
      <SheetGrabber />
      <div className="flex items-center justify-between px-5 pb-3 shrink-0">
        <span className="text-caption uppercase tracking-eyebrow text-primary">
          Ajustes de lectura
        </span>
        <SheetClose />
      </div>

      <div
        className="flex-1 overflow-y-auto overscroll-contain px-5"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom), 1.25rem)" }}
      >
        <div className="mb-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-foreground">Tamaño del texto</span>
            <span className="text-xs tabular-nums text-muted-foreground">{readerSize}px</span>
          </div>
          {/* Botones − / + además del slider: en algunos Android arrastrar
                el tirador del slider no funcionaba (el gesto se interpretaba
                como scroll); tocar los botones siempre funciona y es más
                intuitivo. La "A" pequeña reduce y la grande aumenta. */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setReaderSize(Math.max(READER_SIZE_MIN, readerSize - 1))}
              disabled={readerSize <= READER_SIZE_MIN}
              aria-label="Reducir tamaño del texto"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-card ring-1 ring-border/60 text-foreground transition active:scale-95 disabled:opacity-40"
            >
              <span className="font-semibold leading-none" style={{ fontSize: 13 }}>
                A
              </span>
            </button>
            <Slider
              className="flex-1"
              value={[readerSize]}
              min={READER_SIZE_MIN}
              max={READER_SIZE_MAX}
              step={1}
              onValueChange={(v) => setReaderSize(v[0])}
            />
            <button
              type="button"
              onClick={() => setReaderSize(Math.min(READER_SIZE_MAX, readerSize + 1))}
              disabled={readerSize >= READER_SIZE_MAX}
              aria-label="Aumentar tamaño del texto"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-card ring-1 ring-border/60 text-foreground transition active:scale-95 disabled:opacity-40"
            >
              <span className="font-semibold leading-none" style={{ fontSize: 22 }}>
                A
              </span>
            </button>
          </div>
          <div
            className="mt-3 p-3 rounded-xl bg-card ring-1 ring-border/60 text-foreground leading-snug"
            style={{ fontFamily: fontStack, fontSize: `${readerSize}px` }}
          >
            En el principio creó Dios los cielos y la tierra.
          </div>
        </div>

        <div className="mb-5">
          <div className="mb-2 text-xs font-medium text-foreground">Modo de lectura</div>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: "flowing", label: "Lectura", sub: "Fluido, como un libro" },
                { id: "paragraph", label: "Estudio", sub: "Un versículo por renglón" },
              ] as const
            ).map((opt) => {
              const active = verseLayout === opt.id;
              return (
                <button
                  key={opt.id}
                  onClick={() => setVerseLayout(opt.id)}
                  aria-pressed={active}
                  // Activa: ficha en relieve con filo primario (como el libro
                  // que se lee en el selector), no un velo lechoso.
                  data-state={active ? "current" : undefined}
                  className="raised p-3 rounded-2xl text-left"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-foreground">{opt.label}</span>
                    {active && <Check className="size-4 text-primary shrink-0" />}
                  </div>
                  <div className="text-2xs text-muted-foreground mt-0.5">{opt.sub}</div>
                </button>
              );
            })}
          </div>
        </div>

        <label className="mb-5 flex items-center gap-3 p-3 rounded-2xl bg-card ring-1 ring-border/60 cursor-pointer">
          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium text-foreground">
              Palabras de Jesús <span style={{ color: "var(--jesus-words)" }}>en rojo</span>
            </div>
            <div className="text-2xs text-muted-foreground mt-0.5">
              En las versiones con internet que las marcan (p. ej. NBLA, NVI)
            </div>
          </div>
          <Switch checked={redLetters} onCheckedChange={setRedLetters} />
        </label>

        <div className="mb-1 text-xs font-medium text-foreground">Tipografía</div>
        {/* Sin scroll propio: ahora todo el panel se desplaza, así se evita el
            doble scroll anidado y que la lista "atrape" el gesto. */}
        <div className="space-y-2 -mx-1 px-1 py-1">
          {(() => {
            const builtinFavs = fontFavorites
              .map((id) => READER_FONTS.find((f) => f.id === id))
              .filter((f): f is (typeof READER_FONTS)[number] => !!f);
            const builtinRest = READER_FONTS.filter((f) => !fontFavorites.includes(f.id));
            const restLabel = builtinFavs.length > 0 ? "Todas" : "Incluidas";
            const showRestDivider = builtinFavs.length > 0 || customFonts.length > 0;
            return (
              <>
                {/* Fuentes personalizadas del usuario */}
                {customFonts.length > 0 && <SettingsDivider label="Personalizadas" />}
                {customFonts.map((f) => {
                  const active = f.id === readerFont;
                  const isFav = fontFavorites.includes(f.id);
                  return (
                    <div
                      key={f.id}
                      data-state={active ? "current" : undefined}
                      className="raised w-full p-3 rounded-2xl flex items-center gap-2"
                    >
                      <button
                        onClick={() => setReaderFont(f.id)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <div
                          className="text-base text-foreground truncate"
                          style={{ fontFamily: `"${f.family}", Georgia, serif` }}
                        >
                          {f.label} — Aa Bb Cc
                        </div>
                        <div className="text-2xs text-muted-foreground truncate">
                          Fuente personalizada
                        </div>
                      </button>
                      <button
                        onClick={() => toggleFontFav(f.id)}
                        className="p-1.5 rounded-full hover:bg-muted shrink-0"
                        aria-label="Favorito"
                      >
                        <Star
                          className={
                            "size-3.5 " +
                            (isFav ? "fill-primary text-primary" : "text-muted-foreground/40")
                          }
                        />
                      </button>
                      {active && <Check className="size-4 text-primary shrink-0" />}
                      <button
                        onClick={() => handleRemoveCustomFont(f.id)}
                        className="p-1.5 rounded-full text-muted-foreground hover:text-destructive hover:bg-muted shrink-0"
                        aria-label="Eliminar fuente"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  );
                })}

                {/* Favoritas (integradas) */}
                {builtinFavs.length > 0 && <SettingsDivider label="Favoritas" />}
                {builtinFavs.map((f) => (
                  <BuiltinFontRow
                    key={f.id}
                    label={f.label}
                    sub={f.sub}
                    stack={f.stack}
                    active={f.id === readerFont}
                    isFav
                    onSelect={() => setReaderFont(f.id)}
                    onToggleFav={() => toggleFontFav(f.id)}
                  />
                ))}

                {/* Resto de fuentes integradas */}
                {showRestDivider && builtinRest.length > 0 && <SettingsDivider label={restLabel} />}
                {builtinRest.map((f) => (
                  <BuiltinFontRow
                    key={f.id}
                    label={f.label}
                    sub={f.sub}
                    stack={f.stack}
                    active={f.id === readerFont}
                    isFav={false}
                    onSelect={() => setReaderFont(f.id)}
                    onToggleFav={() => toggleFontFav(f.id)}
                  />
                ))}
              </>
            );
          })()}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".woff2,.woff,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf"
          className="hidden"
          onChange={handleFontUpload}
        />
        <button
          onClick={() => fileInputRef.current?.click()}
          className="mt-3 w-full h-11 rounded-2xl border border-dashed border-foreground/20 bg-foreground/[0.03] text-sm text-foreground/80 active:bg-foreground/[0.06] transition flex items-center justify-center gap-2"
        >
          <Upload className="size-4" />
          Subir tu propia fuente
        </button>
        <p className="mt-2 text-2xs text-muted-foreground text-center">
          Formatos: .woff2, .woff, .ttf, .otf · máx 5MB
        </p>
      </div>
    </BottomSheet>
  );
}
