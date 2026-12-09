// Búsqueda de versículos por texto (nov. 2026): reglas comunes del servidor
// (qué coincide y en qué orden) y del resaltado en la página.
//
// - FRASE EXACTA primero: «muchos son los llamados» → Mateo 22:14 arriba.
// - Las palabras VACÍAS (los, de, que…) no cuentan para coincidir: antes
//   «los» bastaba para traer Romanos 4:17.
// - Cada palabra coincide por su comienzo («llamado» encuentra «llamados»),
//   pero la palabra entera va antes («amor» antes que «amorreos»).
// - Sin acentos ni mayúsculas.

const STOPWORDS = new Set(
  (
    "a al ante bajo con contra de del desde durante e el en entre es esa ese eso esta este esto fue " +
    "ha han he hay la las le les lo los mas me mi mis muy ni no nos o os para pero por que quien se " +
    "sea si sin sobre son su sus te ti tu tus u un una uno unos unas y ya yo " +
    "the of and to in is it that for on with as be a an"
  ).split(" "),
);

export function normalizeSearch(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export type SearchTerms = {
  /** Toda la consulta, normalizada (para la frase exacta). */
  phrase: string;
  /** Palabras que deben estar (sin las vacías; si solo hay vacías, todas). */
  words: string[];
};

export function searchTerms(query: string): SearchTerms {
  const phrase = normalizeSearch(query);
  const all = phrase.split(" ").filter(Boolean);
  const content = all.filter((w) => !STOPWORDS.has(w));
  return { phrase, words: content.length > 0 ? content : all };
}

export const SCORE_PHRASE = 100;
export const SCORE_WORDS = 50;

/** 0 = no coincide; 50–80 = están todas las palabras; 90–100 = la frase.
 *  La palabra ENTERA gana a la que solo empieza igual: «amor» antes en
 *  «su amor es» que en «los amorreos» (salían primero los amorreos). Más
 *  puntos cuanto más juntas aparecen las palabras. */
export function scoreVerse(text: string, t: SearchTerms): number {
  if (!t.phrase) return 0;
  const nt = ` ${normalizeSearch(text)} `;
  if (nt.includes(` ${t.phrase} `)) return SCORE_PHRASE;
  if (nt.includes(` ${t.phrase}`)) return SCORE_PHRASE - 10;
  let first = Infinity;
  let last = -1;
  let whole = true;
  for (const w of t.words) {
    const exact = nt.indexOf(` ${w} `);
    const at = exact >= 0 ? exact : nt.indexOf(` ${w}`);
    if (at < 0) return 0;
    if (exact < 0) whole = false;
    first = Math.min(first, at);
    last = Math.max(last, at);
  }
  // Cercanía: hasta 20 puntos si están todas en un tramo corto.
  const spread = last - first;
  return SCORE_WORDS + (whole ? 10 : 0) + Math.max(0, 20 - Math.floor(spread / 12));
}

/** Qué resaltar en un resultado: la frase si aparece; si no, cada palabra. */
export function highlightTerms(text: string, query: string): string[] {
  const t = searchTerms(query);
  if (!t.phrase) return [];
  const raw = query.trim();
  if (normalizeSearch(text).includes(t.phrase) && raw.includes(" ")) return [raw];
  return t.words;
}
