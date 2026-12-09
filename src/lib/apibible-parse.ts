// Pure parsing helpers for API.Bible JSON chapter content.
// Kept free of server-only imports so the logic can be exercised in isolation.

import type {
  Footnote,
  ParaStyle,
  VerseBreak,
  VerseLabel,
  VerseMark,
  VerseMarkKind,
} from "@/lib/bible";

export type ApiBibleNode = {
  type: "tag" | "verse" | "text" | "ref" | string;
  name?: string;
  attrs?: { number?: string; verseId?: string; sid?: string; [k: string]: unknown };
  items?: ApiBibleNode[];
  text?: string;
};

/** Libro+capítulo esperados de un capítulo, para descartar versículos ajenos
 *  (ver extractChapterRef / toEvents). `book` es la abreviatura USFM (p. ej.
 *  "DAN"), en mayúsculas. */
export type ExpectedChapter = { book: string; chapter: number };

// Estilos de encabezado. Incluye los rangos de referencia (mr = rango de la
// sección mayor "Salmos 107–150"; sr = rango de sección "107:1-9"): antes se
// perdían (se colaban en el texto del versículo o se descartaban). Ahora se
// emiten como encabezado y se combinan con el título que los precede (ms/s).
//
// También son encabezados (y NO texto del versículo), porque no son Escritura
// sino rótulos editoriales que la versión impresa pone en su propio renglón:
//   sp → quién habla en Cantares ("EL CORO:", "La amada"). Antes se colaba al
//        final del versículo anterior: "…Solo lograría desprecio». EL CORO:".
//   qa → letra del acróstico (Sal 119, Lamentaciones: "א Álef"). Antes salía
//        pegada al versículo, con la letra hebrea incluida.
//   r  → referencias de pasajes paralelos bajo un título ("(Mt 3:1-12)").
const HEADING_STYLES = new Set([
  "s",
  "s1",
  "s2",
  "s3",
  "ms",
  "ms1",
  "ms2",
  "mr",
  "sr",
  "d",
  "sp",
  "qa",
  "r",
]);

// Párrafos que no son texto bíblico ni encabezado útil: etiqueta/descr. de
// capítulo, título de fin de libro, comentarios y metadatos USFM. Se descartan
// enteros (si no, "mte" se pegaba al último versículo del libro).
const IGNORED_STYLES = new Set([
  "cl",
  "cp",
  "cd",
  "mte",
  "mte1",
  "mte2",
  "rem",
  "h",
  "toc1",
  "toc2",
  "toc3",
  "ide",
  "sts",
  "restore",
]);

// Letras hebreas (y sus formas de presentación). Ninguna versión española las
// usa dentro del texto de un versículo: solo aparecen como letra del acróstico
// (Sal 119, Sal 9–10, 25, 34, 37, 111, 112, 145, Pr 31, Lamentaciones), a veces
// como carácter "qac" dentro del propio párrafo. Se quitan del TEXTO del
// versículo; en el encabezado "qa" ("א Álef") se conservan.
const HEBREW_LETTERS = /[\u0590-\u05FF\uFB1D-\uFB4F]+/g;

// Paragraph-level USFM styles. Char/inline styles (nd, wj, add, sc, …) are NOT here
// and will be treated as inline nodes.
const PARA_STYLES = new Set([
  "p",
  "m",
  "pi",
  "pi1",
  "pi2",
  "pc",
  "pr",
  "cls",
  "pmo",
  "pm",
  "pmr",
  "q",
  "q1",
  "q2",
  "q3",
  "q4",
  "qc",
  "qr",
  "qm",
  "qm1",
  "qm2",
  "qs",
  "b",
  "nb",
  "li",
  "li1",
  "li2",
  "lh",
  "lf",
  "lim",
  "mt",
  "mt1",
  "mt2",
  "mt3",
  "mte",
  "ms",
  "ms1",
  "ms2",
]);

// Maps a paragraph-level USFM style to the block kind the reading layout
// renders. The q-family becomes poetic lines (q2+ indent deeper); list items
// also read best as their own lines; everything else opens a prose paragraph.
// "b" (stanza blank line) and "nb" (explicit no-break) open no block, and
// heading styles are handled separately as headings.
// "qs" (Selah en NVI) tampoco abre bloque: se queda en el texto del versículo y
// el lector lo aparta como anotación musical, igual que el "(Selah)" de NBLA
// (ver musical-note.ts). Como línea q1 salía como un renglón más del poema.
function blockStyleFor(style: string): ParaStyle | null {
  if (HEADING_STYLES.has(style)) return null;
  if (style === "b" || style === "nb" || style === "qs") return null;
  if (/^(?:q[234]|qm[23]|qr)$/.test(style)) return "q2";
  if (/^(?:q1?|qc|qm1?|li[12]?|lim)$/.test(style)) return "q1";
  return "p";
}

// API.Bible's JSON carries the boundary whitespace between runs INSIDE the
// text runs themselves ("Y" + " la senda…"), with two exceptions:
//
//   1. Small-caps styling splits a word after its leading capital, shipping
//      the capital and the remainder as separate runs with no space between:
//      "S"+"eñor", "»S"+"epulcro abierto…", " E"+"ngañan…", "N"+"o hay justo".
//      These MUST rejoin without a space.
//   2. Where a footnote/cross-reference anchor was removed (include-notes=
//      false), the space is lost with it: "…que expresa"+"Su ira",
//      "Veneno de serpientes"+"hay bajo sus labios". These NEED a space.
//
// The two are distinguishable by the shape of the previous run: a small-caps
// lead is a LONE capital letter (possibly preceded by punctuation/whitespace,
// never by another letter), while note-anchor splits end mid-word after 2+
// letters. So: insert a space at any run boundary where the previous run ends
// a word/clause and the next one starts a word (or opens one with ¿ ¡ « …) —
// EXCEPT after a lone trailing capital followed directly by more letters.
// Boundaries where the next run starts with closing punctuation
// (", en Tu ira" → "…, en Tu ira") stay glued, as do runs whose neighbor
// already carries the boundary whitespace.
const RUN_END = /[\p{L}\p{N})\]»,;:.!?]$/u;
// "»" abre palabra solo pegado a ella: es la comilla de continuación de un
// párrafo ("»Sepulcro abierto…"). Suelta o ante puntuación ("»." / "»,") CIERRA
// una cita y va pegada a lo anterior: antes salía "al SEÑOR »." en NVI, porque
// el nombre divino en versalitas llega como run aparte.
const RUN_START = /^(?:[\p{L}\p{N}¿¡«([]|»[\p{L}\p{N}¿¡«])/u;
// A digit before the lone capital is an embedded verse number ("14L" + "lena"),
// not a word, so only a preceding LETTER disqualifies the small-caps-lead match.
const SC_LEAD_CAPITAL = /(?:^|\P{L})\p{Lu}$/u;

export function needsSpaceBetween(prev: string, next: string): boolean {
  if (!RUN_END.test(prev) || !RUN_START.test(next)) return false;
  if (SC_LEAD_CAPITAL.test(prev) && /^\p{L}/u.test(next)) return false;
  return true;
}

// API.Bible's /search endpoint pre-flattens text and inserts a space between
// ALL adjacent runs, splitting the small-caps divine name ("S eñor"/"S EÑOR").
// The reader path avoids that via the lone-capital rule above; this rejoin is
// the safety net for the search path and any already-flattened text.
export function fixDivineNameSplits(s: string): string {
  return s.replace(/\bS (EÑOR|eñor)\b/g, "S$1").replace(/\bD (IOS|ios)\b/g, "D$1");
}

// API.Bible JSON uses two different verse layouts depending on the version:
//   A) Verse node wraps its text:  { name:"verse", items:[{type:"text", text:"..."}] }
//   B) Verse node is an empty marker, text follows as sibling nodes (most common)
//
// We flatten everything into a stream of typed events, then group by verse.
// `foreign` marca un versículo cuyo sid/verseId pertenece a OTRO libro o
// capítulo: API.Bible ha devuelto alguna vez un capítulo con un versículo
// intruso de otro pasaje (p. ej. Juan 5:9 dentro de Daniel 12), y sin este
// filtro se colaba en el texto —con su encabezado— entre dos versículos reales.
type Event =
  | { kind: "verse"; num: number; foreign?: boolean }
  | { kind: "text"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "para"; style: ParaStyle }
  | { kind: "footnote"; text: string }
  // Inicio/fin de un estilo de carácter que se conserva (ver MARK_STYLES).
  | { kind: "mark"; mark: VerseMarkKind; open: boolean }
  // Línea en blanco entre estrofas (USFM "b").
  | { kind: "stanza" };

// Estilos de carácter con significado propio que el lector reproduce, como la
// Biblia impresa: palabras de Jesús (letra roja), palabras añadidas por los
// traductores (cursiva en NBLA) y el nombre divino (SEÑOR en versalitas).
const MARK_STYLES: Record<string, VerseMarkKind> = { wj: "wj", add: "add", nd: "nd" };
const MARK_CODE: Record<VerseMarkKind, string> = { wj: "w", add: "a", nd: "n" };
const MARK_FROM_CODE: Record<string, VerseMarkKind> = { w: "wj", a: "add", n: "nd" };
const BREAK_CODE: Record<ParaStyle, string> = { p: "p", q1: "1", q2: "2" };
const BREAK_FROM_CODE: Record<string, ParaStyle> = { p: "p", "1": "q1", "2": "q2" };

// Extrae libro+capítulo de la identidad propia de un nodo de versículo.
// API.Bible los marca con `sid` ("DAN 12:6" ó "DAN.12:6") o `verseId`
// ("DAN.12.6"); de ahí se toma el prefijo libro.capítulo. Devuelve null si el
// nodo no trae ninguna identidad (entonces no se puede juzgar y se conserva).
function extractChapterRef(n: ApiBibleNode): { book: string; chapter: number } | null {
  const sid = (n.attrs?.sid as string | undefined) ?? "";
  const verseId = (n.attrs?.verseId as string | undefined) ?? "";
  let ref = "";
  if (sid.includes(":")) {
    ref = sid.split(":")[0];
  } else if (verseId) {
    const parts = verseId.split(".");
    if (parts.length >= 2) ref = `${parts[0]}.${parts[1]}`;
  }
  ref = ref.trim().replace(/\s+/g, ".");
  if (!ref) return null;
  const [book, chapterStr] = ref.split(".");
  const chapter = parseInt(chapterStr ?? "", 10);
  if (!book || !Number.isFinite(chapter)) return null;
  return { book: book.toUpperCase(), chapter };
}

// Marcadores privados (Unicode PUA) que se inyectan en el texto donde va una
// nota al pie; sobreviven la normalización de espacios y luego se extraen para
// obtener el offset exacto en el texto final. Ver extractContent.
const FN_OPEN = "\uE000";
const FN_CLOSE = "\uE001";
// Igual para los estilos de carácter (⟨MARK_OPEN código⟩…⟨MARK_CLOSE código⟩),
// los rótulos a mitad de versículo (⟨LABEL_OPEN idx FN_CLOSE⟩) y los saltos
// de línea/párrafo dentro de un versículo (⟨BREAK código⟩).
const MARK_OPEN = "\uE002";
const MARK_CLOSE = "\uE003";
const LABEL_OPEN = "\uE004";
const BREAK = "\uE005";
const ANY_SENTINEL = /[\uE000-\uE005]/;
const ALL_SENTINELS = /[\uE000\uE004]\d+\uE001|[\uE002\uE003][wan]|\uE005[p12]/g;

function collectText(nodes: ApiBibleNode[]): string {
  const parts: string[] = [];
  const walk = (ns: ApiBibleNode[]) => {
    for (const n of ns) {
      if (n.type === "text" && n.text) {
        const prev = parts[parts.length - 1];
        if (prev && needsSpaceBetween(prev, n.text)) parts.push(" ");
        parts.push(n.text);
      } else if (n.items?.length) {
        walk(n.items);
      }
    }
  };
  walk(nodes);
  return fixDivineNameSplits(parts.join("").replace(/\s+/g, " ").trim());
}

function toEvents(nodes: ApiBibleNode[], out: Event[], expected?: ExpectedChapter) {
  for (const n of nodes) {
    const style = (n.attrs?.style as string) ?? "";
    const isVerseNode = n.name === "verse" || n.type === "verse";
    // A node is a paragraph-level block only if it's explicitly named "para" OR
    // if it's a tag with a known paragraph style. This prevents char/inline tags
    // (nd, wj, add, sc, …) from being mistaken for paragraph nodes.
    const isParaNode = n.name === "para" || (n.type === "tag" && PARA_STYLES.has(style));
    // Un encabezado puede venir con estilo que NO está en PARA_STYLES (p. ej.
    // "mr"/"sr", rangos de referencia), así que se detecta por estilo, no por
    // isParaNode.
    const isHeadingNode = (n.name === "para" || n.type === "tag") && HEADING_STYLES.has(style);

    if (!isVerseNode && IGNORED_STYLES.has(style)) continue;
    // Un "título" que contiene un versículo (título numerado de un salmo) es
    // texto de ese versículo: se trata como párrafo para no perderlo.
    const headingHasVerse =
      isHeadingNode && (n.items ?? []).some((c) => c.name === "verse" || c.type === "verse");

    if (isVerseNode) {
      const sid = (n.attrs?.sid as string | undefined) ?? "";
      const num = parseInt(
        (n.attrs?.number as string | undefined) ??
          sid.split(":")[1] ??
          (n.attrs?.verseId as string | undefined)?.split(".").pop() ??
          "0",
        10,
      );
      // Versículo intruso: su propia identidad (sid/verseId) apunta a otro
      // libro o capítulo. Se marca `foreign` para que extractContent lo
      // descarte junto con su texto y su encabezado (ver el consumidor).
      const ownRef = expected ? extractChapterRef(n) : null;
      const foreign =
        !!expected &&
        !!ownRef &&
        (ownRef.book !== expected.book || ownRef.chapter !== expected.chapter);
      if (num > 0) out.push({ kind: "verse", num, foreign });
      // Layout A: text is inside the verse node
      if (n.items?.length) toEvents(n.items, out, expected);
    } else if (isHeadingNode && !headingHasVerse) {
      const text = collectText(n.items ?? []);
      if (text) out.push({ kind: "heading", text });
    } else if (isParaNode || headingHasVerse) {
      // Para boundary: push a space so adjacent-para text gets separated,
      // as a belt-and-suspenders guard in addition to the run auto-space below.
      let li = out.length - 1;
      while (li >= 0 && (out[li].kind === "footnote" || out[li].kind === "mark")) li--;
      const last = out[li];
      if (last?.kind === "text" && last.text !== " ") {
        out.push({ kind: "text", text: " " });
      }
      if (style === "b") out.push({ kind: "stanza" });
      const blockStyle = blockStyleFor(style);
      if (blockStyle) out.push({ kind: "para", style: blockStyle });
      toEvents(n.items ?? [], out, expected);
    } else if (n.type === "tag" && (n.name === "note" || /^[fx]/.test(style))) {
      // Nota. Las referencias cruzadas (style "x") se ignoran por completo — las
      // proveemos vía OpenBible. Las notas al pie (style "f") se emiten como un
      // evento aparte con su texto; su cuerpo NUNCA se vuelca en el texto del
      // versículo (por eso no se recursa aquí).
      if (!/^x/.test(style)) {
        const noteText = collectText(n.items ?? [])
          .replace(/^[+\-*†‡\s]+/, "") // carácter de llamada suelto
          .replace(/^\d+[:.]\d+\s*/, "") // referencia de origen USFM ("6:4 ")
          .trim();
        if (noteText) out.push({ kind: "footnote", text: noteText });
      }
    } else if (n.type === "text") {
      const raw = n.text ?? "";
      if (!raw.trim()) continue;
      // Run boundary auto-spacing. This applies at EVERY depth, including
      // inside/around char-styled runs (nd, wj, add, sc, …): where a note
      // anchor was removed, API.Bible ships e.g. "…que expresa" + "Su ira" or
      // "Veneno de serpientes" + "hay bajo sus labios" as adjacent runs with
      // no boundary whitespace, which used to render as "expresaSu"/
      // "serpienteshay". needsSpaceBetween leaves small-caps lead capitals
      // ("»S"+"epulcro", "S"+"eñor") glued to their word — see its comment.
      // Se salta los eventos de nota al pie para no perder el espacio cuando una
      // nota interrumpe entre dos palabras ("lealtad"⟨nota⟩"de ustedes").
      let li = out.length - 1;
      while (li >= 0 && (out[li].kind === "footnote" || out[li].kind === "mark")) li--;
      const last = out[li];
      if (last?.kind === "text" && last.text !== " " && needsSpaceBetween(last.text, raw)) {
        out.push({ kind: "text", text: " " });
      }
      out.push({ kind: "text", text: raw });
    } else if (MARK_STYLES[style] && n.items?.length) {
      // wj/add/nd: se envuelven en eventos de apertura/cierre para que
      // extractContent calcule su tramo exacto en el texto final.
      const mark = MARK_STYLES[style];
      out.push({ kind: "mark", mark, open: true });
      toEvents(n.items, out, expected);
      out.push({ kind: "mark", mark, open: false });
    } else if (n.items?.length) {
      // Inline char elements (nd, add, sc, qac, …): recurse to collect their text.
      toEvents(n.items, out, expected);
    }
  }
}

// Extrae los sentinelas del texto ya normalizado, devolviendo el texto LIMPIO
// y los offsets (en ese texto limpio) de notas al pie, estilos de carácter,
// rótulos y saltos de línea. Al quitar un sentinela entre dos espacios
// ("a ⟨wj⟩ b") quedaría un espacio doble, y uno al principio quedaría como
// espacio inicial: ambos se recortan aquí, con los offsets ya ajustados.
// Notas, rótulos y saltos se anclan al final de la palabra anterior (sin el
// espacio que la sigue), como la llamada de nota en la Biblia impresa.
const SENTINEL_RE = new RegExp(
  `${FN_OPEN}(\\d+)${FN_CLOSE}|${LABEL_OPEN}(\\d+)${FN_CLOSE}|${MARK_OPEN}([wan])|${MARK_CLOSE}([wan])|${BREAK}([p12])`,
  "g",
);
function extractMarkers(
  text: string,
  noteTexts: string[],
  labelTexts: string[],
): {
  text: string;
  fns: Footnote[];
  marks: VerseMark[];
  breaks: VerseBreak[];
  labels: VerseLabel[];
} {
  const fns: Footnote[] = [];
  const marks: VerseMark[] = [];
  const breaks: VerseBreak[] = [];
  const labels: VerseLabel[] = [];
  if (!ANY_SENTINEL.test(text)) return { text, fns, marks, breaks, labels };
  let clean = "";
  const open: Partial<Record<VerseMarkKind, number[]>> = {};
  const append = (seg: string) => {
    if (!seg) return;
    if (clean === "" || clean.endsWith(" ")) seg = seg.replace(/^ +/, "");
    clean += seg;
  };
  const anchor = () => clean.replace(/ +$/, "").length;
  let last = 0;
  let m: RegExpExecArray | null;
  SENTINEL_RE.lastIndex = 0;
  while ((m = SENTINEL_RE.exec(text))) {
    append(text.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1] !== undefined) {
      const t = noteTexts[Number(m[1])];
      if (t) fns.push({ i: anchor(), t });
    } else if (m[2] !== undefined) {
      const t = labelTexts[Number(m[2])];
      if (t) labels.push({ i: anchor(), t });
    } else if (m[3] !== undefined) {
      (open[MARK_FROM_CODE[m[3]]] ??= []).push(clean.length);
    } else if (m[4] !== undefined) {
      const k = MARK_FROM_CODE[m[4]];
      const start = open[k]?.pop();
      if (start !== undefined) marks.push([start, anchor(), k]);
    } else if (m[5] !== undefined) {
      breaks.push({ i: anchor(), s: BREAK_FROM_CODE[m[5]] });
    }
  }
  append(text.slice(last));
  // Un tramo abierto que no se cerró en este versículo sigue hasta su final.
  for (const k of Object.keys(open) as VerseMarkKind[]) {
    for (const start of open[k] ?? []) marks.push([start, clean.length, k]);
  }
  const out = clean.replace(/ +$/, "");
  const len = out.length;
  const clamp = (n: number) => Math.min(n, len);
  return {
    text: out,
    fns: fns.map((f) => ({ ...f, i: clamp(f.i) })),
    marks: mergeMarks(
      marks.map(([a, b, k]) => [clamp(a), clamp(b), k] as VerseMark).filter(([a, b]) => b > a),
    ),
    // Un salto al principio o al final del versículo no separa nada.
    breaks: breaks.filter((b) => b.i > 0 && b.i < len),
    labels: labels.filter((l) => l.i > 0 && l.i < len),
  };
}

// Une tramos contiguos del mismo estilo ("S"+"eñor" llegan como dos "nd").
function mergeMarks(marks: VerseMark[]): VerseMark[] {
  const out: VerseMark[] = [];
  for (const m of [...marks].sort((x, y) => x[0] - y[0])) {
    let prev: VerseMark | undefined;
    for (let i = out.length - 1; i >= 0 && !prev; i--) if (out[i][2] === m[2]) prev = out[i];
    if (prev && m[0] <= prev[1]) prev[1] = Math.max(prev[1], m[1]);
    else out.push([m[0], m[1], m[2]]);
  }
  return out;
}

export type ExtractedChapter = {
  verses: { v: number; t: string }[];
  headings: Record<number, string>;
  paras: Record<number, ParaStyle>;
  footnotes: Record<number, Footnote[]>;
  marks: Record<number, VerseMark[]>;
  breaks: Record<number, VerseBreak[]>;
  labels: Record<number, VerseLabel[]>;
  stanzas: number[];
};

export function extractContent(
  nodes: ApiBibleNode[],
  expected?: ExpectedChapter,
): ExtractedChapter {
  const events: Event[] = [];
  toEvents(nodes, events, expected);

  const verses: { v: number; t: string }[] = [];
  const headings: Record<number, string> = {};
  // El estilo del último párrafo abierto antes de un marcador de versículo
  // es el bloque con el que empieza ese versículo. Un párrafo/línea que se
  // abre a MITAD de versículo (lo normal en poesía: cada versículo de un salmo
  // trae 2–3 líneas q1/q2) se guarda como salto interno del versículo
  // (`breaks`), que el lector compone como línea propia sin partir el
  // versículo, que sigue siendo la unidad de subrayados/notas/audio.
  const paras: Record<number, ParaStyle> = {};
  const footnotes: Record<number, Footnote[]> = {};
  const marks: Record<number, VerseMark[]> = {};
  const breaks: Record<number, VerseBreak[]> = {};
  const labels: Record<number, VerseLabel[]> = {};
  const stanzas: number[] = [];
  let pendingPara: ParaStyle | null = null;
  let pendingStanza = false;
  let currentVerse: number | null = null;
  let buf: string[] = [];
  let noteTexts: string[] = []; // notas del versículo en curso, por índice de sentinela
  let labelTexts: string[] = []; // rótulos a mitad del versículo en curso
  // Encabezado visto desde el último marcador de versículo (va con el SIGUIENTE).
  let pendingHeading: string | null = null;
  // Encabezado ya asignado al versículo en curso; se fija al vaciarlo si tiene
  // texto (si no —versículo omitido—, pasa al siguiente).
  let verseHeading: string | null = null;
  let verseStanza = false;
  // Estilos de carácter abiertos (pueden cruzar un marcador de versículo).
  const openMarks: Record<VerseMarkKind, number> = { wj: 0, add: 0, nd: 0 };

  // ¿Lleva ya texto propio el versículo en curso (sin contar su número)?
  function verseHasText(): boolean {
    const t = buf.join("").replace(ALL_SENTINELS, "").trim();
    return t !== "" && t !== String(currentVerse);
  }

  function flush() {
    if (currentVerse === null) {
      // Texto que aparece ANTES del primer versículo (título mayor mt*, etiqueta
      // de capítulo "cl"/"cp" → "Salmo 107", división de libro "Salmos 107–150",
      // etc.) no pertenece a ningún versículo. Sin limpiar el buffer aquí se
      // colaba al inicio del v.1 en NVI: "Salmos 107–150 Salmo 107 1 ¡Den
      // gracias…". Los encabezados de sección llegan por su propio evento
      // (pendingHeading), así que descartar este texto suelto es seguro.
      buf = [];
      noteTexts = [];
      labelTexts = [];
      return;
    }
    // Join raw, strip pilcrow paragraph marks and Hebrew acrostic letters, then
    // collapse whitespace.
    let text = fixDivineNameSplits(
      buf.join("").replace(/¶/g, "").replace(HEBREW_LETTERS, "").replace(/\s+/g, " ").trim(),
    );
    // Strip verse number that API.Bible embeds at the start of the text.
    // (?=\D|$) handles "1Oh" (letter follows), "1 Oh" (space), "1¶Oh" (pilcrow).
    // Marks that open the verse (e.g. Jesus' words) may precede it.
    text = text
      .replace(new RegExp(`^((?:${MARK_OPEN}[wan])*)\\s*${currentVerse}(?=\\D|$)`), "$1")
      .trim();
    // Resuelve los marcadores sobre el texto ya final.
    const x = extractMarkers(text, noteTexts, labelTexts);
    text = x.text;
    if (text) {
      if (verseHeading !== null) {
        headings[currentVerse] = verseHeading;
        verseHeading = null;
      }
      if (verseStanza) {
        stanzas.push(currentVerse);
        verseStanza = false;
      }
      if (x.fns.length > 0) footnotes[currentVerse] = x.fns;
      if (x.marks.length > 0) marks[currentVerse] = x.marks;
      if (x.breaks.length > 0) breaks[currentVerse] = x.breaks;
      if (x.labels.length > 0) labels[currentVerse] = x.labels;
      verses.push({ v: currentVerse, t: text });
    }
    buf = [];
    noteTexts = [];
    labelTexts = [];
  }

  // Mientras es true se está DENTRO de un versículo intruso (de otro pasaje):
  // se ignoran su texto, notas y párrafo hasta el próximo versículo válido.
  let skipping = false;

  for (const ev of events) {
    if (ev.kind === "verse") {
      if (ev.foreign) {
        // Cierra el versículo real en curso, descarta el encabezado que hubiera
        // introducido al intruso (venía en el evento heading anterior) y entra
        // en modo "saltar" hasta el siguiente versículo del capítulo real.
        flush();
        currentVerse = null;
        pendingHeading = null;
        verseHeading = null;
        pendingPara = null;
        pendingStanza = false;
        verseStanza = false;
        skipping = true;
        continue;
      }
      skipping = false;
      flush();
      currentVerse = ev.num;
      if (pendingHeading !== null) {
        verseHeading = verseHeading ? `${verseHeading}\n${pendingHeading}` : pendingHeading;
        pendingHeading = null;
      }
      if (pendingStanza) {
        verseStanza = true;
        pendingStanza = false;
      }
      for (const k of Object.keys(openMarks) as VerseMarkKind[]) {
        if (openMarks[k] > 0) buf.push(MARK_OPEN + MARK_CODE[k]);
      }
      if (pendingPara !== null) {
        paras[ev.num] = pendingPara;
        pendingPara = null;
      }
    } else if (ev.kind === "mark") {
      openMarks[ev.mark] = Math.max(0, openMarks[ev.mark] + (ev.open ? 1 : -1));
      if (!skipping && currentVerse !== null) {
        buf.push((ev.open ? MARK_OPEN : MARK_CLOSE) + MARK_CODE[ev.mark]);
      }
    } else if (skipping) {
      // Contenido del versículo intruso: se descarta. Un encabezado que aparezca
      // aquí pertenece ya a la sección real siguiente, así que se conserva para
      // el próximo versículo válido.
      if (ev.kind === "heading") pendingHeading = ev.text;
    } else if (ev.kind === "text") {
      if (currentVerse !== null && ev.text.trim()) {
        // Encabezado, párrafo o estrofa abiertos DESPUÉS del marcador de este
        // versículo. Si el versículo aún no tiene texto, son suyos (el
        // marcador venía al final del párrafo anterior). Si ya lo tiene,
        // caen a mitad de versículo: el encabezado se conserva como rótulo
        // en su sitio (p. ej. quién habla en Cantares 1:4 NBLA) y el
        // párrafo/línea como salto interno, sin colarlos en el texto.
        const hasText = verseHasText();
        if (pendingHeading !== null) {
          if (hasText) {
            buf.push(" ", `${LABEL_OPEN}${labelTexts.length}${FN_CLOSE}`);
            labelTexts.push(pendingHeading);
          } else {
            verseHeading = verseHeading ? `${verseHeading}\n${pendingHeading}` : pendingHeading;
          }
          pendingHeading = null;
        }
        if (pendingStanza) {
          if (!hasText) verseStanza = true;
          pendingStanza = false;
        }
        if (pendingPara !== null) {
          if (hasText) buf.push(" ", BREAK + BREAK_CODE[pendingPara]);
          else paras[currentVerse] = pendingPara;
          pendingPara = null;
        }
      }
      buf.push(ev.text);
    } else if (ev.kind === "footnote") {
      // Inserta un sentinela en el texto y guarda el cuerpo de la nota aparte.
      buf.push(`${FN_OPEN}${noteTexts.length}${FN_CLOSE}`);
      noteTexts.push(ev.text);
    } else if (ev.kind === "heading") {
      // Encabezados contiguos (título + su rango, p. ej. "Libro V" seguido de
      // "Salmos 107–150") se combinan en un solo encabezado de varias líneas
      // en vez de que el segundo pise al primero. El lector renderiza la 2ª
      // línea en adelante más pequeña/tenue (ver renderHeading). NO se vacía
      // aquí el versículo en curso: si el encabezado resulta estar a mitad de
      // versículo, el texto que sigue es todavía de ese versículo.
      pendingHeading = pendingHeading ? `${pendingHeading}\n${ev.text}` : ev.text;
    } else if (ev.kind === "para") {
      pendingPara = ev.style;
    } else if (ev.kind === "stanza") {
      pendingStanza = true;
    }
  }
  flush();

  return { verses, headings, paras, footnotes, marks, breaks, labels, stanzas };
}
