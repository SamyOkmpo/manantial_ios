#!/usr/bin/env node
// Diagnóstico puntual: ¿qué NOTAS trae API.Bible para una versión/capítulo
// cuando se pide con include-notes=true? Distingue notas al pie (style "f") de
// referencias cruzadas (style "x"), las cuenta y muestra ejemplos con la
// palabra a la que se anclan. Sirve para decidir si vale la pena mostrar las
// notas al pie de las versiones de API (NBLA, NVI, …) y para comparar su
// cobertura contra una Biblia física.
//
// NO forma parte del build ni del runtime. Requiere BIBLE_API_KEY en el
// entorno (no está en este contenedor; correr en local o producción):
//
//   BIBLE_API_KEY=xxxxx node scripts/diagnose-apibible-notes.mjs [bibleId] [chapterId]
//
// Por defecto: NBLA, Oseas 6 (la foto que estamos comparando).
//   bibleId    NBLA = ce11b813f9a27e20-01  ·  NVI = 01c25b8715dbb632-01
//   chapterId  USFM, p. ej. HOS.6 (Oseas 6), JHN.3 (Juan 3)

const API_KEY = process.env.BIBLE_API_KEY;
if (!API_KEY) {
  console.error(
    "Falta BIBLE_API_KEY en el entorno.\n" +
      "Uso: BIBLE_API_KEY=xxxxx node scripts/diagnose-apibible-notes.mjs [bibleId] [chapterId]",
  );
  process.exit(1);
}

const bibleId = process.argv[2] || "ce11b813f9a27e20-01"; // NBLA
const chapterId = process.argv[3] || "HOS.6"; // Oseas 6

const url =
  `https://api.scripture.api.bible/v1/bibles/${bibleId}/chapters/${chapterId}` +
  `?content-type=json&include-notes=true&include-titles=true` +
  `&include-chapter-numbers=false&include-verse-numbers=true&include-verse-spans=false`;

// Recolecta todo el texto plano bajo un nodo (para el cuerpo de una nota).
function textOf(node) {
  if (!node) return "";
  if (node.type === "text") return node.text ?? "";
  if (Array.isArray(node.items)) return node.items.map(textOf).join("");
  return "";
}

function styleOf(node) {
  return (node?.attrs?.style ?? "").toLowerCase();
}

// Un nodo es "nota" si es un tag de nota (name "note") o su style empieza por
// f (nota al pie) o x (referencia cruzada). API.Bible varía un poco entre
// ediciones, así que se cubre por name y por style.
function isNoteNode(node) {
  if (node?.type !== "tag") return false;
  const s = styleOf(node);
  return node.name === "note" || s.startsWith("f") || s.startsWith("x");
}

async function main() {
  const res = await fetch(url, { headers: { "api-key": API_KEY } });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    console.error(`API.Bible ${res.status}: ${body.slice(0, 300)}`);
    process.exit(1);
  }
  const json = await res.json();
  const content = json.data?.content ?? [];

  const footnotes = []; // style f
  const crossrefs = []; // style x
  const others = []; // notas de otro tipo, por si acaso

  let currentVerse = 0;
  let lastText = ""; // último texto visto antes de la nota → palabra de anclaje

  function walk(nodes) {
    for (const n of nodes) {
      // Marca de versículo
      if (n.name === "verse" || n.type === "verse") {
        const num = parseInt(n.attrs?.number ?? (n.attrs?.sid ?? "").split(":")[1] ?? "0", 10);
        if (num > 0) currentVerse = num;
      }

      if (isNoteNode(n)) {
        const style = styleOf(n) || "note";
        const noteText = textOf(n).replace(/\s+/g, " ").trim();
        const anchorWord = (lastText.match(/(\S+)\s*$/)?.[1] ?? "").slice(-24);
        const entry = { verse: currentVerse, style, anchor: anchorWord, text: noteText };
        if (style.startsWith("f")) footnotes.push(entry);
        else if (style.startsWith("x")) crossrefs.push(entry);
        else others.push(entry);
        // No recursamos dentro de la nota para no contar sub-nodos como texto del cuerpo.
        continue;
      }

      if (n.type === "text" && n.text) lastText = n.text;
      if (Array.isArray(n.items)) walk(n.items);
    }
  }

  walk(content);

  const dash = "─".repeat(60);
  console.log(`\n${dash}\nDIAGNÓSTICO DE NOTAS · ${bibleId} · ${chapterId}\n${dash}`);
  console.log(`Notas al pie (style f):     ${footnotes.length}`);
  console.log(`Referencias cruzadas (x):   ${crossrefs.length}`);
  if (others.length) console.log(`Otras notas:                ${others.length}`);

  const dump = (title, arr) => {
    if (!arr.length) return;
    console.log(`\n${title}`);
    for (const e of arr) {
      console.log(
        `  ${chapterIdShort()}:${e.verse}  [${e.style}]  …${e.anchor}⟨nota⟩  →  ${e.text}`,
      );
    }
  };
  function chapterIdShort() {
    return chapterId.split(".")[0];
  }

  dump("── NOTAS AL PIE ──", footnotes);
  dump("── REFERENCIAS CRUZADAS ──", crossrefs);
  dump("── OTRAS ──", others);
  console.log("");
}

main().catch((e) => {
  console.error("Error:", e?.message ?? e);
  process.exit(1);
});
