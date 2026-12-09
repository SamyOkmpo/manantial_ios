import { useEffect, useRef, useState } from "react";
import { CopyPlus, Link2, Pencil, Pin, PinOff, XCircle } from "lucide-react";
import { toast } from "sonner";
import { BOOKS_BY_SLUG } from "@/lib/bible";
import { haptic } from "@/lib/haptics";
import * as readingTabs from "@/lib/reading-tabs";
import { SHARE_ORIGIN } from "@/lib/share-verse";
import { tabLabel } from "@/lib/tab-capacity";
import { useSheetExit } from "@/hooks/useSheetExit";
import { BottomSheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";

// Opciones de UNA pestaña (mantener pulsada su tarjeta en el conmutador, clic
// derecho o la tecla de menú): ponerle nombre, duplicarla, fijarla, copiar el
// enlace al punto donde quedó y cerrarla. Hoja opaca sobre el conmutador.
export function TabActionsSheet({
  tab,
  closable,
  onCloseTab,
  onDismiss,
}: {
  tab: readingTabs.ReadingTab;
  closable: boolean;
  onCloseTab: (id: string) => void;
  onDismiss: () => void;
}) {
  const meta = BOOKS_BY_SLUG[tab.book];
  const place = tab.ref ?? `${meta?.name ?? tab.book} ${tab.chapter}`;
  const [name, setName] = useState(tab.title ?? "");
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const atMax = readingTabs.getSnapshot().tabs.length >= readingTabs.MAX_TABS;
  // Al abrirse con una pulsación larga, el dedo aún está encima: el "click" de
  // soltarlo cae en el fondo y cerraría la hoja nada más abrirla.
  const openedAt = useRef(Date.now());
  // Cierre animado (la hoja baja y el velo se apaga) en vez de un corte seco.
  const sheet = useSheetExit(onDismiss);
  const { dismiss } = sheet;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dismiss]);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const saveName = () => {
    readingTabs.renameTab(tab.id, name);
    haptic("light");
    dismiss();
  };

  const duplicate = () => {
    if (!readingTabs.duplicateTab(tab.id)) return;
    haptic("light");
    toast("Pestaña duplicada", { id: "tab-actions" });
    dismiss();
  };

  const copyLink = () => {
    // Al punto donde quedó (no marca versículos: es "por aquí iba").
    const v = tab.anchorV ?? tab.verse;
    const qs = [v ? `verse=${v}` : null, `version=${encodeURIComponent(tab.version)}`]
      .filter(Boolean)
      .join("&");
    const url = `${SHARE_ORIGIN}/biblia/${tab.book}/${tab.chapter}?${qs}`;
    navigator.clipboard
      .writeText(url)
      .then(() => toast("Enlace copiado", { id: "tab-actions" }))
      .catch(() => toast.error("No se pudo copiar el enlace"));
    dismiss();
  };

  const row =
    "w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-left text-callout font-medium hover:bg-muted/60 active:bg-muted transition-colors disabled:opacity-40 disabled:pointer-events-none";

  return (
    <BottomSheet
      sheet={sheet}
      zIndex="z-[110]"
      label={`Opciones de ${tabLabel(tab)}`}
      className="verse-sheet sheet-solid"
      style={{ paddingBottom: "max(env(safe-area-inset-bottom), 1rem)" }}
      // Al abrirse con una pulsación larga, soltar el dedo cae en el velo.
      onScrimClick={() => {
        if (Date.now() - openedAt.current > 500) dismiss();
      }}
    >
      <SheetGrabber />
      <div className="flex items-start justify-between gap-3 px-5 pb-2">
        <div className="min-w-0">
          <h3 className="truncate font-semibold text-foreground text-body">{tab.title ?? place}</h3>
          {tab.title && <p className="text-footnote text-muted-foreground">{place}</p>}
        </div>
        <SheetClose label="Cerrar opciones" />
      </div>

      <div className="px-2 pb-1">
        {editing ? (
          <form
            className="flex items-center gap-2 px-2 py-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              saveName();
            }}
          >
            <input
              ref={inputRef}
              id="tab-title"
              value={name}
              maxLength={readingTabs.MAX_TITLE}
              onChange={(e) => setName(e.target.value)}
              placeholder={`${meta?.name ?? tab.book} ${tab.chapter}`}
              aria-label="Nombre de la pestaña"
              // 16px: por debajo iOS hace zoom al enfocar.
              className="min-w-0 flex-1 rounded-xl bg-muted/60 px-3.5 py-2.5 text-body outline-none ring-1 ring-border focus:ring-primary/60"
            />
            <button
              type="submit"
              className="shrink-0 rounded-xl px-4 py-2.5 text-callout font-semibold text-primary hover:bg-primary/10"
            >
              Guardar
            </button>
          </form>
        ) : (
          <button className={row} onClick={() => setEditing(true)}>
            <Pencil className="size-[18px] text-muted-foreground" />
            {tab.title ? "Cambiar nombre" : "Ponerle nombre"}
          </button>
        )}
        {editing && tab.title && (
          <button
            className={row + " text-muted-foreground"}
            onClick={() => {
              readingTabs.renameTab(tab.id, "");
              dismiss();
            }}
          >
            <span className="size-[18px]" />
            Quitar el nombre
          </button>
        )}
        <button className={row} onClick={duplicate} disabled={atMax}>
          <CopyPlus className="size-[18px] text-muted-foreground" />
          <span className="flex-1">Duplicar</span>
          {atMax && (
            <span className="text-label font-normal text-muted-foreground">
              Máximo {readingTabs.MAX_TABS}
            </span>
          )}
        </button>
        <button
          className={row}
          onClick={() => {
            const pinned = readingTabs.togglePinned([tab.id]);
            haptic("light");
            toast(pinned ? "Pestaña fijada" : "Pestaña suelta", { id: "tab-actions" });
            dismiss();
          }}
        >
          {tab.pinned ? (
            <PinOff className="size-[18px] text-muted-foreground" />
          ) : (
            <Pin className="size-[18px] text-muted-foreground" />
          )}
          {tab.pinned ? "Soltar" : "Fijar"}
        </button>
        <button className={row} onClick={copyLink}>
          <Link2 className="size-[18px] text-muted-foreground" />
          Copiar enlace
        </button>
        {closable && (
          <button
            className={row + " text-destructive"}
            onClick={() => {
              dismiss();
              onCloseTab(tab.id);
            }}
          >
            <XCircle className="size-[18px]" />
            Cerrar pestaña
          </button>
        )}
      </div>
    </BottomSheet>
  );
}
