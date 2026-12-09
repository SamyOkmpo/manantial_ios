// Compartir (texto, enlace o imagen) igual en la web y en la app nativa.
//
// En la web se usa `navigator.share` como siempre. En la app nativa
// (Capacitor) el WebView no garantiza la Web Share API (y nunca con archivos):
// se usa `@capacitor/share`, y una imagen se escribe antes en la caché de la
// app (`@capacitor/filesystem`, Directory.Cache) para pasarle su file://.
// Además, en la app el origen es `capacitor://localhost`: los enlaces que se
// comparten salen siempre con el dominio público (`publicUrl`).

import { isNativeApp, REMOTE_ORIGIN } from "@/lib/native";

/** Origen público para los enlaces que se comparten (en la app, el de la web). */
export function publicOrigin(): string {
  return isNativeApp() ? REMOTE_ORIGIN : window.location.origin;
}

/** URL pública de una ruta interna (`/devocional/…`); sin argumento, la página actual. */
export function publicUrl(path?: string): string {
  const p = path ?? `${window.location.pathname}${window.location.search}`;
  return `${publicOrigin()}${p.startsWith("/") ? p : `/${p}`}`;
}

/** ¿Hay panel de compartir (nativo o Web Share)? */
export function canShareText(): boolean {
  return isNativeApp() || (typeof navigator !== "undefined" && !!navigator.share);
}

function isCancel(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e ?? "");
  return /cancel|abort/i.test(msg);
}

/**
 * Abre el panel de compartir con texto (y enlace opcional). Devuelve false si
 * no hay panel (escritorio sin Web Share) para que quien llama copie al
 * portapapeles. Cancelar NO es un error: devuelve true.
 */
export async function shareText(data: { title?: string; text?: string; url?: string }) {
  if (isNativeApp()) {
    try {
      const { Share } = await import("@capacitor/share");
      await Share.share({ ...data, dialogTitle: data.title });
    } catch (e) {
      if (!isCancel(e)) console.warn("[share]", e);
    }
    return true;
  }
  if (typeof navigator === "undefined" || !navigator.share) return false;
  try {
    await navigator.share(data);
  } catch {
    /* cancelado */
  }
  return true;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/**
 * Comparte una imagen como ARCHIVO (para que WhatsApp, Fotos… la reciban como
 * imagen). Devuelve false si no se puede (escritorio): quien llama la descarga.
 */
export async function shareImage(
  blob: Blob,
  filename: string,
  data: { title?: string; text?: string } = {},
): Promise<boolean> {
  if (isNativeApp()) {
    try {
      const [{ Filesystem, Directory }, { Share }] = await Promise.all([
        import("@capacitor/filesystem"),
        import("@capacitor/share"),
      ]);
      const written = await Filesystem.writeFile({
        path: `share/${filename}`,
        data: await blobToBase64(blob),
        directory: Directory.Cache,
        recursive: true,
      });
      await Share.share({ ...data, files: [written.uri], dialogTitle: data.title });
    } catch (e) {
      if (!isCancel(e)) console.warn("[share]", e);
    }
    return true;
  }
  const file = new File([blob], filename, { type: blob.type || "image/png" });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (!nav.share || !nav.canShare?.({ files: [file] })) return false;
  nav.share({ files: [file], ...data }).catch(() => {});
  return true;
}
