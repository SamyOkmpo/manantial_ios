import { toast } from "sonner";
import { Copy } from "lucide-react";
import { BOOKS_BY_SLUG } from "@/lib/bible";
import * as readingTabs from "@/lib/reading-tabs";
import { toastIcon } from "@/lib/toast-icon";

/** Nombre corto de una pestaña para mensajes: su nombre propio o "Juan 3". */
export function tabLabel(tab: readingTabs.ReadingTab): string {
  const meta = BOOKS_BY_SLUG[tab.book];
  return tab.title ?? `${meta?.name ?? tab.book} ${tab.chapter}`;
}

/**
 * Tras abrir una pestaña: si el tope cerró la más antigua, avisarlo con
 * "Deshacer" (la devuelve a su sitio). Antes solo se avisaba y se perdía.
 */
export function announceCapacityDrop(): void {
  const dropped = readingTabs.takeLastCapacityDrop();
  if (!dropped) return;
  toast(`Máximo ${readingTabs.MAX_TABS} pestañas: se cerró ${tabLabel(dropped)}`, {
    id: "tab-capacity",
    icon: toastIcon(Copy),
    duration: 6000,
    action: { label: "Deshacer", onClick: () => readingTabs.restoreLastClosed() },
  });
}
