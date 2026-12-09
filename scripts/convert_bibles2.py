#!/usr/bin/env python3
"""Download and convert Bible data to internal JSON format - v2."""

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

HE_NAMES = {
    1: ("בְּרֵאשִׁית", "בר"), 2: ("שְׁמוֹת", "שמ"), 3: ("וַיִּקְרָא", "ויק"),
    4: ("בְּמִדְבַּר", "במ"), 5: ("דְּבָרִים", "דב"), 6: ("יְהוֹשֻׁעַ", "יהו"),
    7: ("שׁוֹפְטִים", "שפ"), 8: ("רוּת", "רות"), 9: ("שְׁמוּאֵל א", "שמא"),
    10: ("שְׁמוּאֵל ב", "שמב"), 11: ("מְלָכִים א", "מלא"), 12: ("מְלָכִים ב", "מלב"),
    13: ("דִּבְרֵי הַיָּמִים א", "דהא"), 14: ("דִּבְרֵי הַיָּמִים ב", "דהב"),
    15: ("עֶזְרָא", "עז"), 16: ("נְחֶמְיָה", "נח"), 17: ("אֶסְתֵּר", "אס"),
    18: ("אִיּוֹב", "איו"), 19: ("תְּהִלִּים", "תה"), 20: ("מִשְׁלֵי", "מש"),
    21: ("קֹהֶלֶת", "קה"), 22: ("שִׁיר הַשִּׁירִים", "שיר"), 23: ("יְשַׁעְיָהוּ", "יש"),
    24: ("יִרְמְיָהוּ", "יר"), 25: ("אֵיכָה", "אי"), 26: ("יְחֶזְקֵאל", "יח"),
    27: ("דָּנִיֵּאל", "דנ"), 28: ("הוֹשֵׁעַ", "הו"), 29: ("יוֹאֵל", "יו"),
    30: ("עָמוֹס", "עמ"), 31: ("עֹבַדְיָה", "עב"), 32: ("יוֹנָה", "יונ"),
    33: ("מִיכָה", "מי"), 34: ("נַחוּם", "נח"), 35: ("חֲבַקּוּק", "חב"),
    36: ("צְפַנְיָה", "צפ"), 37: ("חַגַּי", "חג"), 38: ("זְכַרְיָה", "זכ"),
    39: ("מַלְאָכִי", "מל"),
}

EL_NAMES = {
    40: ("Κατὰ Ματθαῖον", "Ματθ"), 41: ("Κατὰ Μᾶρκον", "Μαρκ"),
    42: ("Κατὰ Λουκᾶν", "Λουκ"), 43: ("Κατὰ Ἰωάννην", "Ιωαν"),
    44: ("Πράξεις Ἀποστόλων", "Πραξ"), 45: ("Πρὸς Ῥωμαίους", "Ρωμ"),
    46: ("Πρὸς Κορινθίους Αʹ", "Αʹ Κορ"), 47: ("Πρὸς Κορινθίους Βʹ", "Βʹ Κορ"),
    48: ("Πρὸς Γαλάτας", "Γαλ"), 49: ("Πρὸς Ἐφεσίους", "Εφε"),
    50: ("Πρὸς Φιλιππησίους", "Φιλ"), 51: ("Πρὸς Κολοσσαεῖς", "Κολ"),
    52: ("Πρὸς Θεσσαλονικεῖς Αʹ", "Αʹ Θεσ"), 53: ("Πρὸς Θεσσαλονικεῖς Βʹ", "Βʹ Θεσ"),
    54: ("Πρὸς Τιμόθεον Αʹ", "Αʹ Τιμ"), 55: ("Πρὸς Τιμόθεον Βʹ", "Βʹ Τιμ"),
    56: ("Πρὸς Τίτον", "Τιτ"), 57: ("Πρὸς Φιλήμονα", "Φλμ"),
    58: ("Πρὸς Ἑβραίους", "Εβρ"), 59: ("Ἰακώβου", "Ιακ"),
    60: ("Πέτρου Αʹ", "Αʹ Πετ"), 61: ("Πέτρου Βʹ", "Βʹ Πετ"),
    62: ("Ἰωάννου Αʹ", "Αʹ Ιωα"), 63: ("Ἰωάννου Βʹ", "Βʹ Ιωα"),
    64: ("Ἰωάννου Γʹ", "Γʹ Ιωα"), 65: ("Ἰούδα", "Ιουδ"),
    66: ("Ἀποκάλυψις Ἰωάννου", "Αποκ"),
}

NT_IDS = set(range(40, 67))
OT_IDS = set(range(1, 40))


def fetch_url(url, timeout=120):
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read()
    except Exception as e:
        print(f"  Fetch error {url}: {e}", file=sys.stderr)
        return None


def fetch_json(url):
    data = fetch_url(url)
    if data is None:
        return None
    # Strip BOM if present
    if data.startswith(b'\xef\xbb\xbf'):
        data = data[3:]
    try:
        return json.loads(data)
    except Exception as e:
        print(f"  JSON parse error from {url}: {e}", file=sys.stderr)
        return None


def write_book(out_dir, slug, name, abbr, chapters_data):
    obj = {"name": name, "abbr": abbr, "chapters": chapters_data}
    path = os.path.join(out_dir, f"{slug}.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))


def convert_scrollmapper_new(data, out_dir, book_ids=None, name_map=None):
    """Convert new scrollmapper formats/json format: {translation, books:[{name,chapters:[{chapter,verses:[{verse,text}]}]}]}"""
    books = data.get("books", [])
    count = 0
    for i, book in enumerate(books):
        bid = i + 1
        if book_ids and bid not in book_ids:
            continue
        slug = SLUGS[bid - 1]
        if name_map:
            name, abbr = name_map.get(bid, (book.get("name", f"Book{bid}"), f"B{bid}"))
        else:
            name, abbr = EN_NAMES[bid]
        chapters_data = []
        for ch_obj in book.get("chapters", []):
            ch_num = int(ch_obj["chapter"])
            verses = []
            for v_obj in ch_obj.get("verses", []):
                text = v_obj.get("text", "").strip()
                verses.append({"v": int(v_obj["verse"]), "t": text})
            chapters_data.append({"c": ch_num, "verses": verses})
        write_book(out_dir, slug, name, abbr, chapters_data)
        count += 1
    return count


# ============================================================
# KJV from aruljohn/Bible-kjv
# ============================================================
# Correct filename mapping - 'SongofSolomon.json' (lowercase 'o')
KJV_FILE_NAMES = [
    "Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy",
    "Joshua", "Judges", "Ruth", "1Samuel", "2Samuel",
    "1Kings", "2Kings", "1Chronicles", "2Chronicles", "Ezra",
    "Nehemiah", "Esther", "Job", "Psalms", "Proverbs",
    "Ecclesiastes", "SongofSolomon", "Isaiah", "Jeremiah", "Lamentations",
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


def download_scrollmapper_new(version, file_code, out_dir, book_ids=None, name_map=None):
    """Download from new scrollmapper formats/json/XXX.json"""
    url = f"https://raw.githubusercontent.com/scrollmapper/bible_databases/master/formats/json/{file_code}.json"
    print(f"  Fetching {url}...")
    data = fetch_json(url)
    if not data or "books" not in data:
        print(f"{version}: FAILED - no valid data", file=sys.stderr)
        return 0
    count = convert_scrollmapper_new(data, out_dir, book_ids=book_ids, name_map=name_map)
    print(f"{version}: {count} books written")
    return count


def download_bibleapi_asv():
    """bibleapi format: {resultset:{row:[{field:[encoded_id, book_id, chapter, verse, text]}]}}"""
    out_dir = f"{BASE_DIR}/en/asv"
    url = "https://raw.githubusercontent.com/bibleapi/bibleapi-bibles-json/master/asv.json"
    print(f"  Fetching {url}...")
    data = fetch_json(url)
    if not data or "resultset" not in data:
        print("ASV: FAILED", file=sys.stderr)
        return 0
    rows = data["resultset"]["row"]
    books = {}
    for row in rows:
        fields = row["field"]
        bid = int(fields[1])
        ch = int(fields[2])
        vs = int(fields[3])
        text = fields[4].strip()
        if bid not in books:
            books[bid] = {}
        if ch not in books[bid]:
            books[bid][ch] = []
        books[bid][ch].append({"v": vs, "t": text})
    count = 0
    for bid in sorted(books.keys()):
        slug = SLUGS[bid - 1]
        name, abbr = EN_NAMES[bid]
        chapters_data = [{"c": ch, "verses": books[bid][ch]} for ch in sorted(books[bid])]
        write_book(out_dir, slug, name, abbr, chapters_data)
        count += 1
    print(f"ASV: {count} books written")
    return count


def main():
    results = {}

    print("=" * 60)
    print("Downloading KJV (aruljohn/Bible-kjv)...")
    print("=" * 60)
    n = download_kjv()
    results["en/kjv"] = n

    print("\n" + "=" * 60)
    print("Downloading ASV (bibleapi)...")
    print("=" * 60)
    n = download_bibleapi_asv()
    results["en/asv"] = n

    print("\n" + "=" * 60)
    print("Downloading WEB (scrollmapper NHEB - New Heart English Bible)...")
    print("=" * 60)
    # WEB not available in any found source. Use NHEB which is derived from WEB
    n = download_scrollmapper_new("WEB", "NHEB", f"{BASE_DIR}/en/web")
    results["en/web"] = n

    print("\n" + "=" * 60)
    print("Downloading YLT (scrollmapper)...")
    print("=" * 60)
    n = download_scrollmapper_new("YLT", "YLT", f"{BASE_DIR}/en/ylt")
    results["en/ylt"] = n

    print("\n" + "=" * 60)
    print("Downloading Darby (scrollmapper)...")
    print("=" * 60)
    n = download_scrollmapper_new("Darby", "Darby", f"{BASE_DIR}/en/darby")
    results["en/darby"] = n

    print("\n" + "=" * 60)
    print("Downloading WLC Hebrew (scrollmapper)...")
    print("=" * 60)
    n = download_scrollmapper_new("WLC", "WLC", f"{BASE_DIR}/he/wlc",
                                   book_ids=OT_IDS, name_map=HE_NAMES)
    results["he/wlc"] = n

    print("\n" + "=" * 60)
    print("Downloading TR Greek NT (scrollmapper)...")
    print("=" * 60)
    n = download_scrollmapper_new("TR", "TR", f"{BASE_DIR}/el/tr",
                                   book_ids=NT_IDS, name_map=EL_NAMES)
    results["el/tr"] = n

    print("\n" + "=" * 60)
    print("Downloading SBLGNT - searching for source...")
    print("=" * 60)
    # Try morphgnt sblgnt repo - word-per-line format
    # Try ebible format
    sblgnt_urls = [
        "https://raw.githubusercontent.com/scrollmapper/bible_databases/master/formats/json/SBLGNT.json",
        "https://raw.githubusercontent.com/openbible-io/sblgnt/master/sblgnt.json",
    ]
    sblgnt_found = False
    for url in sblgnt_urls:
        data = fetch_json(url)
        if data and "books" in data:
            count = convert_scrollmapper_new(data, f"{BASE_DIR}/el/sblgnt",
                                              book_ids=NT_IDS, name_map=EL_NAMES)
            if count > 0:
                print(f"SBLGNT: {count} books written from {url}")
                results["el/sblgnt"] = count
                sblgnt_found = True
                break
    if not sblgnt_found:
        print("SBLGNT: Not found in any tried source - skipping")
        results["el/sblgnt"] = 0

    # Final count check
    print("\n" + "=" * 60)
    print("FINAL COUNTS:")
    print("=" * 60)
    expected = {
        "en/kjv": 66, "en/asv": 66, "en/web": 66, "en/ylt": 66, "en/darby": 66,
        "he/wlc": 39, "el/tr": 27, "el/sblgnt": 27
    }
    for vpath, exp in expected.items():
        path = f"{BASE_DIR}/{vpath}"
        if os.path.exists(path):
            count = len([f for f in os.listdir(path) if f.endswith(".json")])
            status = "OK" if count == exp else f"MISMATCH (expected {exp})"
            print(f"  {vpath}: {count} files - {status}")
        else:
            print(f"  {vpath}: directory missing!")

    return results


if __name__ == "__main__":
    main()
