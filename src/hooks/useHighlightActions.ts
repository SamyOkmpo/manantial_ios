// Subrayar versículos: la lógica que comparten la hoja del lector y la de la
// lectura paralela (una instancia por capítulo + versión). Guarda en el
// servidor con actualización optimista sobre la MISMA query que pinta el texto
// (["highlights", book, chapter, language, version]), así lo subrayado en una
// superficie aparece al instante en la otra. Sin sesión crea el invitado; sin
// conexión aplica el cambio y lo encola (OfflineMutationSync lo sincroniza).
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { tryEnsureUser } from "@/lib/guest";
import { useSession } from "@/hooks/useSession";
import { useOnline } from "@/hooks/useOnline";
import { enqueueMutation } from "@/services/mutationQueue";
import { isNetworkError } from "@/lib/network";
import {
  setHighlight,
  listCustomColors,
  addCustomColor,
  deleteCustomColor,
} from "@/lib/bible.functions";
import {
  type HighlightStyle,
  parseHL,
  encodeHL,
  HIGHLIGHT_COLORS,
  loadHighlightStyle,
  saveHighlightStyle,
  loadLastColor,
  saveLastColor,
  loadColorOrder,
  saveColorOrder,
  loadHiddenDefaults,
  saveHiddenDefaults,
} from "@/lib/highlight-style";
import type { BibleVersionId, LanguageId } from "@/lib/bible";

export type HighlightActions = ReturnType<typeof useHighlightActions>;

export function useHighlightActions({
  book,
  chapter,
  language,
  version,
  verses,
  hlMap,
}: {
  book: string;
  chapter: number;
  language: LanguageId;
  version: BibleVersionId;
  /** Texto del capítulo (para el `text_snapshot` de cada subrayado). */
  verses: { v: number; t: string }[] | undefined;
  /** Subrayados actuales del capítulo: versículo → color codificado. */
  hlMap: Map<number, string>;
}) {
  const qc = useQueryClient();
  const { user } = useSession();
  const online = useOnline();
  const setHl = useServerFn(setHighlight);
  const addCustomColorFn = useServerFn(addCustomColor);
  const deleteCustomColorFn = useServerFn(deleteCustomColor);

  const customColorsQ = useQuery({
    queryKey: ["custom-colors"],
    queryFn: () => listCustomColors(),
    enabled: !!user,
    staleTime: Infinity,
  });

  const [lastColor, setLastColor] = useState<string | null>(() => loadLastColor());
  const [highlightStyle, setHighlightStyle] = useState<HighlightStyle>(() => loadHighlightStyle());
  const [colorOrder, setColorOrder] = useState<string[]>(() => loadColorOrder());
  const [hiddenDefaults, setHiddenDefaults] = useState<string[]>(() => loadHiddenDefaults());
  // Versículos a los que se les está cambiando el estilo (fundido corto).
  const [swappingVerses, setSwappingVerses] = useState<Set<number>>(new Set());
  // Highlight writes still in flight; the highlights query is only re-synced
  // with the server once this drops back to 0 (see applyHighlight).
  const pendingHlWrites = useRef(0);

  async function applyHighlight(
    color: string | null,
    style: HighlightStyle | undefined,
    targets: number[],
  ) {
    // Sin sesión: se crea el invitado AHORA (ver src/lib/guest.ts) — subrayar es
    // lo primero que hay que guardar. Sin conexión no se puede crear; el cambio
    // se aplica optimista y se encola igual, y OfflineMutationSync crea el
    // invitado y lo sincroniza al reconectar.
    if (!user && online && !(await tryEnsureUser())) {
      toast.error("No se pudo guardar el subrayado. Intenta de nuevo.");
      return;
    }
    if (targets.length === 0) return;
    const usedStyle = style ?? highlightStyle;
    const encoded = color ? encodeHL(color, usedStyle) : null;

    const queryKey = ["highlights", book, chapter, language, version];
    // Un refetch en vuelo (p. ej. el invalidate de un cambio anterior) traería
    // el estado VIEJO del servidor y pisaría la actualización optimista — el
    // resaltador se "devuelve" un instante y luego salta al color nuevo.
    await qc.cancelQueries({ queryKey });

    // Actualización optimista — UI responde al instante
    qc.setQueryData(queryKey, (old: { verse: number; color: string }[] | undefined) => {
      const base = (old ?? []).filter((h) => !targets.includes(h.verse));
      return encoded ? [...base, ...targets.map((v) => ({ verse: v, color: encoded }))] : base;
    });

    if (color) {
      setLastColor(color);
      saveLastColor(color);
      setColorOrder((prev) => {
        const next = [color, ...prev.filter((c) => c !== color)];
        saveColorOrder(next);
        return next;
      });
    }

    // Persistencia en background, sin bloquear la UI (quien llama no espera la red)
    pendingHlWrites.current += 1;
    let queued = false;
    void (async () => {
      try {
        await Promise.all(
          targets.map((vNum) => {
            const verseObj = verses?.find((vv) => vv.v === vNum);
            return setHl({
              data: {
                book,
                chapter,
                verse: vNum,
                color: encoded,
                language,
                version,
                text_snapshot: verseObj?.t,
              },
            });
          }),
        );
      } catch (err) {
        // Sin conexión (o red que no responde): encolar el cambio (se sincroniza
        // al reconectar) y conservar la actualización optimista (además
        // persistida). Con red, es un error real → avisar.
        if (isNetworkError(err)) {
          queued = true;
          for (const vNum of targets) {
            const verseObj = verses?.find((vv) => vv.v === vNum);
            enqueueMutation({
              kind: "highlight",
              book,
              chapter,
              verse: vNum,
              color: encoded,
              language,
              version,
              text_snapshot: verseObj?.t,
            });
          }
        } else {
          toast.error("No se pudo guardar el resaltado. Intenta de nuevo.");
        }
      } finally {
        pendingHlWrites.current -= 1;
        // Re-sincroniza con el servidor solo cuando no queda ninguna escritura en
        // vuelo: si el usuario cambió de color dos veces seguidas, el refetch del
        // primer lote llegaría ANTES de que el segundo termine de guardarse y el
        // resaltador "saltaría" de vuelta al color anterior. Sin red no se
        // refetchea (dejaría la caché optimista intacta, pero evita el intento).
        // Encolado: tampoco, el servidor aún no lo tiene y el refetch lo
        // "desharía" en pantalla hasta sincronizar.
        if (
          pendingHlWrites.current === 0 &&
          !queued &&
          (typeof navigator === "undefined" || navigator.onLine)
        ) {
          qc.invalidateQueries({ queryKey });
        }
      }
    })();
  }

  /** Color elegido en el selector nativo: lo añade a la paleta (si es nuevo) y
   *  lo aplica. Devuelve true si se aplicó (quien llama cierra la hoja). */
  async function applyCustomColor(rawHex: string, targets: number[]): Promise<boolean> {
    const hex = rawHex.toUpperCase();
    if (!user && !(await tryEnsureUser())) return false;
    if (targets.length === 0) return false;
    try {
      const alreadyExists =
        (customColorsQ.data ?? []).some((c) => c.hex.toUpperCase() === hex) ||
        HIGHLIGHT_COLORS.some((c) => c.id.toUpperCase() === hex);
      if (!alreadyExists) {
        await addCustomColorFn({ data: { hex } });
        await qc.invalidateQueries({ queryKey: ["custom-colors"] });
      }
      await applyHighlight(hex, undefined, targets);
      return true;
    } catch (err) {
      toast.error(
        `No se pudo guardar el color personalizado: ${err instanceof Error ? err.message : "error desconocido"}`,
      );
      return false;
    }
  }

  function restoreDefaultColors() {
    setHiddenDefaults([]);
    saveHiddenDefaults([]);
  }

  /** Manage-mode removal: custom colors are deleted, defaults are hidden. */
  async function removeColor(id: string) {
    const upper = id.toUpperCase();
    const custom = (customColorsQ.data ?? []).find((c) => c.hex.toUpperCase() === upper);
    if (custom) {
      // Drop it from the palette immediately; the server delete runs in the
      // background so the swatch disappears without waiting on the round-trip.
      qc.setQueryData<{ id: string; hex: string }[]>(["custom-colors"], (old) =>
        (old ?? []).filter((c) => c.id !== custom.id),
      );
      try {
        await deleteCustomColorFn({ data: { id: custom.id } });
      } catch (err) {
        await qc.invalidateQueries({ queryKey: ["custom-colors"] }); // roll back on failure
        toast.error(
          `No se pudo borrar el color: ${err instanceof Error ? err.message : "error desconocido"}`,
        );
      }
      return;
    }
    // Default color: hide it from this user's palette (does not touch highlights).
    setHiddenDefaults((prev) => {
      if (prev.some((h) => h.toUpperCase() === upper)) return prev;
      const next = [...prev, upper];
      saveHiddenDefaults(next);
      return next;
    });
  }

  async function changeStyle(newStyle: HighlightStyle, selected: number[]) {
    setHighlightStyle(newStyle);
    saveHighlightStyle(newStyle);
    // Reaplica el nuevo estilo a TODOS los versículos seleccionados que ya
    // están resaltados, conservando el color propio de cada uno.
    const highlighted = selected.filter((vNum) => hlMap.get(vNum));
    if (highlighted.length === 0) return;
    // Fade out (80ms) → swap style while invisible → fade in (80ms)
    setSwappingVerses((prev) => new Set([...prev, ...highlighted]));
    await new Promise((r) => setTimeout(r, 80));
    const byColor = new Map<string, number[]>();
    for (const vNum of highlighted) {
      const { color } = parseHL(hlMap.get(vNum)!);
      const list = byColor.get(color) ?? [];
      list.push(vNum);
      byColor.set(color, list);
    }
    await Promise.all(
      [...byColor.entries()].map(([color, vs]) => applyHighlight(color, newStyle, vs)),
    );
    await new Promise((r) => requestAnimationFrame(r));
    setSwappingVerses((prev) => {
      const s = new Set(prev);
      highlighted.forEach((vNum) => s.delete(vNum));
      return s;
    });
  }

  return {
    hlMap,
    lastColor,
    highlightStyle,
    colorOrder,
    hiddenDefaults,
    customColors: customColorsQ.data ?? [],
    swappingVerses,
    applyHighlight,
    applyCustomColor,
    removeColor,
    restoreDefaultColors,
    changeStyle,
  };
}
