import { useCallback } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { type BibleVersionId } from "@/lib/bible";
import * as readingTabs from "@/lib/reading-tabs";
import { announceCapacityDrop } from "@/lib/tab-capacity";
import { toastIcon } from "@/lib/toast-icon";

export type PassageTarget = {
  book: string;
  chapter: number;
  verse?: number | null;
  /** Versión concreta (p. ej. una columna de Lectura paralela). Sin ella, la actual. */
  version?: BibleVersionId;
  openNotes?: boolean;
  /** Reemplaza la entrada del historial (p. ej. desde Buscar). */
  replace?: boolean;
};

/**
 * Abrir un pasaje como SALTO sin perder la lectura actual (ver
 * `readingTabs.prepareJump`): va a una pestaña de consulta —o a la que ya lo
 * tenía abierto— y la lectura sigue en su pestaña, con un aviso para volver.
 *
 * Úsalo para todo lo que te SACA de lo que lees: referencias, Lectura paralela,
 * Buscar, favoritos, subrayados, notas, versículo del día, temas, devocionales.
 * NO para seguir leyendo (capítulo siguiente/anterior, selector de libro y
 * capítulo, "Continuar leyendo"): eso mueve la pestaña actual, como siempre.
 *
 * `prepare` sirve para un <Link> (se llama en su onClick y el Link navega);
 * `open` además navega.
 */
export function useOpenPassage() {
  const navigate = useNavigate();
  const { version: currentVersion, setVersion } = useTheme();

  const goBack = useCallback(
    (tab: readingTabs.ReadingTab) => {
      if (!readingTabs.activateTab(tab.id)) return; // se cerró entretanto
      if (window.location.pathname !== `/biblia/${tab.book}/${tab.chapter}`) {
        readingTabs.markNavigating(tab);
      }
      setVersion(tab.version as BibleVersionId);
      void navigate({
        to: "/biblia/$book/$chapter",
        params: { book: tab.book, chapter: String(tab.chapter) },
        // Con posición guardada, sin `verse` (ver readingTabs.resumeVerse).
        search: { verse: readingTabs.resumeVerse(tab), openNotes: false },
        // La restauración por ancla del lector la deja donde quedó.
        resetScroll: false,
      });
    },
    [navigate, setVersion],
  );

  const prepare = useCallback(
    (target: PassageTarget): readingTabs.JumpResult => {
      const version = target.version ?? currentVersion;
      const res = readingTabs.prepareJump({
        version,
        book: target.book,
        chapter: target.chapter,
        verse: target.verse ?? null,
      });
      if (version !== currentVersion) setVersion(version);
      if (res.kind === "new") {
        announceCapacityDrop();
      }
      const back = res.back;
      if (res.kind !== "same" && back) {
        toast("Tu lectura sigue en su pestaña", {
          id: "passage-jump",
          duration: 6000,
          icon: toastIcon(Copy),
          action: { label: "Volver", onClick: () => goBack(back) },
        });
      }
      return res;
    },
    [currentVersion, setVersion, goBack],
  );

  const open = useCallback(
    (target: PassageTarget) => {
      const res = prepare(target);
      void navigate({
        to: "/biblia/$book/$chapter",
        params: { book: target.book, chapter: String(target.chapter) },
        search: { verse: target.verse ?? undefined, openNotes: target.openNotes ?? false },
        replace: target.replace,
        // A una pestaña que ya existía: que el lector la deje donde quedó.
        resetScroll: res.kind === "existing" && !target.verse ? false : undefined,
      });
    },
    [prepare, navigate],
  );

  return { open, prepare };
}
