import context from "../../../backend/app/chat/contact-context.json";
import domains from "../../../backend/app/chat/domain-suffixes.json";

const suffixes = new Set(domains.suffixes);
const phrase = (pattern: string) => new RegExp(`(?<![^ ])(?:${pattern})(?![^ ])`, "u");
const handoffs = phrase(context.handoffs.join("|").replaceAll("{platform}", context.platforms));
const identity = phrase(context.identity.join("|"));
const meeting = phrase(context.meeting_intent);
const place = phrase(context.meeting_place);
const time = phrase(context.meeting_time);
const propertyMeeting = phrase(context.property_meeting);
export const reverseCue = phrase(context.reverse_cue);
export const decodeCue = phrase(context.decode_cue);

const bracketDot = new RegExp(`\\s*[\\[({]\\s*(?:[.·]|${context.dot_words})\\s*[\\])}]\\s*`, "gu");
const bracketAt = new RegExp(`\\s*[\\[({]\\s*(?:@|${context.at_words})\\s*[\\])}]\\s*`, "gu");
const spokenDot = new RegExp(`\\s+(?:${context.dot_words})\\s+|[ \\t]+[.·][ \\t]+`, "gu");
const spokenAt = new RegExp(`\\s+(?:${context.at_words})\\s+`, "gu");
const splitPunctuation = /[ \t]*\n[ \t]*(?=[./@·])|(?<=[./@·])[ \t]*\n[ \t]*/gu;
const propertyShorthand =
  /\b(?:(?:plot|survey|khasra|khata|parcel|ref)\.no|(?:sq|cu)\.in)(?=\s|[0-9]|$)/gu;
const scheme =
  /(?<![\p{L}\p{M}\p{N}_-])(?:(?:h(?:tt|xx)p\s*s?|ftp|sftp|whatsapp|tg|signal|discord)\s*(?::|colon)\s*(?:\/\s*\/|slash\s+slash)|www\.|(?:mailto|tel|sms)\s*:)/u;
const label = String.raw`[a-z0-9\u0080-\u{10ffff}][a-z0-9\u0080-\u{10ffff}-]{0,62}`;
const domain = new RegExp(`(${label})(?=\\.(${label}))`, "gu");
const email = /[\p{L}\p{M}\p{N}_.+-]+@[\p{L}\p{M}\p{N}_-]+(?:\.[\p{L}\p{M}\p{N}_-]+)+/u;
const handle = /(?<![\p{L}\p{M}\p{N}_])@([\p{L}\p{M}\p{N}_.-]{2,})/gu;
const bareHandle = /^[\p{L}\p{M}\p{N}]{2,}(?:_[\p{L}\p{M}\p{N}]{2,})+$/u;
const accountLabel = new RegExp(
  String.raw`(?<![\p{L}\p{M}\p{N}_])(?:(?:${context.platform_labels})(?:\s+(?:name|id|username|handle|profile))?|(?:my|our)\s+(?:full\s+name|real\s+name|user\s?name|handle|screen\s+name))\s*[:=]\s*[@\p{L}\p{M}\p{N}_]`,
  "u",
);
const sentenceBreak = /[!?;]+|\.(?=\s|$)/u;
const vcardOrMedia =
  /\b(?:begin\s*:\s*vcard|mecard\s*:|data\s*:\s*(?:image|audio|video)\/|data\s*:\s*application\/|geo\s*:\s*[-+]?\d|magnet\s*:\?)|<\s*(?:img|svg|iframe|object|video|audio)\b/u;

export function hasReference(text: string) {
  const normalized = text
    .replace(/[。｡]/gu, "·")
    .replace(/[∕⁄⧸\\]/gu, "/")
    .replace(splitPunctuation, "")
    .replace(bracketDot, ".")
    .replace(bracketAt, "@")
    .replace(spokenDot, ".")
    .replaceAll("·", ".")
    .replace(spokenAt, "@");
  if (scheme.test(normalized) || vcardOrMedia.test(normalized) || accountLabel.test(normalized))
    return true;
  const link = normalized.replace(propertyShorthand, " ");
  if (email.test(link)) return true;
  for (const match of link.matchAll(handle)) {
    if (/[\p{L}_]/u.test(match[1]!)) return true;
  }
  const name = link.trim().replace(/^[.,!?():;[\]]+|[.,!?():;[\]]+$/gu, "");
  if (bareHandle.test(name) && !/^(?:plot|survey|khasra|khata|parcel|ref)_/u.test(name)) {
    return /\p{L}/u.test(name);
  }
  const domainText = link.replace(/[^\p{L}\p{M}\p{N}.-]/gu, " ");
  for (const match of domainText.matchAll(domain)) {
    const [, host, suffix] = match;
    if (suffixes.has(suffix!) && (!/^\d+$/u.test(host!) || host!.length >= 4)) return true;
  }
  return false;
}

export function hasContext(
  text: string,
  profileWords: string,
  wordsOnly: (text: string) => string,
) {
  const words = wordsOnly(text);
  if (profileWords.includes(" ") && ` ${words} `.includes(` ${profileWords} `)) return true;
  if (handoffs.test(words) || identity.test(words)) return true;
  return text.split(sentenceBreak).some((clause) => {
    const details = wordsOnly(clause);
    return (
      meeting.test(details) &&
      place.test(details) &&
      time.test(details) &&
      !propertyMeeting.test(details)
    );
  });
}

const glyphs = new Map(
  context.letter_digits
    .split("|")
    .flatMap((letters, digit) => Array.from(letters, (letter) => [letter, String(digit)] as const)),
);
const glyphPiece = `[0-9${Array.from(glyphs.keys()).join("")}]+`;
const glyphRun = new RegExp(
  String.raw`(?<![\p{L}\p{M}\p{N}_])${glyphPiece}(?:[\s.,()+|!/@#_:-]+${glyphPiece})*(?![\p{L}\p{M}\p{N}_])`,
  "gu",
);
const glyphPieces = new RegExp(glyphPiece, "gu");

export function hasSubstitutedNumber(text: string, cue: boolean) {
  for (const [match] of text.matchAll(glyphRun)) {
    const candidate = Array.from(match, (char) => glyphs.get(char) ?? char).join("");
    if (candidate.replace(/\D/g, "").length < 10 || candidate === match) continue;
    const originalDigits = match.replace(/\D/g, "").length;
    if (
      cue ||
      originalDigits >= 4 ||
      Array.from(match.matchAll(glyphPieces)).every(([piece]) => piece.length === 1)
    ) {
      return true;
    }
  }
  return false;
}

const operandValues = new Map(
  context.arithmetic_digits.flatMap((aliases, digit) =>
    aliases.split(" ").map((alias) => [alias, digit] as const),
  ),
);
const operand = `(?:[0-9]{1,3}|${Array.from(operandValues.keys()).join("|")})`;
const arithmeticWords = new Map(Object.entries(context.arithmetic_words));
const operator = `(?:[+−–*/×✕✖-]|${Array.from(arithmeticWords.keys()).join("|")}|÷)`;
const expression = new RegExp(
  String.raw`(?<![\p{L}\p{M}\p{N}_])(${operand})\s*(${operator})\s*(${operand})(?![\p{L}\p{M}\p{N}_])`,
  "gu",
);

export function arithmeticDigits(text: string) {
  return text.replace(expression, (match: string, left: string, op: string, right: string) => {
    const a = operandValues.get(left) ?? Number(left);
    const b = operandValues.get(right) ?? Number(right);
    const symbol = arithmeticWords.get(op) ?? op;
    let result: number;
    if (symbol === "+") result = a + b;
    else if ("-−–".includes(symbol)) result = a - b;
    else if ("*×✕✖".includes(symbol)) result = a * b;
    else result = a / b;
    return Number.isInteger(result) && result >= 0 && result <= 9 ? ` ${result} ` : match;
  });
}

const percent = /(?:%[0-9a-f]{2})+/giu;
const entity = /&(?:#([0-9]{1,7})|#x([0-9a-f]{1,6})|(commat|period|colon|sol));/giu;
const entities = new Map(Object.entries({ commat: "@", period: ".", colon: ":", sol: "/" }));
const base64 =
  /(?<![\p{L}\p{M}\p{N}_+/-])[a-zA-Z0-9+/_-]{12,1024}={0,2}(?![\p{L}\p{M}\p{N}_+/=-])/gu;
const hexadecimal =
  /(?<![\p{L}\p{M}\p{N}_])(?:0x)?(?:[0-9a-f]{2}[ :-]?){6,128}(?![\p{L}\p{M}\p{N}_])/giu;
const binary = /(?<![\p{L}\p{M}\p{N}_])(?:[01]{8}[ \t]?){6,128}(?![\p{L}\p{M}\p{N}_])/gu;
const asciiCodes = /\bascii\b\s*[:=]?\s*((?:[0-9]{2,3}[ ,]+){5,127}[0-9]{2,3})(?!\d)/giu;
const morseDigit = /(?<![.-])[.-]{5}(?![.-])/gu;
const morseDigits = new Map(
  ["-----", ".----", "..---", "...--", "....-", ".....", "-....", "--...", "---..", "----."].map(
    (code, digit) => [code, String(digit)],
  ),
);
const signatures = [
  "\x89PNG\r\n\x1a\n",
  "\xff\xd8\xff",
  "GIF87a",
  "GIF89a",
  "%PDF-",
  "PK\x03\x04",
  "OggS",
  "ID3",
];

export function decodeEscapes(text: string) {
  for (let index = 0; index < 2; index++) {
    const decoded = text
      .replace(percent, (match) => {
        try {
          return decodeURIComponent(match);
        } catch {
          return match;
        }
      })
      .replace(entity, (match: string, decimal?: string, hex?: string, symbol?: string) => {
        if (symbol) return entities.get(symbol.toLowerCase())!;
        const point = decimal ? Number(decimal) : parseInt(hex!, 16);
        if (point <= 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return match;
        return String.fromCodePoint(point);
      });
    if (decoded === text) break;
    text = decoded;
  }
  return text;
}

function* encodedBytes(text: string) {
  for (const [match] of text.matchAll(base64)) {
    const value = match.replace(/=+$/, "").replaceAll("-", "+").replaceAll("_", "/");
    if (value.length % 4 !== 1) yield atob(value);
  }
  for (const [match] of text.matchAll(hexadecimal)) {
    const value = match.replace(/^0x/i, "").replace(/[ :-]/g, "");
    yield String.fromCharCode(...Array.from(value.matchAll(/../g), ([pair]) => parseInt(pair, 16)));
  }
  for (const [match] of text.matchAll(binary)) {
    yield String.fromCharCode(
      ...Array.from(match.matchAll(/[01]{8}/g), ([octet]) => parseInt(octet, 2)),
    );
  }
  for (const match of text.matchAll(asciiCodes)) {
    const codes = Array.from(match[1]!.matchAll(/[0-9]+/g), ([code]) => Number(code));
    if (codes.every((code) => code >= 32 && code <= 126)) yield String.fromCharCode(...codes);
  }
}

export function* encodedPayloads(text: string, rot13: boolean) {
  for (const payload of encodedBytes(text)) {
    if (
      signatures.some((signature) => payload.startsWith(signature)) ||
      payload.slice(4, 8) === "ftyp" ||
      (payload.startsWith("RIFF") && ["WAVE", "WEBP", "AVI "].includes(payload.slice(8, 12)))
    ) {
      yield null;
      continue;
    }
    try {
      const bytes = Uint8Array.from(payload, (char) => char.charCodeAt(0));
      const value = new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim();
      if (value && /^[\p{L}\p{M}\p{N}\p{P}\p{S} \r\n\t]+$/u.test(value)) yield value;
    } catch {
      // Ignore blobs that do not decode to text.
    }
  }
  const morse = text.replace(morseDigit, (code) => morseDigits.get(code) ?? code);
  if (morse !== text) yield morse;
  if (rot13) {
    yield text
      .toLowerCase()
      .replace(/[a-z]/g, (char) => String.fromCharCode(97 + ((char.charCodeAt(0) - 97 + 13) % 26)));
  }
}
