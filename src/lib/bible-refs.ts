import { BOOKS, BOOKS_BY_SLUG } from "@/lib/bible";

// Detects Bible references (e.g. "Juan 3:16", "1 Co 8:1-3", "Sal 23") inside
// free text, so they can be turned into tappable links that jump to the verse.
//
// Scope (v1): book name or a known abbreviation, followed by a chapter and an
// optional ":verse" (ranges are recognized but only the first verse is used
// for navigation). Comma-separated verses ("Juan 3, 16") are intentionally
// NOT supported — too ambiguous with normal prose punctuation.

function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Common Spanish abbreviation variants beyond each book's canonical `abbr`
// field (which only holds one form). Keys are matched case-insensitively.
const EXTRA_ALIASES: Record<string, string> = {
  gen: "genesis",
  gn: "genesis",
  exo: "exodo",
  éxo: "exodo",
  lev: "levitico",
  num: "numeros",
  núm: "numeros",
  deut: "deuteronomio",
  jos: "josue",
  juec: "jueces",
  "1 sam": "1-samuel",
  "1sam": "1-samuel",
  "i samuel": "1-samuel",
  "2 sam": "2-samuel",
  "2sam": "2-samuel",
  "ii samuel": "2-samuel",
  "1 rey": "1-reyes",
  "1rey": "1-reyes",
  "1 reyes": "1-reyes",
  "1reyes": "1-reyes",
  "2 rey": "2-reyes",
  "2rey": "2-reyes",
  "2 reyes": "2-reyes",
  "2reyes": "2-reyes",
  "1 cron": "1-cronicas",
  "1cron": "1-cronicas",
  "1 cronicas": "1-cronicas",
  "1cronicas": "1-cronicas",
  "2 cron": "2-cronicas",
  "2cron": "2-cronicas",
  "2 cronicas": "2-cronicas",
  "2cronicas": "2-cronicas",
  esd: "esdras",
  neh: "nehemias",
  est: "ester",
  sal: "salmos",
  salmo: "salmos",
  sl: "salmos",
  prov: "proverbios",
  pr: "proverbios",
  ecl: "eclesiastes",
  eclesiastes: "eclesiastes",
  cant: "cantares",
  cnt: "cantares",
  isa: "isaias",
  jer: "jeremias",
  lam: "lamentaciones",
  eze: "ezequiel",
  ezeq: "ezequiel",
  dan: "daniel",
  dn: "daniel",
  os: "oseas",
  abd: "abdias",
  jon: "jonas",
  miq: "miqueas",
  mi: "miqueas",
  nah: "nahum",
  hab: "habacuc",
  sof: "sofonias",
  hag: "hageo",
  zac: "zacarias",
  mal: "malaquias",
  mat: "mateo",
  mr: "marcos",
  mc: "marcos",
  marc: "marcos",
  lc: "lucas",
  luc: "lucas",
  jn: "juan",
  hch: "hechos",
  hech: "hechos",
  act: "hechos",
  rom: "romanos",
  ro: "romanos",
  "1 cor": "1-corintios",
  "1cor": "1-corintios",
  "1co": "1-corintios",
  "2 cor": "2-corintios",
  "2cor": "2-corintios",
  "2co": "2-corintios",
  gal: "galatas",
  ef: "efesios",
  efe: "efesios",
  fil: "filipenses",
  flp: "filipenses",
  col: "colosenses",
  "1 tes": "1-tesalonicenses",
  "1tes": "1-tesalonicenses",
  "1ts": "1-tesalonicenses",
  "2 tes": "2-tesalonicenses",
  "2tes": "2-tesalonicenses",
  "2ts": "2-tesalonicenses",
  "1 tim": "1-timoteo",
  "1tim": "1-timoteo",
  "1ti": "1-timoteo",
  "2 tim": "2-timoteo",
  "2tim": "2-timoteo",
  "2ti": "2-timoteo",
  tit: "tito",
  flm: "filemon",
  flmn: "filemon",
  heb: "hebreos",
  sant: "santiago",
  stg: "santiago",
  "1 ped": "1-pedro",
  "1ped": "1-pedro",
  "1pe": "1-pedro",
  "2 ped": "2-pedro",
  "2ped": "2-pedro",
  "2pe": "2-pedro",
  "1 jn": "1-juan",
  "1jn": "1-juan",
  "1 juan": "1-juan",
  "1juan": "1-juan",
  "2 jn": "2-juan",
  "2jn": "2-juan",
  "2 juan": "2-juan",
  "2juan": "2-juan",
  "3 jn": "3-juan",
  "3jn": "3-juan",
  "3 juan": "3-juan",
  "3juan": "3-juan",
  jud: "judas",
  ap: "apocalipsis",
  apoc: "apocalipsis",
};

function buildAliasMap(): Map<string, string> {
  const map = new Map<string, string>();
  const add = (alias: string, slug: string) => {
    const key = alias.toLowerCase().trim();
    if (key && !map.has(key)) map.set(key, slug);
  };
  for (const b of BOOKS) {
    add(b.name, b.slug);
    add(stripAccents(b.name), b.slug);
    add(b.abbr, b.slug);
    add(stripAccents(b.abbr), b.slug);
    // Numbered-book abbreviations ("1Co") are commonly typed with a space
    // after the digit ("1 Co") — derive that variant instead of hand-listing it.
    const spaced = b.abbr.match(/^(\d)(\D.*)$/);
    if (spaced) {
      add(`${spaced[1]} ${spaced[2]}`, b.slug);
      add(stripAccents(`${spaced[1]} ${spaced[2]}`), b.slug);
    }
  }
  for (const [alias, slug] of Object.entries(EXTRA_ALIASES)) add(alias, slug);
  return map;
}

const ALIAS_MAP = buildAliasMap();

const ALIAS_PATTERN = Array.from(ALIAS_MAP.keys())
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join("|");

const BIBLE_REF_SOURCE = `\\b(${ALIAS_PATTERN})\\.?\\s+(\\d{1,3})(?::(\\d{1,3})(?:-(\\d{1,3}))?)?\\b`;

export type BibleRefMatch = {
  /** Exact substring matched in the source text. */
  text: string;
  /** Start index of the match within the source text. */
  index: number;
  /** Book slug, e.g. "juan", "1-corintios". */
  book: string;
  chapter: number;
  /** Undefined when the reference has no verse (e.g. "Juan 3"). */
  verse?: number;
  /** Set when the reference is a range (e.g. "Juan 3:16-18" → verse=16, verseEnd=18). */
  verseEnd?: number;
};

// Longest chapter in the Bible (Salmos 119) — a loose upper bound so we don't
// need per-chapter verse counts just to sanity-check a match.
const MAX_PLAUSIBLE_VERSE = 176;

export function findBibleRefs(text: string): BibleRefMatch[] {
  const results: BibleRefMatch[] = [];
  const re = new RegExp(BIBLE_REF_SOURCE, "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const [full, aliasRaw, chStr, vStr, vEndStr] = m;
    const slug = ALIAS_MAP.get(aliasRaw.toLowerCase());
    const bookMeta = slug ? BOOKS_BY_SLUG[slug] : undefined;
    if (!bookMeta) continue;
    const chapter = parseInt(chStr, 10);
    if (!chapter || chapter > bookMeta.chapters) continue;
    const verse = vStr ? parseInt(vStr, 10) : undefined;
    if (verse !== undefined && (verse < 1 || verse > MAX_PLAUSIBLE_VERSE)) continue;
    let verseEnd = vEndStr ? parseInt(vEndStr, 10) : undefined;
    if (verseEnd !== undefined && (!verse || verseEnd <= verse || verseEnd > MAX_PLAUSIBLE_VERSE)) {
      verseEnd = undefined;
    }
    results.push({ text: full, index: m.index, book: bookMeta.slug, chapter, verse, verseEnd });
  }
  return results;
}

/** Shared styling for a tappable in-text Bible reference (React className and raw DOM className). */
export const BIBLE_REF_LINK_CLASS =
  "text-primary font-medium underline decoration-primary/35 underline-offset-2 hover:decoration-primary transition-colors cursor-pointer";

/**
 * Walks the text nodes of `root` and wraps any detected Bible reference in a
 * `<button data-bible-ref>` so a delegated click handler can navigate to it.
 * Safe to call more than once on the same subtree (no-ops if already linkified).
 */
export function linkifyBibleRefsInDom(root: HTMLElement) {
  if (root.querySelector("[data-bible-ref]")) return;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let node: Node | null;
  while ((node = walker.nextNode())) textNodes.push(node as Text);

  for (const textNode of textNodes) {
    const text = textNode.textContent ?? "";
    const matches = findBibleRefs(text);
    if (matches.length === 0) continue;

    const frag = document.createDocumentFragment();
    let cursor = 0;
    for (const m of matches) {
      if (m.index > cursor) frag.appendChild(document.createTextNode(text.slice(cursor, m.index)));
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = BIBLE_REF_LINK_CLASS;
      btn.dataset.bibleRef = "1";
      btn.dataset.book = m.book;
      btn.dataset.chapter = String(m.chapter);
      if (m.verse !== undefined) btn.dataset.verse = String(m.verse);
      if (m.verseEnd !== undefined) btn.dataset.verseEnd = String(m.verseEnd);
      btn.textContent = m.text;
      frag.appendChild(btn);
      cursor = m.index + m.text.length;
    }
    if (cursor < text.length) frag.appendChild(document.createTextNode(text.slice(cursor)));
    textNode.replaceWith(frag);
  }
}
