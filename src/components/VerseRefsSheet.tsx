import { useState, useRef, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSheetExit } from "@/hooks/useSheetExit";
import { useEscToClose, useStudyDock } from "@/lib/study-dock";
import { scrollGuardRef } from "@/lib/sheet-physics";
import { SheetClose } from "@/components/ui/bottom-sheet";
import { Link2, ArrowRight, Loader2, BookOpen, ChevronLeft } from "lucide-react";
import type { BibleVersionId } from "@/lib/bible";
import { loadCrossRefText, crossRefLabel, crossRefBookName, type CrossRef } from "@/lib/crossrefs";

type Props = {
  open: boolean;
  onClose: () => void;
  /** Etiqueta del versículo de origen, p. ej. "Romanos 12:2". */
  reference: string;
  version: BibleVersionId;
  /** Referencias cruzadas de ese versículo, ya ordenadas por relevancia. */
  refs: CrossRef[];
  /** Navegar al pasaje completo (cierra el sheet). */
  onOpenPassage: (slug: string, chapter: number, verse: number) => void;
};

export function VerseRefsSheet({ open, onClose, reference, version, refs, onOpenPassage }: Props) {
  // Referencia seleccionada → muestra el popup de lectura sobre el sheet.
  const [activeRef, setActiveRef] = useState<CrossRef | null>(null);

  const sheetRef = useRef<HTMLDivElement | null>(null);
  // Salida animada común (la hoja baja y el velo se apaga), como el resto.
  const sheet = useSheetExit(onClose);
  const { dismiss } = sheet;

  // Misma animación de entrada y drag-to-dismiss que VerseExploreSheet: altura
  // congelada en px al abrir para que iOS no la recalcule y salte el sheet.
  const sheetRefCallback = useCallback((el: HTMLDivElement | null) => {
    if (!el) {
      (sheetRef.current as any)?.__removeVisibility?.();
      sheetRef.current = null;
      return;
    }
    sheetRef.current = el;
    sheet.panelRef.current = el;
    const viewportH = window.visualViewport?.height ?? window.innerHeight;
    el.style.height = `${Math.round(viewportH * 0.66)}px`;
    el.style.willChange = "transform";
    el.style.transform = "translateY(100%)";
    el.style.transition = "none";
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        el.style.transition = "transform 0.38s cubic-bezier(0.16,1,0.3,1)";
        el.style.transform = "translateY(0)";
      });
    });
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        el.style.transition = "none";
        el.style.transform = "translateY(0)";
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    // Cerrar arrastrando desde cualquier parte (lista arriba del todo) o con
    // un tirón, igual que las hojas comunes (useSheetExit.attachPanelDrag).
    const detachDrag = sheet.attachPanelDrag(el);
    (el as any).__removeVisibility = () => {
      document.removeEventListener("visibilitychange", onVisibility);
      detachDrag();
    };
    // sheet.panelRef es un ref estable (useRef): no hace falta en las deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // PC ancho: panel acoplado a la derecha, sin tapar el texto (study-dock.ts).
  const docked = useStudyDock(open);
  useEscToClose(sheet.scrimRef, dismiss, open);

  if (!open) return null;

  return (
    <div
      // Ningún gesto sobre la capa desplaza la página de detrás (iOS).
      ref={scrollGuardRef}
      data-docked={docked ? "" : undefined}
      className="fixed inset-0 z-[95] flex items-end justify-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
    >
      <div
        ref={sheet.scrimRef}
        className="sheet-scrim absolute inset-0"
        onClick={() => dismiss()}
      />

      <div
        ref={sheetRefCallback}
        data-dock-panel
        className="relative w-full max-w-[430px] bg-background rounded-t-2xl shadow-2xl flex flex-col max-h-full"
        style={{ touchAction: "pan-x" }}
      >
        {/* Handle — drag to dismiss */}
        <div
          data-grabber
          className="flex justify-center pt-3 pb-1 cursor-grab active:cursor-grabbing"
        >
          <span className="sheet-grabber-bar" />
        </div>

        {/* Header */}
        <div className="px-5 pb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 mb-0.5">
              <Link2 className="size-4 text-primary shrink-0" />
              <span className="text-xs font-semibold text-primary uppercase tracking-wide">
                Referencias cruzadas
              </span>
            </div>
            <p className="text-sm font-medium text-foreground truncate">{reference}</p>
          </div>
          <SheetClose onClick={() => dismiss()} />
        </div>

        {/* Lista de referencias */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 pb-6 animate-tab-in">
          {refs.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm text-muted-foreground">
                Este versículo no tiene referencias cruzadas.
              </p>
            </div>
          ) : (
            <div className="space-y-1.5">
              {refs.map((ref, i) => (
                <button
                  key={`${ref.b}-${ref.c}-${ref.v}-${i}`}
                  onClick={() => setActiveRef(ref)}
                  className="w-full flex items-center justify-between gap-3 rounded-xl border border-border/60 px-4 py-3 text-left hover:bg-muted/60 active:bg-muted transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">
                      {crossRefLabel(ref)}
                    </p>
                    <p className="text-caption text-muted-foreground truncate">
                      {crossRefBookName(ref)}
                    </p>
                  </div>
                  <ArrowRight className="size-4 text-muted-foreground/60 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Atribución CC BY — obligatoria por la licencia de OpenBible.info */}
        <div className="px-5 pb-5 pt-2 border-t border-border/40 flex items-center gap-1.5">
          <BookOpen className="size-3 text-muted-foreground/60" />
          <span className="text-2xs text-muted-foreground/60">
            Referencias cruzadas de OpenBible.info · CC BY
          </span>
        </div>
      </div>

      {/* Popup de lectura de la referencia (sobre el sheet) */}
      {activeRef && (
        <RefReadingPopup
          refItem={activeRef}
          version={version}
          onBack={() => setActiveRef(null)}
          onOpenPassage={() => {
            onOpenPassage(activeRef.b, activeRef.c, activeRef.v);
          }}
        />
      )}
    </div>
  );
}

function RefReadingPopup({
  refItem,
  version,
  onBack,
  onOpenPassage,
}: {
  refItem: CrossRef;
  version: BibleVersionId;
  onBack: () => void;
  onOpenPassage: () => void;
}) {
  const query = useQuery({
    queryKey: ["crossref-text", version, refItem.b, refItem.c, refItem.v, refItem.ve ?? 0],
    queryFn: () => loadCrossRefText(version, refItem),
    staleTime: Infinity,
    retry: 1,
  });

  return (
    <div
      className="absolute inset-0 z-[96] flex items-center justify-center px-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onBack();
      }}
    >
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onBack} />
      <div className="relative w-full max-w-[380px] bg-background rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-2 border-b border-border/40">
          <button
            onClick={onBack}
            className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground -ml-1 py-1 pr-2"
          >
            <ChevronLeft className="size-4" />
            Atrás
          </button>
          <p className="text-sm font-semibold text-foreground truncate">{crossRefLabel(refItem)}</p>
        </div>

        {/* Texto */}
        <div className="px-5 py-4 min-h-[96px] max-h-[46dvh] overflow-y-auto overscroll-contain">
          {query.isLoading && (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="size-5 text-primary animate-spin" />
            </div>
          )}
          {!query.isLoading && !query.data && (
            <p className="text-sm text-muted-foreground text-center py-4">
              No se pudo cargar el texto de esta referencia.
            </p>
          )}
          {query.data && (
            <p className="text-callout text-foreground/90 leading-relaxed">{query.data}</p>
          )}
        </div>

        {/* Acción */}
        <div className="px-4 pb-4 pt-1">
          <button
            onClick={onOpenPassage}
            className="btn-tint w-full h-10 rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5"
          >
            Abrir capítulo
            <ArrowRight className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
