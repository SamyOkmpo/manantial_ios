"""
Convert MorphGNT SBLGNT to the project's interlinear JSON format.

Source: https://github.com/morphgnt/sblgnt
Text: SBL Greek New Testament, Copyright 2010 Society of Biblical Literature
      and Logos Bible Software. License: CC BY 4.0
Morphology/lemmas: Copyright James Tauber. License: CC BY-SA 3.0

Attribution required in app UI:
  "SBL Greek New Testament, Copyright 2010 Society of Biblical Literature
   and Logos Bible Software"

MorphGNT column format (space-separated):
  BCVpos  POS  parsing  text  norm  accent  lemma
  e.g.: 010101 N- ----NSF- Βίβλος Βίβλος βίβλος βίβλος

  BCV = book(2) chapter(2) verse(2)
  POS = part-of-speech code (2 chars)
  parsing = 8-char morphological code
  text = word as it appears in text (may have punct)
  norm = normalised form
  accent = accented form
  lemma = lemma

Output: /src/data/bibles/interlinear/gr/{slug}.json
"""

import json
import re
import os
import sys
import urllib.request

BASE_URL = "https://raw.githubusercontent.com/morphgnt/sblgnt/master/"
OUT_DIR  = os.path.join(os.path.dirname(__file__), "../src/data/bibles/interlinear/gr")

# MorphGNT file prefix → (project slug, English name, abbr)
BOOK_MAP = [
    ("61-Mt",  "mateo",            "Matthew",          "Matt"),
    ("62-Mk",  "marcos",           "Mark",             "Mark"),
    ("63-Lk",  "lucas",            "Luke",             "Luke"),
    ("64-Jn",  "juan",             "John",             "John"),
    ("65-Ac",  "hechos",           "Acts",             "Acts"),
    ("66-Ro",  "romanos",          "Romans",           "Rom"),
    ("67-1Co", "1-corintios",      "1 Corinthians",    "1Cor"),
    ("68-2Co", "2-corintios",      "2 Corinthians",    "2Cor"),
    ("69-Ga",  "galatas",          "Galatians",        "Gal"),
    ("70-Eph", "efesios",          "Ephesians",        "Eph"),
    ("71-Php", "filipenses",       "Philippians",      "Phil"),
    ("72-Col", "colosenses",       "Colossians",       "Col"),
    ("73-1Th", "1-tesalonicenses", "1 Thessalonians",  "1Thess"),
    ("74-2Th", "2-tesalonicenses", "2 Thessalonians",  "2Thess"),
    ("75-1Ti", "1-timoteo",        "1 Timothy",        "1Tim"),
    ("76-2Ti", "2-timoteo",        "2 Timothy",        "2Tim"),
    ("77-Tit", "tito",             "Titus",            "Titus"),
    ("78-Phm", "filemon",          "Philemon",         "Phlm"),
    ("79-Heb", "hebreos",          "Hebrews",          "Heb"),
    ("80-Jas", "santiago",         "James",            "Jas"),
    ("81-1Pe", "1-pedro",          "1 Peter",          "1Pet"),
    ("82-2Pe", "2-pedro",          "2 Peter",          "2Pet"),
    ("83-1Jn", "1-juan",           "1 John",           "1John"),
    ("84-2Jn", "2-juan",           "2 John",           "2John"),
    ("85-3Jn", "3-juan",           "3 John",           "3John"),
    ("86-Jud", "judas",            "Jude",             "Jude"),
    ("87-Re",  "apocalipsis",      "Revelation",       "Rev"),
]

# ── Greek SBL transliteration table ──────────────────────────────────────────
# Based on SBL Handbook of Style, 2nd ed., §5.3 (scholarly transliteration)
GREEK_MAP = {
    "α": "a", "β": "b", "γ": "g", "δ": "d", "ε": "e",
    "ζ": "z", "η": "ē", "θ": "th", "ι": "i", "κ": "k",
    "λ": "l", "μ": "m", "ν": "n", "ξ": "x", "ο": "o",
    "π": "p", "ρ": "r", "σ": "s", "ς": "s", "τ": "t",
    "υ": "y", "φ": "ph", "χ": "ch", "ψ": "ps", "ω": "ō",
    # Capital forms
    "Α": "A", "Β": "B", "Γ": "G", "Δ": "D", "Ε": "E",
    "Ζ": "Z", "Η": "Ē", "Θ": "Th", "Ι": "I", "Κ": "K",
    "Λ": "L", "Μ": "M", "Ν": "N", "Ξ": "X", "Ο": "O",
    "Π": "P", "Ρ": "R", "Σ": "S", "Τ": "T", "Υ": "Y",
    "Φ": "Ph", "Χ": "Ch", "Ψ": "Ps", "Ω": "Ō",
}

# Diacritics to strip (accent marks, breathings, iotacised)
# Unicode ranges: Greek Extended (0x1F00–0x1FFF), combining diacriticals
DIACRITICS_PATTERN = re.compile(
    "[̀-ͯ᾽ι᾿-῁῍-῏"
    "῝-῟῭-`´-῾]"
)


def transliterate_greek(word: str) -> str:
    """Convert Greek text to SBL scholarly transliteration."""
    import unicodedata
    # Decompose to NFD so diacritics are separate combining chars
    word = unicodedata.normalize("NFD", word)
    # Strip accents and breathings
    word = DIACRITICS_PATTERN.sub("", word)
    # Recompose
    word = unicodedata.normalize("NFC", word)

    result = []
    i = 0
    while i < len(word):
        ch = word[i]
        # Gamma + gamma/kappa/xi/chi → 'ng', 'nk', 'nx', 'nch'
        if ch in ("γ", "Γ") and i + 1 < len(word) and word[i + 1] in ("γ", "κ", "ξ", "χ"):
            result.append("n")
            i += 1
            continue
        mapped = GREEK_MAP.get(ch)
        if mapped:
            result.append(mapped)
        elif ch.isalpha():
            result.append(ch)  # keep unmapped letters as-is
        i += 1
    return "".join(result)


# ── MorphGNT POS + parsing → Spanish description ─────────────────────────────
# POS codes (2 chars): N-=noun, RA=def.art, RD=demonst., RI=interrogative,
#   RP=personal, RR=relative, V-=verb, A-=adj, D-=adv, C-=conj,
#   P-=prep, I-=interjection, X-=particle, T-=article
# Parsing (8 chars): person tense voice mood person case number gender
#   Tense: P=present, I=imperfect, F=future, A=aorist, X=perfect, Y=pluperfect
#   Voice: A=active, M=middle, P=passive
#   Mood:  I=indicative, D=imperative, S=subjunctive, O=optative,
#          N=infinitive, P=participle
#   Person: 1/2/3
#   Case:  N=nom, G=gen, D=dat, A=acc, V=voc
#   Number: S=sg, P=pl
#   Gender: M=masc, F=fem, N=neut

POS_ES = {
    "N-": "Sustantivo",
    "RA": "Artículo def.",
    "RD": "Pronombre demostrativo",
    "RI": "Pronombre interrogativo",
    "RP": "Pronombre personal",
    "RR": "Pronombre relativo",
    "V-": "Verbo",
    "A-": "Adjetivo",
    "D-": "Adverbio",
    "C-": "Conjunción",
    "P-": "Preposición",
    "I-": "Interjección",
    "X-": "Partícula",
    "T-": "Artículo",
}

TENSE_ES = {
    "P": "pres.", "I": "imperf.", "F": "fut.", "A": "aor.",
    "X": "perf.", "Y": "pluperf.",
}
VOICE_ES  = {"A": "act.", "M": "med.", "P": "pas."}
MOOD_ES   = {
    "I": "indic.", "D": "imper.", "S": "subj.", "O": "opta.",
    "N": "inf.", "P": "part.",
}
PERSON_ES = {"1": "1ª", "2": "2ª", "3": "3ª"}
CASE_ES   = {"N": "nom.", "G": "gen.", "D": "dat.", "A": "acus.", "V": "voc."}
NUM_ES    = {"S": "sg.", "P": "pl."}
GEN_ES    = {"M": "masc.", "F": "fem.", "N": "neut."}


def decode_morphgnt(pos: str, parsing: str) -> str:
    """Decode MorphGNT POS + parsing string to Spanish description."""
    base = POS_ES.get(pos, pos.strip())
    p = parsing  # 8-char string: tense voice mood person case number gender ?

    parts = [base]

    if pos == "V-":
        tense  = TENSE_ES.get(p[0], "") if p[0] != "-" else ""
        voice  = VOICE_ES.get(p[1], "")  if p[1] != "-" else ""
        mood   = MOOD_ES.get(p[2], "")   if p[2] != "-" else ""
        person = PERSON_ES.get(p[3], "") if p[3] != "-" else ""
        number = NUM_ES.get(p[5], "")    if p[5] != "-" else ""

        detail = " ".join(x for x in [tense, voice, mood, person, number] if x)
        if detail:
            parts.append(detail)

    elif pos in ("N-", "A-", "RA", "RD", "RI", "RP", "RR", "T-"):
        case   = CASE_ES.get(p[4], "") if p[4] != "-" else ""
        number = NUM_ES.get(p[5], "")  if p[5] != "-" else ""
        gender = GEN_ES.get(p[6], "")  if p[6] != "-" else ""

        detail = " ".join(x for x in [case, number, gender] if x)
        if detail:
            parts.append(detail)

    return " ".join(parts)


def strip_punct(word: str) -> str:
    """Remove trailing Greek punctuation (,.;·—·) from word."""
    return word.rstrip(".,;·—·\"·'··;·")


# Strong numbers are not in MorphGNT directly, but we can use the lemma
# as a key. For display we use a simple G-number lookup table for the
# ~100 most common Greek words, and "G?" for the rest.
# A full Strong mapping would require a separate lexicon file.
# We store the lemma instead and note "G?" for unknown Strongs.
def lemma_to_strong(lemma: str) -> str:
    """Return Strong number if known, else empty string."""
    return ""   # Will be populated when a Strong lexicon is integrated


def fetch(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "manantial-bible-converter/1.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8")


def parse_morphgnt_book(text: str, en_name: str, en_abbr: str) -> dict:
    chapters: dict[int, dict[int, list]] = {}

    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        cols = line.split()
        if len(cols) < 7:
            continue

        bcv     = cols[0]
        pos     = cols[1]
        parsing = cols[2]
        # cols[3] = word-with-punct, cols[4] = norm, cols[5] = accented, cols[6] = lemma
        word_raw = cols[3]
        lemma    = cols[6] if len(cols) > 6 else cols[4]

        # Decode BCV
        bk = int(bcv[0:2])
        ch = int(bcv[2:4])
        vs = int(bcv[4:6])

        display = strip_punct(word_raw)
        translit = transliterate_greek(display)
        morph_desc = decode_morphgnt(pos, parsing)
        strong = lemma_to_strong(lemma)

        chapters.setdefault(ch, {}).setdefault(vs, []).append({
            "pos": pos,
            "parsing": parsing,
            "display": display,
            "translit": translit,
            "lemma": lemma,
            "morph_desc": morph_desc,
            "strong": strong,
        })

    # Build output structure
    chapters_out = []
    for ch_num in sorted(chapters):
        verses_out = []
        for vs_num in sorted(chapters[ch_num]):
            words_raw = chapters[ch_num][vs_num]
            words_out = []
            for idx, w in enumerate(words_raw, 1):
                words_out.append({
                    "index": idx,
                    "original": w["display"],
                    "transliteration": w["translit"],
                    "translation": "",
                    "strong": w["strong"],
                    "lemma": w["lemma"],
                    "morphology": f"{w['pos']} {w['parsing']}",
                    "morphologyDesc": w["morph_desc"],
                })
            if words_out:
                verses_out.append({"v": vs_num, "words": words_out})
        if verses_out:
            chapters_out.append({"c": ch_num, "verses": verses_out})

    return {"name": en_name, "abbr": en_abbr, "lang": "el", "chapters": chapters_out}


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    target = sys.argv[1] if len(sys.argv) > 1 else None

    success = 0
    errors = []

    for prefix, slug, en_name, en_abbr in BOOK_MAP:
        if target and slug != target:
            continue

        out_path = os.path.join(OUT_DIR, f"{slug}.json")
        url = f"{BASE_URL}{prefix}-morphgnt.txt"

        print(f"  {prefix:7} → {slug:20}", end=" ", flush=True)
        try:
            text = fetch(url)
            book_data = parse_morphgnt_book(text, en_name, en_abbr)

            chapters = len(book_data["chapters"])
            verses = sum(len(c["verses"]) for c in book_data["chapters"])
            words = sum(len(v["words"]) for c in book_data["chapters"] for v in c["verses"])

            with open(out_path, "w", encoding="utf-8") as f:
                json.dump(book_data, f, ensure_ascii=False, separators=(",", ":"))

            size_kb = os.path.getsize(out_path) / 1024
            print(f"{chapters}ch / {verses}v / {words}w  {size_kb:.0f}KB ✓")
            success += 1
        except Exception as e:
            print(f"ERROR: {e}")
            errors.append((slug, str(e)))

    print(f"\n{'='*60}")
    print(f"Done: {success}/{len(BOOK_MAP)} books")
    if errors:
        print("Errors:")
        for slug, err in errors:
            print(f"  {slug}: {err}")


if __name__ == "__main__":
    main()
