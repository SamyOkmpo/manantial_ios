// Selector de subrayado: tipo (Marcador · Línea · Fondo) + paleta de colores
// (con "Editar" para quitar colores y "+" para añadir uno propio). Lo usan la
// hoja de acciones del lector y la de la lectura paralela; la lógica vive en
// `useHighlightActions` (una instancia por capítulo + versión).
import { useEffect, useRef, useState } from "react";
import { Minus, X } from "lucide-react";
import { type HighlightStyle, PRESET_HEX, parseHL, sortedColors } from "@/lib/highlight-style";
import { haptic } from "@/lib/haptics";
import type { HighlightActions } from "@/hooks/useHighlightActions";
import { SegIndicator } from "@/components/ui/segmented";

export function HighlightPicker({
  actions,
  selected,
  isDark,
  onDone,
}: {
  actions: HighlightActions;
  /** Versículos seleccionados (del capítulo y versión de `actions`). */
  selected: number[];
  isDark: boolean;
  /** Se aplicó un color nuevo a la selección: fin del subrayado (cerrar hoja). */
  onDone: () => void;
}) {
  // "Manage palette" mode: swatches show a remove badge instead of applying color.
  // Vive aquí: la hoja se desmonta al cerrarse, así que sale sola de este modo.
  const [manageColors, setManageColors] = useState(false);
  // Preserves the selection when the native color picker opens (iOS clears selection on overlay)
  const pendingColorVerses = useRef<number[]>([]);

  const colorInputRef = useRef<HTMLInputElement>(null);
  const applyingColor = useRef(false);

  async function handleColorCommit(value: string) {
    // Un solo color por apertura del selector, aunque llegue más de un evento.
    if (applyingColor.current) return;
    applyingColor.current = true;
    try {
      const targets = pendingColorVerses.current.length > 0 ? pendingColorVerses.current : selected;
      // Aplicar un color personalizado también "termina" el subrayado: cierra.
      if (await actions.applyCustomColor(value, targets)) onDone();
    } finally {
      pendingColorVerses.current = [];
      applyingColor.current = false;
    }
  }
  const commitRef = useRef(handleColorCommit);
  commitRef.current = handleColorCommit;

  // Evento NATIVO `change` (al confirmar/cerrar el selector), no el onChange de
  // React (= `input`): en iOS, la vista de «Reguladores» emite `input` en cada
  // movimiento del deslizador y cada uno creaba un color nuevo en la paleta.
  useEffect(() => {
    const el = colorInputRef.current;
    if (!el) return;
    const onChange = () => void commitRef.current(el.value);
    el.addEventListener("change", onChange);
    return () => el.removeEventListener("change", onChange);
  }, []);

  // Colores presentes en la selección (estilo YouVersion): cada color
  // que aparece en algún versículo seleccionado se muestra "activo"
  // (con X) y tocarlo lo quita solo de los versículos que lo tienen,
  // aunque la selección mezcle varios colores a la vez.
  const activeColors = new Map<string, number[]>();
  const stylesPresent = new Set<HighlightStyle>();
  for (const vn of selected) {
    const stored = actions.hlMap.get(vn);
    if (!stored) continue;
    const { color, style } = parseHL(stored);
    const list = activeColors.get(color) ?? [];
    list.push(vn);
    activeColors.set(color, list);
    stylesPresent.add(style);
  }
  // El panel muestra el estilo solo si toda la selección lo comparte.
  const panelStyle = stylesPresent.size === 1 ? [...stylesPresent][0] : actions.highlightStyle;
  const firstActive = [...activeColors.keys()][0];
  const lastColor = actions.lastColor;
  const previewHex = firstActive
    ? (PRESET_HEX[firstActive] ?? firstActive)
    : lastColor
      ? (PRESET_HEX[lastColor] ?? lastColor)
      : PRESET_HEX.vanilla;
  const customColors = actions.customColors;

  const textCol = isDark ? "#f2f2f7" : "#1a1a1a";
  const subCol = isDark ? "#8e8e93" : "#999";

  return (
    <>
      {/* Segmented control — highlight style */}
      <div className="px-5 mb-4">
        {/* Mismo segmentado que el resto de la app (.seg-track/.seg-btn) con
            la lámina que se desliza al cambiar de tipo. */}
        <div className="seg-track flex items-stretch gap-0.5 p-1 rounded-2xl">
          <SegIndicator index={panelStyle === "line" ? 1 : panelStyle === "bg" ? 2 : 0} count={3} />
          {(
            [
              { id: "brush", label: "Marcador" },
              { id: "line", label: "Línea" },
              { id: "bg", label: "Fondo" },
            ] as { id: HighlightStyle; label: string }[]
          ).map(({ id, label }) => {
            const isActive = panelStyle === id;
            return (
              <button
                key={id}
                onClick={() => {
                  haptic("light");
                  void actions.changeStyle(id, selected);
                }}
                aria-pressed={isActive}
                className="seg-btn press flex-1 flex flex-col items-center gap-[6px] py-[7px] px-1 rounded-xl"
              >
                <span
                  className="text-label leading-none select-none"
                  style={{
                    fontFamily: "Georgia, serif",
                    color: textCol,
                    ...(id === "brush"
                      ? {
                          backgroundImage: `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 50' preserveAspectRatio='none'><path d='M4 14 C 30 6 65 10 105 9 S 170 6 195 16 C 199 26 195 36 178 40 C 132 43 82 41 42 42 C 20 42 4 38 2 30 C 0 22 2 17 4 14 Z' fill='${encodeURIComponent(previewHex)}' opacity='${isDark ? 0.6 : 0.88}'/></svg>")`,
                          backgroundRepeat: "no-repeat",
                          backgroundSize: "100% 88%",
                          backgroundPosition: "0 60%",
                          padding: "0.04em 0.5em",
                          ...(isDark ? { mixBlendMode: "screen" as const } : {}),
                        }
                      : id === "line"
                        ? {
                            borderBottom: `2px solid ${previewHex}`,
                            padding: "0 0.3em 1px",
                          }
                        : {
                            borderLeft: `2px solid ${previewHex}${isDark ? "99" : "bb"}`,
                            background: isDark ? `${previewHex}18` : `${previewHex}22`,
                            paddingLeft: "4px",
                            borderRadius: "0 3px 3px 0",
                            display: "block",
                          }),
                  }}
                >
                  Texto
                </span>
                <span
                  className="text-micro font-semibold tracking-label uppercase"
                  style={{
                    color: isActive ? textCol : subCol,
                    fontFamily: "system-ui, -apple-system, sans-serif",
                  }}
                >
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Palette header — "Editar" toggle lives here so the swatch row stays uncluttered */}
      {(() => {
        const accent = isDark ? "#0a84ff" : "#007aff";
        return (
          <div className="flex items-center justify-between px-5 mb-2">
            <span
              className="text-caption font-semibold uppercase tracking-label"
              style={{ color: subCol }}
            >
              Colores
            </span>
            <div className="flex items-center gap-4">
              {manageColors && actions.hiddenDefaults.length > 0 && (
                <button
                  onClick={actions.restoreDefaultColors}
                  className="text-footnote font-medium active:opacity-60 transition"
                  style={{ color: subCol }}
                >
                  Restablecer
                </button>
              )}
              <button
                onClick={() => setManageColors((v) => !v)}
                className="text-footnote font-semibold active:opacity-60 transition"
                style={{ color: accent }}
              >
                {manageColors ? "Listo" : "Editar"}
              </button>
            </div>
          </div>
        );
      })()}

      {/* Color swatches — pt-2/-mt-2 gives the remove badge room to
        overflow upward without the overflow-x scroller clipping it,
        while keeping the swatches in their original position. */}
      <div
        className="flex items-center gap-[10px] overflow-x-auto no-scrollbar px-5 pt-2 -mt-2 mb-4 select-none"
        style={{
          touchAction: "pan-x",
          overscrollBehaviorX: "contain",
          WebkitUserSelect: "none",
          userSelect: "none",
          WebkitTouchCallout: "none",
        }}
      >
        {sortedColors(actions.colorOrder, customColors, actions.hiddenDefaults).map((c) => {
          const isActive = activeColors.has(c.id);
          return (
            <button
              key={c.id}
              aria-label={manageColors ? `Quitar ${c.id}` : c.id}
              className={
                "relative shrink-0 flex items-center justify-center select-none " +
                (manageColors ? "animate-[wiggle_0.4s_ease-in-out_infinite]" : "")
              }
              style={{
                width: 28,
                height: 28,
                borderRadius: "50%",
                backgroundColor: c.id,
                WebkitUserSelect: "none",
                userSelect: "none",
                WebkitTouchCallout: "none",
                touchAction: "manipulation",
              }}
              onClick={() => {
                if (manageColors) {
                  void actions.removeColor(c.id);
                  return;
                }
                if (isActive) {
                  // Quita este color solo de los versículos que lo tienen.
                  // El sheet permanece abierto para poder seguir editando
                  // (p. ej. borrar otro color de una selección mezclada).
                  haptic("light");
                  void actions.applyHighlight(null, undefined, activeColors.get(c.id) ?? []);
                } else {
                  // Aplica a toda la selección y cierra: fin del subrayado.
                  haptic("medium");
                  void actions.applyHighlight(c.id, undefined, selected);
                  onDone();
                }
              }}
            >
              {manageColors ? (
                <span
                  className="absolute -top-1 -right-1 flex items-center justify-center rounded-full"
                  style={{
                    width: 15,
                    height: 15,
                    background: "#ff3b30",
                    boxShadow: `0 0 0 1.5px ${isDark ? "#1c1c1e" : "#fff"}`,
                  }}
                >
                  <Minus strokeWidth={3} style={{ width: 10, height: 10, color: "#fff" }} />
                </span>
              ) : isActive ? (
                <X
                  strokeWidth={2.5}
                  style={{
                    width: 13,
                    height: 13,
                    color: "rgba(0,0,0,0.55)",
                    pointerEvents: "none",
                  }}
                />
              ) : null}
            </button>
          );
        })}

        {/* Add custom color — label wraps input so iOS opens native picker on tap */}
        <label
          aria-label="Añadir color personalizado"
          className="relative shrink-0 flex items-center justify-center cursor-pointer select-none active:scale-90 transition-transform duration-100"
          onPointerDown={() => {
            pendingColorVerses.current = [...selected];
          }}
          style={{
            width: 28,
            height: 28,
            borderRadius: "50%",
            border: `1.5px dashed ${isDark ? "rgba(255,255,255,0.3)" : "rgba(0,0,0,0.25)"}`,
            background: "transparent",
            color: isDark ? "rgba(255,255,255,0.5)" : "rgba(0,0,0,0.4)",
            fontSize: 18,
            fontWeight: 300,
            lineHeight: 1,
          }}
        >
          +
          <input
            type="color"
            defaultValue="#7EC8E3"
            style={{
              position: "absolute",
              inset: 0,
              opacity: 0,
              width: "100%",
              height: "100%",
              cursor: "pointer",
              border: "none",
              padding: 0,
            }}
            ref={colorInputRef}
          />
        </label>
      </div>
    </>
  );
}
