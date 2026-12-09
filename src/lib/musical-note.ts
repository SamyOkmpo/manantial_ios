// Anotaciones musicales/litúrgicas de los Salmos y Habacuc 3 que la Biblia
// impresa aparta del texto (cursiva, renglón propio, a la derecha). Cada
// versión las escribe a su manera: "(Selah)" en NBLA/LBLA/RVG, "(Selah.)" en
// RV1909, "(Interludio)" en NTV y "Selah"/"Selah." a secas en NVI (párrafo USFM
// "qs"), VBL, PDT y BES. Antes solo se reconocía la forma con paréntesis y en
// esas versiones "Selah" salía pegado al texto o como un renglón más del poema.
const NOTE = String.raw`\(?(?:Selah|Interludio)\.?\)?`;
// Palabra completa: ni letra antes ni después (no casar dentro de otra palabra).
const EDGE_L = String.raw`(?<!\p{L})`;
const EDGE_R = String.raw`(?!\p{L})`;

/** Parte un texto dejando las anotaciones como trozos sueltos (split). */
export const MUSICAL_NOTE_SPLIT = new RegExp(`(${EDGE_L}${NOTE}${EDGE_R})`, "u");
/** ¿Es este trozo exactamente una anotación? */
export const MUSICAL_NOTE = new RegExp(`^${NOTE}$`, "u");
/** Anotación al FINAL de un versículo: [1] el cuerpo, [2] la anotación. */
export const TRAILING_MUSICAL_NOTE = new RegExp(
  String.raw`^([\s\S]*?)\s*${EDGE_L}(${NOTE})\s*$`,
  "u",
);
