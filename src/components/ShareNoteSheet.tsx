import { useEffect, useMemo, useRef, useState } from "react";
import { quoteScripture } from "@/lib/utils";
import { Check } from "lucide-react";
import { useSheetExit } from "@/hooks/useSheetExit";
import { BottomSheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";
import { toast } from "sonner";
import { GRAD_PRESETS } from "@/components/ShareVerseSheet";
import { ShareActions } from "@/components/share-verse/ShareActions";

// Tarjeta para compartir una nota personal (o un fragmento) como imagen. Se
// dibuja en el propio dispositivo (canvas) y se pasa al menú de compartir del
// sistema: sin servidor ni coste. La nota es privada: solo sale de la app si
// el usuario la comparte a propósito desde aquí.
//
// Regla clave: el texto elegido se comparte ENTERO, nunca con "…". Primero se
// reduce la letra y, si aun así no cabe en el formato, la imagen crece en alto.

/** Un bloque de la nota ya en texto plano (títulos, párrafos, viñetas). */
export type NoteBlock = { kind: "h1" | "h2" | "h3" | "p" | "li"; text: string; marker?: string };

type Props = {
  open: boolean;
  onClose: () => void;
  /** Todos los bloques de la nota, en orden. */
  blocks: NoteBlock[];
  /** Texto seleccionado en el editor al pulsar compartir (si había). */
  selection: NoteBlock[] | null;
  /** "Daniel 2:23" */
  reference: string;
  verseText: string;
};

type Aspect = "1:1" | "4:5" | "9:16";
const DIMS: Record<Aspect, [number, number]> = {
  "1:1": [1080, 1080],
  "4:5": [1080, 1350],
  "9:16": [1080, 1920],
};

const LS_KEY = "manantial.noteShare";
type Prefs = { grad: number; aspect: Aspect; withVerse: boolean };
const DEFAULT_PREFS: Prefs = { grad: 7, aspect: "4:5", withVerse: true };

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

/** Convierte el JSON de TipTap en bloques de texto plano. */
export function noteBlocksFromDoc(doc: unknown): NoteBlock[] {
  type Node = { type?: string; text?: string; attrs?: { level?: number }; content?: Node[] };
  const textOf = (n: Node): string =>
    n.text ?? (n.content ?? []).map(textOf).join(n.type === "hardBreak" ? "\n" : "");
  const out: NoteBlock[] = [];
  const walk = (nodes: Node[] | undefined) => {
    for (const n of nodes ?? []) {
      if (n.type === "heading") {
        const lv = Math.min(3, Math.max(1, n.attrs?.level ?? 1));
        out.push({ kind: `h${lv}` as NoteBlock["kind"], text: textOf(n).trim() });
      } else if (n.type === "paragraph") {
        out.push({ kind: "p", text: textOf(n).trim() });
      } else if (n.type === "bulletList" || n.type === "orderedList") {
        (n.content ?? []).forEach((li, i) =>
          out.push({
            kind: "li",
            marker: n.type === "orderedList" ? `${i + 1}.` : "•",
            text: textOf(li).trim(),
          }),
        );
      } else if (n.content) {
        walk(n.content);
      }
    }
  };
  walk((doc as Node)?.content);
  return out.filter((b) => b.text.length > 0);
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const lines: string[] = [];
  // Respeta los saltos de línea propios del texto (Mayús+Intro en la nota).
  for (const para of text.split("\n")) {
    let line = "";
    for (const w of para.split(" ")) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > maxW && line) {
        lines.push(line);
        line = w;
      } else line = test;
    }
    lines.push(line);
  }
  return lines;
}

function spaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, sp: number) {
  let cx = x;
  for (const ch of text) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + sp;
  }
}

type Block = { h: number; draw: (y: number) => void };

const PAD = 96;
const FOOT = 130;
const MAX_SIZE = 46;
const MIN_SIZE = 26;

/** Construye la pila de bloques para un tamaño de letra base `s`. */
function layout(
  ctx: CanvasRenderingContext2D,
  W: number,
  s: number,
  blocks: NoteBlock[],
  verse: { text: string; reference: string } | null,
  fg: string,
  accent: string,
): Block[] {
  const maxW = W - PAD * 2;
  const out: Block[] = [];
  const gap = (h: number) => out.push({ h, draw: () => {} });

  out.push({
    h: 30,
    draw: (y) => {
      ctx.font = "700 26px Manrope, 'Public Sans', sans-serif";
      ctx.fillStyle = accent;
      spaced(ctx, "MI NOTA", PAD, y + 26, 6);
    },
  });
  gap(Math.round(s * 0.95));

  blocks.forEach((b, i) => {
    if (i > 0) gap(Math.round(s * (b.kind === "li" ? 0.3 : 0.6)));
    const isHeading = b.kind === "h1" || b.kind === "h2" || b.kind === "h3";
    const size = Math.round(
      s * (b.kind === "h1" ? 1.3 : b.kind === "h2" ? 1.15 : b.kind === "h3" ? 1.04 : 1),
    );
    const font = isHeading
      ? `700 ${size}px Manrope, 'Public Sans', sans-serif`
      : `400 ${size}px Manrope, 'Public Sans', sans-serif`;
    const indent = b.kind === "li" ? Math.round(size * 1.3) : 0;
    ctx.font = font;
    const lines = wrapLines(ctx, b.text, maxW - indent);
    const lh = Math.round(size * 1.38);
    out.push({
      h: lines.length * lh,
      draw: (y) => {
        ctx.font = font;
        ctx.fillStyle = fg;
        if (b.marker) ctx.fillText(b.marker, PAD, y + size);
        lines.forEach((l, k) => ctx.fillText(l, PAD + indent, y + size + k * lh));
      },
    });
  });

  if (verse) {
    const vs = Math.max(24, Math.round(s * 0.74));
    gap(Math.round(s * 1.2));
    out.push({
      h: 3,
      draw: (y) => {
        ctx.fillStyle = accent;
        ctx.globalAlpha = 0.5;
        ctx.fillRect(PAD, y, 90, 3);
        ctx.globalAlpha = 1;
      },
    });
    gap(Math.round(s * 0.8));
    ctx.font = `italic 400 ${vs}px Lora, Georgia, serif`;
    const vLines = wrapLines(ctx, `“${verse.text.trim()}”`, maxW);
    const vlh = Math.round(vs * 1.4);
    out.push({
      h: vLines.length * vlh,
      draw: (y) => {
        ctx.font = `italic 400 ${vs}px Lora, Georgia, serif`;
        ctx.fillStyle = fg;
        ctx.globalAlpha = 0.8;
        vLines.forEach((l, k) => ctx.fillText(l, PAD, y + vs + k * vlh));
        ctx.globalAlpha = 1;
      },
    });
    gap(Math.round(s * 0.45));
    out.push({
      h: 36,
      draw: (y) => {
        ctx.font = "700 30px Manrope, 'Public Sans', sans-serif";
        ctx.fillStyle = accent;
        ctx.fillText(verse.reference, PAD, y + 30);
      },
    });
  }
  return out;
}

/** Dibuja la tarjeta y devuelve si tuvo que crecer en alto para que cupiera. */
function drawCard(
  canvas: HTMLCanvasElement,
  blocks: NoteBlock[],
  verse: { text: string; reference: string } | null,
  prefs: Prefs,
): boolean {
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const [W, baseH] = DIMS[prefs.aspect];
  const preset = GRAD_PRESETS[prefs.grad];
  const room = baseH - PAD - FOOT;
  const total = (bs: Block[]) => bs.reduce((sum, b) => sum + b.h, 0);

  // Mayor tamaño de letra que quepa; si ni al mínimo cabe, la imagen crece.
  let s = MAX_SIZE;
  canvas.width = W;
  let stack = layout(ctx, W, s, blocks, verse, preset.fg, preset.accent);
  while (total(stack) > room && s > MIN_SIZE) {
    s -= 2;
    stack = layout(ctx, W, s, blocks, verse, preset.fg, preset.accent);
  }
  // Al crecer, un respiro extra bajo el texto para que no quede pegado a la firma.
  const H = Math.max(baseH, Math.ceil(total(stack) + PAD + FOOT + 48));
  canvas.height = H; // (cambiar el tamaño resetea el contexto: se repinta todo)

  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, preset.from);
  g.addColorStop(1, preset.to);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const halo = ctx.createRadialGradient(W * 0.15, 0, 0, W * 0.15, 0, W * 0.9);
  halo.addColorStop(0, "rgba(255,255,255,0.28)");
  halo.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, W, H);

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  // Se vuelve a maquetar: el reset del canvas borró las fuentes medidas.
  stack = layout(ctx, W, s, blocks, verse, preset.fg, preset.accent);
  let y = Math.max(PAD, (H - FOOT - total(stack)) / 2);
  for (const b of stack) {
    b.draw(y);
    y += b.h;
  }

  ctx.font = "italic 600 40px Lora, Georgia, serif";
  ctx.fillStyle = preset.fg;
  ctx.fillText("Manantial", PAD, H - 78);
  return H > baseH;
}

function blocksToText(blocks: NoteBlock[]): string {
  return blocks.map((b) => (b.marker ? `${b.marker} ${b.text}` : b.text)).join("\n\n");
}

export function ShareNoteSheet({ open, onClose, blocks, selection, reference, verseText }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  // Qué se comparte: la selección del editor (si la había) o los párrafos
  // marcados (todos por defecto).
  const [useSelection, setUseSelection] = useState(!!selection);
  const [picked, setPicked] = useState<Set<number>>(() => new Set(blocks.map((_, i) => i)));
  const [grew, setGrew] = useState(false);
  const [size, setSize] = useState<[number, number]>(DIMS[prefs.aspect]);

  const chosen = useMemo(
    () => (useSelection && selection ? selection : blocks.filter((_, i) => picked.has(i))),
    [useSelection, selection, blocks, picked],
  );
  // Nota libre (sin versículo): no hay cita que incluir.
  const hasVerse = verseText.trim().length > 0;
  const withVerse = prefs.withVerse && hasVerse;
  const verse = withVerse ? { text: verseText, reference } : null;

  const update = (patch: Partial<Prefs>) =>
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });

  const togglePick = (i: number) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(i)) {
        if (next.size === 1) return prev; // al menos un párrafo
        next.delete(i);
      } else next.add(i);
      return next;
    });

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    Promise.all([
      document.fonts.load("italic 600 40px Lora"),
      document.fonts.load("400 40px Manrope"),
      document.fonts.load("700 40px Manrope"),
    ])
      .catch(() => {})
      .then(() => {
        const c = canvasRef.current;
        if (cancelled || !c) return;
        setGrew(drawCard(c, chosen, verse, prefs));
        setSize([c.width, c.height]);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, chosen, prefs, verseText, reference]);

  // Hoja común: velo, asa arrastrable y salida animada.
  const sheet = useSheetExit(onClose);

  if (!open) return null;

  const filename = `manantial-nota-${reference}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  const shareImage = () => {
    canvasRef.current?.toBlob((blob) => {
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
    const body =
      blocksToText(chosen) +
      (withVerse
        ? `\n\n${quoteScripture(verseText)}\n${reference}`
        : reference
          ? `\n\n— ${reference}`
          : "") +
      "\n\nEscrito en Manantial";
    if (navigator.share) {
      navigator.share({ title: reference, text: body }).catch(() => {});
    } else {
      navigator.clipboard
        ?.writeText(body)
        .then(() => toast.success("Texto copiado"))
        .catch(() => {});
    }
  };

  const previewH = 300;
  const previewW = Math.min(300, Math.round((previewH * size[0]) / size[1]));

  return (
    <BottomSheet
      sheet={sheet}
      zIndex="z-[120]"
      label="Compartir nota"
      className="verse-sheet sheet-solid max-h-[90dvh]"
      style={{ paddingBottom: "max(env(safe-area-inset-bottom), 1rem)" }}
    >
      <SheetGrabber />
      <div className="flex items-center justify-between px-5 pb-2 shrink-0">
        <h3 className="font-semibold text-foreground text-callout">Compartir nota</h3>
        <SheetClose />
      </div>

      <div className="overflow-y-auto overscroll-contain px-5 min-h-0">
        <div className="flex justify-center pt-1">
          <div
            className="rounded-2xl overflow-hidden ring-1 ring-border shadow-lg"
            style={{ width: previewW, height: Math.round((previewW * size[1]) / size[0]) }}
          >
            <canvas ref={canvasRef} className="w-full h-full block" />
          </div>
        </div>
        {grew && (
          <p className="mt-2 text-center text-caption text-muted-foreground">
            El texto es largo: la imagen es más alta para que quepa entero.
          </p>
        )}

        <p className="mt-4 mb-2 text-2xs uppercase tracking-label text-muted-foreground">
          Qué compartir
        </p>
        {selection && (
          <div className="seg-track flex gap-0.5 p-1 rounded-2xl mb-2">
            {[
              { v: true, label: "Texto seleccionado" },
              { v: false, label: "Elegir párrafos" },
            ].map((o) => (
              <button
                key={o.label}
                onClick={() => setUseSelection(o.v)}
                className={
                  "flex-1 h-8 rounded-lg text-label font-medium transition " +
                  (useSelection === o.v ? "seg-btn is-on" : "seg-btn")
                }
              >
                {o.label}
              </button>
            ))}
          </div>
        )}
        {useSelection && selection ? (
          <p className="rounded-xl bg-muted/50 px-3 py-2.5 text-footnote leading-snug text-foreground/80 whitespace-pre-line line-clamp-6">
            {blocksToText(selection)}
          </p>
        ) : (
          <div className="space-y-1.5">
            {blocks.map((b, i) => {
              const on = picked.has(i);
              return (
                <button
                  key={i}
                  onClick={() => togglePick(i)}
                  aria-pressed={on}
                  className={
                    "flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left ring-1 transition " +
                    (on ? "bg-primary/10 ring-primary/30" : "bg-muted/30 ring-border/50")
                  }
                >
                  <span
                    className={
                      "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-[5px] ring-1 " +
                      (on
                        ? "bg-primary ring-primary text-primary-foreground"
                        : "ring-border bg-background")
                    }
                  >
                    {on && <Check className="size-3" strokeWidth={3} />}
                  </span>
                  <span
                    className={
                      "text-footnote leading-snug line-clamp-3 " +
                      (b.kind.startsWith("h") ? "font-semibold " : "") +
                      (on ? "text-foreground" : "text-muted-foreground")
                    }
                  >
                    {b.marker ? `${b.marker} ${b.text}` : b.text}
                  </span>
                </button>
              );
            })}
            {!selection && blocks.length > 1 && (
              <p className="pt-1 text-caption text-muted-foreground">
                Consejo: selecciona texto en la nota antes de compartir para usar solo ese
                fragmento.
              </p>
            )}
          </div>
        )}

        {hasVerse && (
          <button
            onClick={() => update({ withVerse: !prefs.withVerse })}
            aria-pressed={prefs.withVerse}
            className="mt-3 flex w-full items-center justify-between rounded-xl bg-muted/30 px-3 py-2.5 ring-1 ring-border/50"
          >
            <span className="text-footnote text-foreground">Incluir el versículo</span>
            <span
              className={
                "relative h-5 w-9 rounded-full transition-colors " +
                (prefs.withVerse ? "bg-primary" : "bg-muted-foreground/30")
              }
            >
              <span
                className={
                  "absolute left-0 top-0.5 size-4 rounded-full bg-white shadow transition-transform " +
                  (prefs.withVerse ? "translate-x-[18px]" : "translate-x-0.5")
                }
              />
            </span>
          </button>
        )}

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
