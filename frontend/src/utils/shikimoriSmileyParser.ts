import { SHIKIMORI_SMILEYS } from '../data/shikimoriSmileys';

export type SmileyTextPart =
  | { type: 'text'; value: string }
  | { type: 'smiley'; bbcode: string; src: string };

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const URL_PATTERN = 'https?:\\/\\/[^\\s<>"\']+|www\\.[^\\s<>"\']+';

// Sort longest-match-first so e.g. `:shocked2:` beats `:shock:` and `:-( ` beats `:(`
const SORTED_CODES = Object.keys(SHIKIMORI_SMILEYS).sort(
  (a, b) => b.length - a.length,
);

const COMBINED_REGEX =
  SORTED_CODES.length > 0
    ? new RegExp(
        `(${URL_PATTERN})|(${SORTED_CODES.map(escapeRegex).join('|')})`,
        'g',
      )
    : null;

const WORD_CHAR_RE = /[\p{L}\p{N}_]/u;
const ASCII_WORD_CHAR_RE = /[A-Za-z0-9_]/;
const SLASH_CHAR_RE = /[/\\]/;

function isColonWrappedCode(code: string): boolean {
  return code.length >= 3 && code.startsWith(':') && code.endsWith(':');
}

function isValidSmileyBoundary(
  text: string,
  start: number,
  end: number,
  code: string,
): boolean {
  const prevChar = start > 0 ? text[start - 1] : '';
  const nextChar = end < text.length ? text[end] : '';

  if (isColonWrappedCode(code)) {
    // Colon-wrapped bbcodes like :shock2: are commonly placed adjacent to Russian words
    // or repeated (:shock2::shock2:). Only reject when embedded inside an ASCII identifier
    // like `foo:s:bar`.
    if (
      prevChar &&
      nextChar &&
      ASCII_WORD_CHAR_RE.test(prevChar) &&
      ASCII_WORD_CHAR_RE.test(nextChar)
    ) {
      return false;
    }
    return true;
  }

  // Short ASCII emoticons (`:)`, `:(`, `:D`, `:-(`, `:-D`, `:-o`, `:-P`, `+_+`)
  // must not attach directly to letters, digits, underscores, or path slashes.
  if (
    prevChar &&
    (WORD_CHAR_RE.test(prevChar) || SLASH_CHAR_RE.test(prevChar))
  ) {
    return false;
  }
  if (
    nextChar &&
    (WORD_CHAR_RE.test(nextChar) || SLASH_CHAR_RE.test(nextChar))
  ) {
    return false;
  }

  return true;
}

/**
 * Splits a non-redacted plain-text comment segment into plain text and
 * Shikimori smiley tokens using longest-match-first matching while avoiding
 * false positives inside URLs or words.
 */
export function tokenizeShikimoriSmileys(text: string): SmileyTextPart[] {
  if (!text || !COMBINED_REGEX) {
    return text ? [{ type: 'text', value: text }] : [];
  }

  const parts: SmileyTextPart[] = [];
  let cursor = 0;

  COMBINED_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = COMBINED_REGEX.exec(text)) !== null) {
    const [fullMatch, urlMatch, smileyMatch] = match;
    const matchStart = match.index;
    const matchEnd = matchStart + fullMatch.length;

    // URLs pass through untouched as plain text
    if (urlMatch) {
      continue;
    }

    if (smileyMatch) {
      const src = SHIKIMORI_SMILEYS[smileyMatch];
      if (!src || !isValidSmileyBoundary(text, matchStart, matchEnd, smileyMatch)) {
        continue;
      }

      if (matchStart > cursor) {
        parts.push({ type: 'text', value: text.slice(cursor, matchStart) });
      }
      parts.push({ type: 'smiley', bbcode: smileyMatch, src });
      cursor = matchEnd;
    }
  }

  if (cursor < text.length) {
    parts.push({ type: 'text', value: text.slice(cursor) });
  }

  return parts.length > 0 ? parts : [{ type: 'text', value: text }];
}
