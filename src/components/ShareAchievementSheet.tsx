import { useEffect, useRef, useState } from "react";
import {} from "lucide-react";
import { useSheetExit } from "@/hooks/useSheetExit";
import { BottomSheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";
import { toast } from "sonner";
import { ShareActions } from "@/components/share-verse/ShareActions";
import { SHARE_ORIGIN } from "@/lib/share-verse";

/**
 * Hoja para compartir un logro (o etapa del Camino) como imagen. Reusa el mismo
 * patrón de ShareVerseSheet —dibujar en canvas + navigator.share / descarga—
 * pero sin editor: una tarjeta bonita lista para redes, con un único toggle de
 * formato (cuadrado / historia). El fondo se tiñe con el color del tier.
 */

type Format = "1:1" | "9:16";

const DIMS: Record<Format, [number, number]> = {
  "1:1": [1080, 1080],
  "9:16": [1080, 1920],
};

export type ShareAchievementData = {
  /** Encabezado pequeño: "Logro desbloqueado", "Mi camino"… */
  eyebrow: string;
  title: string;
  /** Línea de apoyo cuando no hay `stat` (p. ej. el lema de una etapa). */
  subtitle: string;
  emoji: string;
  /** Etiqueta de rareza opcional ("Épico"). */
  tierLabel?: string;
  /** Color de acento en hex (del tier). */
  accent: string;
  /** Id persistido del logro: la página lo usa para añadir la fecha. */
  achievementId?: string;
  /** El dato REAL conseguido, en grande: { value: "1.024", label: "versículos subrayados" }. */
  stat?: { value: string; label: string };
  /** Qué pide el logro ("Subraya 1000 versículos"). */
  detail?: string;
  /** Recorrido de niveles de la familia/etapas: color del tier de cada uno. */
  levels?: { reached: boolean; hex: string }[];
  /** "Nivel 3 de 5" / "Etapa 2 de 6". */
  levelLabel?: string;
  /** "Conseguido el 3 de septiembre de 2026". */
  date?: string;
};

type Props = ShareAchievementData & { open: boolean; onClose: () => void };

// Aclara/oscurece un hex un porcentaje (para derivar el degradado del acento).
function shade(hex: string, percent: number): string {
  const n = parseInt(hex.replace("#", ""), 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  const f = 1 + percent / 100;
  r = Math.min(255, Math.max(0, Math.round(r * f)));
  g = Math.min(255, Math.max(0, Math.round(g * f)));
  b = Math.min(255, Math.max(0, Math.round(b * f)));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

// Dibuja texto con letter-spacing CENTRADO en cx (el canvas no soporta bien
// letterSpacing). Requiere que ctx.font ya esté fijado (para medir).
function drawSpacedCentered(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  y: number,
  sp: number,
) {
  const prevAlign = ctx.textAlign;
  ctx.textAlign = "left";
  let total = 0;
  for (const ch of text) total += ctx.measureText(ch).width + sp;
  total -= sp;
  let x = cx - total / 2;
  for (const ch of text) {
    ctx.fillText(ch, x, y);
    x += ctx.measureText(ch).width + sp;
  }
  ctx.textAlign = prevAlign;
}

// Parte `text` en líneas que quepan en `maxW` (ctx.font ya fijado).
function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const w of text.split(" ")) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

// Un bloque del cuerpo: alto que ocupa y cómo pintarse a partir de su `top`.
type Block = { h: number; draw: (top: number) => void };

function drawCard(canvas: HTMLCanvasElement | null, d: ShareAchievementData, format: Format) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const [W, H] = DIMS[format];
  canvas.width = W;
  canvas.height = H;

  // Fondo: degradado oscuro tintado con el acento.
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, shade(d.accent, -55));
  g.addColorStop(1, "#0d1117");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Halos suaves con el acento.
  const halo = (hx: number, hy: number, r: number, alpha: string) => {
    ctx.fillStyle = d.accent + alpha;
    ctx.beginPath();
    ctx.arc(hx, hy, r, 0, Math.PI * 2);
    ctx.fill();
  };
  halo(W * 0.85, H * 0.14, W * 0.26, "22");
  halo(W * 0.1, H * 0.9, W * 0.3, "18");

  const margin = Math.round(W * 0.09);
  const cx = W / 2;
  const maxW = W - margin * 2;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  // Marca (arriba) y pie: fijos.
  const brandSize = Math.round(W * 0.026);
  ctx.fillStyle = d.accent;
  ctx.font = `600 ${brandSize}px 'Public Sans', sans-serif`;
  drawSpacedCentered(ctx, "MANANTIAL", cx, margin + brandSize, 4);
  const footSize = Math.round(W * 0.024);
  ctx.fillStyle = "rgba(245,247,250,0.45)";
  ctx.font = `500 ${footSize}px 'Public Sans', sans-serif`;
  ctx.fillText("Mi camino en Manantial", cx, H - margin);

  // Cuerpo: una pila de bloques centrada en el hueco libre. Si no cabe (1:1 con
  // todos los datos), se recalcula con una escala menor en vez de solaparse.
  const areaTop = margin + brandSize * 2.6;
  const areaBottom = H - margin - footSize * 2.4;
  const build = (k: number): Block[] => {
    const px = (f: number) => Math.round(W * f * k);
    const gap = W * 0.045 * k;
    const blocks: Block[] = [];

    // Emoji dentro de un círculo tenue
    const emojiR = W * (format === "1:1" ? 0.105 : 0.14) * k;
    blocks.push({
      h: emojiR * 2,
      draw: (top) => {
        const cy = top + emojiR;
        ctx.fillStyle = "rgba(255,255,255,0.06)";
        ctx.beginPath();
        ctx.arc(cx, cy, emojiR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = d.accent + "66";
        ctx.lineWidth = W * 0.006 * k;
        ctx.stroke();
        ctx.font = `${Math.round(emojiR * 1.07)}px serif`;
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#ffffff";
        ctx.fillText(d.emoji, cx, cy);
        ctx.textBaseline = "alphabetic";
      },
    });

    // Eyebrow
    const eyebrowSize = px(0.028);
    blocks.push({
      h: gap + eyebrowSize,
      draw: (top) => {
        ctx.fillStyle = d.accent;
        ctx.font = `700 ${eyebrowSize}px 'Public Sans', sans-serif`;
        drawSpacedCentered(ctx, d.eyebrow.toUpperCase(), cx, top + gap + eyebrowSize, 3);
      },
    });

    // Título (1-2 líneas)
    const titleSize = px(format === "1:1" ? 0.07 : 0.08);
    ctx.font = `italic 600 ${titleSize}px 'Lora', Georgia, serif`;
    const titleLines = wrapLines(ctx, d.title, maxW);
    blocks.push({
      h: gap * 0.6 + titleLines.length * titleSize * 1.14,
      draw: (top) => {
        ctx.fillStyle = "#f5f7fa";
        ctx.font = `italic 600 ${titleSize}px 'Lora', Georgia, serif`;
        titleLines.forEach((l, i) =>
          ctx.fillText(l, cx, top + gap * 0.6 + titleSize + i * titleSize * 1.14),
        );
      },
    });

    // Rareza, pegada al título
    if (d.tierLabel) {
      const tierSize = px(0.026);
      blocks.push({
        h: gap * 0.55 + tierSize,
        draw: (top) => {
          ctx.fillStyle = d.accent;
          ctx.font = `700 ${tierSize}px 'Public Sans', sans-serif`;
          drawSpacedCentered(ctx, d.tierLabel!.toUpperCase(), cx, top + gap * 0.55 + tierSize, 3);
        },
      });
    }

    // El dato real, en grande (o el subtítulo si no hay dato)
    if (d.stat) {
      const valueSize = px(format === "1:1" ? 0.085 : 0.1);
      const labelSize = px(0.032);
      blocks.push({
        h: gap * 1.1 + valueSize + gap * 0.3 + labelSize,
        draw: (top) => {
          const vy = top + gap * 1.1 + valueSize;
          ctx.fillStyle = "#ffffff";
          ctx.font = `700 ${valueSize}px 'Public Sans', sans-serif`;
          ctx.fillText(d.stat!.value, cx, vy);
          ctx.fillStyle = "rgba(245,247,250,0.72)";
          ctx.font = `500 ${labelSize}px 'Public Sans', sans-serif`;
          ctx.fillText(d.stat!.label, cx, vy + gap * 0.3 + labelSize);
        },
      });
    } else if (d.subtitle) {
      const subSize = px(0.036);
      blocks.push({
        h: gap * 0.8 + subSize,
        draw: (top) => {
          ctx.fillStyle = "rgba(245,247,250,0.72)";
          ctx.font = `400 ${subSize}px 'Public Sans', sans-serif`;
          ctx.fillText(d.subtitle, cx, top + gap * 0.8 + subSize);
        },
      });
    }

    // Recorrido de niveles: un punto por nivel con el color de su rareza; el
    // actual, más grande y con anillo.
    if (d.levels && d.levels.length > 1) {
      const levels = d.levels;
      const r = W * 0.013 * k;
      const step = Math.min(W * 0.075 * k, maxW / (levels.length - 1));
      const labelSize = px(0.024);
      const lastReached = levels.map((l) => l.reached).lastIndexOf(true);
      blocks.push({
        h: gap * 1.1 + r * 3 + (d.levelLabel ? gap * 0.45 + labelSize : 0),
        draw: (top) => {
          const y = top + gap * 1.1 + r * 1.5;
          const x0 = cx - (step * (levels.length - 1)) / 2;
          ctx.lineWidth = W * 0.004 * k;
          ctx.strokeStyle = "rgba(255,255,255,0.16)";
          ctx.beginPath();
          ctx.moveTo(x0, y);
          ctx.lineTo(x0 + step * (levels.length - 1), y);
          ctx.stroke();
          if (lastReached > 0) {
            ctx.strokeStyle = d.accent + "aa";
            ctx.beginPath();
            ctx.moveTo(x0, y);
            ctx.lineTo(x0 + step * lastReached, y);
            ctx.stroke();
          }
          levels.forEach((lv, i) => {
            const x = x0 + step * i;
            const isCurrent = i === lastReached;
            ctx.fillStyle = lv.reached ? lv.hex : "rgba(255,255,255,0.2)";
            ctx.beginPath();
            ctx.arc(x, y, isCurrent ? r * 1.45 : r, 0, Math.PI * 2);
            ctx.fill();
            if (isCurrent) {
              ctx.strokeStyle = "#ffffff";
              ctx.lineWidth = W * 0.004 * k;
              ctx.stroke();
            }
          });
          if (d.levelLabel) {
            ctx.fillStyle = "rgba(245,247,250,0.6)";
            ctx.font = `600 ${labelSize}px 'Public Sans', sans-serif`;
            ctx.fillText(d.levelLabel, cx, y + r * 1.5 + gap * 0.45 + labelSize);
          }
        },
      });
    }

    // Qué pide el logro
    if (d.detail) {
      const detailSize = px(0.03);
      ctx.font = `400 ${detailSize}px 'Public Sans', sans-serif`;
      const lines = wrapLines(ctx, d.detail, maxW).slice(0, 2);
      blocks.push({
        h: gap * 0.9 + lines.length * detailSize * 1.3,
        draw: (top) => {
          ctx.fillStyle = "rgba(245,247,250,0.6)";
          ctx.font = `400 ${detailSize}px 'Public Sans', sans-serif`;
          lines.forEach((l, i) =>
            ctx.fillText(l, cx, top + gap * 0.9 + detailSize + i * detailSize * 1.3),
          );
        },
      });
    }

    // Fecha real
    if (d.date) {
      const dateSize = px(0.026);
      blocks.push({
        h: gap * 0.55 + dateSize,
        draw: (top) => {
          ctx.fillStyle = d.accent;
          ctx.font = `500 ${dateSize}px 'Public Sans', sans-serif`;
          ctx.fillText(d.date!, cx, top + gap * 0.55 + dateSize);
        },
      });
    }
    return blocks;
  };

  const heightOf = (blocks: Block[]) => blocks.reduce((sum, b) => sum + b.h, 0);
  const avail = areaBottom - areaTop;
  let blocks = build(1);
  const h1 = heightOf(blocks);
  if (h1 > avail) blocks = build(Math.max(0.6, avail / h1));
  let y = areaTop + (avail - heightOf(blocks)) / 2;
  for (const b of blocks) {
    b.draw(y);
    y += b.h;
  }
}

export function ShareAchievementSheet({ open, onClose, ...data }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [format, setFormat] = useState<Format>("1:1");

  useEffect(() => {
    if (!open) return;
    // Espera a que las fuentes estén listas para que el canvas no dibuje con
    // una tipografía de sistema y luego "salte".
    document.fonts.ready.then(() => drawCard(canvasRef.current, data, format));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    open,
    format,
    data.title,
    data.subtitle,
    data.emoji,
    data.accent,
    data.eyebrow,
    data.tierLabel,
    data.stat?.value,
    data.detail,
    data.levelLabel,
    data.date,
  ]);

  // Hoja común: velo, asa arrastrable y salida animada.
  const sheet = useSheetExit(onClose);

  if (!open) return null;

  const filename = `logro-${data.title.replace(/\s+/g, "-").toLowerCase()}.png`;

  const directDownload = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const shareAPI = (blob: Blob) => {
    const file = new File([blob], filename, { type: "image/png" });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      nav
        .share({ files: [file], title: data.title, text: `${data.eyebrow}: ${data.title}` })
        .catch(() => {});
    } else {
      directDownload(blob);
    }
  };

  // "Compartir imagen" abre el panel nativo, que ya trae "Guardar imagen".
  const doShare = () => canvasRef.current?.toBlob((b) => b && shareAPI(b));
  const doShareText = () => {
    const stat = data.stat ? `\n${data.stat.value} ${data.stat.label}` : "";
    const body = `${data.emoji} ${data.eyebrow}: ${data.title}${stat}\n\nEn Manantial, la Biblia en español:\n${SHARE_ORIGIN}`;
    if (navigator.share) {
      navigator.share({ title: data.title, text: body }).catch(() => {});
    } else {
      navigator.clipboard
        ?.writeText(body)
        .then(() => toast.success("Texto copiado"))
        .catch(() => {});
    }
  };

  const [arW, arH] = format.split(":").map(Number);
  const previewH = format === "9:16" ? 300 : 260;
  const previewW = Math.round(previewH * (arW / arH));

  return (
    <BottomSheet
      sheet={sheet}
      zIndex="z-[100]"
      label="Compartir logro"
      className="verse-sheet sheet-solid max-h-[90dvh]"
    >
      <SheetGrabber />
      <div className="flex items-center justify-between px-5 pb-2 shrink-0">
        <h3 className="font-semibold text-foreground text-callout">Compartir logro</h3>
        <SheetClose />
      </div>

      <div className="px-5 pt-2 shrink-0 flex justify-center">
        <div
          className="rounded-2xl overflow-hidden ring-1 ring-border"
          style={{ width: previewW, height: previewH, flexShrink: 0 }}
        >
          <canvas ref={canvasRef} className="w-full h-full block" />
        </div>
      </div>

      {/* Formato */}
      <div className="px-5 pt-3 shrink-0">
        <div className="seg-track flex gap-0.5 p-1 rounded-2xl">
          {(["1:1", "9:16"] as Format[]).map((f) => (
            <button
              key={f}
              onClick={() => setFormat(f)}
              className={
                "flex-1 h-8 rounded-lg text-label font-medium transition " +
                (format === f ? "seg-btn is-on" : "seg-btn")
              }
            >
              {f === "1:1" ? "Cuadrado" : "Historia"}
            </button>
          ))}
        </div>
      </div>

      <div
        className="px-5 pt-4 shrink-0"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom), 1rem)" }}
      >
        <ShareActions onText={doShareText} onImage={doShare} />
      </div>
    </BottomSheet>
  );
}
