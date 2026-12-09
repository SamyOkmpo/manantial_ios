import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffect, useRef, useState } from "react";
import { Upload, X, Quote, Images } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { AdminSpinner, Field, SaveBar, Section } from "@/components/admin/AdminParts";
import { saveConfigKeys } from "@/components/admin/config";
import { Switch } from "@/components/ui/switch";
import { THEMES, type ThemeId } from "@/lib/themes";
import { VerseCardBackground, useIsDark } from "@/components/VerseCardBackground";
import {
  VERSE_FONTS,
  VERSE_SIZE_MIN,
  VERSE_SIZE_MAX,
  VERSE_SIZE_DEFAULT,
  VERSE_SCRIM_MIN,
  VERSE_SCRIM_MAX,
  defaultBgType,
  verseFontStack,
  hasDarkBackdrop,
  isGlassCard,
  resolveVerseCardConfig,
  type VerseBgType,
} from "@/lib/verse-card-config";

const db = supabase as any;

export const Route = createFileRoute("/admin/apariencia")({
  head: () => ({ meta: [{ title: "Apariencia · Admin" }] }),
  component: AppearancePage,
});

type Config = Record<string, string>;

async function fetchVerseConfig(): Promise<Config> {
  const { data, error } = await db.from("app_config").select("key,value").like("key", "verse_%");
  if (error) throw error;
  return Object.fromEntries(
    (data as { key: string; value: string }[]).map((r) => [r.key, r.value]),
  );
}

/** Lado máximo de un fondo del versículo: la tarjeta mide ~400px de ancho, así
 *  que 1400px cubre de sobra pantallas 3x. */
const VERSE_BG_MAX_SIDE = 1400;

/**
 * Reduce y recomprime una imagen antes de subirla. Una foto del móvil (3–5 MB)
 * queda en unos cientos de KB: es lo que se descarga cada usuario al abrir la
 * app, y con mala conexión se notaba. WebP si el navegador sabe codificarlo;
 * Safari no, y entonces JPEG. Si algo falla, se sube el original.
 */
async function compressImage(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, VERSE_BG_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
    const toBlob = (type: string, q: number) =>
      new Promise<Blob | null>((res) => canvas.toBlob(res, type, q));
    let out = await toBlob("image/webp", 0.82);
    if (!out || out.type !== "image/webp") out = await toBlob("image/jpeg", 0.85);
    return out && out.size < file.size ? out : file;
  } catch {
    return file;
  }
}

async function uploadAsset(file: Blob, path: string): Promise<string> {
  const { error } = await supabase.storage.from("app-assets").upload(path, file, {
    upsert: true,
    contentType: file.type,
    // Un año: la URL lleva ?v=<fecha> y cambia con cada subida, así que el
    // navegador puede guardarla sin miedo a quedarse con una versión vieja (y
    // la tarjeta sale al instante y sin conexión).
    cacheControl: "31536000",
  });
  if (error) throw error;
  const { data } = supabase.storage.from("app-assets").getPublicUrl(path);
  return `${data.publicUrl}?v=${Date.now()}`;
}

const BG_TYPE_LABEL: Record<VerseBgType, string> = {
  watercolor: "Acuarela",
  code: "Código",
  custom: "Propia",
  glass: "Vidrio",
};

function verseItalic(form: Config): boolean {
  if (form.verse_italic != null) return form.verse_italic === "true";
  const f = VERSE_FONTS.find((x) => x.id === (form.verse_font ?? "lora"));
  return f ? f.italic : true;
}

function AppearancePage() {
  const qc = useQueryClient();
  const { data: cfg, isLoading } = useQuery({
    queryKey: ["app-config-verse"],
    queryFn: fetchVerseConfig,
    refetchOnWindowFocus: false,
  });

  const [form, setForm] = useState<Config>({});
  const [saved, setSaved] = useState(false);
  const formInitialized = useRef(false);

  useEffect(() => {
    if (cfg && !formInitialized.current) {
      setForm(cfg);
      formInitialized.current = true;
    }
  }, [cfg]);

  const mutation = useMutation({
    mutationFn: async () => {
      await saveConfigKeys(Object.entries(form).map(([key, value]) => ({ key, value })));
      return form;
    },
    onSuccess: (savedForm) => {
      qc.setQueryData(["app-config-verse"], savedForm);
      qc.invalidateQueries({ queryKey: ["verse-card-config"] }); // refresca Inicio
      setSaved(true);
    },
  });

  const set = (key: string, value: string) => setForm((f) => ({ ...f, [key]: value }));
  const dirty =
    !!cfg &&
    [...new Set([...Object.keys(form), ...Object.keys(cfg)])].some(
      (key) => (form[key] ?? "") !== (cfg[key] ?? ""),
    );

  // Config viva a partir del formulario → las previews reflejan lo que eliges,
  // aún sin guardar.
  const live = resolveVerseCardConfig(form);

  if (isLoading) return <AdminSpinner />;

  return (
    <div className="max-w-3xl">
      <h2 className="font-display italic text-2xl text-foreground mb-1">Apariencia</h2>
      <p className="text-sm text-muted-foreground mb-8">
        Estética de la tarjeta del versículo del día: tipografía, velo y el fondo de cada tema.
      </p>

      {/* Tipografía + vista previa grande */}
      <Section icon={Quote} title="Tipografía y velo">
        <div className="grid md:grid-cols-2 gap-6">
          {/* Controles */}
          <div className="flex flex-col gap-5">
            <Field label="Tipografía del versículo">
              <div className="grid grid-cols-2 gap-2">
                {VERSE_FONTS.map((f) => {
                  const active = (form.verse_font ?? "lora") === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => set("verse_font", f.id)}
                      className={`rounded-xl border px-3 py-2.5 text-left transition ${
                        active
                          ? "border-primary ring-1 ring-primary bg-primary/5"
                          : "border-border hover:border-primary/40"
                      }`}
                    >
                      <div
                        className="text-[18px] leading-tight text-foreground"
                        style={{ fontFamily: verseFontStack(f.id) }}
                      >
                        {f.label}
                      </div>
                      <div className="text-2xs text-muted-foreground mt-0.5">{f.sub}</div>
                    </button>
                  );
                })}
              </div>
            </Field>

            <div className="grid grid-cols-2 gap-4">
              <Field label="Estilo">
                <div className="flex items-center gap-3">
                  <Switch
                    checked={verseItalic(form)}
                    onCheckedChange={(v) => set("verse_italic", String(v))}
                  />
                  <span className="text-sm text-foreground">Cursiva</span>
                </div>
              </Field>
              <Field label={`Tamaño · ${form.verse_size ?? VERSE_SIZE_DEFAULT}px`}>
                <input
                  type="range"
                  min={VERSE_SIZE_MIN}
                  max={VERSE_SIZE_MAX}
                  step={1}
                  value={Number(form.verse_size ?? VERSE_SIZE_DEFAULT)}
                  onChange={(e) => set("verse_size", e.target.value)}
                  className="w-full accent-primary"
                />
              </Field>
            </div>

            <Field
              label={`Intensidad del velo · ${Math.round(Number(form.verse_scrim ?? 1) * 100)}%`}
              hint="Oscurece más o menos el fondo bajo el texto. 100% = como está hoy."
            >
              <input
                type="range"
                min={VERSE_SCRIM_MIN}
                max={VERSE_SCRIM_MAX}
                step={0.05}
                value={Number(form.verse_scrim ?? 1)}
                onChange={(e) => set("verse_scrim", e.target.value)}
                className="w-full accent-primary"
              />
            </Field>
          </div>

          {/* Preview grande sobre el relieve de pizarra */}
          <div className="flex flex-col gap-2">
            <Label className="text-xs text-muted-foreground uppercase tracking-wide">
              Vista previa (modo actual)
            </Label>
            <VersePreview theme="piedra-pizarra" cfg={live} withRef />
            <p className="text-caption text-muted-foreground/70">
              La tipografía se aplica a la tarjeta de todos los temas.
            </p>
          </div>
        </div>
      </Section>

      {/* Fondos por tema — con preview en vivo por tema */}
      <Section icon={Images} title="Fondos de los temas">
        <p className="text-caption text-muted-foreground/70 -mt-1 mb-1">
          El fondo de la tarjeta del versículo en cada tema.
        </p>
        <div className="grid sm:grid-cols-2 gap-4">
          {THEMES.filter((t) => !t.adminOnly).map((t) => {
            const type =
              (form[`verse_bg_${t.id}`] as VerseBgType | undefined) ?? defaultBgType(t.id);
            return (
              <div key={t.id} className="rounded-2xl border border-border p-3 flex flex-col gap-3">
                <VersePreview theme={t.id} cfg={live} />
                <div className="flex items-center gap-2">
                  <span
                    className="size-6 rounded-md ring-1 ring-border shrink-0"
                    style={{
                      background: `linear-gradient(135deg, ${t.swatch[0]}, ${t.swatch[1]}, ${t.swatch[2]})`,
                    }}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-foreground truncate">{t.label}</div>
                  </div>
                </div>
                <div className="flex gap-1.5">
                  {(["watercolor", "code", "glass", "custom"] as VerseBgType[]).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => set(`verse_bg_${t.id}`, opt)}
                      className={`flex-1 text-caption px-2 py-1.5 rounded-lg border transition ${
                        type === opt
                          ? "border-primary/40 bg-primary/15 text-primary"
                          : "border-border text-muted-foreground hover:border-primary/40"
                      }`}
                    >
                      {BG_TYPE_LABEL[opt]}
                    </button>
                  ))}
                </div>
                {type === "custom" && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <VerseBgUploader
                      theme={t.id}
                      variant="light"
                      url={form[`verse_bg_${t.id}_light`]}
                      onChange={(url) => set(`verse_bg_${t.id}_light`, url)}
                    />
                    <VerseBgUploader
                      theme={t.id}
                      variant="dark"
                      url={form[`verse_bg_${t.id}_dark`]}
                      onChange={(url) => set(`verse_bg_${t.id}_dark`, url)}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Section>

      <SaveBar
        dirty={dirty}
        pending={mutation.isPending}
        saved={saved}
        error={mutation.isError}
        onSave={() => mutation.mutate()}
      />
    </div>
  );
}

// ── Preview real de la tarjeta (mismo componente + chrome que Inicio) ─────────
function VersePreview({
  theme,
  cfg,
  withRef = false,
}: {
  theme: ThemeId;
  cfg: ReturnType<typeof resolveVerseCardConfig>;
  withRef?: boolean;
}) {
  const isDark = useIsDark();
  const darkBackdrop = hasDarkBackdrop(theme, cfg);
  const glass = isGlassCard(theme, cfg);
  const cardDark = isDark || darkBackdrop;
  return (
    <div
      // Vidrio: la miniatura lleva detrás el fondo ambiental de SU tema (el
      // data-theme del envoltorio recalcula --ambient con su matiz), como en la
      // app; sin él el cristal se vería como un panel gris.
      data-theme={glass ? theme : undefined}
      className={
        "relative rounded-2xl overflow-hidden ring-1 ring-border" + (glass ? " glass-ambient" : "")
      }
      style={{ aspectRatio: "40 / 24" }}
    >
      {glass ? (
        <div className="absolute inset-3 rounded-2xl overflow-hidden">
          <VerseCardBackground theme={theme} cfg={cfg} />
        </div>
      ) : (
        <VerseCardBackground theme={theme} cfg={cfg} />
      )}
      {/* Velo de legibilidad para fondos SVG claros/oscuros (igual que Inicio) */}
      {!darkBackdrop && !glass && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: isDark
              ? "linear-gradient(to bottom, rgba(0,0,0,0.38) 0%, rgba(0,0,0,0.18) 52%, rgba(0,0,0,0.06) 100%)"
              : "linear-gradient(to bottom, rgba(255,255,255,0.48) 0%, rgba(255,255,255,0.22) 52%, rgba(255,255,255,0.06) 100%)",
          }}
        />
      )}
      <div
        className={"relative h-full flex flex-col justify-between " + (glass ? "px-7 py-6" : "p-4")}
      >
        <span
          className="text-micro tracking-eyebrow uppercase font-semibold"
          style={{ color: cardDark ? "rgba(255,255,255,0.75)" : "rgba(30,25,20,0.55)" }}
        >
          ✦ Versículo del día
        </span>
        <p
          style={{
            fontFamily: verseFontStack(cfg.font),
            fontStyle: cfg.italic ? "italic" : "normal",
            fontSize: withRef ? `${cfg.size}px` : "13px",
            lineHeight: 1.45,
            color: cardDark ? "rgba(255,255,255,0.97)" : "rgba(22,15,10,0.9)",
            textShadow: cardDark ? "0 1px 8px rgba(0,0,0,0.4)" : "none",
            margin: 0,
          }}
        >
          Lámpara es a mis pies tu palabra, y lumbrera a mi camino.
        </p>
        {withRef && (
          <span
            className="text-caption font-bold tracking-wider uppercase"
            style={{ color: cardDark ? "rgba(255,255,255,0.85)" : "rgba(30,25,20,0.6)" }}
          >
            Salmos 119:105
          </span>
        )}
      </div>
    </div>
  );
}

// ── Subida de imagen propia (día/noche) ──────────────────────────────────────
function VerseBgUploader({
  theme,
  variant,
  url,
  onChange,
}: {
  theme: string;
  variant: "light" | "dark";
  url?: string;
  onChange: (url: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  async function handle(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const publicUrl = await uploadAsset(
        await compressImage(file),
        `verse-bg/${theme}-${variant}`,
      );
      onChange(publicUrl);
    } catch (err: any) {
      alert("Error al subir la imagen: " + (err?.message ?? JSON.stringify(err)));
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-2xs uppercase tracking-wide text-muted-foreground">
        {variant === "light" ? "Día (claro)" : "Noche (oscuro)"}
      </span>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handle}
      />
      <div
        className="relative rounded-lg overflow-hidden ring-1 ring-border bg-muted"
        style={{ aspectRatio: "3 / 2" }}
      >
        {url ? (
          <>
            <img src={url} alt="" className="absolute inset-0 h-full w-full object-cover" />
            <button
              type="button"
              onClick={() => onChange("")}
              className="absolute top-1 right-1 size-5 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center"
            >
              <X className="size-3" />
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className="absolute inset-0 flex items-center justify-center gap-1.5 text-caption text-muted-foreground hover:text-foreground"
          >
            <Upload className="size-3.5" /> {uploading ? "Subiendo…" : "Subir"}
          </button>
        )}
      </div>
      {url && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="w-full"
        >
          <Upload className="size-3 mr-1.5" /> {uploading ? "Subiendo…" : "Cambiar"}
        </Button>
      )}
    </div>
  );
}
