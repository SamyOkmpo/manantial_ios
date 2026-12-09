#!/usr/bin/env python3
"""Download and convert Bible data to internal JSON format."""

import json
import os
import sys
import urllib.request
import urllib.error

BASE_DIR = "/home/user/manantial/src/data/bibles"

SLUGS = [
    "genesis", "exodo", "levitico", "numeros", "deuteronomio",
    "josue", "jueces", "rut", "1-samuel", "2-samuel",
    "1-reyes", "2-reyes", "1-cronicas", "2-cronicas", "esdras",
    "nehemias", "ester", "job", "salmos", "proverbios",
    "eclesiastes", "cantares", "isaias", "jeremias", "lamentaciones",
    "ezequiel", "daniel", "oseas", "joel", "amos",
    "abdias", "jonas", "miqueas", "nahum", "habacuc",
    "sofonias", "hageo", "zacarias", "malaquias",
    # NT
    "mateo", "marcos", "lucas", "juan", "hechos",
    "romanos", "1-corintios", "2-corintios", "galatas", "efesios",
    "filipenses", "colosenses", "1-tesalonicenses", "2-tesalonicenses", "1-timoteo",
    "2-timoteo", "tito", "filemon", "hebreos", "santiago",
    "1-pedro", "2-pedro", "1-juan", "2-juan", "3-juan",
    "judas", "apocalipsis"
]

EN_NAMES = {
    1: ("Genesis", "Gen"), 2: ("Exodus", "Exod"), 3: ("Leviticus", "Lev"),
    4: ("Numbers", "Num"), 5: ("Deuteronomy", "Deut"), 6: ("Joshua", "Josh"),
    7: ("Judges", "Judg"), 8: ("Ruth", "Ruth"), 9: ("1 Samuel", "1Sam"),
    10: ("2 Samuel", "2Sam"), 11: ("1 Kings", "1Kgs"), 12: ("2 Kings", "2Kgs"),
    13: ("1 Chronicles", "1Chr"), 14: ("2 Chronicles", "2Chr"), 15: ("Ezra", "Ezra"),
    16: ("Nehemiah", "Neh"), 17: ("Esther", "Esth"), 18: ("Job", "Job"),
    19: ("Psalms", "Ps"), 20: ("Proverbs", "Prov"), 21: ("Ecclesiastes", "Eccl"),
    22: ("Song of Solomon", "Song"), 23: ("Isaiah", "Isa"), 24: ("Jeremiah", "Jer"),
    25: ("Lamentations", "Lam"), 26: ("Ezekiel", "Ezek"), 27: ("Daniel", "Dan"),
    28: ("Hosea", "Hos"), 29: ("Joel", "Joel"), 30: ("Amos", "Amos"),
    31: ("Obadiah", "Obad"), 32: ("Jonah", "Jonah"), 33: ("Micah", "Mic"),
    34: ("Nahum", "Nah"), 35: ("Habakkuk", "Hab"), 36: ("Zephaniah", "Zeph"),
    37: ("Haggai", "Hag"), 38: ("Zechariah", "Zech"), 39: ("Malachi", "Mal"),
    40: ("Matthew", "Matt"), 41: ("Mark", "Mark"), 42: ("Luke", "Luke"),
    43: ("John", "John"), 44: ("Acts", "Acts"), 45: ("Romans", "Rom"),
    46: ("1 Corinthians", "1Cor"), 47: ("2 Corinthians", "2Cor"), 48: ("Galatians", "Gal"),
    49: ("Ephesians", "Eph"), 50: ("Philippians", "Phil"), 51: ("Colossians", "Col"),
    52: ("1 Thessalonians", "1Thess"), 53: ("2 Thessalonians", "2Thess"), 54: ("1 Timothy", "1Tim"),
    55: ("2 Timothy", "2Tim"), 56: ("Titus", "Titus"), 57: ("Philemon", "Phlm"),
    58: ("Hebrews", "Heb"), 59: ("James", "Jas"), 60: ("1 Peter", "1Pet"),
    61: ("2 Peter", "2Pet"), 62: ("1 John", "1John"), 63: ("2 John", "2John"),
    64: ("3 John", "3John"), 65: ("Jude", "Jude"), 66: ("Revelation", "Rev"),
}


def fetch_url(url, timeout=60):
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read()
    except Exception as e:
        return None


def fetch_json(url):
    data = fetch_url(url)
    if data is None:
        return None
    try:
        return json.loads(data)
    except Exception as e:
        print(f"  JSON parse error from {url}: {e}", file=sys.stderr)
        return None


def write_book(out_dir, slug, name, abbr, chapters_data):
    """chapters_data: list of {c: int, verses: [{v, t}]}"""
    obj = {"name": name, "abbr": abbr, "chapters": chapters_data}
    path = os.path.join(out_dir, f"{slug}.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))


def convert_scrollmapper_flat(data, out_dir, book_ids=None, name_map=None):
    """Convert scrollmapper flat t_XXX.json format."""
    rows = data["resultset"]["row"]
    books = {}
    for row in rows:
        fields = row["field"]
        bid = int(fields[0])
        ch = int(fields[1])
        vs = int(fields[2])
        text = fields[3]
        if book_ids and bid not in book_ids:
            continue
        if bid not in books:
            books[bid] = {}
        if ch not in books[bid]:
            books[bid][ch] = []
        books[bid][ch].append({"v": vs, "t": text})

    count = 0
    for bid in sorted(books.keys()):
        slug = SLUGS[bid - 1]
        if name_map:
            name, abbr = name_map.get(bid, (f"Book{bid}", f"B{bid}"))
        else:
            name, abbr = EN_NAMES[bid]
        chapters_data = []
        for ch in sorted(books[bid].keys()):
            chapters_data.append({"c": ch, "verses": books[bid][ch]})
        write_book(out_dir, slug, name, abbr, chapters_data)
        count += 1
    return count


def convert_thiagobodruk(data, out_dir, book_ids=None, name_map=None):
    """Convert thiagobodruk format: list of books."""
    count = 0
    for i, book in enumerate(data):
        bid = i + 1
        if book_ids and bid not in book_ids:
            continue
        slug = SLUGS[bid - 1]
        if name_map:
            name, abbr = name_map.get(bid, (book.get("name", f"Book{bid}"), f"B{bid}"))
        else:
            name, abbr = EN_NAMES[bid]
        chapters_data = []
        for ci, chapter in enumerate(book.get("chapters", [])):
            ch_num = ci + 1
            verses = []
            for vi, verse_text in enumerate(chapter):
                verses.append({"v": vi + 1, "t": verse_text})
            chapters_data.append({"c": ch_num, "verses": verses})
        write_book(out_dir, slug, name, abbr, chapters_data)
        count += 1
    return count


# ============================================================
# KJV from aruljohn/Bible-kjv
# ============================================================
KJV_FILE_NAMES = [
    "Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy",
    "Joshua", "Judges", "Ruth", "1Samuel", "2Samuel",
    "1Kings", "2Kings", "1Chronicles", "2Chronicles", "Ezra",
    "Nehemiah", "Esther", "Job", "Psalms", "Proverbs",
    "Ecclesiastes", "SongOfSolomon", "Isaiah", "Jeremiah", "Lamentations",
    "Ezekiel", "Daniel", "Hosea", "Joel", "Amos",
    "Obadiah", "Jonah", "Micah", "Nahum", "Habakkuk",
    "Zephaniah", "Haggai", "Zechariah", "Malachi",
    "Matthew", "Mark", "Luke", "John", "Acts",
    "Romans", "1Corinthians", "2Corinthians", "Galatians", "Ephesians",
    "Philippians", "Colossians", "1Thessalonians", "2Thessalonians", "1Timothy",
    "2Timothy", "Titus", "Philemon", "Hebrews", "James",
    "1Peter", "2Peter", "1John", "2John", "3John",
    "Jude", "Revelation"
]

def download_kjv():
    out_dir = f"{BASE_DIR}/en/kjv"
    base_url = "https://raw.githubusercontent.com/aruljohn/Bible-kjv/master/"
    count = 0
    failed = []
    for i, fname in enumerate(KJV_FILE_NAMES):
        bid = i + 1
        slug = SLUGS[bid - 1]
        url = f"{base_url}{fname}.json"
        data = fetch_json(url)
        if data is None:
            print(f"  KJV: FAILED {fname}", file=sys.stderr)
            failed.append(fname)
            continue
        name, abbr = EN_NAMES[bid]
        chapters_data = []
        for ch_obj in data.get("chapters", []):
            ch_num = int(ch_obj["chapter"])
            verses = []
            for v_obj in ch_obj.get("verses", []):
                verses.append({"v": int(v_obj["verse"]), "t": v_obj["text"]})
            chapters_data.append({"c": ch_num, "verses": verses})
        write_book(out_dir, slug, name, abbr, chapters_data)
        count += 1
        if count % 10 == 0:
            print(f"  KJV: {count} books done...")
    print(f"KJV: {count} books written, {len(failed)} failed")
    if failed:
        print(f"  Failed: {failed}")
    return count


# ============================================================
# Scrollmapper flat versions: ASV, WEB, YLT, Darby, WLC
# ============================================================
def download_scrollmapper_flat(version, url_key, out_dir, book_ids=None, name_map=None, alt_url=None):
    urls = [
        f"https://raw.githubusercontent.com/scrollmapper/bible_databases/master/json/t_{url_key}.json",
    ]
    if alt_url:
        urls.append(alt_url)

    for url in urls:
        print(f"  Trying {url}...")
        data = fetch_json(url)
        if data and "resultset" in data:
            count = convert_scrollmapper_flat(data, out_dir, book_ids=book_ids, name_map=name_map)
            print(f"{version}: {count} books written from {url}")
            return count
        elif data:
            # Maybe thiagobodruk format (list)
            if isinstance(data, list):
                count = convert_thiagobodruk(data, out_dir, book_ids=book_ids, name_map=name_map)
                print(f"{version}: {count} books written (thiagobodruk format) from {url}")
                return count
    print(f"{version}: FAILED - no valid data found", file=sys.stderr)
    return 0


# ============================================================
# WLC Hebrew names
# ============================================================
HE_NAMES = {
    1: ("בְּרֵאשִׁית", "בר"),
    2: ("שְׁמוֹת", "שמ"),
    3: ("וַיִּקְרָא", "ויק"),
    4: ("בְּמִדְבַּר", "במ"),
    5: ("דְּבָרִים", "דב"),
    6: ("יְהוֹשֻׁעַ", "יה"),
    7: ("שׁוֹפְטִים", "שפ"),
    8: ("רוּת", "רות"),
    9: ("שְׁמוּאֵל א", "שמא"),
    10: ("שְׁמוּאֵל ב", "שמב"),
    11: ("מְלָכִים א", "מלא"),
    12: ("מְלָכִים ב", "מלב"),
    13: ("דִּבְרֵי הַיָּמִים א", "דהא"),
    14: ("דִּבְרֵי הַיָּמִים ב", "דהב"),
    15: ("עֶזְרָא", "עז"),
    16: ("נְחֶמְיָה", "נח"),
    17: ("אֶסְתֵּר", "אס"),
    18: ("אִיּוֹב", "איו"),
    19: ("תְּהִלִּים", "תה"),
    20: ("מִשְׁלֵי", "מש"),
    21: ("קֹהֶלֶת", "קה"),
    22: ("שִׁיר הַשִּׁירִים", "שיר"),
    23: ("יְשַׁעְיָהוּ", "יש"),
    24: ("יִרְמְיָהוּ", "יר"),
    25: ("אֵיכָה", "אי"),
    26: ("יְחֶזְקֵאל", "יח"),
    27: ("דָּנִיֵּאל", "דנ"),
    28: ("הוֹשֵׁעַ", "הו"),
    29: ("יוֹאֵל", "יו"),
    30: ("עָמוֹס", "עמ"),
    31: ("עֹבַדְיָה", "עב"),
    32: ("יוֹנָה", "יונ"),
    33: ("מִיכָה", "מי"),
    34: ("נַחוּם", "נח"),
    35: ("חֲבַקּוּק", "חב"),
    36: ("צְפַנְיָה", "צפ"),
    37: ("חַגַּי", "חג"),
    38: ("זְכַרְיָה", "זכ"),
    39: ("מַלְאָכִי", "מל"),
}

# Greek NT names
EL_NAMES = {
    40: ("Κατὰ Ματθαῖον", "Ματθ"),
    41: ("Κατὰ Μᾶρκον", "Μαρκ"),
    42: ("Κατὰ Λουκᾶν", "Λουκ"),
    43: ("Κατὰ Ἰωάννην", "Ιωαν"),
    44: ("Πράξεις Ἀποστόλων", "Πραξ"),
    45: ("Πρὸς Ῥωμαίους", "Ρωμ"),
    46: ("Πρὸς Κορινθίους Αʹ", "Αʹ Κορ"),
    47: ("Πρὸς Κορινθίους Βʹ", "Βʹ Κορ"),
    48: ("Πρὸς Γαλάτας", "Γαλ"),
    49: ("Πρὸς Ἐφεσίους", "Εφε"),
    50: ("Πρὸς Φιλιππησίους", "Φιλ"),
    51: ("Πρὸς Κολοσσαεῖς", "Κολ"),
    52: ("Πρὸς Θεσσαλονικεῖς Αʹ", "Αʹ Θεσ"),
    53: ("Πρὸς Θεσσαλονικεῖς Βʹ", "Βʹ Θεσ"),
    54: ("Πρὸς Τιμόθεον Αʹ", "Αʹ Τιμ"),
    55: ("Πρὸς Τιμόθεον Βʹ", "Βʹ Τιμ"),
    56: ("Πρὸς Τίτον", "Τιτ"),
    57: ("Πρὸς Φιλήμονα", "Φλμ"),
    58: ("Πρὸς Ἑβραίους", "Εβρ"),
    59: ("Ἰακώβου", "Ιακ"),
    60: ("Πέτρου Αʹ", "Αʹ Πετ"),
    61: ("Πέτρου Βʹ", "Βʹ Πετ"),
    62: ("Ἰωάννου Αʹ", "Αʹ Ιωα"),
    63: ("Ἰωάννου Βʹ", "Βʹ Ιωα"),
    64: ("Ἰωάννου Γʹ", "Γʹ Ιωα"),
    65: ("Ἰούδα", "Ιουδ"),
    66: ("Ἀποκάλυψις Ἰωάννου", "Αποκ"),
}

NT_IDS = set(range(40, 67))
OT_IDS = set(range(1, 40))


def main():
    print("=" * 60)
    print("Downloading KJV...")
    print("=" * 60)
    download_kjv()

    print("\n" + "=" * 60)
    print("Downloading ASV...")
    print("=" * 60)
    download_scrollmapper_flat(
        "ASV", "asv", f"{BASE_DIR}/en/asv",
        alt_url="https://raw.githubusercontent.com/thiagobodruk/bible/master/json/en_bbe.json"
    )
    # Try actual ASV
    asv_url = "https://raw.githubusercontent.com/thiagobodruk/bible/master/json/en_asv.json"
    data = fetch_json(asv_url)
    if data and isinstance(data, list) and len(data) == 66:
        count = convert_thiagobodruk(data, f"{BASE_DIR}/en/asv")
        print(f"ASV (thiagobodruk): {count} books written")
    else:
        # Already tried scrollmapper above
        pass

    print("\n" + "=" * 60)
    print("Downloading WEB...")
    print("=" * 60)
    web_url = "https://raw.githubusercontent.com/thiagobodruk/bible/master/json/en_web.json"
    data = fetch_json(web_url)
    if data and isinstance(data, list):
        count = convert_thiagobodruk(data, f"{BASE_DIR}/en/web")
        print(f"WEB (thiagobodruk): {count} books written")
    else:
        download_scrollmapper_flat("WEB", "web", f"{BASE_DIR}/en/web")

    print("\n" + "=" * 60)
    print("Downloading YLT...")
    print("=" * 60)
    ylt_url = "https://raw.githubusercontent.com/thiagobodruk/bible/master/json/en_ylt.json"
    data = fetch_json(ylt_url)
    if data and isinstance(data, list):
        count = convert_thiagobodruk(data, f"{BASE_DIR}/en/ylt")
        print(f"YLT (thiagobodruk): {count} books written")
    else:
        download_scrollmapper_flat("YLT", "ylt", f"{BASE_DIR}/en/ylt")

    print("\n" + "=" * 60)
    print("Downloading Darby...")
    print("=" * 60)
    dby_url = "https://raw.githubusercontent.com/thiagobodruk/bible/master/json/en_dby.json"
    data = fetch_json(dby_url)
    if data and isinstance(data, list):
        count = convert_thiagobodruk(data, f"{BASE_DIR}/en/darby")
        print(f"Darby (thiagobodruk): {count} books written")
    else:
        download_scrollmapper_flat("Darby", "dby", f"{BASE_DIR}/en/darby")

    print("\n" + "=" * 60)
    print("Downloading WLC (Hebrew)...")
    print("=" * 60)
    wlc_url = "https://raw.githubusercontent.com/thiagobodruk/bible/master/json/he_wlc.json"
    data = fetch_json(wlc_url)
    if data and isinstance(data, list):
        count = convert_thiagobodruk(data, f"{BASE_DIR}/he/wlc", book_ids=OT_IDS, name_map=HE_NAMES)
        print(f"WLC (thiagobodruk): {count} books written")
    else:
        download_scrollmapper_flat("WLC", "wlc", f"{BASE_DIR}/he/wlc",
                                   book_ids=OT_IDS, name_map=HE_NAMES)

    print("\n" + "=" * 60)
    print("Downloading TR (Greek NT)...")
    print("=" * 60)
    tr_url = "https://raw.githubusercontent.com/thiagobodruk/bible/master/json/el_tr.json"
    data = fetch_json(tr_url)
    if data and isinstance(data, list):
        # thiagobodruk may have only NT 27 books — need to figure out indexing
        if len(data) == 27:
            # NT only, books start at index 0 = Matthew (bid 40)
            count = 0
            for i, book in enumerate(data):
                bid = 40 + i
                slug = SLUGS[bid - 1]
                name, abbr = EL_NAMES[bid]
                chapters_data = []
                for ci, chapter in enumerate(book.get("chapters", [])):
                    verses = [{"v": vi + 1, "t": v} for vi, v in enumerate(chapter)]
                    chapters_data.append({"c": ci + 1, "verses": verses})
                write_book(f"{BASE_DIR}/el/tr", slug, name, abbr, chapters_data)
                count += 1
            print(f"TR (thiagobodruk NT-only): {count} books written")
        elif len(data) == 66:
            count = convert_thiagobodruk(data, f"{BASE_DIR}/el/tr", book_ids=NT_IDS, name_map=EL_NAMES)
            print(f"TR (thiagobodruk full): {count} books written")
    else:
        download_scrollmapper_flat("TR", "tr", f"{BASE_DIR}/el/tr",
                                   book_ids=NT_IDS, name_map=EL_NAMES)

    print("\n" + "=" * 60)
    print("Downloading SBLGNT (Greek NT)...")
    print("=" * 60)
    sblgnt_url = "https://raw.githubusercontent.com/thiagobodruk/bible/master/json/el_sblgnt.json"
    data = fetch_json(sblgnt_url)
    if data and isinstance(data, list):
        if len(data) == 27:
            count = 0
            for i, book in enumerate(data):
                bid = 40 + i
                slug = SLUGS[bid - 1]
                name, abbr = EL_NAMES[bid]
                chapters_data = []
                for ci, chapter in enumerate(book.get("chapters", [])):
                    verses = [{"v": vi + 1, "t": v} for vi, v in enumerate(chapter)]
                    chapters_data.append({"c": ci + 1, "verses": verses})
                write_book(f"{BASE_DIR}/el/sblgnt", slug, name, abbr, chapters_data)
                count += 1
            print(f"SBLGNT (thiagobodruk NT-only): {count} books written")
        elif len(data) == 66:
            count = convert_thiagobodruk(data, f"{BASE_DIR}/el/sblgnt", book_ids=NT_IDS, name_map=EL_NAMES)
            print(f"SBLGNT (thiagobodruk full): {count} books written")
    else:
        # Try scrollmapper
        download_scrollmapper_flat("SBLGNT", "sblgnt", f"{BASE_DIR}/el/sblgnt",
                                   book_ids=NT_IDS, name_map=EL_NAMES)

    # Final count check
    print("\n" + "=" * 60)
    print("FINAL COUNTS:")
    print("=" * 60)
    for version_path, expected in [
        ("en/kjv", 66), ("en/asv", 66), ("en/web", 66), ("en/ylt", 66), ("en/darby", 66),
        ("he/wlc", 39), ("el/tr", 27), ("el/sblgnt", 27)
    ]:
        path = f"{BASE_DIR}/{version_path}"
        if os.path.exists(path):
            count = len([f for f in os.listdir(path) if f.endswith(".json")])
            status = "OK" if count == expected else f"MISMATCH (expected {expected})"
            print(f"  {version_path}: {count} files - {status}")
        else:
            print(f"  {version_path}: directory missing!")


if __name__ == "__main__":
    main()
