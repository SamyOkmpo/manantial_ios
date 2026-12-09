#!/usr/bin/env node
// Corrige erratas TIPOGRÁFICAS que traen los textos de las versiones locales en
// español (public/bibles/<dir>/*.json): espacios perdidos o sobrantes junto a
// la puntuación y palabras pegadas que venían así de origen o del importador
// (USFX de eBible.org). Solo toca espacios y unas pocas erratas evidentes; no
// cambia la traducción. Idempotente: se puede volver a pasar tras reimportar.
//
// Uso:  node scripts/fix-local-text.mjs
//
// Los índices de las notas al pie (`footnotes[v][].i`) son offsets en el texto
// del versículo, así que se recalculan cuando un arreglo cambia la longitud.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIRS = ["vbl", "pdt", "rv1909", "rvg", "simple-es"];

// Erratas puntuales (texto exacto → corrección).
const LITERAL = [
  ["¿Adorarána los dioses", "¿Adorarán a los dioses"], // VBL Jos 24:15
  ["hol“Porque ustedes", "“Porque ustedes"], // VBL Mt 17:20 (basura al inicio)
  ["!Ay¡de ustedes", "¡Ay de ustedes"], // BES Mt 23:25
  ["su pueblo¿O no sabes", "su pueblo. ¿O no sabes"], // BES Ro 11:2
  ["dicho:”Tu descendencia", "dicho: “Tu descendencia"], // BES Ro 9:7
  ["siginfica", "significa"], // nota VBL Am 4:1
  ["deL Señor", "del Señor"], // BES (varias)
];

// Reglas generales, en orden.
const RULES = [
  // Palabra pegada a una cita o nombre: "deSalmos", "CitandoGénesis",
  // "véaseGénesis", "VerSalmos", "DeGerson", "deTecoa".
  [/\b(de|De|Ver|véase|Citando)(?=[A-ZÁÉÍÓÚÑ][a-záéíóúñ])/g, "$1 "],
  // Falta el espacio tras la puntuación: "Jordán.Cada", "paisano,que",
  // "Dios!porque". Solo si lo anterior es una palabra de 2+ letras, para no
  // romper abreviaturas como "a.m.", "p.m." o "a.C.".
  [/(\p{L}{2})([.,;:!?])(\p{L})/gu, "$1$2 $3"],
  // Comillas pegadas a la palabra: "dirían“Sibboleth”", "“mar”era".
  [/(\p{L})“/gu, "$1 “"],
  [/”(\p{L})/gu, "” $1"],
  // Espacio sobrante antes de puntuación de cierre y después de apertura.
  [/ +([,;:.!?”)\]])/g, "$1"],
  [/([“¿¡(]) +/g, "$1"],
  // Espacios dobles.
  [/ {2,}/g, " "],
];

function fixText(t) {
  let s = t;
  for (const [a, b] of LITERAL) s = s.split(a).join(b);
  for (const [re, rep] of RULES) s = s.replace(re, rep);
  return s.trim();
}

// Aplica fixText conservando la posición de las notas: se corrige cada tramo
// entre notas por separado y se juntan con el mismo cuidado en los bordes.
function fixVerse(text, fns) {
  if (!fns?.length) return { text: fixText(text), fns };
  const sorted = [...fns].sort((a, b) => a.i - b.i);
  const MARK = "";
  // Marca cada nota con un carácter privado, corrige y recupera los offsets.
  let marked = "";
  let last = 0;
  for (const f of sorted) {
    marked += text.slice(last, f.i) + MARK;
    last = f.i;
  }
  marked += text.slice(last);
  const fixed = fixText(marked);
  const out = [];
  let clean = "";
  let k = 0;
  for (const ch of fixed) {
    if (ch === MARK) out.push({ ...sorted[k++], i: clean.length });
    else clean += ch;
  }
  return { text: clean, fns: out };
}

let changed = 0;
for (const dir of DIRS) {
  const base = join(ROOT, "public/bibles", dir);
  for (const file of readdirSync(base).filter((f) => f.endsWith(".json"))) {
    const path = join(base, file);
    const raw = readFileSync(path, "utf8");
    const data = JSON.parse(raw);
    if (!Array.isArray(data.chapters)) continue;
    for (const ch of data.chapters) {
      for (const v of ch.verses) {
        const fns = ch.footnotes?.[v.v];
        const r = fixVerse(v.t, fns);
        if (r.text !== v.t) {
          changed++;
          v.t = r.text;
        }
        if (fns) ch.footnotes[v.v] = r.fns;
      }
      for (const list of Object.values(ch.footnotes ?? {})) {
        for (const fn of list) {
          const t = fixText(fn.t);
          if (t !== fn.t) {
            changed++;
            fn.t = t;
          }
        }
      }
      for (const [k, h] of Object.entries(ch.headings ?? {})) {
        const t = fixText(h);
        if (t !== h) {
          changed++;
          ch.headings[k] = t;
        }
      }
    }
    // Mismo formato que el resto de los JSON (compacto, como el importador).
    const out = JSON.stringify(data);
    if (out !== raw) writeFileSync(path, out);
  }
}
console.log(`[fix-local-text] ${changed} textos corregidos`);
