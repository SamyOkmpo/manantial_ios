// Pestañas del editor de "Compartir versículo" (Fondo, Texto, Diseño, Formato)
// y sus controles pequeños.
import { useRef, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  X,
  ImageIcon,
  Minus,
  Plus,
  Upload,
  Trash2,
} from "lucide-react";
import { addCustomFontFromFile, removeCustomFont, type CustomFont } from "@/lib/custom-fonts";
import {
  type FontId,
  type AspectRatio,
  type TextAlign,
  type TextPos,
  type Frame,
  type DecoStyle,
  type BgMode,
  type Tab,
  type Cfg,
  GRAD_PRESETS,
  FONTS,
  ASPECT_DIMS,
  GRAD_DIRS,
} from "./canvas";

type FondoTabProps = TabProps & {
  bgImageName: string;
  onBgImageChange: (img: HTMLImageElement, name: string) => void;
};

export function FondoTab({ cfg, update, bgImageName, onBgImageChange }: FondoTabProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = ev.target?.result as string;
      const img = new Image();
      img.onload = () => onBgImageChange(img, file.name);
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-5">
      {/* Mode */}
      <div>
        <SectionLabel>Tipo de fondo</SectionLabel>
        <div className="grid grid-cols-2 gap-2 mt-2">
          {(
            [
              ["preset", "Presets"],
              ["custom", "Degradado"],
              ["solid", "Sólido"],
              ["image", "Foto propia"],
            ] as [BgMode, string][]
          ).map(([m, l]) => (
            <ModeBtn
              key={m}
              active={cfg.bgMode === m}
              onClick={() => {
                if (m === "image") fileInputRef.current?.click();
                else update({ bgMode: m });
              }}
            >
              {l}
            </ModeBtn>
          ))}
        </div>
        {/* Hidden file input */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFileChange}
        />
        {cfg.bgMode === "image" && bgImageName && (
          <p className="text-caption text-muted-foreground mt-2 truncate">{bgImageName}</p>
        )}
      </div>

      {cfg.bgMode === "image" && (
        <div className="space-y-3">
          <div>
            <SectionLabel>Cambiar foto</SectionLabel>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="w-full h-10 rounded-xl chip text-sm text-muted-foreground flex items-center justify-center gap-2 mt-2"
            >
              <ImageIcon className="size-4" /> Elegir imagen de galería
            </button>
          </div>
          <div>
            <SectionLabel>
              Oscurecer foto{" "}
              <span className="text-muted-foreground font-normal normal-case">
                {Math.round(cfg.imgOverlay * 100)}%
              </span>
            </SectionLabel>
            <StepSlider
              value={cfg.imgOverlay}
              min={0}
              max={0.7}
              step={0.05}
              onChange={(v) => update({ imgOverlay: parseFloat(v.toFixed(2)) })}
            />
            <p className="text-2xs text-muted-foreground mt-1">
              Sube si el texto no se lee bien sobre la foto.
            </p>
          </div>
        </div>
      )}

      {/* Gradient presets */}
      {cfg.bgMode === "preset" && (
        <div>
          <SectionLabel>Elige un preset</SectionLabel>
          <div className="grid grid-cols-3 gap-2 mt-2">
            {GRAD_PRESETS.map((p, i) => (
              <button
                key={p.label}
                onClick={() => update({ gradIdx: i })}
                className={`h-14 rounded-xl text-xs font-semibold transition-all relative overflow-hidden ${
                  cfg.gradIdx === i ? "ring-[3px] ring-primary ring-offset-1 scale-[1.03]" : ""
                }`}
                style={{
                  background: `linear-gradient(135deg, ${p.from}, ${p.to})`,
                  color: p.fg,
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Custom gradient */}
      {cfg.bgMode === "custom" && (
        <div className="space-y-3">
          <div className="flex gap-3">
            <div className="flex-1">
              <SectionLabel>Color A</SectionLabel>
              <ColorPicker value={cfg.gradFrom} onChange={(v) => update({ gradFrom: v })} />
            </div>
            <div className="flex-1">
              <SectionLabel>Color B</SectionLabel>
              <ColorPicker value={cfg.gradTo} onChange={(v) => update({ gradTo: v })} />
            </div>
          </div>
          <div
            className="h-12 rounded-xl"
            style={{ background: `linear-gradient(135deg, ${cfg.gradFrom}, ${cfg.gradTo})` }}
          />
        </div>
      )}

      {/* Solid */}
      {cfg.bgMode === "solid" && (
        <div>
          <SectionLabel>Color de fondo</SectionLabel>
          <ColorPicker value={cfg.solidBg} onChange={(v) => update({ solidBg: v })} />
        </div>
      )}

      {/* Gradient direction */}
      {cfg.bgMode !== "solid" && (
        <div>
          <SectionLabel>Dirección del degradado</SectionLabel>
          <div className="flex gap-2 mt-2">
            {GRAD_DIRS.map((d) => (
              <button
                key={d.id}
                onClick={() => update({ gradDir: d.id })}
                title={d.label}
                className={`flex-1 h-10 rounded-xl text-base transition-colors ${
                  cfg.gradDir === d.id ? "chip is-on" : "chip"
                }`}
              >
                {d.symbol}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Tab: Texto ───────────────────────────────────────────────────────────────

export function TextoTab({
  cfg,
  update,
  customFonts,
  onFontUploaded,
  multiVerse,
}: TabProps & {
  customFonts: CustomFont[];
  onFontUploaded: () => void;
  /** Solo con varios versículos tiene sentido el interruptor de números. */
  multiVerse?: boolean;
}) {
  const uploadFontRef = useRef<HTMLInputElement>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const handleFontUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const font = await addCustomFontFromFile(file);
      update({ font: font.family as FontId });
      onFontUploaded();
    } catch (err) {
      console.error("Font upload failed", err);
    }
    e.target.value = "";
  };

  const handleDeleteFont = (font: CustomFont) => {
    removeCustomFont(font.id);
    if (cfg.font === font.family) update({ font: "Lora" });
    onFontUploaded();
    setConfirmDeleteId(null);
  };

  return (
    <div className="space-y-5">
      {/* Font family */}
      <div>
        <SectionLabel>Tipografía</SectionLabel>
        <div className="grid grid-cols-2 gap-2 mt-2">
          {FONTS.map((f) => {
            const [fStyle, fWeight] = f.sample.split(" ");
            return (
              <button
                key={f.id}
                onClick={() => update({ font: f.id })}
                className={`h-12 rounded-xl text-sm px-3 text-left truncate transition-all ${
                  cfg.font === f.id ? "chip is-on" : "chip"
                }`}
                style={{
                  fontFamily: `'${f.id}', serif`,
                  fontStyle: fStyle,
                  fontWeight: fWeight,
                }}
              >
                {f.label} — Versículo
              </button>
            );
          })}
        </div>

        {/* Custom fonts from reader */}
        <div className="mt-3">
          <SectionLabel>Mis fuentes</SectionLabel>
          <div className="grid grid-cols-2 gap-2 mt-2">
            {customFonts.map((f) => (
              <div key={f.family} className="relative group">
                {confirmDeleteId === f.id ? (
                  // Inline confirmation
                  <div className="h-12 rounded-xl bg-destructive/10 ring-2 ring-destructive/50 flex items-center justify-between px-2 gap-1">
                    <span className="text-caption text-destructive font-medium leading-tight">
                      ¿Borrar?
                    </span>
                    <div className="flex gap-1">
                      <button
                        onClick={() => handleDeleteFont(f)}
                        className="px-2 py-1 rounded-lg bg-destructive text-white text-caption font-semibold"
                      >
                        Sí
                      </button>
                      <button
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 rounded-lg bg-muted text-muted-foreground text-caption font-semibold"
                      >
                        No
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => update({ font: f.family as FontId })}
                    className={`w-full h-12 rounded-xl text-sm px-3 text-left truncate transition-all pr-8 ${
                      cfg.font === f.family ? "chip is-on" : "chip"
                    }`}
                    style={{ fontFamily: f.family }}
                  >
                    {f.label}
                  </button>
                )}
                {confirmDeleteId !== f.id && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirmDeleteId(f.id);
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg bg-muted-foreground/10 text-muted-foreground active:bg-destructive/20 active:text-destructive"
                    title="Eliminar fuente"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>
            ))}
            <button
              onClick={() => uploadFontRef.current?.click()}
              className="h-12 rounded-xl text-sm px-3 text-left transition-all chip flex items-center gap-2 text-muted-foreground"
            >
              <Upload className="size-3.5 shrink-0" />
              <span className="truncate">Subir fuente</span>
            </button>
          </div>
          <input
            ref={uploadFontRef}
            type="file"
            accept=".ttf,.otf,.woff,.woff2"
            className="hidden"
            onChange={handleFontUpload}
          />
          <p className="text-2xs text-muted-foreground mt-1.5">
            Las mismas fuentes que usas en el lector. Formatos: TTF, OTF, WOFF.
          </p>
        </div>
      </div>

      {/* Font size */}
      <div>
        <SectionLabel>
          Tamaño{" "}
          <span className="text-muted-foreground font-normal normal-case">
            {Math.round(cfg.fontSizeMult * 100)}%
          </span>
        </SectionLabel>
        <StepSlider
          value={cfg.fontSizeMult}
          min={0.5}
          max={1.5}
          step={0.05}
          onChange={(v) => update({ fontSizeMult: v })}
        />
      </div>

      {/* Style toggles */}
      <div>
        <SectionLabel>Estilo de fuente</SectionLabel>
        <div className="flex gap-2 mt-2">
          <ToggleChip
            active={cfg.italic}
            onClick={() => update({ italic: !cfg.italic })}
            className="italic"
          >
            Itálica
          </ToggleChip>
          <ToggleChip
            active={cfg.bold}
            onClick={() => update({ bold: !cfg.bold })}
            className="font-bold"
          >
            Negrita
          </ToggleChip>
          <ToggleChip active={cfg.quotes} onClick={() => update({ quotes: !cfg.quotes })}>
            "Comillas"
          </ToggleChip>
          {multiVerse && (
            <ToggleChip
              active={cfg.verseNums}
              onClick={() => update({ verseNums: !cfg.verseNums })}
            >
              ¹²³ Números
            </ToggleChip>
          )}
        </div>
      </div>

      {/* Text color */}
      <div>
        <div className="flex items-center justify-between">
          <SectionLabel>Color de texto</SectionLabel>
          {cfg.textColor && (
            <button
              onClick={() => update({ textColor: "" })}
              className="text-caption text-primary font-medium"
            >
              ← Auto
            </button>
          )}
        </div>
        <div className="mt-2">
          <ColorPicker
            value={
              cfg.textColor || (cfg.bgMode === "preset" ? GRAD_PRESETS[cfg.gradIdx].fg : "#1a1a1a")
            }
            onChange={(v) => update({ textColor: v })}
          />
        </div>
      </div>

      {/* Alignment */}
      <div>
        <SectionLabel>Alineación</SectionLabel>
        <div className="flex gap-2 mt-2">
          {(["left", "center", "right"] as TextAlign[]).map((a) => (
            <button
              key={a}
              onClick={() => update({ textAlign: a })}
              className={`flex-1 h-10 rounded-xl flex items-center justify-center transition-colors ${
                cfg.textAlign === a ? "chip is-on" : "chip"
              }`}
            >
              {a === "left" ? (
                <AlignLeft className="size-4" />
              ) : a === "center" ? (
                <AlignCenter className="size-4" />
              ) : (
                <AlignRight className="size-4" />
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Vertical position */}
      <div>
        <SectionLabel>Posición vertical</SectionLabel>
        <div className="flex gap-2 mt-2">
          {(["top", "middle", "bottom"] as TextPos[]).map((p) => (
            <ModeBtn key={p} active={cfg.textPos === p} onClick={() => update({ textPos: p })}>
              {p === "top" ? "Arriba" : p === "middle" ? "Centro" : "Abajo"}
            </ModeBtn>
          ))}
        </div>
      </div>

      {/* Fine position control */}
      <div>
        <SectionLabel>Ajuste fino de posición</SectionLabel>
        <div className="mt-3 flex justify-center">
          <div className="grid grid-cols-3 gap-2 w-36">
            <span />
            <NudgeBtn onClick={() => update({ offsetY: cfg.offsetY - 20 })}>
              <ChevronUp className="size-4" />
            </NudgeBtn>
            <span />
            <NudgeBtn onClick={() => update({ offsetX: cfg.offsetX - 20 })}>
              <ChevronLeft className="size-4" />
            </NudgeBtn>
            <button
              onClick={() => update({ offsetX: 0, offsetY: 0 })}
              className="size-10 rounded-xl chip flex items-center justify-center text-micro text-muted-foreground font-semibold tracking-wide mx-auto"
            >
              CTR
            </button>
            <NudgeBtn onClick={() => update({ offsetX: cfg.offsetX + 20 })}>
              <ChevronRight className="size-4" />
            </NudgeBtn>
            <span />
            <NudgeBtn onClick={() => update({ offsetY: cfg.offsetY + 20 })}>
              <ChevronDown className="size-4" />
            </NudgeBtn>
            <span />
          </div>
        </div>
        {(cfg.offsetX !== 0 || cfg.offsetY !== 0) && (
          <p className="text-center text-caption text-muted-foreground mt-2">
            X: {cfg.offsetX > 0 ? "+" : ""}
            {cfg.offsetX} · Y: {cfg.offsetY > 0 ? "+" : ""}
            {cfg.offsetY}
          </p>
        )}
      </div>

      {/* Line height */}
      <div>
        <SectionLabel>
          Interlineado{" "}
          <span className="text-muted-foreground font-normal normal-case">
            {cfg.lineH.toFixed(2)}×
          </span>
        </SectionLabel>
        <StepSlider
          value={cfg.lineH}
          min={1.0}
          max={1.8}
          step={0.06}
          onChange={(v) => update({ lineH: parseFloat(v.toFixed(2)) })}
        />
      </div>

      {/* Subtitle */}
      <div>
        <SectionLabel>Texto adicional (opcional)</SectionLabel>
        <input
          type="text"
          value={cfg.subtitle}
          onChange={(e) => update({ subtitle: e.target.value })}
          placeholder="Tu reflexión, nombre, fecha..."
          maxLength={60}
          className="mt-2 w-full h-10 sheet-track rounded-xl px-3 text-sm outline-none focus:ring-1 focus:ring-primary"
        />
      </div>
    </div>
  );
}

// ─── Tab: Diseño ──────────────────────────────────────────────────────────────

export function DisenoTab({ cfg, update }: TabProps) {
  const presetAccent = cfg.bgMode === "preset" ? GRAD_PRESETS[cfg.gradIdx].accent : "#0284c7";

  return (
    <div className="space-y-5">
      {/* Accent color */}
      <div>
        <div className="flex items-center justify-between">
          <SectionLabel>Color de acento</SectionLabel>
          {cfg.accent && (
            <button
              onClick={() => update({ accent: "" })}
              className="text-caption text-primary font-medium"
            >
              ← Auto
            </button>
          )}
        </div>
        <div className="mt-2">
          <ColorPicker value={cfg.accent || presetAccent} onChange={(v) => update({ accent: v })} />
        </div>
      </div>

      {/* Deco style */}
      <div>
        <SectionLabel>Decoraciones</SectionLabel>
        <div className="grid grid-cols-5 gap-2 mt-2">
          {(
            [
              ["none", "Sin deco", "—"],
              ["circles", "Círculos", "◯"],
              ["dots", "Puntos", "⋯"],
              ["diagonals", "Líneas", "╱"],
              ["diamonds", "Diamantes", "◇"],
            ] as [DecoStyle, string, string][]
          ).map(([id, lbl, sym]) => (
            <button
              key={id}
              onClick={() => update({ decoStyle: id })}
              title={lbl}
              className={`h-14 rounded-xl text-xs font-medium flex flex-col items-center justify-center gap-1 transition-colors leading-tight ${
                cfg.decoStyle === id ? "chip is-on" : "chip"
              }`}
            >
              <span className="text-lg leading-none">{sym}</span>
              <span className="text-micro">{lbl}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Show / hide elements */}
      <div>
        <SectionLabel>Elementos visibles</SectionLabel>
        <div className="space-y-2 mt-2">
          <ToggleRow
            label="Logo Manantial"
            active={cfg.showBrand}
            onClick={() => update({ showBrand: !cfg.showBrand })}
          />
          <ToggleRow
            label="Referencia bíblica"
            active={cfg.showRef}
            onClick={() => update({ showRef: !cfg.showRef })}
          />
        </div>
      </div>

      {/* Frame */}
      <div>
        <SectionLabel>Marco</SectionLabel>
        <div className="grid grid-cols-4 gap-2 mt-2">
          {(["none", "thin", "thick", "corners"] as Frame[]).map((f) => (
            <button
              key={f}
              onClick={() => update({ frame: f })}
              className={`h-12 rounded-xl text-caption font-medium transition-colors leading-tight px-1 ${
                cfg.frame === f ? "chip is-on" : "chip"
              }`}
            >
              {f === "none"
                ? "Sin\nmarco"
                : f === "thin"
                  ? "Fino"
                  : f === "thick"
                    ? "Grueso"
                    : "Esquinas"}
            </button>
          ))}
        </div>
      </div>

      {/* Vignette */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <SectionLabel>Viñeta (bordes oscuros)</SectionLabel>
          <ToggleSwitch active={cfg.vignette} onClick={() => update({ vignette: !cfg.vignette })} />
        </div>
        {cfg.vignette && (
          <div className="space-y-1">
            <div className="flex justify-between text-caption text-muted-foreground">
              <span>Suave</span>
              <span>Intenso</span>
            </div>
            <StepSlider
              value={cfg.vigAmt}
              min={0.1}
              max={0.9}
              step={0.1}
              onChange={(v) => update({ vigAmt: parseFloat(v.toFixed(1)) })}
            />
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Tab: Formato ─────────────────────────────────────────────────────────────

export function FormatoTab({ cfg, update }: TabProps) {
  const [W, H] = ASPECT_DIMS[cfg.aspect];

  const OPTIONS: Array<[AspectRatio, string, string, string]> = [
    ["1:1", "Cuadrado", "Feed\nInstagram", "26px:26px"],
    ["4:5", "Vertical", "Portrait\nInstagram", "22px:27px"],
    ["9:16", "Historia", "Stories\nReels", "18px:32px"],
  ];

  return (
    <div className="space-y-5">
      <div>
        <SectionLabel>Formato de imagen</SectionLabel>
        <div className="grid grid-cols-3 gap-3 mt-2">
          {OPTIONS.map(([ratio, label, sub, dims]) => {
            const [w, h] = dims.split(":").map((s) => parseInt(s));
            return (
              <button
                key={ratio}
                onClick={() => update({ aspect: ratio })}
                className={`rounded-2xl p-3 flex flex-col items-center gap-2.5 transition-all ${
                  cfg.aspect === ratio ? "chip is-on" : "chip"
                }`}
              >
                <div
                  className={`border-2 rounded-sm ${
                    cfg.aspect === ratio ? "border-primary" : "border-muted-foreground/40"
                  }`}
                  style={{ width: w, height: h }}
                />
                <div className="text-center">
                  <p
                    className={`text-xs font-semibold ${cfg.aspect === ratio ? "text-primary" : ""}`}
                  >
                    {ratio}
                  </p>
                  <p className="text-2xs text-muted-foreground leading-tight whitespace-pre">
                    {sub}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="sheet-track rounded-2xl p-4 space-y-1">
        <p className="text-sm font-semibold text-foreground">
          {cfg.aspect} — {label(cfg.aspect)}
        </p>
        <p className="text-sm text-muted-foreground">
          {W} × {H} px · PNG sin compresión
        </p>
        <p className="text-xs text-muted-foreground">
          Alta resolución, ideal para compartir en redes sociales.
        </p>
      </div>
    </div>
  );
}

function label(a: AspectRatio) {
  if (a === "1:1") return "Cuadrado";
  if (a === "4:5") return "Retrato";
  return "Historia";
}

// ─── Small reusable components ────────────────────────────────────────────────

type TabProps = { cfg: Cfg; update: (p: Partial<Cfg>) => void };

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-caption font-semibold text-muted-foreground uppercase tracking-wider">
      {children}
    </p>
  );
}

function ColorPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center gap-3 sheet-track rounded-xl px-3 h-10">
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="size-6 rounded cursor-pointer border-0 bg-transparent p-0 shrink-0"
      />
      <span className="text-xs font-mono text-muted-foreground flex-1">{value.toUpperCase()}</span>
    </div>
  );
}

function ModeBtn({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`py-2 rounded-xl text-xs font-medium transition-colors ${
        active ? "chip is-on" : "chip"
      }`}
    >
      {children}
    </button>
  );
}

function ToggleChip({
  active,
  onClick,
  children,
  className = "",
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex-1 py-2 rounded-xl text-xs font-medium transition-colors ${className} ${
        active ? "chip is-on" : "chip"
      }`}
    >
      {children}
    </button>
  );
}

function ToggleRow({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <div className="flex items-center justify-between sheet-track rounded-xl px-3 py-2.5">
      <span className="text-sm">{label}</span>
      <button onClick={onClick} className="flex items-center gap-1.5 text-xs">
        {active ? (
          <Eye className="size-3.5 text-primary" />
        ) : (
          <EyeOff className="size-3.5 text-muted-foreground" />
        )}
        <span className={active ? "text-primary font-medium" : "text-muted-foreground"}>
          {active ? "Visible" : "Oculto"}
        </span>
      </button>
    </div>
  );
}

function ToggleSwitch({ active, onClick }: { active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`relative w-10 h-5 rounded-full transition-colors ${
        active ? "bg-primary" : "bg-muted"
      }`}
    >
      <span
        className={`absolute top-0.5 size-4 bg-white rounded-full shadow transition-transform ${
          active ? "translate-x-5" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

function StepSlider({
  value,
  min,
  max,
  step,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="flex items-center gap-2 mt-2">
      <button
        onClick={() => onChange(Math.max(min, parseFloat((value - step).toFixed(3))))}
        className="size-8 rounded-lg chip flex items-center justify-center shrink-0"
      >
        <Minus className="size-3" />
      </button>
      <div className="flex-1 h-1.5 bg-muted rounded-full relative">
        <div className="h-full bg-primary rounded-full" style={{ width: `${pct}%` }} />
      </div>
      <button
        onClick={() => onChange(Math.min(max, parseFloat((value + step).toFixed(3))))}
        className="size-8 rounded-lg chip flex items-center justify-center shrink-0"
      >
        <Plus className="size-3" />
      </button>
    </div>
  );
}

function NudgeBtn({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className="size-10 rounded-xl chip flex items-center justify-center mx-auto transition-colors"
    >
      {children}
    </button>
  );
}
