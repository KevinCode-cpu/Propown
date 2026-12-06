import base64
import binascii
import json
import re
import unicodedata
from collections.abc import Callable, Iterator
from pathlib import Path
from urllib.parse import unquote

context = json.loads(Path(__file__).with_name("contact-context.json").read_text(encoding="utf-8"))
_suffixes = set(json.loads(Path(__file__).with_name("domain-suffixes.json").read_text(encoding="utf-8"))["suffixes"])


def _phrase(pattern: str) -> re.Pattern[str]:
    return re.compile(r"(?<![^ ])(?:" + pattern + r")(?![^ ])")


_handoffs = _phrase("|".join(context["handoffs"]).replace("{platform}", context["platforms"]))
_identity = _phrase("|".join(context["identity"]))
_meeting = _phrase(context["meeting_intent"])
_place = _phrase(context["meeting_place"])
_time = _phrase(context["meeting_time"])
_property_meeting = _phrase(context["property_meeting"])
reverse_cue = _phrase(context["reverse_cue"])
decode_cue = _phrase(context["decode_cue"])

_punctuation = str.maketrans("。｡∕⁄⧸\\", "··////")
_bracket_dot = re.compile(r"\s*[\[({]\s*(?:[.·]|" + context["dot_words"] + r")\s*[\])}]\s*")
_bracket_at = re.compile(r"\s*[\[({]\s*(?:@|" + context["at_words"] + r")\s*[\])}]\s*")
_spoken_dot = re.compile(r"\s+(?:" + context["dot_words"] + r")\s+|[ \t]+[.·][ \t]+")
_spoken_at = re.compile(r"\s+(?:" + context["at_words"] + r")\s+")
_split_punctuation = re.compile(r"[ \t]*\n[ \t]*(?=[./@·])|(?<=[./@·])[ \t]*\n[ \t]*")
_property_shorthand = re.compile(r"\b(?:(?:plot|survey|khasra|khata|parcel|ref)\.no|(?:sq|cu)\.in)(?=\s|[0-9]|$)")
_scheme = re.compile(
    r"(?<![\w-])(?:h(?:tt|xx)p\s*s?|ftp|sftp|www(?=\.)|mailto|tel|sms|whatsapp|tg|signal|discord)"
    r"(?:\s*(?::|colon)\s*(?:/\s*/|slash\s+slash)|(?<=www)\.|(?<=mailto)\s*:|"
    r"(?<=tel)\s*:|(?<=sms)\s*:)"
)
_label = r"[a-z0-9\u0080-\U0010ffff][a-z0-9\u0080-\U0010ffff-]{0,62}"
_domain = re.compile(rf"({_label})(?=\.({_label}))")
_email = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+", re.UNICODE)
_handle = re.compile(r"(?<!\w)@([\w.-]{2,})")
_bare_handle = re.compile(r"[^\W_]{2,}(?:_[^\W_]{2,})+")
_account_label = re.compile(
    r"(?<!\w)(?:(?:" + context["platform_labels"] + r")(?:\s+(?:name|id|username|handle|profile))?|"
    r"(?:my|our)\s+(?:full\s+name|real\s+name|user\s?name|handle|screen\s+name))\s*[:=]\s*[@\w]"
)
_sentence_break = re.compile(r"[!?;]+|\.(?=\s|$)")
_vcard_or_media = re.compile(
    r"\b(?:begin\s*:\s*vcard|mecard\s*:|data\s*:\s*(?:image|audio|video)/|"
    r"data\s*:\s*application/|geo\s*:\s*[-+]?\d|magnet\s*:\?)|"
    r"<\s*(?:img|svg|iframe|object|video|audio)\b"
)


def has_reference(text: str) -> bool:
    link = text.translate(_punctuation)
    link = _split_punctuation.sub("", link)
    link = _bracket_dot.sub(".", link)
    link = _bracket_at.sub("@", link)
    link = _spoken_dot.sub(".", link).replace("·", ".")
    link = _spoken_at.sub("@", link)
    if _scheme.search(link) or _vcard_or_media.search(link) or _account_label.search(link):
        return True
    link = _property_shorthand.sub(" ", link)
    if _email.search(link) or any(
        any(char.isalpha() or char == "_" for char in match[1]) for match in _handle.finditer(link)
    ):
        return True
    handle = link.strip().strip(".,!?():;[]")
    if _bare_handle.fullmatch(handle) and not handle.startswith(("plot_", "survey_", "khasra_", "khata_", "parcel_", "ref_")):
        return any(char.isalpha() for char in handle)
    domain_text = "".join(
        char if unicodedata.category(char)[0] in "LMN" or char in ".-" else " " for char in link
    )
    return any(suffix in _suffixes and (not label.isdecimal() or len(label) >= 4)
               for label, suffix in _domain.findall(domain_text))


def has_context(text: str, profile_words: str, words_only: Callable[[str], str]) -> bool:
    words = words_only(text)
    if profile_words and " " in profile_words and _phrase(re.escape(profile_words)).search(words):
        return True
    if _handoffs.search(words) or _identity.search(words):
        return True
    for clause in _sentence_break.split(text):
        words = words_only(clause)
        if _meeting.search(words) and _place.search(words) and _time.search(words) and not _property_meeting.search(words):
            return True
    return False


_glyphs = {char: str(value) for value, aliases in enumerate(context["letter_digits"].split("|")) for char in aliases}
_glyph_translation = str.maketrans(_glyphs)
_glyph_piece = r"[0-9" + "".join(_glyphs) + r"]+"
_glyph_run = re.compile(rf"(?<!\w){_glyph_piece}(?:[\s.,()+|!/@#_:-]+{_glyph_piece})*(?!\w)")


def has_substituted_number(text: str, cue: bool) -> bool:
    for match in _glyph_run.finditer(text):
        candidate = match[0].translate(_glyph_translation)
        if sum(char.isdigit() for char in candidate) < 10 or candidate == match[0]:
            continue
        pieces = re.findall(_glyph_piece, match[0])
        original_digits = sum(char.isdigit() for char in match[0])
        if cue or original_digits >= 4 or all(len(piece) == 1 for piece in pieces):
            return True
    return False


_operand_values = {
    alias: value for value, aliases in enumerate(context["arithmetic_digits"]) for alias in aliases.split()
}
_operand = r"(?:[0-9]{1,3}|" + "|".join(_operand_values) + r")"
_operator = r"(?:[+−–*/×✕✖÷-]|" + "|".join(context["arithmetic_words"]) + r")"
_expression = re.compile(rf"(?<!\w)({_operand})\s*({_operator})\s*({_operand})(?!\w)")


def arithmetic_digits(text: str) -> str:
    def replace(match: re.Match[str]) -> str:
        left, operator, right = match.groups()
        a = int(left) if left.isdecimal() else _operand_values[left]
        b = int(right) if right.isdecimal() else _operand_values[right]
        operator = context["arithmetic_words"].get(operator, operator)
        if operator == "+":
            result = a + b
        elif operator in "-−–":
            result = a - b
        elif operator in "*×✕✖":
            result = a * b
        elif b and a % b == 0:
            result = a // b
        else:
            return match[0]
        return f" {result} " if 0 <= result <= 9 else match[0]

    return _expression.sub(replace, text)


_percent = re.compile(r"(?:%[0-9a-fA-F]{2})+")
_entity = re.compile(r"&(?:#([0-9]{1,7})|#[xX]([0-9a-fA-F]{1,6})|(commat|period|colon|sol));", re.IGNORECASE)
_entities = {"commat": "@", "period": ".", "colon": ":", "sol": "/"}
_base64 = re.compile(r"(?<![\w+/-])[a-zA-Z0-9+/_-]{12,1024}={0,2}(?![\w+/=-])")
_hexadecimal = re.compile(r"(?<!\w)(?:0[xX])?(?:[0-9a-fA-F]{2}[ :-]?){6,128}(?!\w)")
_binary = re.compile(r"(?<!\w)(?:[01]{8}[ \t]?){6,128}(?!\w)")
_ascii_codes = re.compile(r"\bascii\b\s*[:=]?\s*((?:[0-9]{2,3}[ ,]+){5,127}[0-9]{2,3})(?!\d)", re.IGNORECASE)
_morse_digit = re.compile(r"(?<![.-])[.-]{5}(?![.-])")
_morse_digits = {code: str(digit) for digit, code in enumerate(
    ("-----", ".----", "..---", "...--", "....-", ".....", "-....", "--...", "---..", "----.")
)}
_rot13 = str.maketrans("abcdefghijklmnopqrstuvwxyz", "nopqrstuvwxyzabcdefghijklm")
_file_signatures = (
    b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff", b"GIF87a", b"GIF89a", b"%PDF-", b"PK\x03\x04",
    b"OggS", b"ID3",
)


def decode_escapes(text: str) -> str:
    def percent(match: re.Match[str]) -> str:
        try:
            return unquote(match[0], errors="strict")
        except UnicodeDecodeError:
            return match[0]

    def entity(match: re.Match[str]) -> str:
        decimal, hexadecimal, symbol = match.groups()
        if symbol:
            return _entities[symbol.lower()]
        point = int(decimal) if decimal else int(hexadecimal, 16)
        return chr(point) if 0 < point <= 0x10ffff and not 0xd800 <= point <= 0xdfff else match[0]

    for _ in range(2):
        decoded = _entity.sub(entity, _percent.sub(percent, text))
        if decoded == text:
            break
        text = decoded
    return text


def _encoded_bytes(text: str) -> Iterator[bytes]:
    for match in _base64.finditer(text):
        value = match[0].rstrip("=")
        if len(value) % 4 != 1:
            yield base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    for match in _hexadecimal.finditer(text):
        value = re.sub(r"[ :-]", "", re.sub(r"^0[xX]", "", match[0]))
        yield binascii.unhexlify(value)
    for match in _binary.finditer(text):
        yield bytes(int(octet, 2) for octet in re.findall(r"[01]{8}", match[0]))
    for match in _ascii_codes.finditer(text):
        codes = [int(value) for value in re.findall(r"[0-9]+", match[1])]
        if all(32 <= value <= 126 for value in codes):
            yield bytes(codes)


def encoded_payloads(text: str, *, rot13: bool) -> Iterator[str | None]:
    for payload in _encoded_bytes(text):
        if (payload.startswith(_file_signatures) or payload[4:8] == b"ftyp"
                or (payload.startswith(b"RIFF") and payload[8:12] in (b"WAVE", b"WEBP", b"AVI "))):
            yield None
            continue
        try:
            value = payload.decode("utf-8").strip()
        except UnicodeDecodeError:
            continue
        if value and all(char.isprintable() or char in "\r\n\t" for char in value):
            yield value
    morse = _morse_digit.sub(lambda match: _morse_digits.get(match[0], match[0]), text)
    if morse != text:
        yield morse
    if rot13:
        yield text.lower().translate(_rot13)
