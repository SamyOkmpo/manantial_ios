// Custom user-uploaded fonts. Stored as base64 data URLs in localStorage
// and registered via the FontFace API so they apply instantly to the reader.

export type CustomFont = {
  id: string; // unique id, e.g. "custom-<timestamp>"
  label: string; // display label (file name without extension)
  family: string; // CSS font-family used at runtime
  dataUrl: string; // data:font/...;base64,...
  format: string; // woff2 | woff | truetype | opentype
};

export const LS_CUSTOM_FONTS = "manantial.reader.customFonts";
export const CUSTOM_FONTS_EVENT = "manantial:custom-fonts-changed";

export function loadCustomFonts(): CustomFont[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(LS_CUSTOM_FONTS);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function saveCustomFonts(fonts: CustomFont[]) {
  localStorage.setItem(LS_CUSTOM_FONTS, JSON.stringify(fonts));
  window.dispatchEvent(new CustomEvent(CUSTOM_FONTS_EVENT));
}

const registered = new Set<string>();

export async function registerCustomFont(font: CustomFont) {
  if (typeof document === "undefined") return;
  if (registered.has(font.family)) return;
  try {
    const ff = new FontFace(font.family, `url(${font.dataUrl})`);
    await ff.load();
    (document as any).fonts.add(ff);
    registered.add(font.family);
  } catch (err) {
    console.warn("No se pudo registrar la fuente personalizada", font.label, err);
  }
}

export async function registerAllCustomFonts() {
  const fonts = loadCustomFonts();
  await Promise.all(fonts.map(registerCustomFont));
}

function extToFormat(name: string): string | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (ext === "woff2") return "woff2";
  if (ext === "woff") return "woff";
  if (ext === "ttf") return "truetype";
  if (ext === "otf") return "opentype";
  return null;
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export async function addCustomFontFromFile(file: File): Promise<CustomFont> {
  const format = extToFormat(file.name);
  if (!format) throw new Error("Formato no soportado. Usa .woff2, .woff, .ttf u .otf");
  if (file.size > 5 * 1024 * 1024) throw new Error("La fuente es demasiado grande (máx 5MB).");
  const dataUrl = await fileToDataUrl(file);
  const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const label = file.name.replace(/\.[^.]+$/, "");
  const family = `Manantial Custom ${id}`;
  const font: CustomFont = { id, label, family, dataUrl, format };
  await registerCustomFont(font);
  const next = [...loadCustomFonts(), font];
  saveCustomFonts(next);
  return font;
}

export function removeCustomFont(id: string) {
  const next = loadCustomFonts().filter((f) => f.id !== id);
  saveCustomFonts(next);
}
