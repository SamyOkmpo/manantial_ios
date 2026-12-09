// Lectura paralela (Columnas): hoja del versículo seleccionado en una columna.
// Solo lo esencial: la cita —que es a la vez el botón de Copiar— y el selector
// de subrayado del lector (mismos tipos, colores y lógica: useHighlightActions).
// Lo subrayado aquí aparece al instante en el lector (misma query) y viceversa.
import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { BOOKS_BY_SLUG, type Chapter } from "@/lib/bible";
import { buildShareText, formatVerseRange } from "@/lib/share-verse";
import { useHighlightActions } from "@/hooks/useHighlightActions";
import { HighlightPicker } from "@/components/highlight/HighlightPicker";
import { type MergedVersion } from "@/hooks/useBibleVersionsConfig";
import { haptic } from "@/lib/haptics";

export function ParallelVerseSheet({
  meta,
  book,
  chapter,
  chapterData,
  hlMap,
  selected,
  isDark,
  onClose,
}: {
  meta: MergedVersion;
  book: string;
  chapter: number;
  chapterData: Chapter | null | undefined;
  hlMap: Map<number, string>;
  /** Versículos seleccionados en la columna (no vacío). */
  selected: number[];
  isDark: boolean;
  /** Quita la selección (la hoja se desmonta). */
  onClose: () => void;
}) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const dragY = useRef<number | null>(null);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    },
    [],
  );

  const hl = useHighlightActions({
    book,
    chapter,
    language: meta.language,
    version: meta.id,
    verses: chapterData?.verses,
    hlMap,
  });

  const sorted = [...selected].sort((a, b) => a - b);
  const reference = `${BOOKS_BY_SLUG[book]?.name ?? book} ${chapter}:${formatVerseRange(sorted)}`;

  // Desliza la hoja hacia abajo y luego suelta la selección.
  function dismiss() {
    const el = sheetRef.current;
    if (!el) return onClose();
    el.style.transition = "transform 0.28s cubic-bezier(0.32,0,0.67,0)";
    el.style.transform = `translateY(${el.offsetHeight}px)`;
    setTimeout(onClose, 280);
  }

  // Tocar fuera cierra; tocar otro versículo de la columna amplía o reduce la
  // selección (no cierra). Se adjunta en el siguiente ciclo para ignorar el
  // toque que abrió la hoja; "click" no se dispara durante un scroll.
  useEffect(() => {
    let cleanup = () => {};
    const tid = setTimeout(() => {
      const onClick = (e: MouseEvent) => {
        const t = e.target as Element | null;
        if (sheetRef.current?.contains(t as Node)) return;
        if (t?.closest?.("[data-pverse]")) return;
        dismiss();
      };
      document.addEventListener("click", onClick, { capture: true });
      cleanup = () => document.removeEventListener("click", onClick, { capture: true });
    }, 0);
    return () => {
      clearTimeout(tid);
      cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function copy() {
    const verses = sorted.flatMap((vn) => {
      const t = chapterData?.verses.find((vv) => vv.v === vn)?.t;
      return t ? [{ v: vn, t }] : [];
    });
    if (verses.length === 0) return;
    // Sin enlace: Copiar es solo el pasaje (igual que en el lector).
    const text = buildShareText({ verses, reference, version: meta.short });
    navigator.clipboard?.writeText(text).catch(() => {});
    haptic("light");
    setCopied(true);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div
      ref={sheetRef}
      className="verse-sheet verse-float fixed bottom-0 inset-x-0 md:left-16 lg:left-60 mx-auto w-full sm:max-w-[520px] z-[95] animate-sheet-up"
      style={{
        touchAction: "none",
        paddingBottom: "calc(12px + env(safe-area-inset-bottom, 0px))",
      }}
      role="dialog"
      aria-label={`Subrayar ${reference}`}
      onTouchStart={(e) => {
        const el = sheetRef.current;
        if (el) {
          el.style.animation = "none";
          el.style.transition = "none";
        }
        dragY.current = e.touches[0].clientY;
      }}
      onTouchMove={(e) => {
        if (dragY.current === null) return;
        const delta = Math.max(0, e.touches[0].clientY - dragY.current);
        if (sheetRef.current) sheetRef.current.style.transform = `translateY(${delta}px)`;
      }}
      onTouchEnd={(e) => {
        if (dragY.current === null) return;
        const delta = e.changedTouches[0].clientY - dragY.current;
        dragY.current = null;
        if (delta > 80) return dismiss();
        const el = sheetRef.current;
        if (el) {
          el.style.transition = "transform 0.3s cubic-bezier(0.34,1.56,0.64,1)";
          el.style.transform = "translateY(0)";
        }
      }}
    >
      <div className="flex justify-center pt-3 pb-1">
        <div className={`w-9 h-[3px] rounded-full ${isDark ? "bg-white/20" : "bg-black/10"}`} />
      </div>

      {/* La cita ES el botón de Copiar: centrada, no ocupa sitio extra. */}
      <div className="flex justify-center px-5 pb-4 pt-1">
        <button
          onClick={copy}
          aria-label={copied ? "Copiado" : `Copiar ${reference} (${meta.short})`}
          className="sheet-chip press flex items-center gap-1.5 rounded-full px-3.5 py-1.5 max-w-full"
        >
          {copied ? (
            <Check strokeWidth={2} className="size-3.5 shrink-0" style={{ color: "#34c759" }} />
          ) : (
            <Copy strokeWidth={2} className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span
            className="text-caption font-semibold tracking-label uppercase truncate"
            style={{
              color: isDark ? "#f2f2f7" : "#1a1a1a",
              fontFamily: "system-ui, -apple-system, sans-serif",
            }}
          >
            {copied ? "Copiado" : `${reference} · ${meta.short}`}
          </span>
        </button>
      </div>

      <HighlightPicker actions={hl} selected={selected} isDark={isDark} onDone={dismiss} />
    </div>
  );
}
