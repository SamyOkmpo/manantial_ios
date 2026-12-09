"""
Convert OSHB (Open Scriptures Hebrew Bible) OSIS XML to the project's
interlinear JSON format.

Source: https://github.com/openscriptures/morphhb
License: WLC text Public Domain; morphological data CC BY 4.0
Attribution required: "Open Scriptures Hebrew Bible — openscriptures.org"

Output: /src/data/bibles/interlinear/he/{slug}.json
"""

import json
import re
import unicodedata
import urllib.request
import os
import sys
import xml.etree.ElementTree as ET

BASE_URL = "https://raw.githubusercontent.com/openscriptures/morphhb/master/wlc/"
OUT_DIR = os.path.join(os.path.dirname(__file__), "../src/data/bibles/interlinear/he")
NS = {"osis": "http://www.bibletechnologies.net/2003/OSIS/namespace"}

# OSHB book abbreviation → (project slug, English name, English abbr)
BOOK_MAP = [
    ("Gen",   "genesis",           "Genesis",         "Gen"),
    ("Exod",  "exodo",             "Exodus",           "Exod"),
    ("Lev",   "levitico",          "Leviticus",        "Lev"),
    ("Num",   "numeros",           "Numbers",          "Num"),
    ("Deut",  "deuteronomio",      "Deuteronomy",      "Deut"),
    ("Josh",  "josue",             "Joshua",           "Josh"),
    ("Judg",  "jueces",            "Judges",           "Judg"),
    ("Ruth",  "rut",               "Ruth",             "Ruth"),
    ("1Sam",  "1-samuel",          "1 Samuel",         "1Sam"),
    ("2Sam",  "2-samuel",          "2 Samuel",         "2Sam"),
    ("1Kgs",  "1-reyes",           "1 Kings",          "1Kgs"),
    ("2Kgs",  "2-reyes",           "2 Kings",          "2Kgs"),
    ("1Chr",  "1-cronicas",        "1 Chronicles",     "1Chr"),
    ("2Chr",  "2-cronicas",        "2 Chronicles",     "2Chr"),
    ("Ezra",  "esdras",            "Ezra",             "Ezra"),
    ("Neh",   "nehemias",          "Nehemiah",         "Neh"),
    ("Esth",  "ester",             "Esther",           "Esth"),
    ("Job",   "job",               "Job",              "Job"),
    ("Ps",    "salmos",            "Psalms",           "Ps"),
    ("Prov",  "proverbios",        "Proverbs",         "Prov"),
    ("Eccl",  "eclesiastes",       "Ecclesiastes",     "Eccl"),
    ("Song",  "cantares",          "Song of Solomon",  "Song"),
    ("Isa",   "isaias",            "Isaiah",           "Isa"),
    ("Jer",   "jeremias",          "Jeremiah",         "Jer"),
    ("Lam",   "lamentaciones",     "Lamentations",     "Lam"),
    ("Ezek",  "ezequiel",          "Ezekiel",          "Ezek"),
    ("Dan",   "daniel",            "Daniel",           "Dan"),
    ("Hos",   "oseas",             "Hosea",            "Hos"),
    ("Joel",  "joel",              "Joel",             "Joel"),
    ("Amos",  "amos",              "Amos",             "Amos"),
    ("Obad",  "abdias",            "Obadiah",          "Obad"),
    ("Jonah", "jonas",             "Jonah",            "Jonah"),
    ("Mic",   "miqueas",           "Micah",            "Mic"),
    ("Nah",   "nahum",             "Nahum",            "Nah"),
    ("Hab",   "habacuc",           "Habakkuk",         "Hab"),
    ("Zeph",  "sofonias",          "Zephaniah",        "Zeph"),
    ("Hag",   "hageo",             "Haggai",           "Hag"),
    ("Zech",  "zacarias",          "Zechariah",        "Zech"),
    ("Mal",   "malaquias",         "Malachi",          "Mal"),
]

# ── Hebrew SBL transliteration table ─────────────────────────────────────────
# Maps Unicode Hebrew characters + niqqud to SBL Academic romanisation.
# Order matters: longer sequences first where applicable.
# Consonants
CONS = {
    "א": "ʾ",   # א → ʾ (aleph)
    "ב": "b",         # ב
    "ג": "g",         # ג
    "ד": "d",         # ד
    "ה": "h",         # ה
    "ו": "w",         # ו
    "ז": "z",         # ז
    "ח": "ḥ",    # ח → ḥ
    "ט": "ṭ",    # ט → ṭ
    "י": "y",         # י
    "כ": "k",         # כ
    "ך": "k",         # ך (final kaf)
    "ל": "l",         # ל
    "מ": "m",         # מ
    "ם": "m",         # ם (final mem)
    "נ": "n",         # נ
    "ן": "n",         # ן (final nun)
    "ס": "s",         # ס
    "ע": "ʿ",    # ע → ʿ (ayin)
    "פ": "p",         # פ
    "ף": "p",         # ף (final pe)
    "צ": "ṣ",    # צ → ṣ
    "ץ": "ṣ",    # ץ (final tsadi)
    "ק": "q",         # ק
    "ר": "r",         # ר
    "ש": "š",    # שׁ → š (default, refined below for sin)
    "ת": "t",         # ת
}
# Vowels (niqqud)
VOWELS = {
    "ְ": "ə",    # sheva → ə
    "ֱ": "ĕ",    # hataf segol → ĕ
    "ֲ": "ă",    # hataf patah → ă
    "ֳ": "ŏ",    # hataf qamats → ŏ
    "ִ": "i",          # hiriq
    "ֵ": "ē",    # tsere → ē
    "ֶ": "e",          # segol
    "ַ": "a",          # patah
    "ָ": "ā",    # qamats → ā
    "ֹ": "ō",    # holam → ō
    "ֺ": "ō",    # holam waw → ō
    "ֻ": "u",          # qibbuts
    "ּ": "",           # dagesh (ignored in simple transliteration)
    "ֽ": "",           # meteg (ignored)
    "־": "-",          # maqaf → hyphen
    "ֿ": "",           # rafe (ignored)
    "ׁ": "",           # shin dot (handled in consonant)
    "ׂ": "",           # sin dot
    "׃": "",           # sof pasuq
}
# Cantillation marks — strip entirely
CANTILLATION = set(range(0x0591, 0x05AF + 1))

# Shin/sin distinction
SHIN = "שׁ"   # shin + shin dot
SIN  = "שׂ"   # shin + sin dot


def transliterate_hebrew(text: str) -> str:
    """Convert pointed Hebrew text to SBL Academic transliteration."""
    # Normalise to NFD so combining marks are separate
    text = unicodedata.normalize("NFD", text)

    # Handle shin/sin before stripping dots
    text = text.replace(SHIN, "š")   # š
    text = text.replace(SIN,  "s")

    result = []
    i = 0
    while i < len(text):
        ch = text[i]
        cp = ord(ch)

        # Strip cantillation
        if cp in CANTILLATION:
            i += 1
            continue

        # Vowels / points
        if ch in VOWELS:
            result.append(VOWELS[ch])
            i += 1
            continue

        # Consonants
        if ch in CONS:
            result.append(CONS[ch])
            i += 1
            continue

        # Slash (morpheme boundary in lemma) → middot separator in display
        if ch == "/":
            result.append("·")
            i += 1
            continue

        # Keep ASCII (digits, punctuation from osisID)
        if cp < 128:
            result.append(ch)
            i += 1
            continue

        # Discard anything else (unexpected combining chars, etc.)
        i += 1

    return "".join(result)


# ── OSHB morphology → human-readable Spanish descriptions ────────────────────
# OSHB uses a subset of the OSHM morphological coding system.
# Format: H<POS><details> or prefix chains separated by /
# Full tag reference: https://hb.openscriptures.org/parsing/HebrewMorphologyCodes.html

POS_LABELS = {
    "A": "Adjetivo",
    "C": "Conjunción",
    "D": "Adverbio",
    "N": "Sustantivo",
    "P": "Pronombre",
    "R": "Preposición",
    "S": "Sufijo pronominal",
    "T": "Partícula",
    "V": "Verbo",
}

STEM_LABELS = {
    "q": "Qal", "N": "Niphal", "p": "Piel", "P": "Pual",
    "h": "Hifil", "H": "Hofal", "t": "Hitpael",
    "o": "Polel", "O": "Polal", "r": "Hitpolel",
    "m": "Poel", "M": "Poal", "k": "Palel", "K": "Pulal",
    "Q": "Qal pasivo", "l": "Pilpel", "L": "Polpal",
    "f": "Hitpalpel", "D": "Nitpael", "j": "Paiel",
    "i": "Hishtafel", "u": "Hitpalel", "v": "Hitpoel",
    "w": "Shafal", "y": "Yifil", "z": "Pazal",
}

TENSE_LABELS = {
    "p": "perfecto", "q": "secuencial perfecto", "i": "imperfecto",
    "w": "secuencial imperfecto", "h": "cohortativo", "j": "yusivo",
    "v": "imperativo", "r": "participio activo", "s": "participio pasivo",
    "a": "infinitivo absoluto", "c": "infinitivo constructo",
}

PERSON_LABELS = {"1": "1ª", "2": "2ª", "3": "3ª"}
GENDER_LABELS = {"m": "masc.", "f": "fem.", "b": "común", "c": "común"}
NUMBER_LABELS = {"s": "sg.", "p": "pl.", "d": "dual"}
STATE_LABELS  = {"a": "absoluto", "c": "constructo", "d": "determinado", "e": "enfático"}
CASE_LABELS   = {"n": "nom.", "g": "gen.", "a": "acus.", "d": "dat.", "v": "voc."}

PREFIX_LABELS = {
    "H": "art.",
    "R": "prep.",
    "C": "conj.",
    "T": "partícula",
    "S": "sufijo pron.",
    "D": "adv.",
}


def decode_morph(morph_raw: str) -> str:
    """Decode OSHM morphology code to Spanish description."""
    if not morph_raw:
        return ""

    parts = morph_raw.split("/")
    descriptions = []

    for part in parts:
        part = part.strip()
        if not part:
            continue

        # Strip language prefix H (Hebrew) if present
        code = part[1:] if part[0] == "H" else part

        if not code:
            continue

        if not code:
            continue

        pos = code[0]
        rest = code[1:]

        if pos == "V":
            # Verb: stem + tense + person + gender + number
            desc = POS_LABELS.get("V", "Verbo")
            if len(rest) >= 1:
                desc += f" {STEM_LABELS.get(rest[0], rest[0])}"
            if len(rest) >= 2:
                desc += f", {TENSE_LABELS.get(rest[1], rest[1])}"
            if len(rest) >= 3:
                desc += f", {PERSON_LABELS.get(rest[2], rest[2])}"
            if len(rest) >= 4:
                desc += f" {GENDER_LABELS.get(rest[3], rest[3])}"
            if len(rest) >= 5:
                desc += f" {NUMBER_LABELS.get(rest[4], rest[4])}"
            descriptions.append(desc)

        elif pos == "N":
            # Noun: type + gender + number + state
            desc = POS_LABELS.get("N", "Sustantivo")
            if len(rest) >= 2:
                desc += f" {GENDER_LABELS.get(rest[1], rest[1])}"
            if len(rest) >= 3:
                desc += f" {NUMBER_LABELS.get(rest[2], rest[2])}"
            if len(rest) >= 4:
                desc += f" {STATE_LABELS.get(rest[3], rest[3])}"
            descriptions.append(desc)

        elif pos == "P":
            desc = POS_LABELS.get("P", "Pronombre")
            if len(rest) >= 2:
                desc += f" {PERSON_LABELS.get(rest[1], rest[1])}"
            if len(rest) >= 3:
                desc += f" {GENDER_LABELS.get(rest[2], rest[2])}"
            if len(rest) >= 4:
                desc += f" {NUMBER_LABELS.get(rest[3], rest[3])}"
            descriptions.append(desc)

        elif pos == "A":
            desc = POS_LABELS.get("A", "Adjetivo")
            if len(rest) >= 2:
                desc += f" {GENDER_LABELS.get(rest[1], rest[1])}"
            if len(rest) >= 3:
                desc += f" {NUMBER_LABELS.get(rest[2], rest[2])}"
            if len(rest) >= 4:
                desc += f" {STATE_LABELS.get(rest[3], rest[3])}"
            descriptions.append(desc)

        elif pos in ("R", "C", "D", "T"):
            descriptions.append(POS_LABELS.get(pos, pos))

        elif pos == "S":
            # Pronominal suffix
            desc = "sufijo pron."
            if len(rest) >= 1:
                desc += f" {PERSON_LABELS.get(rest[0], rest[0])}"
            if len(rest) >= 2:
                desc += f" {GENDER_LABELS.get(rest[1], rest[1])}"
            if len(rest) >= 3:
                desc += f" {NUMBER_LABELS.get(rest[2], rest[2])}"
            descriptions.append(desc)

        else:
            descriptions.append(pos)

    return " + ".join(descriptions) if descriptions else morph_raw


def clean_lemma_to_strong(lemma_raw: str) -> tuple[str, str]:
    """
    Extract primary Strong number and clean lemma form.
    OSHB lemma field contains morpheme-prefixed Strong numbers, e.g.:
      "b/7225"  → H7225, lemma "7225"
      "1254 a"  → H1254
      "d/776"   → H776
    Returns (strong_str, lemma_display)
    """
    # Remove prefix letters (b/, c/, d/, h/, l/, m/) and split on space/slash
    raw = lemma_raw.strip()
    # Grab last number segment
    numbers = re.findall(r'\d+', raw)
    if not numbers:
        return ("", raw)
    # First number is the primary Strong
    strong_num = numbers[0]
    strong = f"H{strong_num}"
    # Lemma display: just the Strong number for now (no dictionary text at this stage)
    lemma_display = f"H{strong_num}"
    return (strong, lemma_display)


def strip_cantillation(text: str) -> str:
    """Remove cantillation marks, keep letters and niqqud."""
    result = []
    for ch in text:
        cp = ord(ch)
        if cp in CANTILLATION:
            continue
        result.append(ch)
    return "".join(result)


def parse_oshb_book(xml_content: bytes, oshb_abbr: str, en_name: str, en_abbr: str) -> dict:
    """Parse OSHB XML and return the interlinear book dict."""
    root = ET.fromstring(xml_content)

    chapters_out = []
    current_chapter = None
    current_verses = []
    current_chapter_num = None

    # Walk all elements in document order
    for elem in root.iter():
        tag = elem.tag.split("}")[-1] if "}" in elem.tag else elem.tag

        if tag == "chapter":
            if current_chapter_num is not None:
                chapters_out.append({"c": current_chapter_num, "verses": current_verses})
            osisID = elem.get("osisID", "")
            # e.g. "Gen.1"
            parts = osisID.split(".")
            current_chapter_num = int(parts[-1]) if parts[-1].isdigit() else None
            current_verses = []

        elif tag == "verse":
            osisID = elem.get("osisID", "")
            # e.g. "Gen.1.1"
            parts = osisID.split(".")
            if len(parts) >= 3 and parts[-1].isdigit():
                verse_num = int(parts[-1])
            else:
                continue

            words_out = []
            word_index = 1
            for w in elem:
                wtag = w.tag.split("}")[-1] if "}" in w.tag else w.tag
                if wtag != "w":
                    continue
                original_text = (w.text or "").strip()
                if not original_text:
                    continue

                # Clean display text: remove cantillation for cleaner display
                # but keep niqqud (vowels)
                display_text = strip_cantillation(original_text)

                lemma_raw = w.get("lemma", "")
                morph_raw = w.get("morph", "")

                strong, lemma_display = clean_lemma_to_strong(lemma_raw)
                morph_desc = decode_morph(morph_raw)

                # Transliteration
                translit = transliterate_hebrew(display_text)

                words_out.append({
                    "index": word_index,
                    "original": display_text,
                    "transliteration": translit,
                    "translation": "",   # Spanish gloss: requires separate lexicon data
                    "strong": strong,
                    "lemma": lemma_display,
                    "morphology": morph_raw,
                    "morphologyDesc": morph_desc,
                })
                word_index += 1

            if words_out:
                current_verses.append({"v": verse_num, "words": words_out})

    # Flush last chapter
    if current_chapter_num is not None and current_verses:
        chapters_out.append({"c": current_chapter_num, "verses": current_verses})

    return {
        "name": en_name,
        "abbr": en_abbr,
        "lang": "he",
        "chapters": chapters_out,
    }


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "manantial-bible-converter/1.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()


def main():
    os.makedirs(OUT_DIR, exist_ok=True)

    target = sys.argv[1] if len(sys.argv) > 1 else None

    success = 0
    errors = []

    for oshb_abbr, slug, en_name, en_abbr in BOOK_MAP:
        if target and slug != target:
            continue

        out_path = os.path.join(OUT_DIR, f"{slug}.json")
        url = f"{BASE_URL}{oshb_abbr}.xml"

        print(f"  {oshb_abbr:6} → {slug:20}", end=" ", flush=True)
        try:
            xml_bytes = fetch(url)
            book_data = parse_oshb_book(xml_bytes, oshb_abbr, en_name, en_abbr)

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
