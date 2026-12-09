import { createContext, useContext, useEffect, type CSSProperties, type ReactNode } from "react";
import { X } from "lucide-react";
import { useSheetExit, type SheetController } from "@/hooks/useSheetExit";
import { blockScrollThrough } from "@/lib/sheet-physics";
import { dimStatusBarForSheet } from "@/lib/themes";
import { useStudyDock } from "@/lib/study-dock";

// Hoja inferior COMÚN de la app. Antes cada hoja traía su velo (6 opacidades
// distintas, algunas con blur de pantalla completa), su entrada (3 animaciones),
// su asa (3 estilos o ninguna), su botón de cerrar (8 variantes) y ninguna
// salida animada. Aquí todo es uno:
//   · velo `.sheet-scrim` (se funde al entrar y se apaga al salir)
//   · panel con `.animate-sheet-up` (solo transform: seguro sobre vidrio)
//   · salida y arrastre del asa con `useSheetExit`
//   · <SheetGrabber> (asa que se arrastra) y <SheetClose> (círculo en relieve)
// El material del panel lo pone cada hoja con `className` (p. ej.
// "verse-sheet sheet-solid", "glass-surface …", "bg-card rounded-t-3xl").
//
// Uso:
//   const sheet = useSheetExit(onClose);
//   <BottomSheet sheet={sheet} label="Ajustes" className="verse-sheet sheet-solid">
//     <SheetGrabber /> … <SheetClose /> … onClick={() => sheet.dismiss()}
//   </BottomSheet>

const SheetCtx = createContext<SheetController | null>(null);

function useBottomSheet() {
  return useContext(SheetCtx);
}

export function BottomSheet({
  sheet,
  children,
  label,
  className = "",
  style,
  zIndex = "z-[95]",
  maxWidth = "max-w-[430px]",
  scrimClassName = "",
  onScrimClick,
  dock = false,
}: {
  sheet: SheetController;
  children: ReactNode;
  label?: string;
  className?: string;
  style?: CSSProperties;
  /** Clase de z-index de Tailwind (por defecto el de las hojas del lector). */
  zIndex?: string;
  maxWidth?: string;
  scrimClassName?: string;
  /** Por defecto, tocar el velo cierra la hoja. */
  onScrimClick?: () => void;
  /** Panel de estudio del lector: en PC ancho se ACOPLA a la derecha, sin velo
   *  y sin tapar el texto (ver src/lib/study-dock.ts). */
  dock?: boolean;
}) {
  const docked = useStudyDock(dock);
  // Arrastrar hacia abajo desde cualquier parte del panel (lista arriba del
  // todo) la cierra, como en iOS; ver attachPanelDrag en useSheetExit.
  const { attachPanelDrag, panelRef, scrimRef } = sheet;
  useEffect(() => {
    const el = panelRef.current;
    if (el) return attachPanelDrag(el);
  }, [attachPanelDrag, panelRef]);
  // Un gesto sobre el velo (o que la hoja no usa) no desplaza la página de
  // detrás (en iOS, el scroll «atravesaba» las capas fijas).
  useEffect(() => {
    const el = scrimRef.current;
    if (el) return blockScrollThrough(el);
  }, [scrimRef]);
  // La franja de la hora se oscurece con el velo (themes.ts, dimStatusBarForSheet)
  // y vuelve apenas la hoja empieza a irse (useSheetExit) o al desmontarse.
  const { onLeave } = sheet;
  useEffect(() => {
    const el = scrimRef.current;
    if (!el || docked) return;
    const undo = dimStatusBarForSheet(el);
    onLeave.current = undo;
    return () => {
      onLeave.current = null;
      undo();
    };
  }, [scrimRef, onLeave, docked]);
  // Esc cierra (PC). Solo la hoja de más arriba: las de debajo quedan
  // tapadas por su velo y se ignoran.
  const { dismiss } = sheet;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const el = scrimRef.current;
      const scrims = document.querySelectorAll(".sheet-scrim");
      if (!el || scrims[scrims.length - 1] !== el) return;
      e.preventDefault();
      if (onScrimClick) onScrimClick();
      else dismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [scrimRef, dismiss, onScrimClick]);
  return (
    <div
      ref={sheet.scrimRef}
      data-docked={docked ? "" : undefined}
      className={`sheet-scrim ${docked ? "" : "sheet-desk"} fixed inset-0 ${zIndex} flex items-end justify-center ${scrimClassName}`}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        if (onScrimClick) onScrimClick();
        else sheet.dismiss();
      }}
    >
      <div
        ref={sheet.panelRef}
        role="dialog"
        aria-modal={docked ? undefined : "true"}
        data-dock-panel
        aria-label={label}
        className={`animate-sheet-up w-full ${maxWidth} flex flex-col ${className}`}
        style={style}
      >
        <SheetCtx.Provider value={sheet}>{children}</SheetCtx.Provider>
      </div>
    </div>
  );
}

/** Asa: barrita fina estilo iOS (36 × 3 px) que además se arrastra hacia abajo
 *  para cerrar. La zona táctil es más alta que la barra. */
export function SheetGrabber({ className = "" }: { className?: string }) {
  const sheet = useBottomSheet();
  return (
    <div
      className={`sheet-grabber flex justify-center pt-2.5 pb-1.5 shrink-0 cursor-grab active:cursor-grabbing ${className}`}
      style={{ touchAction: "none" }}
      {...(sheet?.grabProps ?? {})}
    >
      <span className="sheet-grabber-bar" />
    </div>
  );
}

/** Botón de cerrar común: círculo en relieve de 32 px (`.icon-raised`). */
export function SheetClose({
  onClick,
  label = "Cerrar",
  className = "",
}: {
  /** Por defecto cierra la hoja con su animación de salida. */
  onClick?: () => void;
  label?: string;
  className?: string;
}) {
  const sheet = useBottomSheet();
  return (
    <button
      type="button"
      onClick={onClick ?? (() => sheet?.dismiss())}
      aria-label={label}
      className={`icon-raised size-8 shrink-0 grid place-items-center rounded-full text-muted-foreground ${className}`}
    >
      <X className="size-[15px]" strokeWidth={2.2} />
    </button>
  );
}

/** Atajo cuando el que abre la hoja no es un componente propio (p. ej. una hoja
 *  escrita dentro del lector): crea el controlador y pasa `dismiss` a los hijos
 *  para que sus botones también cierren con animación. */
export function Sheet({
  onClose,
  children,
  ...rest
}: Omit<Parameters<typeof BottomSheet>[0], "sheet" | "children"> & {
  onClose: () => void;
  children: ReactNode | ((dismiss: SheetController["dismiss"]) => ReactNode);
}) {
  const sheet = useSheetExit(onClose);
  return (
    <BottomSheet sheet={sheet} {...rest}>
      {typeof children === "function" ? children(sheet.dismiss) : children}
    </BottomSheet>
  );
}
