import { publicOrigin, shareText } from "@/lib/native-share";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  Check,
  LogOut,
  Moon,
  Sun,
  Smartphone,
  BookOpen,
  User as UserIcon,
  Mail,
  Lock,
  ShieldCheck,
  Trash2,
  Calendar,
  Pencil,
  AlertCircle,
  ChevronDown,
  Sparkles,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Bell,
  Palette,
  SunMoon,
  Leaf,
  Target,
  Heart,
  MessageSquare,
  Info,
  Quote,
  SunDim,
} from "lucide-react";
import { Segmented } from "@/components/ui/segmented";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useEntranceFloat } from "@/hooks/useEntranceFloat";
import { AppShell } from "@/components/AppShell";
import { PageHeader } from "@/components/PageParts";
import { useTheme } from "@/components/ThemeProvider";
import { useSession, signOutUser } from "@/hooks/useSession";
import { useIsGuest } from "@/hooks/useIsGuest";
import { authErrorMessage } from "@/lib/auth-errors";
import { supabase } from "@/integrations/supabase/client";
import {
  THEMES,
  CUSTOM_HUES,
  CUSTOM_INTENSITIES,
  loadCustomPalette,
  saveCustomPalette,
  type ColorMode,
  type CustomPalette,
} from "@/lib/themes";
import { useQuery } from "@tanstack/react-query";
import { PublicProfileSheet } from "@/components/community/LazyProfileSheet";
import { updateDisplayName } from "@/lib/bible.functions";
import { useBibleVersionsConfig } from "@/hooks/useBibleVersionsConfig";
import { NotificationSettings } from "@/components/NotificationSettings";
import { HapticsSetting } from "@/components/HapticsSetting";
import { useIsNativeApp } from "@/hooks/useIsNativeApp";
import { VersionDownloadButton, OfflineExtras } from "@/components/OfflineDownloads";
import { InstallAppEntry } from "@/components/InstallPrompt";
import { useUnseenAchievements } from "@/hooks/useUnseenAchievements";
import { ProfileAvatar } from "@/components/ProfileAvatar";
import { Sheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";
import { signInWithGoogle } from "@/lib/oauth";
import { BodyPortal } from "@/components/ui/body-portal";
import { LegalConsent } from "@/components/legal/LegalParts";
import { deleteMyAccount } from "@/lib/account-delete.functions";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { useDailyActivity } from "@/hooks/useDailyActivity";
import { DailyGoalPicker, RestDayPicker } from "@/components/streak/StreakSettings";
import { useKeepAwakePref } from "@/lib/keep-awake";
import { OPEN_INSTALL_EVENT } from "@/lib/pwa-install";
import { authLogText } from "@/lib/auth-log";

const db = supabase as any;

export const Route = createFileRoute("/perfil")({
  head: () => ({ meta: [{ title: "Perfil · Manantial" }] }),
  // `amigo`: enlace de invitación (/perfil?amigo=<id>) → abre ese perfil.
  validateSearch: (s: Record<string, unknown>): { amigo?: string } =>
    typeof s.amigo === "string" && /^[0-9a-f-]{36}$/i.test(s.amigo) ? { amigo: s.amigo } : {},
  component: PerfilPage,
});

type FieldMsg = { kind: "ok" | "err" | "warn"; text: string } | null;

const LANG_META: Record<string, { label: string; flag: string }> = {
  es: { label: "Español", flag: "🇪🇸" },
  en: { label: "Inglés", flag: "🇬🇧" },
  he: { label: "Hebreo", flag: "🇮🇱" },
  el: { label: "Griego", flag: "🇬🇷" },
};

/** Pie del perfil: qué es Manantial hoy (compartido por ambas vistas). */
function ProfileFooter() {
  return (
    <p className="text-center text-2xs text-muted-foreground mt-5">
      Manantial · Tu Biblia y devocional de cada día
      <br />
      Varias versiones e idiomas · también sin conexión
    </p>
  );
}

function VersionPicker({
  availableVersions,
  version,
  setVersion,
}: {
  availableVersions: import("@/hooks/useBibleVersionsConfig").MergedVersion[];
  version: string;
  setVersion: (v: import("@/lib/bible").BibleVersionId) => void;
}) {
  const activeLang = availableVersions.find((v) => v.id === version)?.language ?? "es";
  const [open, setOpen] = useState<Record<string, boolean>>({ [activeLang]: true });

  const byLang = availableVersions.reduce<Record<string, typeof availableVersions>>((acc, v) => {
    const lang = v.language;
    (acc[lang] ??= []).push(v);
    return acc;
  }, {});

  const langOrder = ["es", "en", "he", "el"].filter((l) => byLang[l]?.length);

  return (
    <div className="space-y-2">
      {langOrder.map((lang) => {
        const versions = byLang[lang];
        const isOpen = !!open[lang];
        const meta = LANG_META[lang] ?? { label: lang, flag: "" };
        const hasActive = versions.some((v) => v.id === version);
        return (
          <div key={lang} className="rounded-2xl ring-1 ring-border bg-card overflow-hidden">
            <button
              onClick={() => setOpen((prev) => ({ ...prev, [lang]: !prev[lang] }))}
              className="w-full flex items-center gap-2 px-4 py-3 text-left"
            >
              <span className="text-base leading-none">{meta.flag}</span>
              <span className="flex-1 text-caption uppercase tracking-eyebrow font-semibold text-foreground">
                {meta.label}
              </span>
              <span className="text-2xs text-muted-foreground mr-1">{versions.length}</span>
              {hasActive && <span className="size-1.5 rounded-full bg-primary mr-1" />}
              <ChevronDown
                className={
                  "size-3.5 text-muted-foreground transition-transform duration-200 " +
                  (isOpen ? "rotate-180" : "")
                }
              />
            </button>
            {isOpen && (
              <div className="border-t border-border divide-y divide-border">
                {versions.map((v) => {
                  // Solo las versiones LOCALES (datos propios, no API.Bible) se
                  // pueden descargar para uso sin conexión.
                  const isLocal = !!v.dataDir && !v.apiSource && !v.upcoming;
                  return (
                    <div
                      key={v.id}
                      className={
                        "w-full flex items-center gap-2 pr-2 transition " +
                        (version === v.id ? "bg-primary/5" : "hover:bg-muted/40")
                      }
                    >
                      <button
                        onClick={() => setVersion(v.id as import("@/lib/bible").BibleVersionId)}
                        className="flex-1 flex items-center gap-3 px-4 py-3 text-left min-w-0"
                      >
                        <div className="flex-1 text-left min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-foreground truncate">
                              {v.label}
                            </span>
                            <span className="text-micro uppercase tracking-label px-1.5 py-0.5 rounded-full bg-primary/10 text-primary shrink-0">
                              {v.tag}
                            </span>
                          </div>
                          <div className="text-2xs text-muted-foreground truncate">{v.sub}</div>
                        </div>
                        {version === v.id && <Check className="size-4 text-primary shrink-0" />}
                      </button>
                      {isLocal && (
                        <VersionDownloadButton
                          versionId={v.id as import("@/lib/bible").BibleVersionId}
                          label={v.label}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Reescala el avatar a 512px máx y lo re-codifica en webp antes de subirlo:
// solo se muestra como miniatura, así que subir la foto original (hasta 2 MB)
// era storage y egress desperdiciados en cada carga del perfil. Si algo falla
// (formato raro, canvas no disponible) se sube el archivo original tal cual.
const AVATAR_MAX_PX = 512;

async function downscaleAvatar(file: File): Promise<{ blob: Blob; ext: string }> {
  const originalExt =
    file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, AVATAR_MAX_PX / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { blob: file, ext: originalExt };
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.85),
    );
    if (!blob) return { blob: file, ext: originalExt };
    return { blob, ext: "webp" };
  } catch {
    return { blob: file, ext: originalExt };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Piezas del Perfil (nov. 2026): filas agrupadas al estilo de Ajustes de iOS.
// Cada fila lleva su icono en un cuadrito de COLOR propio (como iOS), no todos
// en el primario. Orden: cuenta · apariencia · avisos · lectura · aplicación ·
// sesión.
// ─────────────────────────────────────────────────────────────────────────────

/** Colores de los iconos de las filas (datos, como las paletas de categorías). */
const TONE = {
  gold: "#f2a516",
  amber: "#f59e0b",
  blue: "#2f80ed",
  teal: "#14a394",
  violet: "#8b5cf6",
  red: "#ef4444",
  slate: "#64748b",
  green: "#22a45d",
  orange: "#f2701c",
  pink: "#ec4899",
  rose: "#d23b3b",
  indigo: "#6366f1",
} as const;

function Group({ title, float, children }: { title?: string; float: string; children: ReactNode }) {
  return (
    <section className={`px-5 mt-6 ${float}`}>
      {title && (
        <h2 className="text-caption uppercase tracking-eyebrow text-muted-foreground mb-2 px-1">
          {title}
        </h2>
      )}
      <div className="rounded-2xl bg-card ring-1 ring-border overflow-hidden [&>*+*]:border-t [&>*+*]:border-border/50">
        {children}
      </div>
    </section>
  );
}

/** Icono de fila: cuadrito de color con el glifo en blanco (como Ajustes de iOS). */
function RowIcon({
  icon: Icon,
  color,
  badge,
  children,
}: {
  icon?: typeof Sun;
  color: string;
  badge?: boolean;
  children?: ReactNode;
}) {
  return (
    <span
      className="relative size-8 rounded-lg flex items-center justify-center shrink-0 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_1px_2px_rgb(0_0_0/0.15)]"
      style={{
        background: `linear-gradient(180deg, color-mix(in oklab, ${color} 82%, white), ${color})`,
      }}
    >
      {Icon ? <Icon className="size-[17px]" strokeWidth={2} /> : children}
      {badge && (
        <span className="absolute -top-1 -right-1 size-3 rounded-full bg-streak ring-2 ring-card" />
      )}
    </span>
  );
}

const ROW =
  "w-full flex items-center gap-3 px-4 py-3 min-h-[52px] text-left hover:bg-secondary/40 active:bg-secondary/60 transition-colors";

function RowText({ label, sub }: { label: string; sub?: string }) {
  return (
    <span className="flex-1 min-w-0">
      <span className="block text-body-sm font-medium text-foreground truncate">{label}</span>
      {sub && <span className="block text-caption text-muted-foreground truncate">{sub}</span>}
    </span>
  );
}

function Chevron({ open }: { open?: boolean }) {
  return (
    <ChevronRight
      className={
        "size-4 text-muted-foreground/50 shrink-0 transition-transform duration-200 " +
        (open ? "rotate-90" : "")
      }
    />
  );
}

/** Fila que se toca: icono, texto, valor a la derecha y chevron. */
function Row({
  icon,
  color,
  label,
  sub,
  value,
  onClick,
  chevronOpen,
}: {
  icon: typeof Sun;
  color: string;
  label: string;
  sub?: string;
  value?: ReactNode;
  onClick: () => void;
  /** Fila desplegable: el chevron gira en vez de apuntar a otra pantalla. */
  chevronOpen?: boolean;
}) {
  return (
    <button type="button" onClick={onClick} aria-expanded={chevronOpen} className={ROW}>
      <RowIcon icon={icon} color={color} />
      <RowText label={label} sub={sub} />
      {value != null && (
        <span className="text-footnote text-muted-foreground shrink-0 max-w-[45%] truncate">
          {value}
        </span>
      )}
      <Chevron open={chevronOpen} />
    </button>
  );
}

function LinkRow({
  to,
  icon,
  color,
  label,
  sub,
  badge,
}: {
  to: "/logros" | "/admin";
  icon: typeof Sun;
  color: string;
  label: string;
  sub?: string;
  badge?: boolean;
}) {
  return (
    <Link to={to} className={ROW}>
      <RowIcon icon={icon} color={color} badge={badge} />
      <RowText label={label} sub={sub} />
      <Chevron />
    </Link>
  );
}

/** Hoja de ajustes: cabecera fija y UN contenedor que se desplaza. */
function SettingsSheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  // En <body>: las secciones del Perfil entran con transform (animate-float-up)
  // y una hoja `fixed` dentro de ellas quedaba anclada a la sección, flotando a
  // media pantalla en vez de pegada abajo.
  return (
    <BodyPortal>
      <Sheet
        onClose={onClose}
        label={title}
        className="verse-sheet sheet-solid glass-surface rounded-t-3xl max-h-[85dvh] shadow-2xl"
      >
        <SheetGrabber />
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 pb-3">
          <h2 className="text-headline font-semibold text-foreground">{title}</h2>
          <SheetClose />
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
          {children}
        </div>
      </Sheet>
    </BodyPortal>
  );
}

const MODES: { id: ColorMode; label: string; icon: typeof Sun }[] = [
  { id: "light", label: "Claro", icon: Sun },
  { id: "dark", label: "Oscuro", icon: Moon },
  { id: "system", label: "Auto", icon: Smartphone },
];

function Swatch({ colors, size = "size-3.5" }: { colors: readonly string[]; size?: string }) {
  return (
    <span className="flex -space-x-1 shrink-0">
      {colors.map((c, i) => (
        <span
          key={i}
          className={`${size} rounded-full ring-2 ring-card`}
          style={{ background: c }}
        />
      ))}
    </span>
  );
}

/** Apariencia: el modo dentro de su fila y los temas en una fila que se
 *  despliega. */
function AppearanceGroup({ float }: { float: string }) {
  const { theme, mode, setTheme, setMode } = useTheme();
  const [open, setOpen] = useState(false);
  const current = THEMES.find((t) => t.id === theme) ?? THEMES[0];
  // Temas en pruebas (Personalizado): solo administradores (o quien ya lo
  // tenga puesto). Misma consulta y clave que el panel (admin.tsx).
  const { user } = useSession();
  const adminQ = useQuery({
    queryKey: ["admin-check", user?.id],
    enabled: !!user && open,
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("profiles")
        .select("role")
        .eq("id", user!.id)
        .single();
      return data?.role === "admin";
    },
  });
  const isAdmin = adminQ.data === true;
  const regular = THEMES.filter((t) => !t.adminOnly);
  const testing = THEMES.filter((t) => t.adminOnly && (isAdmin || theme === t.id));
  return (
    <Group title="Apariencia" float={float}>
      <div className="flex items-center gap-3 px-4 py-2.5 min-h-[52px]">
        <RowIcon icon={SunMoon} color={TONE.amber} />
        <span className="flex-1 min-w-0 text-body-sm font-medium text-foreground">Modo</span>
        <Segmented
          size="sm"
          label="Modo"
          value={mode}
          onChange={setMode}
          className="w-[12.5rem] shrink-0"
          options={MODES.map(({ id, label }) => ({ id, label }))}
        />
      </div>
      <div>
        <Row
          icon={Palette}
          color={TONE.violet}
          label="Tema"
          value={
            <span className="inline-flex items-center gap-2">
              <Swatch colors={current.swatch} />
              {current.label}
            </span>
          }
          onClick={() => setOpen((v) => !v)}
          chevronOpen={open}
        />
        {open && (
          <div className="grid grid-cols-2 gap-2 px-3 pb-3 pt-1 animate-float-up">
            {regular.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTheme(t.id)}
                data-state={theme === t.id ? "current" : undefined}
                aria-pressed={theme === t.id}
                className="raised min-w-0 px-2.5 py-2 rounded-xl flex items-center gap-2 text-left"
              >
                <Swatch colors={t.swatch} size="size-4" />
                <span className="flex-1 min-w-0 text-footnote font-medium text-foreground truncate">
                  {t.label}
                </span>
                {theme === t.id && <Check className="size-3.5 text-primary shrink-0" />}
              </button>
            ))}
            {/* Los de prueba ocupan la fila ENTERA: la cuadrícula de 2 queda
                pareja (10 temas + uno ancho) y se distinguen de los de fábrica. */}
            {testing.map((t) => (
              <div key={t.id} className="col-span-2 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => setTheme(t.id)}
                  data-state={theme === t.id ? "current" : undefined}
                  aria-pressed={theme === t.id}
                  className="raised min-w-0 px-2.5 py-2 rounded-xl flex items-center gap-2 text-left"
                >
                  <Swatch colors={t.swatch} size="size-4" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-footnote font-medium text-foreground truncate">
                      {t.label}
                    </span>
                    <span className="block text-caption text-muted-foreground truncate">
                      {t.sub} · en pruebas
                    </span>
                  </span>
                  {theme === t.id && <Check className="size-3.5 text-primary shrink-0" />}
                </button>
                {t.id === "custom" && theme === "custom" && <CustomPalettePicker />}
              </div>
            ))}
          </div>
        )}
      </div>
    </Group>
  );
}

/** Tono e intensidad del tema Personalizado (en pruebas). Tonos elegidos a
 *  mano, no un selector libre: con algunos colores el texto no se leía. */
function CustomPalettePicker() {
  const [palette, setPalette] = useState<CustomPalette>(() => loadCustomPalette());
  const pick = (p: CustomPalette) => {
    setPalette(p);
    saveCustomPalette(p);
  };
  const intensity = CUSTOM_INTENSITIES.reduce((best, x) =>
    Math.abs(x.k - palette.k) < Math.abs(best.k - palette.k) ? x : best,
  ).id;
  return (
    <div className="rounded-xl bg-muted/40 px-3 py-3 space-y-3">
      <div className="grid grid-cols-6 gap-2" role="radiogroup" aria-label="Tono">
        {CUSTOM_HUES.map((hue) => {
          const on = palette.h === hue.h;
          return (
            <button
              key={hue.id}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={hue.label}
              title={hue.label}
              onClick={() => pick({ ...palette, h: hue.h })}
              className={
                "aspect-square rounded-full grid place-items-center transition-transform active:scale-90 " +
                (on ? "ring-2 ring-offset-2 ring-offset-card ring-foreground/70" : "")
              }
              style={{
                background: `linear-gradient(135deg, oklch(0.8 ${0.1 * palette.k} ${hue.h}), oklch(0.55 ${0.17 * palette.k} ${hue.h}))`,
              }}
            >
              {on && <Check className="size-3.5 text-white drop-shadow" strokeWidth={3} />}
            </button>
          );
        })}
      </div>
      <Segmented
        size="sm"
        label="Intensidad"
        value={intensity}
        onChange={(id) => pick({ ...palette, k: CUSTOM_INTENSITIES.find((x) => x.id === id)!.k })}
        options={CUSTOM_INTENSITIES.map(({ id, label }) => ({ id, label }))}
      />
    </div>
  );
}

/** Avisos: UNA fila que abre recordatorio, aviso de racha y vibración juntos. */
function AlertsGroup({ float }: { float: string }) {
  const [open, setOpen] = useState(false);
  // App nativa: aún sin notificaciones (APNs pendiente, docs/PUSH-IOS-APNS.md).
  // El Web Push no existe en el WebView y su aviso pedía instalar la PWA.
  const native = useIsNativeApp();
  // «Ver cómo instalar» (dentro de la hoja, sin soporte de push) despliega los
  // pasos en Manantial → Poner en pantalla de inicio: cerrar la hoja, si no
  // los tapaba.
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener(OPEN_INSTALL_EVENT, close);
    return () => window.removeEventListener(OPEN_INSTALL_EVENT, close);
  }, []);
  return (
    <Group title="Avisos" float={float}>
      <Row
        icon={Bell}
        color={TONE.red}
        label={native ? "Vibración" : "Notificaciones y vibración"}
        sub={
          native
            ? "Toques al elegir versículos y acciones"
            : "Versículo del día, aviso de racha y vibración"
        }
        onClick={() => setOpen(true)}
      />
      {open && (
        <SettingsSheet title="Avisos" onClose={() => setOpen(false)}>
          {!native && <NotificationSettings />}
          <HapticsSetting />
        </SettingsSheet>
      )}
    </Group>
  );
}

/** Fila con interruptor (ajuste que se cambia ahí mismo, sin hoja). */
function SwitchRow({
  icon,
  color,
  label,
  sub,
  checked,
  onChange,
}: {
  icon: typeof Sun;
  color: string;
  label: string;
  sub?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className={ROW + " cursor-pointer"}>
      <RowIcon icon={icon} color={color} />
      <RowText label={label} sub={sub} />
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  );
}

const DAY_NAMES = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

/** Mi racha: día de reposo y meta diaria, cada uno en su hoja. */
function StreakGroup({ float }: { float: string }) {
  const { restWeekday, dailyGoal } = useDailyActivity();
  const [sheet, setSheet] = useState<"rest" | "goal" | null>(null);
  const close = () => setSheet(null);
  // Datos de la cuenta (caché del cliente): se pintan tras montar.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return (
    <Group title="Mi racha" float={float}>
      <Row
        icon={Leaf}
        color={TONE.green}
        label="Día de reposo"
        sub="Ese día no rompe tu racha"
        value={mounted ? (restWeekday ? DAY_NAMES[restWeekday - 1] : "Ninguno") : undefined}
        onClick={() => setSheet("rest")}
      />
      <Row
        icon={Target}
        color={TONE.orange}
        label="Meta diaria"
        value={mounted ? `${dailyGoal} ${dailyGoal === 1 ? "capítulo" : "capítulos"}` : undefined}
        onClick={() => setSheet("goal")}
      />
      {sheet === "rest" && (
        <SettingsSheet title="Día de reposo" onClose={close}>
          <p className="text-footnote text-muted-foreground mb-3">
            Elige un día de la semana para descansar: no rompe tu racha ni gasta gracia. Si lees ese
            día, cuenta igual. Empieza a contar desde mañana.
          </p>
          <RestDayPicker restWeekday={restWeekday} />
        </SettingsSheet>
      )}
      {sheet === "goal" && (
        <SettingsSheet title="Meta diaria" onClose={close}>
          <p className="text-footnote text-muted-foreground mb-3">
            Cuántos capítulos quieres leer cada día. Tu racha no cambia: con uno sigue contando. La
            meta se ve en Inicio («1/2»), te avisa al cumplirla y la meta semanal cuenta los días
            que la cumples.
          </p>
          <DailyGoalPicker goal={dailyGoal} />
        </SettingsSheet>
      )}
    </Group>
  );
}

const SHARE_TEXT = "Te comparto Manantial: la Biblia y un devocional para cada día.";

/** Manantial: instalar (si hace falta), invitar, sugerencias y «Acerca de».
 *  Así «Aplicación» no queda sola al final. */
function ManantialGroup({ float }: { float: string }) {
  const [sheet, setSheet] = useState<"feedback" | "about" | null>(null);
  const close = () => setSheet(null);

  async function invite() {
    const url = publicOrigin();
    try {
      if (await shareText({ title: "Manantial", text: SHARE_TEXT, url })) return;
      await navigator.clipboard.writeText(`${SHARE_TEXT} ${url}`);
      toast.success("Enlace copiado", { description: "Pégalo en un mensaje para invitar." });
    } catch {
      /* compartir cancelado */
    }
  }

  return (
    <Group title="Manantial" float={float}>
      <InstallAppEntry row />
      <Row
        icon={Heart}
        color={TONE.pink}
        label="Invitar a alguien"
        sub="Comparte Manantial con un enlace"
        onClick={invite}
      />
      <Row
        icon={MessageSquare}
        color={TONE.teal}
        label="Enviar una sugerencia"
        sub="Cuéntanos qué mejorar"
        onClick={() => setSheet("feedback")}
      />
      <Row icon={Info} color={TONE.slate} label="Acerca de" onClick={() => setSheet("about")} />
      {sheet === "feedback" && (
        <SettingsSheet title="Enviar una sugerencia" onClose={close}>
          <FeedbackForm onSent={close} />
        </SettingsSheet>
      )}
      {sheet === "about" && (
        <SettingsSheet title="Acerca de" onClose={close}>
          <AboutContent />
        </SettingsSheet>
      )}
    </Group>
  );
}

function FeedbackForm({ onSent }: { onSent: () => void }) {
  const { user } = useSession();
  const [text, setText] = useState("");
  const [contact, setContact] = useState("");
  const [busy, setBusy] = useState(false);
  const ok = text.trim().length >= 3;
  async function send() {
    if (!ok || busy) return;
    setBusy(true);
    const { error } = await db.from("app_feedback").insert({
      user_id: user?.id ?? null,
      message: text.trim().slice(0, 2000),
      contact: contact.trim() ? contact.trim().slice(0, 200) : null,
    });
    setBusy(false);
    if (error) {
      toast.error("No se pudo enviar. Revisa tu conexión e inténtalo de nuevo.");
      return;
    }
    toast.success("¡Gracias!", { description: "Leemos cada sugerencia." });
    onSent();
  }
  return (
    <div className="space-y-3">
      <p className="text-footnote text-muted-foreground">
        ¿Algo que mejorar, un error o una idea? Lo lee el equipo de Manantial.
      </p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={5}
        maxLength={2000}
        placeholder="Escribe tu sugerencia…"
        className="field-sunken w-full rounded-2xl px-3.5 py-3 text-base text-foreground placeholder:text-muted-foreground outline-none resize-none"
      />
      <input
        value={contact}
        onChange={(e) => setContact(e.target.value)}
        maxLength={200}
        placeholder="Tu correo (opcional, por si te respondemos)"
        className="field-sunken w-full h-11 rounded-xl px-3.5 text-base text-foreground placeholder:text-muted-foreground outline-none"
      />
      <button
        type="button"
        onClick={send}
        disabled={!ok || busy}
        className="btn-tint w-full h-12 rounded-xl text-body-sm font-semibold disabled:opacity-50"
      >
        {busy ? "Enviando…" : "Enviar"}
      </button>
    </div>
  );
}

/** Registro de la sesión en este dispositivo (auth-log.ts): para saber por qué
 *  se cerró una sesión. Solo aparece si hay algo registrado. */
function SessionDiagnostics() {
  const [text, setText] = useState("");
  useEffect(() => setText(authLogText()), []);
  if (!text) return null;
  return (
    <section>
      <h3 className="text-caption uppercase tracking-eyebrow text-muted-foreground mb-2">
        Diagnóstico de la sesión
      </h3>
      <pre className="rounded-2xl ring-1 ring-border bg-card p-3 text-2xs text-muted-foreground whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
        {text}
      </pre>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            toast.success("Copiado");
          } catch {
            /* sin portapapeles */
          }
        }}
        className="mt-2 text-footnote font-semibold text-primary"
      >
        Copiar
      </button>
    </section>
  );
}

function AboutContent() {
  const { availableVersions } = useBibleVersionsConfig();
  const credits = availableVersions.filter((v) => !!v.copyright && !v.upcoming);
  return (
    <div className="space-y-5">
      <div className="text-center pt-1">
        <p className="font-display italic text-2xl text-foreground">Manantial</p>
        <p className="text-footnote text-muted-foreground">
          Tu Biblia y devocional de cada día · también sin conexión
        </p>
      </div>

      <section>
        <h3 className="text-caption uppercase tracking-eyebrow text-muted-foreground mb-2">
          Traducciones de la Biblia
        </h3>
        <div className="rounded-2xl ring-1 ring-border bg-card divide-y divide-border/60">
          {credits.map((v) => (
            <div key={v.id} className="px-4 py-3">
              <p className="text-body-sm font-semibold text-foreground">{v.label}</p>
              <p className="text-caption text-muted-foreground leading-snug mt-0.5">
                {v.copyright}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h3 className="text-caption uppercase tracking-eyebrow text-muted-foreground mb-2">
          Privacidad
        </h3>
        <div className="text-footnote text-muted-foreground space-y-2 leading-relaxed">
          <p>
            Manantial guarda solo lo necesario para acompañar tu lectura: capítulos leídos, racha,
            subrayados, notas, favoritos y tus ajustes. Sin cuenta, se guarda en nuestro servidor
            como un invitado anónimo (sin nombre ni correo) al que solo se llega desde este
            dispositivo; crea tu cuenta para no perderlo si cambias de teléfono.
          </p>
          <p>
            Sin publicidad ni rastreo, y no vendemos tus datos. «Explorar» y «Buscar por idea»
            envían a un servicio de IA el versículo o lo que buscas, nunca tus datos personales. Las
            traducciones con licencia (NBLA, NVI, NTV…) reciben estadísticas anónimas de lectura,
            como exige su licencia.
          </p>
          <p>
            Puedes borrar tu cuenta y todo lo guardado cuando quieras desde «Eliminar cuenta», al
            final del Perfil.
          </p>
        </div>
        <div className="mt-3 rounded-2xl ring-1 ring-border bg-card divide-y divide-border/60">
          <Link
            to="/privacidad"
            className="flex items-center justify-between px-4 py-3 text-body-sm font-medium text-foreground"
          >
            Política de privacidad
            <ChevronRight className="size-4 text-muted-foreground/60" />
          </Link>
          <Link
            to="/terminos"
            className="flex items-center justify-between px-4 py-3 text-body-sm font-medium text-foreground"
          >
            Términos de uso
            <ChevronRight className="size-4 text-muted-foreground/60" />
          </Link>
        </div>
      </section>

      <SessionDiagnostics />
    </div>
  );
}

/** Lectura: versión bíblica y sin conexión (cada una en su hoja, como en la
 *  primera reestructuración) + palabras de Jesús en rojo y pantalla encendida
 *  (interruptores; la pantalla, también en el menú del capítulo). */
function ReadingGroup({ float }: { float: string }) {
  const { version, setVersion, redLetters, setRedLetters } = useTheme();
  const keepAwake = useKeepAwakePref();
  const { availableVersions } = useBibleVersionsConfig();
  const [sheet, setSheet] = useState<"version" | "offline" | null>(null);
  const close = () => setSheet(null);
  const current = availableVersions.find((v) => v.id === version);
  const localVersions = availableVersions.filter((v) => !!v.dataDir && !v.apiSource && !v.upcoming);
  return (
    <Group title="Lectura" float={float}>
      <Row
        icon={BookOpen}
        color={TONE.blue}
        label="Versión bíblica"
        value={current?.short ?? version.toUpperCase()}
        onClick={() => setSheet("version")}
      />
      <Row
        icon={Download}
        color={TONE.teal}
        label="Sin conexión"
        sub="Descarga libros para leer sin internet"
        onClick={() => setSheet("offline")}
      />
      <SwitchRow
        icon={Quote}
        color={TONE.rose}
        label="Palabras de Jesús en rojo"
        checked={redLetters}
        onChange={setRedLetters}
      />
      {keepAwake.supported && (
        <SwitchRow
          icon={SunDim}
          color={TONE.indigo}
          label="Pantalla encendida"
          sub="No se apaga mientras lees"
          checked={keepAwake.on}
          onChange={keepAwake.setOn}
        />
      )}

      {sheet === "version" && (
        <SettingsSheet title="Versión bíblica" onClose={close}>
          <VersionPicker
            availableVersions={availableVersions}
            version={version}
            setVersion={setVersion}
          />
        </SettingsSheet>
      )}
      {sheet === "offline" && (
        <SettingsSheet title="Sin conexión" onClose={close}>
          <p className="text-footnote text-muted-foreground mb-3">
            Toca <Download className="inline size-3 -mt-0.5" /> para guardar una versión entera en
            el teléfono. Las versiones de la API (NTV, NVI, NBLA…) no se descargan: solo guardan los
            últimos capítulos que abriste.
          </p>
          <div className="rounded-2xl ring-1 ring-border bg-card overflow-hidden divide-y divide-border mb-3">
            {localVersions.map((v) => (
              <div key={v.id} className="flex items-center gap-2 pl-4 pr-2 py-2.5">
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-foreground truncate">{v.label}</div>
                  <div className="text-2xs text-muted-foreground truncate">{v.sub}</div>
                </div>
                <VersionDownloadButton
                  versionId={v.id as import("@/lib/bible").BibleVersionId}
                  label={v.label}
                />
              </div>
            ))}
          </div>
          <OfflineExtras />
        </SettingsSheet>
      )}
    </Group>
  );
}

/** Botones de «Guarda tu progreso»: en relieve, con canto inferior (se hunden al tocar). */
const SAVE_BTN =
  "w-full h-12 rounded-xl flex items-center justify-center gap-2.5 text-body-sm font-semibold transition-[transform,box-shadow] duration-100 active:translate-y-[2px]";

/** Guardar el progreso (invitado o sin cuenta): Google de un toque, conservando lo guardado. */
function SaveProgress({ hasSession }: { hasSession: boolean }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function google() {
    setErr(null);
    setBusy(true);
    const { error } = await signInWithGoogle();
    setBusy(false);
    if (error) setErr(error);
  }
  return (
    <div className="px-4 pb-4">
      <p className="text-headline font-semibold text-foreground">Guarda tu progreso</p>
      <p className="text-footnote text-muted-foreground mt-1 leading-snug">
        {hasSession
          ? "Hoy solo puedes usarlo en este teléfono. Entra o crea tu cuenta en un toque y tu racha, favoritos y notas te seguirán a cualquier teléfono."
          : "Entra o crea tu cuenta en un toque y tu racha, favoritos y notas te seguirán a cualquier teléfono."}
      </p>
      <button
        type="button"
        onClick={google}
        disabled={busy}
        className={`${SAVE_BTN} mt-3.5 bg-background text-foreground shadow-[inset_0_0_0_1.5px_var(--border),0_3px_0_var(--border)] active:shadow-[inset_0_0_0_1.5px_var(--border),0_1px_0_var(--border)] disabled:opacity-60`}
      >
        <GoogleIcon />
        {busy ? "Abriendo Google…" : "Continuar con Google"}
      </button>
      {/* Google sirve para las dos cosas (entra si ya hay cuenta, la crea si
          no). El correo es el camino secundario: una sola pantalla con
          «Entrar · Crear cuenta» (/login). */}
      <Link
        to="/login"
        className="mt-3.5 block text-center text-footnote font-semibold text-primary hover:opacity-80"
      >
        Usar correo y contraseña
      </Link>
      <LegalConsent className="mt-3" />
      {err && (
        <p className="mt-2 text-caption text-destructive flex items-center gap-1.5">
          <AlertCircle className="size-3 shrink-0" /> {err}
        </p>
      )}
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg className="size-5" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </svg>
  );
}

/** Confirmación en línea para lo que no se deshace. */
function ConfirmInline({
  text,
  action,
  onCancel,
  onConfirm,
  busy,
  disabled,
  children,
  scrollIntoView,
}: {
  text: string;
  action: string;
  onCancel: () => void;
  onConfirm: () => void;
  busy?: boolean;
  disabled?: boolean;
  children?: ReactNode;
  /** Al aparecer, se desplaza a la vista (si no, quedaba bajo la barra inferior). */
  scrollIntoView?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scrollIntoView) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [scrollIntoView]);
  return (
    <div
      ref={ref}
      className="rounded-2xl bg-destructive/10 ring-1 ring-destructive/30 p-3 space-y-2"
    >
      <p className="text-xs text-destructive text-center font-medium">{text}</p>
      {children}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 h-9 rounded-lg bg-card ring-1 ring-border text-xs font-medium text-foreground hover:bg-secondary transition"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy || disabled}
          className="flex-1 h-9 rounded-lg bg-destructive text-xs font-semibold text-white hover:bg-destructive/90 transition disabled:opacity-50"
        >
          {busy ? "…" : action}
        </button>
      </div>
    </div>
  );
}

function PerfilPage() {
  // Entrada solo la 1.ª visita de la sesión (ver useEntranceFloat).
  const float = useEntranceFloat("perfil");
  const { user, loading } = useSession();
  const isGuest = useIsGuest();
  const navigate = useNavigate();
  const updateName = useServerFn(updateDisplayName);
  const unseenAchievements = useUnseenAchievements().length;

  // Inicializados desde la sesión ya cacheada para que la cabecera no
  // parpadee ("Sin nombre" → nombre real) en cada visita al perfil.
  const [name, setName] = useState(() => user?.user_metadata?.display_name ?? "");
  const [email, setEmail] = useState(() => user?.email ?? "");
  const [pw, setPw] = useState("");
  const [showPw, setShowPw] = useState(false);

  const [nameMsg, setNameMsg] = useState<FieldMsg>(null);
  const [emailMsg, setEmailMsg] = useState<FieldMsg>(null);
  const [pwMsg, setPwMsg] = useState<FieldMsg>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteWord, setDeleteWord] = useState("");
  const [deleteErr, setDeleteErr] = useState<string | null>(null);
  const deleteMine = useServerFn(deleteMyAccount);
  const [accountOpen, setAccountOpen] = useState(false);
  // «Mi perfil» es la MISMA vista que ven los demás (con «Editar perfil» y mis
  // amigos); no hay una copia aparte en los ajustes.
  const [profileOpen, setProfileOpen] = useState(false);
  const { amigo } = Route.useSearch();

  // Solo guarda la subida recién hecha; para el resto la foto se deriva del
  // query cacheado, así no hay frame de iniciales antes de que aparezca.
  const [avatarOverride, setAvatarOverride] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarErr, setAvatarErr] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const profileQ = useQuery({
    queryKey: ["profile-meta", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await db
        .from("profiles")
        .select("created_at, role, avatar_url")
        .eq("id", user!.id)
        .single();
      return data as { created_at: string; role: string; avatar_url: string | null } | null;
    },
    // Sin staleTime el perfil se refetcheaba en CADA visita y toda la
    // cabecera (foto, "miembro desde", botón admin) se re-montaba visiblemente.
    staleTime: 5 * 60 * 1000,
  });

  const avatarUrl = avatarOverride ?? profileQ.data?.avatar_url ?? null;

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    const MAX_MB = 2;
    if (file.size > MAX_MB * 1024 * 1024) {
      setAvatarErr(`La imagen pesa más de ${MAX_MB} MB. Elige una más pequeña.`);
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    const allowed = ["image/png", "image/jpeg", "image/webp"];
    if (!allowed.includes(file.type)) {
      setAvatarErr("Formato no permitido. Usa PNG, JPG o WebP.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setAvatarErr(null);
    setAvatarBusy(true);
    try {
      const { blob, ext } = await downscaleAvatar(file);
      const path = `${user.id}/avatar.${ext}`;
      const { error: upErr } = await supabase.storage.from("Avatars").upload(path, blob, {
        upsert: true,
        contentType: blob.type || file.type,
        // La URL pública lleva ?t=<timestamp> como cache-bust en cada subida,
        // así que el CDN puede cachear cada versión indefinidamente.
        cacheControl: "31536000",
      });
      if (upErr) throw upErr;
      const {
        data: { publicUrl },
      } = supabase.storage.from("Avatars").getPublicUrl(path);
      const urlWithBust = `${publicUrl}?t=${Date.now()}`;
      await db.from("profiles").update({ avatar_url: urlWithBust }).eq("id", user.id);
      setAvatarOverride(urlWithBust);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error al subir la imagen";
      setAvatarErr(msg);
    } finally {
      setAvatarBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  useEffect(() => {
    setName(user?.user_metadata?.display_name ?? "");
    setEmail(user?.email ?? "");
  }, [user]);

  function flash(set: (m: FieldMsg) => void, kind: "ok" | "err" | "warn", text: string) {
    set({ kind, text });
    setTimeout(() => set(null), 4000);
  }

  async function saveName() {
    if (!name.trim()) return;
    setBusy("name");
    try {
      await updateName({ data: { display_name: name.trim() } });
      await supabase.auth.updateUser({ data: { display_name: name.trim() } });
      flash(setNameMsg, "ok", "Nombre actualizado");
    } catch (e) {
      flash(setNameMsg, "err", e instanceof Error ? e.message : "Error al guardar");
    } finally {
      setBusy(null);
    }
  }

  async function saveEmail() {
    if (!email.trim()) return;
    setBusy("email");
    const { error } = await supabase.auth.updateUser({ email: email.trim() });
    setBusy(null);
    if (error) flash(setEmailMsg, "err", authErrorMessage(error));
    else flash(setEmailMsg, "warn", "Confirma el cambio en tu correo anterior");
  }

  async function savePassword() {
    if (pw.length < 8) {
      flash(setPwMsg, "err", "Mínimo 8 caracteres");
      return;
    }
    setBusy("pw");
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(null);
    if (error) flash(setPwMsg, "err", authErrorMessage(error));
    else {
      flash(setPwMsg, "ok", "Contraseña actualizada");
      setPw("");
    }
  }

  async function deleteAccount() {
    setBusy("delete");
    setDeleteErr(null);
    try {
      await deleteMine();
      await signOut();
    } catch (e) {
      setDeleteErr(
        e instanceof Error && e.message ? e.message : "No se pudo eliminar. Intenta de nuevo.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function signOut() {
    await signOutUser();
    // Sin cuenta la app sigue funcionando: se vuelve al inicio, no al login.
    navigate({ to: "/" });
  }

  const displayName = user?.user_metadata?.display_name || name;
  const initials = (displayName || user?.email || "?")[0].toUpperCase();

  const memberSince = profileQ.data?.created_at
    ? new Date(profileQ.data.created_at).toLocaleDateString("es", {
        month: "long",
        year: "numeric",
      })
    : null;

  const pwStrength =
    pw.length === 0 ? 0 : pw.length < 8 ? 1 : pw.length < 12 ? 2 : pw.length < 16 ? 3 : 4;

  // Sin sesión (visitante que aún no guardó nada) o invitado: perfil ligero con
  // la invitación a crear cuenta. Mientras la sesión resuelve se pinta el
  // perfil completo (como antes) para no parpadear el de invitado en una cuenta.
  if (isGuest || (!loading && !user)) {
    return <GuestPerfilPage onSignOut={isGuest ? signOut : null} />;
  }

  return (
    <AppShell>
      {/* Vidrio en tarjetas y botones (mismo material que el Inicio; ver
          .glass-surface en styles.css). display:contents: no cambia el layout. */}
      <div className="glass-surface contents">
        <PageHeader className={float} eyebrow="Cuenta y ajustes" title="Perfil" />

        {/* ── Cuenta: foto (se toca para cambiarla) + nombre/correo → hoja ── */}
        <section className={`px-5 mt-4 ${float}`}>
          <div className="rounded-2xl bg-card ring-1 ring-border overflow-hidden [&>*+*]:border-t [&>*+*]:border-border/50">
            <div className="flex items-center gap-3 pl-4">
              <div className="relative shrink-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  style={{ display: "none" }}
                  onChange={handleAvatarChange}
                />
                <button
                  type="button"
                  onClick={() => {
                    setAvatarErr(null);
                    fileInputRef.current?.click();
                  }}
                  disabled={avatarBusy}
                  aria-label="Cambiar foto de perfil"
                  className="block size-14 rounded-full overflow-hidden ring-2 ring-border shadow-sm focus:outline-none disabled:opacity-70"
                >
                  <ProfileAvatar
                    uid={user?.id}
                    // undefined mientras llega el perfil (o sin red): el avatar
                    // muestra ya la copia guardada en el teléfono en vez de las
                    // iniciales. Sin cuenta, null (iniciales).
                    url={
                      avatarOverride ??
                      (user && profileQ.data === undefined ? undefined : avatarUrl)
                    }
                    fallback={
                      <div className="size-full bg-gradient-to-br from-sky-100 to-sky-400 flex items-center justify-center font-display italic text-2xl text-sky-900">
                        {initials}
                      </div>
                    }
                  />
                </button>
                <span className="pointer-events-none absolute bottom-0 right-0 size-5 rounded-full bg-foreground border-2 border-card flex items-center justify-center">
                  {avatarBusy ? (
                    <span className="size-2.5 block rounded-full border border-background/60 border-t-transparent animate-spin" />
                  ) : (
                    <Pencil className="size-2.5 text-background" strokeWidth={2} />
                  )}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setProfileOpen(true)}
                className="flex-1 min-w-0 flex items-center gap-2 py-4 pr-4 text-left"
              >
                <span className="flex-1 min-w-0">
                  <span className="block text-headline font-semibold text-foreground truncate">
                    {displayName || "Sin nombre"}
                  </span>
                  <span className="block text-footnote text-muted-foreground truncate">
                    {user?.email}
                  </span>
                  <span className="block text-caption text-primary font-medium mt-0.5">
                    Ver mi perfil y mis amigos
                  </span>
                </span>
                <ChevronRight className="size-4 text-muted-foreground/50 shrink-0" />
              </button>
            </div>
            <LinkRow
              to="/logros"
              icon={Sparkles}
              color={TONE.gold}
              label="Mi constancia"
              sub={
                unseenAchievements > 0
                  ? `${unseenAchievements} logro${unseenAchievements !== 1 ? "s" : ""} nuevo${unseenAchievements !== 1 ? "s" : ""} sin ver`
                  : "Racha, etapas y logros"
              }
              badge={unseenAchievements > 0}
            />
          </div>
          {avatarErr && (
            <div className="mt-2 text-xs px-3 py-2 rounded-xl bg-destructive/10 text-destructive flex items-center gap-1.5">
              <AlertCircle className="size-3 shrink-0" />
              {avatarErr}
            </div>
          )}
        </section>

        <StreakGroup float={float} />
        <AppearanceGroup float={float} />
        <ReadingGroup float={float} />
        <AlertsGroup float={float} />
        <ManantialGroup float={float} />

        {profileQ.data?.role === "admin" && (
          <Group float={float}>
            <LinkRow
              to="/admin"
              icon={ShieldCheck}
              color={TONE.slate}
              label="Panel de administración"
            />
          </Group>
        )}

        {/* ── Sesión ── */}
        <section className={`px-5 mt-6 mb-4 ${float}`}>
          <button
            type="button"
            onClick={signOut}
            className="w-full h-12 rounded-2xl bg-card ring-1 ring-border text-body-sm font-semibold text-destructive flex items-center justify-center gap-2 hover:bg-secondary/50 transition"
          >
            <LogOut className="size-4" /> Cerrar sesión
          </button>
          <div className="mt-3">
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="mx-auto flex items-center gap-1.5 text-caption font-medium text-muted-foreground hover:text-destructive transition"
              >
                <Trash2 className="size-3" strokeWidth={1.8} /> Eliminar cuenta
              </button>
            ) : (
              // Borrado REAL e irreversible: se pide escribir ELIMINAR para que un
              // toque sin querer no se lleve la racha y todo lo guardado.
              <ConfirmInline
                scrollIntoView
                text="Se borrarán tu cuenta, tu racha, tus logros, favoritos y notas. No se puede deshacer."
                action="Eliminar para siempre"
                busy={busy === "delete"}
                disabled={deleteWord.trim().toUpperCase() !== "ELIMINAR"}
                onCancel={() => {
                  setConfirmDelete(false);
                  setDeleteWord("");
                  setDeleteErr(null);
                }}
                onConfirm={deleteAccount}
              >
                <input
                  value={deleteWord}
                  onChange={(e) => setDeleteWord(e.target.value)}
                  placeholder="Escribe ELIMINAR"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  aria-label="Escribe ELIMINAR para confirmar"
                  className="w-full h-10 rounded-lg bg-card ring-1 ring-destructive/30 px-3 text-base text-center text-foreground outline-none placeholder:text-muted-foreground/70"
                />
                {deleteErr && (
                  <p className="text-caption text-destructive text-center">{deleteErr}</p>
                )}
              </ConfirmInline>
            )}
          </div>
          {memberSince && (
            <p className="text-center text-2xs text-muted-foreground/70 mt-4 flex items-center justify-center gap-1">
              <Calendar className="size-2.5" strokeWidth={2} />
              Miembro desde {memberSince}
            </p>
          )}
          <ProfileFooter />
        </section>

        {profileOpen && user && (
          <PublicProfileSheet
            userId={user.id}
            fallbackName={displayName || "Sin nombre"}
            fallbackAvatar={avatarUrl}
            onEdit={() => setAccountOpen(true)}
            onClose={() => setProfileOpen(false)}
          />
        )}
        {/* Enlace de invitación de otra persona. */}
        {amigo && amigo !== user?.id && !loading && (
          <PublicProfileSheet
            userId={amigo}
            fallbackName="Miembro de Manantial"
            fallbackAvatar={null}
            onClose={() => navigate({ to: "/perfil", search: {}, replace: true })}
          />
        )}
        {accountOpen && (
          <SettingsSheet title="Tu cuenta" onClose={() => setAccountOpen(false)}>
            <div className="space-y-3">
              <Field icon={UserIcon} label="Nombre" msg={nameMsg}>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && saveName()}
                  className="flex-1 min-w-0 bg-transparent outline-none text-base text-foreground placeholder:text-muted-foreground"
                />
                <SaveBtn busy={busy === "name"} onClick={saveName} />
              </Field>

              <Field icon={Mail} label="Correo" msg={emailMsg}>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && saveEmail()}
                  className="flex-1 min-w-0 bg-transparent outline-none text-base text-foreground placeholder:text-muted-foreground"
                />
                <SaveBtn busy={busy === "email"} onClick={saveEmail} />
              </Field>

              <div>
                <Field icon={Lock} label="Nueva contraseña" msg={pwMsg}>
                  <input
                    type={showPw ? "text" : "password"}
                    value={pw}
                    onChange={(e) => setPw(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && savePassword()}
                    placeholder="Mínimo 8 caracteres"
                    className="flex-1 min-w-0 bg-transparent outline-none text-base text-foreground placeholder:text-muted-foreground"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    aria-label={showPw ? "Ocultar contraseña" : "Mostrar contraseña"}
                    className="p-1 text-muted-foreground hover:text-foreground transition shrink-0"
                  >
                    {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                  <SaveBtn busy={busy === "pw"} onClick={savePassword} />
                </Field>
                {pw.length > 0 && (
                  <div className="flex gap-1 mt-1.5 px-1">
                    {[1, 2, 3, 4].map((n) => (
                      <div
                        key={n}
                        className={
                          "flex-1 h-[3px] rounded-full transition-colors " +
                          (n <= pwStrength
                            ? pwStrength === 1
                              ? "bg-destructive"
                              : pwStrength === 2
                                ? "bg-streak"
                                : "bg-success"
                            : "bg-border")
                        }
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </SettingsSheet>
        )}
      </div>
    </AppShell>
  );
}

/**
 * Perfil sin cuenta. Sirve tanto al visitante que aún no guardó nada (sin
 * sesión: `onSignOut` es null) como al invitado anónimo que ya tiene progreso
 * (ver src/lib/guest.ts). Arriba UNA tarjeta: quién eres + guardar el progreso
 * de un toque con Google (vincula la identidad al invitado: mismo id, conserva
 * todo; ver oauth.ts) + Mi constancia.
 */
function GuestPerfilPage({ onSignOut }: { onSignOut: (() => void) | null }) {
  // Entrada solo la 1.ª visita de la sesión (ver useEntranceFloat).
  const float = useEntranceFloat("perfil");
  const hasSession = onSignOut !== null;
  const unseenAchievements = useUnseenAchievements().length;
  const [confirmExit, setConfirmExit] = useState(false);
  // Enlace de invitación (/perfil?amigo=<id>): también sin cuenta se ve el
  // perfil; para añadir hace falta crearla.
  const { amigo } = Route.useSearch();
  const navigate = useNavigate();

  return (
    <AppShell>
      <div className="glass-surface contents">
        <PageHeader className={float} eyebrow="Cuenta y ajustes" title="Perfil" />
        {amigo && (
          <PublicProfileSheet
            userId={amigo}
            fallbackName="Miembro de Manantial"
            fallbackAvatar={null}
            onClose={() => navigate({ to: "/perfil", search: {}, replace: true })}
          />
        )}

        <section className={`px-5 mt-4 ${float}`}>
          <div className="rounded-2xl bg-card ring-1 ring-border overflow-hidden">
            <div className="flex items-center gap-3 px-4 pt-4 pb-3">
              <div className="size-12 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                <UserIcon className="size-6 text-primary" strokeWidth={1.6} />
              </div>
              <div className="min-w-0">
                <p className="text-headline font-semibold text-foreground leading-tight">
                  {hasSession ? "Invitado" : "Sin cuenta"}
                </p>
                <p className="text-footnote text-muted-foreground">
                  {hasSession
                    ? "Tu progreso está en este teléfono"
                    : "Puedes leer todo sin registrarte"}
                </p>
              </div>
            </div>
            <div className="mx-4 mb-3 h-px bg-border/60" />
            <SaveProgress hasSession={hasSession} />
            <div className="border-t border-border/50">
              <LinkRow
                to="/logros"
                icon={Sparkles}
                color={TONE.gold}
                label="Mi constancia"
                sub="Racha, etapas y logros"
                badge={unseenAchievements > 0}
              />
            </div>
          </div>
        </section>

        <StreakGroup float={float} />
        <AppearanceGroup float={float} />
        <ReadingGroup float={float} />
        <AlertsGroup float={float} />
        <ManantialGroup float={float} />

        <section className={`px-5 mt-6 mb-8 ${float}`}>
          {onSignOut &&
            (!confirmExit ? (
              <button
                type="button"
                onClick={() => setConfirmExit(true)}
                className="w-full h-12 rounded-2xl bg-card ring-1 ring-border text-body-sm font-medium text-muted-foreground flex items-center justify-center gap-2 hover:bg-secondary/50 transition"
              >
                <LogOut className="size-4" /> Salir del modo invitado
              </button>
            ) : (
              // Salir de un invitado SIN cuenta pierde su progreso para siempre
              // (no hay credenciales para volver a entrar): se confirma antes.
              <ConfirmInline
                scrollIntoView
                text="Perderás tus favoritos, notas y racha. Guarda tu progreso si quieres conservarlos."
                action="Salir"
                onCancel={() => setConfirmExit(false)}
                onConfirm={onSignOut}
              />
            ))}
          <ProfileFooter />
        </section>
      </div>
    </AppShell>
  );
}

function Field({
  icon: Icon,
  label,
  msg,
  children,
}: {
  icon: typeof UserIcon;
  label: string;
  msg: FieldMsg;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="block text-2xs uppercase tracking-label text-muted-foreground mb-1.5 px-1">
        {label}
      </span>
      <div className="flex items-center gap-2 px-3 h-12 rounded-2xl bg-card ring-1 ring-border focus-within:ring-primary/40 transition">
        <Icon className="size-4 text-muted-foreground shrink-0" strokeWidth={1.6} />
        {children}
      </div>
      {msg && (
        <div
          className={
            "mt-1.5 text-xs px-3 py-2 rounded-xl flex items-center gap-1.5 " +
            (msg.kind === "ok"
              ? "bg-primary/10 text-primary"
              : msg.kind === "warn"
                ? "bg-gold/10 text-warning"
                : "bg-destructive/10 text-destructive")
          }
        >
          {msg.kind === "warn" && <AlertCircle className="size-3 shrink-0" />}
          {msg.text}
        </div>
      )}
    </label>
  );
}

function SaveBtn({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      disabled={busy}
      className="text-caption font-semibold text-primary uppercase tracking-wider px-2 py-1 rounded-lg hover:bg-primary/10 transition disabled:opacity-40"
    >
      {busy ? "…" : "Guardar"}
    </button>
  );
}
