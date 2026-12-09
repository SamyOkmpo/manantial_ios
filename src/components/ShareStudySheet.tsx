import { useEffect, useRef, useState } from "react";
import {} from "lucide-react";
import { useSheetExit } from "@/hooks/useSheetExit";
import { BottomSheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";
import { toast } from "sonner";
import { GRAD_PRESETS } from "@/components/ShareVerseSheet";
import { ShareActions } from "@/components/share-verse/ShareActions";

// Tarjeta para compartir un hallazgo de "Explorar versículo" (una palabra clave
// o el significado). TODO sale de lo que ya está en memoria: el análisis ya
// cargado (caché de React Query / tabla verse_analyses) y el versículo en la
// versión que el usuario está leyendo (el capítulo ya abierto). No hace
// ninguna llamada de red.

export type StudyCard =
  | { kind: "keyword"; word: string; original: string; strong: string; meaning: string }
  | { kind: "meaning"; text: string };

type Props = {
  open: boolean;
  onClose: () => void;
  card: StudyCard;
  verseText: string;
  /** "Juan 3:16" */
  reference: string;
  /** Sigla de la versión que se está leyendo ("VBL", "NVI"…). */
  versionLabel: string;
  /** Enlace al versículo en Manantial (para compartir como texto). */
  link: string;
};

type Aspect = "1:1" | "4:5" | "9:16";
const DIMS: Record<Aspect, [number, number]> = {
  "1:1": [1080, 1080],
  "4:5": [1080, 1350],
  "9:16": [1080, 1920],
};

const LS_KEY = "manantial.studyShare";
type Prefs = { grad: number; aspect: Aspect };
const DEFAULT_PREFS: Prefs = { grad: 3, aspect: "4:5" };

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const p = { ...DEFAULT_PREFS, ...JSON.parse(raw) } as Prefs;
      if (p.grad >= 0 && p.grad < GRAD_PRESETS.length && p.aspect in DIMS) return p;
    }
  } catch {}
  return DEFAULT_PREFS;
}

/** Texto completo sin marcas de cursiva (*palabra*) ni espacios dobles. */
function clean(text: string): string {
  return text.replace(/\*/g, "").replace(/\s+/g, " ").trim();
}

/** Primeras frases del significado, hasta ~max caracteres (la tarjeta no es
 *  para el texto entero: nadie lo lee en una imagen). */
function summarize(text: string, max = 280): string {
  const cleaned = clean(text);
  if (cleaned.length <= max) return cleaned;
  const sentences = cleaned.match(/[^.!?]+[.!?]+/g) ?? [];
  let out = "";
  for (const s of sentences) {
    if ((out + s).trim().length > max) break;
    out += s;
  }
  out = out.trim();
  if (out.length >= 80) return out;
  const cut = cleaned.slice(0, max);
  return cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:]$/, "") + "…";
}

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

/** Recorta a maxLines añadiendo "…" en la última. */
function clampLines(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  maxLines: number,
  maxW: number,
): string[] {
  if (lines.length <= maxLines) return lines;
  const out = lines.slice(0, maxLines);
  let last = out[maxLines - 1];
  while (last && ctx.measureText(last + "…").width > maxW) last = last.replace(/\s*\S+$/, "");
  out[maxLines - 1] = last + "…";
  return out;
}

function spaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, sp: number) {
  let cx = x;
  for (const ch of text) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + sp;
  }
}

function drawCard(
  canvas: HTMLCanvasElement,
  p: Omit<Props, "open" | "onClose" | "link">,
  prefs: Prefs,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const [W, H] = DIMS[prefs.aspect];
  canvas.width = W;
  canvas.height = H;
  const preset = GRAD_PRESETS[prefs.grad];
  const fg = preset.fg;
  const accent = preset.accent;

  // Fondo
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, preset.from);
  g.addColorStop(1, preset.to);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Halo suave arriba a la izquierda (profundidad, a juego con el vidrio de la app)
  const halo = ctx.createRadialGradient(W * 0.15, H * 0.05, 0, W * 0.15, H * 0.05, W * 0.9);
  halo.addColorStop(0, "rgba(255,255,255,0.28)");
  halo.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, W, H);

  const PAD = 96;
  const maxW = W - PAD * 2;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  // ── Bloques medidos primero para centrarlos en vertical ──
  type Block = { h: number; draw: (y: number) => void };
  const FOOT = 130;
  // Alto disponible para los bloques (entre el margen superior y el pie).
  const avail = H - FOOT - PAD;
  const tall = prefs.aspect === "9:16";
  const square = prefs.aspect === "1:1";
  const isKeyword = p.card.kind === "keyword";
  const rawText = p.card.kind === "keyword" ? p.card.meaning : p.card.text;
  const fullText = clean(rawText);

  // Primero se intenta el texto COMPLETO, bajando un poco la letra si hace
  // falta. Si ni con la letra mínima cabe, se quitan frases del final (se corta
  // en una frase completa, no a media palabra). Solo como último recurso se
  // resume con el tope de líneas de cada formato. Antes se resumía SIEMPRE,
  // aunque sobrara espacio en la tarjeta.
  type Fit = { text: string; size: number; maxLines: number; maxVerse: number };
  const fits: Fit[] = [];
  const [bodyMax, bodyMin] = isKeyword ? [40, 32] : [50, 38];
  const sentences = fullText.match(/[^.!?]+[.!?]+(\s|$)/g)?.map((x) => x.trim()) ?? [];
  const candidates = [fullText];
  for (let n = sentences.length - 1; n >= 1; n--) candidates.push(sentences.slice(0, n).join(" "));
  for (const text of candidates)
    for (let size = bodyMax; size >= bodyMin; size -= 2)
      fits.push({ text, size, maxLines: Infinity, maxVerse: tall ? 6 : square ? 3 : 4 });
  fits.push({
    text: summarize(rawText, isKeyword ? 320 : tall ? 360 : 280),
    size: bodyMin,
    maxLines: isKeyword ? (tall ? 9 : square ? 5 : 7) : tall ? 10 : square ? 5 : 7,
    maxVerse: tall ? 5 : square ? 2 : 3,
  });

  const build = (fit: Fit): Block[] => {
    const blocks: Block[] = [];
    const gap = (h: number) => blocks.push({ h, draw: () => {} });

    // Etiqueta
    blocks.push({
      h: 30,
      draw: (y) => {
        ctx.font = "700 26px Manrope, 'Public Sans', sans-serif";
        ctx.fillStyle = accent;
        spaced(ctx, isKeyword ? "PALABRA CLAVE" : "SIGNIFICADO", PAD, y + 26, 6);
      },
    });
    gap(44);

    if (p.card.kind === "keyword") {
      const kw = p.card;
      // Palabra (auto-ajuste si es muy larga)
      let size = 104;
      ctx.font = `italic 600 ${size}px Lora, Georgia, serif`;
      while (ctx.measureText(kw.word).width > maxW && size > 56) {
        size -= 4;
        ctx.font = `italic 600 ${size}px Lora, Georgia, serif`;
      }
      const wordSize = size;
      blocks.push({
        h: wordSize * 1.05,
        draw: (y) => {
          ctx.font = `italic 600 ${wordSize}px Lora, Georgia, serif`;
          ctx.fillStyle = fg;
          ctx.fillText(kw.word, PAD, y + wordSize * 0.85);
        },
      });
      if (kw.original || kw.strong) {
        gap(22);
        blocks.push({
          h: 52,
          draw: (y) => {
            let x = PAD;
            if (kw.original) {
              ctx.font = "400 42px 'Gentium Book Plus', 'Times New Roman', serif";
              ctx.fillStyle = fg;
              ctx.globalAlpha = 0.75;
              ctx.fillText(kw.original, x, y + 40);
              ctx.globalAlpha = 1;
              x += ctx.measureText(kw.original).width + 24;
            }
            if (kw.strong) {
              ctx.font = "700 26px Manrope, monospace";
              const tw = ctx.measureText(kw.strong).width;
              const bx = x;
              const by = y + 8;
              ctx.fillStyle = accent;
              ctx.globalAlpha = 0.16;
              ctx.beginPath();
              ctx.roundRect(bx, by, tw + 28, 42, 12);
              ctx.fill();
              ctx.globalAlpha = 1;
              ctx.fillText(kw.strong, bx + 14, by + 30);
            }
          },
        });
      }
      gap(40);
    }

    // Texto principal (significado de la palabra o del versículo)
    const font = isKeyword
      ? `400 ${fit.size}px Manrope, 'Public Sans', sans-serif`
      : `italic 500 ${fit.size}px Lora, Georgia, serif`;
    const lineH = Math.round(fit.size * 1.4);
    ctx.font = font;
    const lines = clampLines(ctx, wrapLines(ctx, fit.text, maxW), fit.maxLines, maxW);
    blocks.push({
      h: lines.length * lineH,
      draw: (y) => {
        ctx.font = font;
        ctx.fillStyle = fg;
        lines.forEach((l, i) => ctx.fillText(l, PAD, y + fit.size * 1.05 + i * lineH));
      },
    });

    // Versículo en la versión que se está leyendo
    gap(56);
    blocks.push({
      h: 3,
      draw: (y) => {
        ctx.fillStyle = accent;
        ctx.globalAlpha = 0.5;
        ctx.fillRect(PAD, y, 90, 3);
        ctx.globalAlpha = 1;
      },
    });
    gap(36);
    ctx.font = "italic 400 34px Lora, Georgia, serif";
    const vLines = clampLines(
      ctx,
      wrapLines(ctx, `“${p.verseText.trim()}”`, maxW),
      fit.maxVerse,
      maxW,
    );
    blocks.push({
      h: vLines.length * 48,
      draw: (y) => {
        ctx.font = "italic 400 34px Lora, Georgia, serif";
        ctx.fillStyle = fg;
        ctx.globalAlpha = 0.82;
        vLines.forEach((l, i) => ctx.fillText(l, PAD, y + 36 + i * 48));
        ctx.globalAlpha = 1;
      },
    });
    gap(20);
    blocks.push({
      h: 36,
      draw: (y) => {
        ctx.font = "700 30px Manrope, 'Public Sans', sans-serif";
        ctx.fillStyle = accent;
        ctx.fillText(`${p.reference} · ${p.versionLabel}`, PAD, y + 30);
      },
    });
    return blocks;
  };

  const height = (bs: Block[]) => bs.reduce((sum, bl) => sum + bl.h, 0);
  let blocks = build(fits[fits.length - 1]);
  for (const fit of fits) {
    const candidate = build(fit);
    if (height(candidate) <= avail - PAD * 0.4) {
      blocks = candidate;
      break;
    }
  }

  const total = height(blocks);
  let y = Math.max(PAD, (H - FOOT - total) / 2);
  for (const b of blocks) {
    b.draw(y);
    y += b.h;
  }

  // Pie: marca + transparencia sobre la IA
  ctx.font = "italic 600 40px Lora, Georgia, serif";
  ctx.fillStyle = fg;
  ctx.fillText("Manantial", PAD, H - 78);
  ctx.font = "500 24px Manrope, 'Public Sans', sans-serif";
  ctx.globalAlpha = 0.6;
  ctx.textAlign = "right";
  ctx.fillText("Estudio asistido por IA", W - PAD, H - 82);
  ctx.globalAlpha = 1;
  ctx.textAlign = "left";
}

function shareTextFor(p: Omit<Props, "open" | "onClose">): string {
  const verse = `“${p.verseText.trim()}”\n${p.reference} · ${p.versionLabel}`;
  const head =
    p.card.kind === "keyword"
      ? `${p.card.word}${p.card.original ? ` (${p.card.original}${p.card.strong ? `, ${p.card.strong}` : ""})` : ""}: ${clean(p.card.meaning)}`
      : clean(p.card.text);
  return `${head}\n\n${verse}\n\nEstúdialo en Manantial: ${p.link}`;
}

export function ShareStudySheet(props: Props) {
  const { open, onClose, card, reference, link } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);

  const update = (patch: Partial<Prefs>) =>
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const fontsReady = Promise.all([
      document.fonts.load("italic 600 60px Lora"),
      document.fonts.load("400 40px Manrope"),
      document.fonts.load("400 40px 'Gentium Book Plus'"),
    ]).catch(() => {});
    fontsReady.then(() => {
      if (!cancelled && canvasRef.current) drawCard(canvasRef.current, props, prefs);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prefs, card, props.verseText, reference, props.versionLabel]);

  // Hoja común: velo, asa arrastrable y salida animada.
  const sheet = useSheetExit(onClose);

  if (!open) return null;

  const slug = card.kind === "keyword" ? card.word : "significado";
  const filename = `manantial-${reference}-${slug}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  const shareImage = () => {
    const c = canvasRef.current;
    if (!c) return;
    c.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], `${filename}.png`, { type: "image/png" });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.share && nav.canShare?.({ files: [file] })) {
        nav.share({ files: [file], title: reference }).catch(() => {});
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${filename}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }
    }, "image/png");
  };

  const shareText = () => {
    const body = shareTextFor(props);
    if (navigator.share) {
      navigator.share({ title: reference, text: body }).catch(() => {});
    } else {
      navigator.clipboard
        ?.writeText(body)
        .then(() => toast.success("Texto copiado"))
        .catch(() => {});
    }
  };

  const [aw, ah] = DIMS[prefs.aspect];
  const previewH = prefs.aspect === "9:16" ? 300 : 260;
  const previewW = Math.round((previewH * aw) / ah);

  return (
    <BottomSheet
      sheet={sheet}
      zIndex="z-[100]"
      label="Compartir"
      className="verse-sheet sheet-solid max-h-[90dvh]"
      style={{ paddingBottom: "max(env(safe-area-inset-bottom), 1rem)" }}
    >
      <SheetGrabber />
      <div className="flex items-center justify-between px-5 pb-2 shrink-0">
        <h3 className="font-semibold text-foreground text-callout">
          {card.kind === "keyword" ? "Compartir palabra clave" : "Compartir significado"}
        </h3>
        <SheetClose />
      </div>

      <div className="overflow-y-auto overscroll-contain px-5 min-h-0">
        <div className="flex justify-center pt-1">
          <div
            className="rounded-2xl overflow-hidden ring-1 ring-border shadow-lg"
            style={{ width: previewW, height: previewH }}
          >
            <canvas ref={canvasRef} className="w-full h-full block" />
          </div>
        </div>

        <p className="mt-4 mb-2 text-2xs uppercase tracking-label text-muted-foreground">Fondo</p>
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1 py-1">
          {GRAD_PRESETS.map((g, i) => (
            <button
              key={g.label}
              onClick={() => update({ grad: i })}
              aria-label={g.label}
              aria-pressed={prefs.grad === i}
              className={
                "shrink-0 size-9 rounded-full transition " +
                (prefs.grad === i
                  ? "ring-2 ring-primary ring-offset-2 ring-offset-background"
                  : "ring-1 ring-border")
              }
              style={{ background: `linear-gradient(135deg, ${g.from}, ${g.to})` }}
            />
          ))}
        </div>

        <p className="mt-3 mb-2 text-2xs uppercase tracking-label text-muted-foreground">Formato</p>
        <div className="seg-track flex gap-0.5 p-1 rounded-2xl">
          {(Object.keys(DIMS) as Aspect[]).map((a) => (
            <button
              key={a}
              onClick={() => update({ aspect: a })}
              className={
                "flex-1 h-8 rounded-lg text-label font-medium transition " +
                (prefs.aspect === a ? "seg-btn is-on" : "seg-btn")
              }
            >
              {a === "1:1" ? "Cuadrado" : a === "4:5" ? "Post" : "Historia"}
            </button>
          ))}
        </div>
      </div>

      <div className="px-5 pt-4 shrink-0">
        <ShareActions onText={shareText} onImage={shareImage} />
      </div>
    </BottomSheet>
  );
}
