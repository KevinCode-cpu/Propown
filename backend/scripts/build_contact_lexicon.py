"""Refresh the shared chat vocabulary from a downloaded Unicode CLDR core.zip."""

import argparse
import json
import re
import unicodedata
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
RULES = ROOT / "backend/app/chat/contact-rules.json"
LICENSES = (
    RULES.with_name("CLDR-LICENSE.txt"),
    ROOT / "frontend/public/third-party/cldr-license.txt",
)
RULESET = re.compile(r"(?m)^(%%?[\w-]+):\s*$")
ENTRY = re.compile(r"(?m)^\s*([0-9]+):\s*([^;\r\n]+);")
COMPACT_SCRIPT = re.compile(r"[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+")


def literal_word(rule):
    word = unicodedata.normalize("NFKC", rule.split("[", 1)[0].strip()).lower()
    if not word or not all(unicodedata.category(char)[0] in "LM" for char in word):
        return None
    if len(word) == 1 and not COMPACT_SCRIPT.fullmatch(word):
        return None
    return word


def locale_words(xml):
    parsed = ET.fromstring(xml)
    spellout = parsed.findtext("./rbnf/rulesetGrouping[@type='SpelloutRules']/rbnfRules") or ""
    parts = RULESET.split(spellout)
    words = {}
    compound_tens = set()
    for name, body in zip(parts[1::2], parts[2::2]):
        if not (name == "%spellout-numbering" or name.startswith("%spellout-cardinal")):
            continue
        for number, rule in ENTRY.findall(body):
            value = int(number)
            if value > 99:
                continue
            word = literal_word(rule)
            if word is None:
                continue
            if value < 10 and "[" in rule:
                continue
            words[word] = min(value, words.get(word, value))
            if 20 <= value <= 90 and value % 10 == 0 and re.fullmatch(r".+\[\s*(?:>>|→→)\]", rule):
                compound_tens.add(word)
    return words, compound_tens


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--release", required=True, help="CLDR release associated with the archive")
    options = parser.parse_args()
    digits, pairs, locales = set(), set(), []
    following_units = defaultdict(set)
    with ZipFile(options.archive) as archive:
        for name in sorted(archive.namelist()):
            if not name.startswith("common/rbnf/") or not name.endswith(".xml"):
                continue
            words, compound_tens = locale_words(archive.read(name))
            units = {word for word, value in words.items() if value < 10}
            if len(units) < 6:
                continue
            locales.append(Path(name).stem)
            digits.update(units)
            pairs.update(word for word, value in words.items() if value >= 10)
            for tens in compound_tens:
                following_units[tens].update(word for word, value in words.items() if 0 < value < 10)
        license_text = archive.read("LICENSE").decode("utf-8-sig")

    if "ru" not in locales or len(locales) < 50:
        raise ValueError("The archive is missing the expected Unicode spellout data.")
    config = json.loads(RULES.read_text(encoding="utf-8"))
    config["cldr"] = {
        "release": options.release,
        "locales": locales,
        "digits": sorted(digits),
        "pairs": sorted(pairs - digits),
        "tens_units": {word: sorted(units) for word, units in sorted(following_units.items())},
    }
    RULES.write_text(json.dumps(config, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    for path in LICENSES:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(license_text, encoding="utf-8")
    print(f"Imported single-digit spellings from {len(locales)} CLDR locale files.")


if __name__ == "__main__":
    main()
