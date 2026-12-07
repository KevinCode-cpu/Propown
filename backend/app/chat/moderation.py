import json
import re
import unicodedata
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from itertools import groupby
from pathlib import Path

from fastapi import HTTPException

from .contact_signals import (
    arithmetic_digits, decode_cue, decode_escapes, encoded_payloads,
    has_context, has_reference, has_substituted_number, reverse_cue,
)

rules = json.loads(Path(__file__).with_name("contact-rules.json").read_text(encoding="utf-8"))
HISTORY_LIMIT = rules["history_limit"]
HISTORY_MINUTES = rules["history_minutes"]
_digits = {word for language in rules["digit_words"] for word in language.split()}
_digits.update(rules["cldr"]["digits"])
_pairs = set(rules["two_digit_words"].split()) | set(rules["cldr"]["pairs"])
_tens = set(rules["tens_words"].split())
_tens_units = set(rules["tens_units"].split())
_compound_tens = {word: set(units) for word, units in rules["cldr"]["tens_units"].items()}
_joiners = set(rules["joiners"].split())
_repeats = rules["repeat_words"]
_cues = tuple(rules["contact_cues"])
_continuations = set(rules["continuation_cues"])
_compact_script = re.compile(r"[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+")
_compact_parts = {
    word: 1 if word in _digits else 2
    for word in _digits | _pairs if _compact_script.fullmatch(word)
}
_compact_max = max(map(len, _compact_parts), default=0)
_cyrillic = re.compile(r"[а-яё]")
_latin = re.compile(r"[a-z]")
_lookalikes = str.maketrans(rules["cyrillic_lookalikes"])

_amount = re.compile(
    r"(?:[₹$€£]|\b(?:rs\.?|inr|price(?:\s+is)?|budget(?:\s+is)?|offer(?:\s+of)?))"
    r"\s*[:=]?\s*([0-9]+(?:[,.][0-9]+)*)"
)
_grouped_amount = re.compile(
    r"(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,2}(?:,[0-9]{2})+,[0-9]{3})(?:\.[0-9]{1,2})?"
)
_clock = re.compile(r"(?:[01]?[0-9]|2[0-3]):[0-5][0-9]")
_compound_separator = re.compile(r"[\s-]*")


@dataclass(frozen=True)
class NumberRun:
    count: int
    start: int
    end: int


def _normalize(text: str) -> str:
    return "".join(
        str(unicodedata.decimal(char)) if char.isdecimal() else char
        for char in unicodedata.normalize("NFKC", text).lower()
        if unicodedata.category(char) != "Cf"
        and char not in "\u0301\u034f\u0640\u20e3"
        and not "\u064b" <= char <= "\u065f"
        and not "\ufe00" <= char <= "\ufe0f"
        and not "\U000e0100" <= char <= "\U000e01ef"
    )


def _tokens(text: str) -> Iterator[tuple[str, int, int]]:
    def kind(entry: tuple[int, str]) -> str:
        char = entry[1]
        if "0" <= char <= "9":
            return "digit"
        category = unicodedata.category(char)
        return "word" if category[0] in "LM" else "separator"

    for category, group in groupby(enumerate(text), key=kind):
        if category == "separator":
            continue
        letters = list(group)
        start, end = letters[0][0], letters[-1][0] + 1
        yield text[start:end], start, end


def _numeric_word(word: str) -> str:
    # Fold lookalikes only inside mixed-script tokens to preserve ordinary words.
    return word.translate(_lookalikes) if _cyrillic.search(word) and _latin.search(word) else word


def _compact_count(word: str) -> int:
    if not _compact_script.fullmatch(word):
        return 0
    # Only count fully parsed runs. Prefer the fewest digits for ambiguous splits.
    lengths = [0] + [None] * len(word)
    for start in range(len(word)):
        if lengths[start] is None:
            continue
        for end in range(start + 1, min(len(word), start + _compact_max) + 1):
            count = _compact_parts.get(word[start:end])
            if count:
                candidate = lengths[start] + count
                if lengths[end] is None or candidate < lengths[end]:
                    lengths[end] = candidate
    return lengths[-1] or 0


def _number_runs(text: str) -> Iterator[NumberRun]:
    tokens = list(_tokens(text))
    count = start = end = 0
    repeat, repeat_start = 1, 0
    skip = False
    for index, (word, left, right) in enumerate(tokens):
        if skip:
            skip = False
            continue
        word = _numeric_word(word)
        if word in _repeats:
            repeat, repeat_start = _repeats[word], left
            continue
        if word in _joiners and count:
            continue
        if word[0].isascii() and word[0].isdigit():
            size = len(word)
        elif word in _digits:
            size = 1
        elif word in _pairs or word in _tens:
            size = 2
            units = _tens_units if word in _tens else _compound_tens.get(word, ())
            if units and index + 1 < len(tokens):
                following, next_left, next_right = tokens[index + 1]
                if _numeric_word(following) in units and _compound_separator.fullmatch(text[right:next_left]):
                    right, skip = next_right, True
        else:
            size = _compact_count(word)
        if not size:
            if count:
                yield NumberRun(count, start, end)
            count, repeat = 0, 1
            continue

        if not count:
            start = repeat_start if repeat != 1 else left
        count += repeat if size == 1 else size
        end, repeat = right, 1
    if count:
        yield NumberRun(count, start, end)


def _words(text: str) -> str:
    return " ".join(word for word, _, _ in _tokens(text))


def _contact_cue(text: str) -> bool:
    return any(text == cue or text.endswith(f" {cue}") for cue in _cues)


def _mask_amounts(text: str) -> str:
    def mask(match: re.Match[str]) -> str:
        value = match[1]
        if sum(char.isdigit() for char in value) >= 10 and not _grouped_amount.fullmatch(value):
            return match[0]
        return " amount "

    return _amount.sub(mask, text)


def _fragment(text: str, runs: list[NumberRun]) -> int:
    if len(runs) != 1:
        return 0
    number = runs[0]
    prefix = _words(text[:number.start])
    if prefix and prefix not in _continuations and not _contact_cue(prefix):
        return 0
    if _words(text[number.end:]) or _clock.fullmatch(text[number.start:number.end]):
        return 0
    return number.count


def _explicit_number(normalized: str) -> bool:
    for number in _number_runs(normalized):
        if (
            number.count >= 4
            and _contact_cue(_words(normalized[max(0, number.start - 100):number.start]))
            and not _clock.fullmatch(normalized[number.start:number.end])
        ):
            return True
    return False


def _number_content(normalized: str, history: list[str]) -> bool:
    neutral = _mask_amounts(normalized)
    runs = list(_number_runs(neutral))
    if any(number.count >= 10 for number in runs):
        return True
    if _explicit_number(normalized):
        return True
    words = f" {_words(normalized)} "
    cue = bool(decode_cue.search(words)) or any(f" {entry} " in words for entry in _cues)
    if has_substituted_number(neutral, cue):
        return True
    count = _fragment(neutral, runs)
    arithmetic = arithmetic_digits(neutral)
    if arithmetic != neutral:
        reduced = list(_number_runs(arithmetic))
        if any(number.count >= 10 for number in reduced) or _explicit_number(arithmetic):
            return True
        count = max(count, _fragment(arithmetic, reduced))
    if not count:
        return False
    for previous in history:
        if _contact_cue(_words(previous)):
            return count >= 4
        masked = _mask_amounts(previous)
        reduced = arithmetic_digits(masked)
        fragment = max(_fragment(masked, list(_number_runs(masked))), _fragment(reduced, list(_number_runs(reduced))))
        if not fragment:
            break
        count += fragment
        if count >= 10:
            return True
    return False


def contains_contact(
    text: str, recent: Iterable[str] = (), *, profile_name: str = "", include_context: bool = True,
) -> bool:
    # Recent messages here are from this sender, newest first.
    escaped = decode_escapes(text)
    normalized = _normalize(escaped)
    history = [_normalize(decode_escapes(message)) for message in recent]
    profile_words = _words(_normalize(profile_name))
    if (has_reference(normalized) or (include_context and has_context(normalized, profile_words, _words))
            or _number_content(normalized, history)):
        return True

    # Join only short neighboring fragments for email, links and handoffs.
    combined = normalized
    previous_text = ""
    for previous in history[:5]:
        if len(previous) > 240 or len(combined) > 600:
            break
        combined = f"{previous}\n{combined}"
        previous_text = f"{previous}\n{previous_text}" if previous_text else previous
        if has_reference(combined) and not has_reference(previous_text):
            return True
        if (include_context and has_context(combined, profile_words, _words)
                and not has_context(previous_text, profile_words, _words)):
            return True

    cues = _words(" ".join([normalized, *history[:1]]))
    if reverse_cue.search(cues) and has_reference(normalized[::-1]):
        return True
    for payload in encoded_payloads(escaped, rot13=bool(decode_cue.search(cues))):
        if payload is None:
            return True
        candidate = _normalize(decode_escapes(payload))
        if (has_reference(candidate) or (include_context and has_context(candidate, profile_words, _words))
                or _number_content(candidate, [])):
            return True
    return False


def check_message(text: str, recent: Iterable[str] = (), *, profile_name: str = "") -> None:
    if contains_contact(text, recent, profile_name=profile_name):
        raise HTTPException(422, "Contact details and external links are restricted in this conversation.")
