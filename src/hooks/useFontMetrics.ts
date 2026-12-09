import { useEffect, useState } from "react";
import type { FontMetrics } from "@/lib/highlight-style";

// Métricas verticales REALES (en em) de la fuente del lector, tal como las usa
// el navegador para la caja de un <span>: ascendente y descendente del
// «content area». La brocha del subrayado se dibuja sobre esa caja, y cada
// fuente la declara distinta: con Stanberry (caja ~0,96 em frente a ~1,37 em
// de Manrope) la brocha salía como una franja fina cruzando las letras, como
// un tachado. Con estas métricas customHighlightStyle la coloca igual en
// cualquier fuente.
const cache = new Map<string, FontMetrics>();

function measure(stack: string): FontMetrics | null {
  try {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return null;
    ctx.font = `100px ${stack}`;
    const m = ctx.measureText("Hxgy");
    const a = m.fontBoundingBoxAscent;
    const d = m.fontBoundingBoxDescent;
    if (!Number.isFinite(a) || !Number.isFinite(d) || a <= 0) return null;
    return { ascent: a / 100, descent: d / 100 };
  } catch {
    return null;
  }
}

export function useFontMetrics(stack: string): FontMetrics | undefined {
  const [metrics, setMetrics] = useState<FontMetrics | undefined>(() => cache.get(stack));
  useEffect(() => {
    if (typeof document === "undefined") return;
    let alive = true;
    const update = () => {
      const fonts = document.fonts;
      // Solo cuando la fuente ya cargó: con la de respaldo las métricas serían
      // las de Georgia/system-ui y la brocha se colocaría mal.
      if (fonts && !fonts.check(`100px ${stack}`)) return;
      const m = measure(stack);
      if (!m || !alive) return;
      cache.set(stack, m);
      setMetrics((prev) =>
        prev && prev.ascent === m.ascent && prev.descent === m.descent ? prev : m,
      );
    };
    setMetrics(cache.get(stack));
    update();
    const fonts = document.fonts;
    void fonts?.load(`100px ${stack}`).then(update, () => {});
    // Al terminar de cargar cualquier fuente (p. ej. una propia del usuario)
    // se recoloca sola, sin recargar.
    fonts?.addEventListener?.("loadingdone", update);
    return () => {
      alive = false;
      fonts?.removeEventListener?.("loadingdone", update);
    };
  }, [stack]);
  return metrics;
}
