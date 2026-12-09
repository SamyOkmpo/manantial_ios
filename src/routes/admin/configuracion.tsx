import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useState, useEffect, useRef } from "react";
import { Settings, Globe, Upload, X, Megaphone, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { AdminSpinner, Field, SaveBar, Section } from "@/components/admin/AdminParts";
import { saveConfigKeys } from "@/components/admin/config";

const db = supabase as any;

export const Route = createFileRoute("/admin/configuracion")({
  head: () => ({ meta: [{ title: "Configuración · Admin" }] }),
  component: ConfigPage,
});

type Config = Record<string, string>;

async function fetchConfig(): Promise<Config> {
  const { data, error } = await db.from("app_config").select("key,value");
  if (error) throw error;
  return Object.fromEntries(
    (data as { key: string; value: string }[]).map((r) => [r.key, r.value]),
  );
}

// Claves que edita ESTA página. Solo se guardan estas: antes se guardaba la
// tabla entera y se pisaba lo cambiado desde otra sección (Apariencia,
// Devocionales) mientras esta estaba abierta.
const KEYS = [
  "banner_enabled",
  "banner_text",
  "ai_enabled",
  "app_name",
  "app_tagline",
  "pwa_icon_url",
  "pwa_theme_color",
  "pwa_background_color",
] as const;

async function uploadAsset(file: Blob, path: string, contentType?: string): Promise<string> {
  const { error } = await supabase.storage
    .from("app-assets")
    .upload(path, file, { upsert: true, contentType: contentType ?? file.type });
  if (error) throw error;
  const { data } = supabase.storage.from("app-assets").getPublicUrl(path);
  return `${data.publicUrl}?v=${Date.now()}`;
}

const ICON_SIZE = 512;
const ICON_MIN_SOURCE = 192;

// The manifest declares the icon as a 512×512 PNG, so whatever the admin
// uploads gets center-cropped to a square and re-encoded at that exact size.
// Anything smaller than ICON_MIN_SOURCE would look blurry upscaled → reject.
async function normalizeIcon(file: File): Promise<{ blob: Blob; note: string | null }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("El archivo no es una imagen válida.");
  }
  try {
    const { width, height } = bitmap;
    const side = Math.min(width, height);
    if (side < ICON_MIN_SOURCE) {
      throw new Error(
        `La imagen es muy pequeña (${width}×${height} px). ` +
          `Usa una de al menos ${ICON_SIZE}×${ICON_SIZE} px para que el ícono se vea nítido.`,
      );
    }
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = ICON_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No se pudo procesar la imagen en este navegador.");
    ctx.drawImage(
      bitmap,
      (width - side) / 2,
      (height - side) / 2,
      side,
      side,
      0,
      0,
      ICON_SIZE,
      ICON_SIZE,
    );
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
    if (!blob) throw new Error("No se pudo convertir la imagen a PNG.");

    const notes: string[] = [];
    if (width !== height) notes.push(`se recortó al centro (era ${width}×${height} px)`);
    if (side < ICON_SIZE)
      notes.push(
        `se amplió de ${side}×${side} a ${ICON_SIZE}×${ICON_SIZE} px, puede verse borroso`,
      );
    return { blob, note: notes.length ? `Ícono ajustado: ${notes.join(" y ")}.` : null };
  } finally {
    bitmap.close();
  }
}

function ConfigPage() {
  const qc = useQueryClient();
  const { data: cfg, isLoading } = useQuery({
    queryKey: ["app-config"],
    queryFn: fetchConfig,
    refetchOnWindowFocus: false,
  });

  const [form, setForm] = useState<Config>({});
  const [saved, setSaved] = useState(false);
  const [iconUploading, setIconUploading] = useState(false);
  const [iconNote, setIconNote] = useState<string | null>(null);
  const iconInputRef = useRef<HTMLInputElement>(null);
  const formInitialized = useRef(false);

  useEffect(() => {
    if (cfg && !formInitialized.current) {
      setForm(cfg);
      formInitialized.current = true;
    }
  }, [cfg]);

  const mutation = useMutation({
    mutationFn: async () => {
      const pairs = KEYS.filter((key) => form[key] != null).map((key) => ({
        key,
        value: form[key],
      }));
      await saveConfigKeys(pairs);
      return form;
    },
    onSuccess: (savedForm) => {
      qc.setQueryData(["app-config"], (old: Config | undefined) => ({ ...old, ...savedForm }));
      qc.invalidateQueries({ queryKey: ["public-app-config"] });
      setSaved(true);
    },
  });

  const set = (key: string, value: string) => setForm((f) => ({ ...f, [key]: value }));
  const dirty = !!cfg && KEYS.some((key) => (form[key] ?? "") !== (cfg[key] ?? ""));

  async function handleIconUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setIconUploading(true);
    setIconNote(null);
    try {
      const { blob, note } = await normalizeIcon(file);
      const url = await uploadAsset(blob, "pwa-icon", "image/png");
      set("pwa_icon_url", url);
      setIconNote(note);
    } catch (err: any) {
      alert("Error al subir el ícono: " + (err?.message ?? JSON.stringify(err)));
    } finally {
      setIconUploading(false);
      e.target.value = "";
    }
  }

  if (isLoading) return <AdminSpinner />;

  return (
    <div className="max-w-2xl">
      <h2 className="font-display italic text-2xl text-foreground mb-1">Ajustes generales</h2>
      <p className="text-sm text-muted-foreground mb-8">
        Banner, IA y datos de la aplicación instalada.
      </p>

      {/* Banner global */}
      <Section icon={Megaphone} title="Banner global">
        <Field hint="Sale arriba en la app; se puede cerrar.">
          <div className="flex items-center gap-3">
            <Switch
              checked={form.banner_enabled === "true"}
              onCheckedChange={(v) => set("banner_enabled", String(v))}
            />
            <span className="text-sm text-foreground">Mostrar banner</span>
          </div>
        </Field>
        <Field label="Texto del banner">
          <Input
            value={form.banner_text ?? ""}
            onChange={(e) => set("banner_text", e.target.value)}
            placeholder="Ej: ¡Nueva función! Ya puedes leer dos versiones a la vez."
            disabled={form.banner_enabled !== "true"}
          />
        </Field>
        {form.banner_enabled === "true" && form.banner_text && (
          <div className="rounded-xl bg-primary text-primary-foreground px-4 py-2.5 text-sm font-medium text-center">
            {form.banner_text}
          </div>
        )}
      </Section>

      {/* IA */}
      <Section icon={Sparkles} title="Inteligencia Artificial">
        <Field hint="Apaga «Explorar versículo» para todos. Útil si se agota la cuota de Gemini.">
          <div className="flex items-center gap-3">
            <Switch
              checked={form.ai_enabled !== "false"}
              onCheckedChange={(v) => set("ai_enabled", String(v))}
            />
            <span className="text-sm text-foreground">
              IA activada
              {form.ai_enabled === "false" && (
                <span className="ml-2 text-xs text-destructive font-medium">(desactivada)</span>
              )}
            </span>
          </div>
        </Field>
        {form.ai_enabled === "false" && (
          <div className="rounded-xl bg-destructive/10 text-destructive px-4 py-2.5 text-xs">
            Los usuarios verán «La función de IA está temporalmente desactivada» al abrir Explorar.
          </div>
        )}
      </Section>

      {/* General */}
      <Section icon={Globe} title="General">
        <Field label="Nombre de la app">
          <Input
            value={form.app_name ?? ""}
            onChange={(e) => set("app_name", e.target.value)}
            placeholder="Manantial"
          />
        </Field>
        <Field label="Tagline">
          <Input
            value={form.app_tagline ?? ""}
            onChange={(e) => set("app_tagline", e.target.value)}
            placeholder="Biblia minimalista en español"
          />
        </Field>
      </Section>

      {/* PWA */}
      <Section icon={Settings} title="Aplicación instalada">
        {/* Icon upload */}
        <Field
          label="Ícono de la app (512×512)"
          hint="Cualquier imagen: se recorta al centro. Deja el motivo en el centro."
        >
          <input
            ref={iconInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleIconUpload}
          />
          <div className="flex items-center gap-3">
            {form.pwa_icon_url ? (
              <div className="relative shrink-0">
                <img
                  src={form.pwa_icon_url}
                  alt="ícono"
                  className="size-16 rounded-2xl object-cover ring-1 ring-border"
                />
                <button
                  onClick={() => set("pwa_icon_url", "")}
                  className="absolute -top-1.5 -right-1.5 size-5 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center"
                >
                  <X className="size-3" />
                </button>
              </div>
            ) : (
              <div className="size-16 rounded-2xl bg-muted flex items-center justify-center shrink-0 text-2xl ring-1 ring-border">
                💧
              </div>
            )}
            <div className="flex flex-col gap-2 flex-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => iconInputRef.current?.click()}
                disabled={iconUploading}
                className="w-fit"
              >
                <Upload className="size-3.5 mr-2" />
                {iconUploading
                  ? "Subiendo…"
                  : form.pwa_icon_url
                    ? "Cambiar imagen"
                    : "Subir imagen"}
              </Button>
              {iconNote && <p className="text-caption text-warning">{iconNote}</p>}
              {form.pwa_icon_url && (
                <p className="text-2xs text-muted-foreground truncate max-w-[200px]">
                  {form.pwa_icon_url}
                </p>
              )}
            </div>
          </div>
        </Field>

        {/* Colors */}
        <div className="grid grid-cols-2 gap-4">
          <Field
            label="Color de tema (splash / instalación)"
            hint="Pantalla de arranque al instalar en Android."
          >
            <div className="flex gap-2 items-center">
              <input
                type="color"
                value={form.pwa_theme_color ?? "#7c3aed"}
                onChange={(e) => set("pwa_theme_color", e.target.value)}
                className="size-9 rounded-lg border border-border cursor-pointer bg-transparent p-0.5"
              />
              <Input
                value={form.pwa_theme_color ?? ""}
                onChange={(e) => set("pwa_theme_color", e.target.value)}
                className="font-mono text-sm"
                placeholder="#7c3aed"
              />
            </div>
          </Field>
          <Field label="Color de fondo (splash)" hint="Fondo del ícono mientras carga (Android).">
            <div className="flex gap-2 items-center">
              <input
                type="color"
                value={form.pwa_background_color ?? "#ffffff"}
                onChange={(e) => set("pwa_background_color", e.target.value)}
                className="size-9 rounded-lg border border-border cursor-pointer bg-transparent p-0.5"
              />
              <Input
                value={form.pwa_background_color ?? ""}
                onChange={(e) => set("pwa_background_color", e.target.value)}
                className="font-mono text-sm"
                placeholder="#ffffff"
              />
            </div>
          </Field>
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
