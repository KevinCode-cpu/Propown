import rules from "../../../backend/app/chat/contact-rules.json";
import {
  arithmeticDigits,
  decodeCue,
  decodeEscapes,
  encodedPayloads,
  hasContext,
  hasReference,
  hasSubstitutedNumber,
  reverseCue,
} from "./contact-signals";

const digits = new Set([
  ...rules.digit_words.flatMap((language) => language.split(" ")),
  ...rules.cldr.digits,
]);
const pairs = new Set([...rules.two_digit_words.split(" "), ...rules.cldr.pairs]);
const tens = new Set(rules.tens_words.split(" "));
const tensUnits = new Set(rules.tens_units.split(" "));
const compoundTens = new Map(
  Object.entries(rules.cldr.tens_units).map(([word, units]) => [word, new Set(units)]),
);
const repeatWords = new Map(Object.entries(rules.repeat_words));
const joiners = new Set(rules.joiners.split(" "));
const continuations = new Set(rules.continuation_cues);
const compactScript =
  /^[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+$/u;
const compactParts = new Map<string, number>();
let compactMax = 0;
for (const word of [...digits, ...pairs]) {
  if (compactScript.test(word)) {
    compactParts.set(word, digits.has(word) ? 1 : 2);
    compactMax = Math.max(compactMax, word.length);
  }
}
const cyrillicLookalikes = new Map(Object.entries(rules.cyrillic_lookalikes));

const amount =
  /(?:[₹$€£]|\b(?:rs\.?|inr|price(?:\s+is)?|budget(?:\s+is)?|offer(?:\s+of)?))\s*[:=]?\s*([0-9]+(?:[,.][0-9]+)*)/g;
const groupedAmount =
  /^(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,2}(?:,[0-9]{2})+,[0-9]{3})(?:\.[0-9]{1,2})?$/;
const clock = /^(?:[01]?[0-9]|2[0-3]):[0-5][0-9]$/;

export const contactHistoryLimit = rules.history_limit;
export const contactHistoryAgeMs = rules.history_minutes * 60_000;

function normalize(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\p{Cf}|\u0301|\u034f|\u0640|[\u064b-\u065f]/gu, "")
    .replace(/\u20e3|[\ufe00-\ufe0f\u{e0100}-\u{e01ef}]/gu, "")
    .replace(/\p{Nd}+/gu, (run) => {
      // Unicode decimal digit sets are ordered from zero to nine.
      return Array.from(run, (digit) => {
        const codePoint = digit.codePointAt(0)!;
        let start = codePoint;
        while (/\p{Nd}/u.test(String.fromCodePoint(start - 1))) start--;
        return String((codePoint - start) % 10);
      }).join("");
    });
}

function tokens(text: string) {
  return Array.from(text.matchAll(/[0-9]+|[\p{L}\p{M}]+/gu), (match) => ({
    word: match[0],
    start: match.index,
    end: match.index + match[0].length,
  }));
}

type NumberRun = { count: number; start: number; end: number };

function numericWord(word: string) {
  return /[а-яё]/u.test(word) && /[a-z]/.test(word)
    ? word.replace(/[a-z]/g, (letter) => cyrillicLookalikes.get(letter) ?? letter)
    : word;
}

function compactCount(word: string) {
  if (!compactScript.test(word)) return 0;
  const lengths = [0, ...new Array<number>(word.length).fill(Infinity)];
  for (let start = 0; start < word.length; start++) {
    const length = lengths[start]!;
    if (!Number.isFinite(length)) continue;
    for (let end = start + 1; end <= Math.min(word.length, start + compactMax); end++) {
      const part = compactParts.get(word.slice(start, end));
      if (part) lengths[end] = Math.min(lengths[end]!, length + part);
    }
  }
  const result = lengths[word.length]!;
  return Number.isFinite(result) ? result : 0;
}

function numberRuns(text: string) {
  const words = tokens(text);
  const runs: NumberRun[] = [];
  let current: NumberRun | undefined;
  let repeat: { factor: number; start: number } | undefined;
  for (let index = 0; index < words.length; index++) {
    const token = words[index]!;
    const { start } = token;
    const word = numericWord(token.word);
    let end = token.end;
    const factor = repeatWords.get(word);
    if (factor) {
      repeat = { factor, start };
      continue;
    }
    if (joiners.has(word) && current) continue;
    let size = 0;
    if (/^[0-9]/.test(word)) size = word.length;
    else if (digits.has(word)) size = 1;
    else if (pairs.has(word) || tens.has(word)) {
      size = 2;
      const following = words[index + 1];
      const units = tens.has(word) ? tensUnits : compoundTens.get(word);
      if (
        following &&
        units?.has(numericWord(following.word)) &&
        /^[\s-]*$/.test(text.slice(end, following.start))
      ) {
        end = following.end;
        index++;
      }
    } else size = compactCount(word);

    if (!size) {
      if (current) runs.push(current);
      current = undefined;
      repeat = undefined;
      continue;
    }
    const count = size === 1 ? (repeat?.factor ?? 1) : size;
    current = {
      count: (current?.count ?? 0) + count,
      start: current?.start ?? repeat?.start ?? start,
      end,
    };
    repeat = undefined;
  }
  if (current) runs.push(current);
  return runs;
}

const wordsOnly = (text: string) =>
  tokens(text)
    .map(({ word }) => word)
    .join(" ");
const contactCue = (text: string) =>
  rules.contact_cues.some((cue) => text === cue || text.endsWith(` ${cue}`));

function maskAmounts(text: string) {
  return text.replace(amount, (match: string, value: string) => {
    if (value.replace(/\D/g, "").length >= 10 && !groupedAmount.test(value)) return match;
    return " amount ";
  });
}

function fragment(text: string, runs: NumberRun[]) {
  const number = runs[0];
  if (runs.length !== 1 || !number) return 0;
  const prefix = wordsOnly(text.slice(0, number.start));
  if (prefix && !continuations.has(prefix) && !contactCue(prefix)) return 0;
  if (wordsOnly(text.slice(number.end)) || clock.test(text.slice(number.start, number.end)))
    return 0;
  return number.count;
}

const explicitNumber = (text: string) =>
  numberRuns(text).some(
    ({ count, start, end }) =>
      count >= 4 &&
      contactCue(wordsOnly(text.slice(Math.max(0, start - 100), start))) &&
      !clock.test(text.slice(start, end)),
  );

function numberContent(normalized: string, history: string[]) {
  const neutral = maskAmounts(normalized);
  const runs = numberRuns(neutral);
  if (runs.some(({ count }) => count >= 10) || explicitNumber(normalized)) return true;
  const words = ` ${wordsOnly(normalized)} `;
  const cue =
    decodeCue.test(words) || rules.contact_cues.some((entry) => words.includes(` ${entry} `));
  if (hasSubstitutedNumber(neutral, cue)) return true;

  let count = fragment(neutral, runs);
  const arithmetic = arithmeticDigits(neutral);
  if (arithmetic !== neutral) {
    const reduced = numberRuns(arithmetic);
    if (reduced.some(({ count }) => count >= 10) || explicitNumber(arithmetic)) return true;
    count = Math.max(count, fragment(arithmetic, reduced));
  }
  if (!count) return false;
  for (const previous of history) {
    if (contactCue(wordsOnly(previous))) return count >= 4;
    const masked = maskAmounts(previous);
    const reduced = arithmeticDigits(masked);
    const digits = Math.max(
      fragment(masked, numberRuns(masked)),
      fragment(reduced, numberRuns(reduced)),
    );
    if (!digits) break;
    count += digits;
    if (count >= 10) return true;
  }
  return false;
}

export function containsContact(
  text: string,
  recent: string[] = [],
  profileName = "",
  { includeContext = true } = {},
) {
  const escaped = decodeEscapes(text);
  const normalized = normalize(escaped);
  const history = recent.map((message) => normalize(decodeEscapes(message)));
  const profileWords = wordsOnly(normalize(profileName));
  if (
    hasReference(normalized) ||
    (includeContext && hasContext(normalized, profileWords, wordsOnly)) ||
    numberContent(normalized, history)
  )
    return true;

  // Join only short neighboring fragments for email, links and handoffs.
  let combined = normalized;
  let previousText = "";
  for (const previous of history.slice(0, 5)) {
    if (previous.length > 240 || combined.length > 600) break;
    combined = `${previous}\n${combined}`;
    previousText = previousText ? `${previous}\n${previousText}` : previous;
    if (hasReference(combined) && !hasReference(previousText)) return true;
    if (
      includeContext &&
      hasContext(combined, profileWords, wordsOnly) &&
      !hasContext(previousText, profileWords, wordsOnly)
    )
      return true;
  }

  const cues = wordsOnly([normalized, ...history.slice(0, 1)].join(" "));
  if (reverseCue.test(cues) && hasReference(Array.from(normalized).reverse().join(""))) return true;
  for (const payload of encodedPayloads(escaped, decodeCue.test(cues))) {
    if (payload === null) return true;
    const candidate = normalize(decodeEscapes(payload));
    if (
      hasReference(candidate) ||
      (includeContext && hasContext(candidate, profileWords, wordsOnly)) ||
      numberContent(candidate, [])
    )
      return true;
  }
  return false;
}
