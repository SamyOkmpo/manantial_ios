import React from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { Footnote, ParaStyle, VerseBreak, VerseLabel, VerseMark } from "@/lib/bible";
import { MUSICAL_NOTE, MUSICAL_NOTE_SPLIT } from "@/lib/musical-note";

// Texto de un versículo con la estructura que trae API.Bible, compartido por el
// lector y la lectura paralela (que antes pintaba el texto plano): notas al pie,
// palabras de Jesús en rojo, palabras añadidas en cursiva, SEÑOR en versalitas,
// líneas poéticas internas del versículo y rótulos a mitad de versículo. Las
// versiones locales no traen nada de eso y salen como texto plano (+ "Selah").

/** Renderiza el texto de un tramo con las anotaciones ("Selah", "(Selah)",
 *  "(Interludio)") apartadas en su línea (ver musical-note.ts). */
function renderMusical(text: string, keyBase: string): React.ReactNode {
  const parts = text.split(MUSICAL_NOTE_SPLIT).filter((p) => p !== "");
  if (parts.length === 1) return text;
  return parts.map((p, i) => {
    if (MUSICAL_NOTE.test(p)) {
      // inline-block at full width drops onto its own line, right-aligned,
      // the way print editions offset the annotation from the verse text.
      return (
        <span
          key={`${keyBase}-${i}`}
          className="italic text-muted-foreground"
          style={{ display: "inline-block", width: "100%", textAlign: "right" }}
        >
          {p}
        </span>
      );
    }
    // Trim the whitespace that hugged an adjacent annotation so neither the
    // line above keeps a dangling gap nor the next line starts with a space.
    let seg = p;
    if (i > 0 && MUSICAL_NOTE.test(parts[i - 1])) seg = seg.replace(/^\s+/, "");
    if (i < parts.length - 1 && MUSICAL_NOTE.test(parts[i + 1])) seg = seg.replace(/\s+$/, "");
    return <React.Fragment key={`${keyBase}-${i}`}>{seg}</React.Fragment>;
  });
}

/**
 * Sangría de las líneas que empiezan a mitad de versículo. `base` es dónde
 * cae una línea tras un <br> dentro del bloque que contiene al versículo (su
 * padding: p 0, q1 1.1em, q2 2.2em en Lectura); `prose` = modo Lectura
 * (los párrafos llevan sangría de primera línea; en Estudio no).
 */
export type LineIndent = { base: number; prose: boolean };

// Dónde empieza (em) la primera línea de cada estilo: q1 al borde, q2 un
// nivel adentro y un párrafo nuevo con su sangría de libro (solo en Lectura).
function lineStartEm(style: ParaStyle, prose: boolean): number {
  if (style === "q2") return 1.1;
  if (style === "p") return prose ? 1.4 : 0;
  return 0;
}

function Spacer({ em }: { em: number }) {
  if (Math.abs(em) < 0.01) return null;
  // El U+2060 (unión de palabra) tras el hueco impide que el navegador parta
  // la línea justo después de él: con una línea larga lo hacía y el hueco se
  // quedaba solo en un renglón vacío (pasaba ya antes, invisible salvo el salto).
  if (em > 0) {
    return (
      <>
        <span
          aria-hidden="true"
          style={{ display: "inline-block", width: 0, marginInlineStart: `${em}em` }}
        />
        {"\u2060"}
      </>
    );
  }
  // Hacia la izquierda (línea poética con sangría francesa): el fondo del
  // subrayado del versículo (brocha o línea) empieza donde empieza su caja en
  // la línea, NO donde el margen negativo deja el texto, y la brocha arrancaba
  // a mitad de palabra («Ell|os verán»). Este hueco pinta lo que falta con el
  // color y la franja que publica customHighlightStyle (--hl-ext-*); sin
  // subrayado esas variables no existen y no pinta nada.
  // UNA sola caja (como antes): mide |em|, retrocede 2·|em| (el avance neto
  // sigue siendo −|em|) y su SOMBRA, desplazada |em| a la derecha, cae justo
  // bajo el texto. Con dos cajas habría otro punto donde partir la línea. La
  // sombra no ocupa sitio y se pinta antes que el texto que sigue.
  const w = -em;
  return (
    <>
      <span
        aria-hidden="true"
        style={{
          display: "inline-block",
          width: `${w}em`,
          marginInlineStart: `${-2 * w}em`,
          height: "var(--hl-ext-h, 0)",
          verticalAlign: "var(--hl-ext-va, 0)",
          boxShadow: `${w}em 0 0 0 var(--hl-ext-bg, transparent)`,
        }}
      />
      {"\u2060"}
    </>
  );
}

type Point =
  | { i: number; o: 0; kind: "fn"; fn: Footnote; n: number }
  | { i: number; o: 1; kind: "label"; t: string }
  | { i: number; o: 2; kind: "break"; s: ParaStyle };

export function VerseText({
  text,
  footnotes,
  onFootnote,
  marks,
  redLetters,
  breaks,
  labels,
  indent = { base: 0, prose: false },
}: {
  text: string;
  footnotes?: Footnote[];
  onFootnote?: (number: number, text: string) => void;
  marks?: VerseMark[];
  /** Pintar en rojo las palabras de Jesús (marks "wj"). */
  redLetters?: boolean;
  breaks?: VerseBreak[];
  labels?: VerseLabel[];
  indent?: LineIndent;
}) {
  const styled = (marks ?? []).filter(([, , k]) => k !== "wj" || redLetters);
  const points: Point[] = [
    ...[...(footnotes ?? [])]
      .sort((a, b) => a.i - b.i)
      .map((fn, idx) => ({ i: fn.i, o: 0 as const, kind: "fn" as const, fn, n: idx + 1 })),
    // Un rótulo/salto en el borde no separa nada (p. ej. si el lector quitó
    // un "(Selah)" final, el texto que recibe es más corto que el original).
    ...(labels ?? [])
      .filter((l) => l.i > 0 && l.i < text.length)
      .map((l) => ({ i: l.i, o: 1 as const, kind: "label" as const, t: l.t })),
    ...(breaks ?? [])
      .filter((b) => b.i > 0 && b.i < text.length)
      .map((b) => ({ i: b.i, o: 2 as const, kind: "break" as const, s: b.s })),
  ].sort((a, b) => a.i - b.i || a.o - b.o);

  if (points.length === 0 && styled.length === 0) return <>{renderMusical(text, "m")}</>;

  const out: React.ReactNode[] = [];

  // Trozo de texto [from, to), partido por los límites de los estilos de
  // carácter, cada tramo con su estilo combinado.
  const pushText = (from: number, to: number, key: string, trimStart: boolean) => {
    if (trimStart) while (from < to && /\s/.test(text[from])) from++;
    if (to <= from) return;
    if (styled.length === 0) {
      out.push(<span key={key}>{renderMusical(text.slice(from, to), key)}</span>);
      return;
    }
    const cuts = new Set<number>([from, to]);
    for (const [a, b] of styled) {
      if (a > from && a < to) cuts.add(a);
      if (b > from && b < to) cuts.add(b);
    }
    const sorted = [...cuts].sort((x, y) => x - y);
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i];
      const b = sorted[i + 1];
      const style: React.CSSProperties = {};
      for (const [ma, mb, k] of styled) {
        if (a < ma || b > mb) continue;
        if (k === "wj") style.color = "var(--jesus-words)";
        else if (k === "add") style.fontStyle = "italic";
        else if (k === "nd") style.fontVariantCaps = "small-caps";
      }
      const k = `${key}-${i}`;
      out.push(
        <span key={k} style={Object.keys(style).length > 0 ? style : undefined}>
          {renderMusical(text.slice(a, b), k)}
        </span>,
      );
    }
  };

  let cursor = 0;
  let trimNext = false;
  points.forEach((p, idx) => {
    const at = Math.max(cursor, Math.min(p.i, text.length));
    pushText(cursor, at, `s${idx}`, trimNext);
    cursor = at;
    if (p.kind === "fn") {
      trimNext = false;
      const { n, fn } = p;
      out.push(
        <button
          key={`fn${idx}`}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onFootnote?.(n, fn.t);
          }}
          className="relative z-10 inline-block align-super select-none cursor-pointer text-primary/70 hover:text-primary active:opacity-60 transition-colors touch-manipulation before:absolute before:-inset-x-2 before:-inset-y-3 before:content-['']"
          style={{ background: "none", border: "none", padding: "0 2px", lineHeight: 1 }}
          aria-label={`Nota al pie ${n}`}
        >
          <sup className="text-2xs font-sans font-semibold">{n}</sup>
        </button>,
      );
      return;
    }
    trimNext = true;
    if (p.kind === "label") {
      // Rótulo en su propio renglón, al borde; si no le sigue un salto de
      // línea en el mismo punto, el texto continúa en el renglón siguiente.
      out.push(
        <React.Fragment key={`lb${idx}`}>
          <br />
          <Spacer em={-indent.base} />
          <span className="font-sans text-[0.72em] font-semibold uppercase tracking-label text-muted-foreground select-none">
            {p.t}
          </span>
        </React.Fragment>,
      );
      const next = points[idx + 1];
      if (!(next && next.kind === "break" && next.i === p.i)) {
        out.push(
          <React.Fragment key={`lbr${idx}`}>
            <br />
            <Spacer em={-indent.base} />
          </React.Fragment>,
        );
      }
      return;
    }
    out.push(
      <React.Fragment key={`br${idx}`}>
        <br />
        <Spacer em={lineStartEm(p.s, indent.prose) - indent.base} />
      </React.Fragment>,
    );
  });
  pushText(cursor, text.length, "send", trimNext);
  return <>{out}</>;
}

/** Ventana de una nota al pie (lector y lectura paralela). Va en un portal a
 *  <body> para que ningún contenedor con transform/overflow la recorte. */
export function FootnotePopup({
  number,
  text,
  onClose,
}: {
  number: number;
  text: string;
  onClose: () => void;
}) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[96] flex items-center justify-center px-6" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
      <div
        className="relative w-full max-w-[360px] bg-background rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-2 border-b border-border/40">
          <div className="flex items-center gap-1.5">
            <sup className="text-caption font-sans font-semibold text-primary">{number}</sup>
            <span className="text-xs font-semibold text-primary uppercase tracking-wide">
              Nota al pie
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 -mr-1.5 rounded-full hover:bg-muted"
            aria-label="Cerrar"
          >
            <X className="size-4 text-muted-foreground" />
          </button>
        </div>
        <div className="px-5 py-4">
          <p className="text-callout text-foreground/90 leading-relaxed">{text}</p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
