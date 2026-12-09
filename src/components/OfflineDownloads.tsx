import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Check, Trash2, Loader2, WifiOff, X, GitCompare } from "lucide-react";
import { toast } from "sonner";
import type { BibleVersionId } from "@/lib/bible";
import {
  getItemStatus,
  downloadItem,
  removeItem,
  requestPersistentStorage,
  estimateStorage,
  formatBytes,
  type DownloadItemId,
  type DownloadStatus,
} from "@/lib/offline-downloads";

// ─────────────────────────────────────────────────────────────────────────────
// Hook compartido: estado de descarga de un item (versión o "crossrefs").
// ─────────────────────────────────────────────────────────────────────────────
function useItemDownload(id: DownloadItemId, label: string) {
  const [status, setStatus] = useState<DownloadStatus | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [online, setOnline] = useState(true);
  const aborter = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    setStatus(await getItemStatus(id));
  }, [id]);

  useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    void refresh();
    const ac = aborter;
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      ac.current?.abort();
    };
  }, [refresh]);

  const download = useCallback(async () => {
    if (!navigator.onLine) {
      toast.error("Necesitas conexión para descargar.");
      return;
    }
    const ctrl = new AbortController();
    aborter.current = ctrl;
    setDownloading(true);
    setProgress(0);
    try {
      const res = await downloadItem(
        id,
        ({ done, total }) => setProgress(Math.round((done / total) * 100)),
        ctrl.signal,
      );
      if (ctrl.signal.aborted) return;
      void requestPersistentStorage();
      if (res.failed > 0) {
        toast.warning(`${label}: descarga incompleta. Reintenta.`);
      } else {
        toast.success(`${label} disponible sin conexión.`);
      }
    } catch {
      if (!ctrl.signal.aborted) toast.error(`No se pudo descargar ${label}.`);
    } finally {
      aborter.current = null;
      setDownloading(false);
      await refresh();
    }
  }, [id, label, refresh]);

  const cancel = useCallback(() => {
    aborter.current?.abort();
    setDownloading(false);
  }, []);

  const remove = useCallback(async () => {
    try {
      await removeItem(id);
      toast.success(`${label} eliminada del dispositivo.`);
    } catch {
      toast.error(`No se pudo eliminar ${label}.`);
    }
    await refresh();
  }, [id, label, refresh]);

  return { status, downloading, progress, online, download, cancel, remove };
}

// ─────────────────────────────────────────────────────────────────────────────
// Botón compacto de descarga para UNA versión (se usa en la lista de versiones).
// ─────────────────────────────────────────────────────────────────────────────
export function VersionDownloadButton({
  versionId,
  label,
}: {
  versionId: BibleVersionId;
  label: string;
}) {
  const { status, downloading, progress, online, download, cancel, remove } = useItemDownload(
    versionId,
    label,
  );
  const complete = status?.complete ?? false;

  if (downloading) {
    return (
      <button
        type="button"
        onClick={cancel}
        aria-label="Cancelar descarga"
        className="flex items-center gap-1 rounded-full px-2 py-1 text-2xs font-medium text-muted-foreground hover:bg-muted shrink-0"
      >
        <Loader2 className="size-3.5 animate-spin" />
        {progress}%<X className="size-3" />
      </button>
    );
  }

  if (complete) {
    // Basurero SIEMPRE visible (en móvil no hay hover): la palomita indica
    // "descargada" y el basurero deja claro que se puede eliminar.
    return (
      <button
        type="button"
        onClick={remove}
        aria-label={`Eliminar descarga de ${label}`}
        title="Descargada · toca para eliminar"
        className="flex items-center gap-1.5 rounded-full px-2.5 py-1.5 shrink-0 text-muted-foreground active:bg-destructive/10"
      >
        <Check className="size-4 text-success" />
        <Trash2 className="size-4" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={download}
      disabled={!online}
      aria-label={`Descargar ${label} para uso sin conexión`}
      title={online ? "Descargar para uso sin conexión" : "Sin conexión"}
      className="flex items-center rounded-full p-1.5 shrink-0 text-muted-foreground hover:text-primary hover:bg-primary/10 disabled:opacity-30"
    >
      <Download className="size-4" />
    </button>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Extras sin conexión: referencias cruzadas (compartidas) + almacenamiento.
// ─────────────────────────────────────────────────────────────────────────────
export function OfflineExtras() {
  const { status, downloading, progress, online, download, cancel, remove } = useItemDownload(
    "crossrefs",
    "Referencias cruzadas",
  );
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);
  const complete = status?.complete ?? false;

  useEffect(() => {
    void estimateStorage().then(setStorage);
  }, [status]);

  return (
    <div className="space-y-2">
      {!online && (
        <div className="flex items-center gap-2 text-caption text-muted-foreground rounded-xl bg-muted/40 px-3 py-2">
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>Sin conexión: puedes leer lo descargado, pero no bajar contenido nuevo.</span>
        </div>
      )}

      <div className="flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3">
        <GitCompare className="h-4 w-4 text-muted-foreground shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-foreground">Referencias cruzadas</div>
          <div className="text-2xs text-muted-foreground truncate">
            {downloading
              ? `Descargando… ${progress}%`
              : complete
                ? "Disponibles sin conexión"
                : "Compartidas por todas las versiones · ≈13 MB"}
          </div>
          {downloading && (
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-border">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-150"
                style={{ width: `${progress}%` }}
              />
            </div>
          )}
        </div>
        {downloading ? (
          <button
            type="button"
            onClick={cancel}
            aria-label="Cancelar descarga"
            className="rounded-full px-2.5 py-1.5 text-caption font-medium text-muted-foreground hover:bg-muted"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : complete ? (
          <button
            type="button"
            onClick={remove}
            aria-label="Eliminar referencias cruzadas"
            className="flex items-center gap-1 rounded-full px-2.5 py-1.5 text-caption font-medium text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <Check className="h-4 w-4 text-success" />
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={download}
            disabled={!online}
            className="btn-tint flex items-center gap-1.5 rounded-full px-3 py-1.5 text-caption font-semibold disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Descargar
          </button>
        )}
      </div>

      {storage && (
        <p className="px-1 pt-1 text-2xs text-muted-foreground/70">
          Almacenamiento usado por la app: {formatBytes(storage.usage)}
          {storage.quota ? ` de ${formatBytes(storage.quota)} disponibles` : ""}.
        </p>
      )}
    </div>
  );
}
