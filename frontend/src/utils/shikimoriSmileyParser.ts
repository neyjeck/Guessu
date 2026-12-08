import { SHIKIMORI_SMILEYS } from '../data/shikimoriSmileys';

export type SmileyTextPart =
  | { type: 'text'; value: string }
  | { type: 'smiley'; bbcode: string; src: string };

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isColonWrappedCode(code: string): boolean {
  return code.length >= 3 && code.startsWith(':') && code.endsWith(':');
}

const URL_PATTERN = 'https?:\\/\\/[^\\s<>"\']+|www\\.[^\\s<>"\']+';

const COLON_SMILEYS_LOWER: Record<string, string> = {};
const PUNCT_SMILEYS_EXACT: Record<string, string> = {};
const COLON_CODES: string[] = [];
const PUNCT_CODES: string[] = [];

for (const [code, src] of Object.entries(SHIKIMORI_SMILEYS)) {
  if (isColonWrappedCode(code)) {
    COLON_SMILEYS_LOWER[code.toLowerCase()] = src;
    COLON_CODES.push(code);
  } else {
    PUNCT_SMILEYS_EXACT[code] = src;
    PUNCT_CODES.push(code);
  }
}

// Sort each group longest-match-first so e.g. `:shocked2:` beats `:shock:` and `:-(` beats `:(`
COLON_CODES.sort((a, b) => b.length - a.length);
PUNCT_CODES.sort((a, b) => b.length - a.length);

const COLON_PATTERN = COLON_CODES.map(escapeRegex).join('|');
const PUNCT_PATTERN = PUNCT_CODES.map(escapeRegex).join('|');

// Group 1: URLs (kept verbatim so `http://` / `https://` / URL paths are never broken)
// Group 2: Colon-wrapped shortcodes (`:ooph:`, `:shocked2:`, etc.) — matched case-insensitively,
//          even when glued directly to Russian/Latin words or punctuation without spaces.
// Group 3: Short punctuation emoticons (`:)`, `:(`, `:D`, `:-P`, `+_+`, etc.) — guarded by
//          exact case + word/URL boundary checks.
const COMBINED_REGEX =
  COLON_CODES.length > 0 || PUNCT_CODES.length > 0
    ? new RegExp(
        `(${URL_PATTERN})|(${COLON_PATTERN || '(?!)'})|(${PUNCT_PATTERN || '(?!)'})`,
        'gi',
      )
    : null;

const WORD_OR_SLASH_RE = /[\p{L}\p{N}_/\\]/u;

function isValidPunctuationEmoticonBoundary(
  text: string,
  start: number,
  end: number,
): boolean {
  const prevChar = start > 0 ? text[start - 1] : '';
  const nextChar = end < text.length ? text[end] : '';

  if (prevChar && WORD_OR_SLASH_RE.test(prevChar)) {
    return false;
  }
  if (nextChar && WORD_OR_SLASH_RE.test(nextChar)) {
    return false;
  }

  // Extra guard against scheme prefixes like `http:` / `https:`
  const beforeSlice = text.slice(Math.max(0, start - 6), start).toLowerCase();
  if (beforeSlice.endsWith('http') || beforeSlice.endsWith('https')) {
    return false;
  }

  return true;
}

/**
 * Splits a comment text segment into plain text and Shikimori smiley tokens:
 * - Colon-wrapped shortcodes (`:ooph:`, `:shocked2:`, `:Cry2:`) match
 *   case-insensitively without requiring surrounding whitespace (e.g. `узнал:shocked2:`).
 * - Short punctuation emoticons (`:)`, `:(`, `:D`, etc.) require clean boundaries
 *   so URLs, paths, and words are never broken.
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
    const [fullMatch, urlMatch, colonMatch, punctMatch] = match;
    const matchStart = match.index;
    const matchEnd = matchStart + fullMatch.length;

    if (urlMatch) {
      continue;
    }

    if (colonMatch) {
      const src = COLON_SMILEYS_LOWER[colonMatch.toLowerCase()];
      if (!src) {
        continue;
      }

      if (matchStart > cursor) {
        parts.push({ type: 'text', value: text.slice(cursor, matchStart) });
      }
      parts.push({ type: 'smiley', bbcode: colonMatch, src });
      cursor = matchEnd;
      continue;
    }

    if (punctMatch) {
      const src = PUNCT_SMILEYS_EXACT[punctMatch];
      if (!src || !isValidPunctuationEmoticonBoundary(text, matchStart, matchEnd)) {
        continue;
      }

      if (matchStart > cursor) {
        parts.push({ type: 'text', value: text.slice(cursor, matchStart) });
      }
      parts.push({ type: 'smiley', bbcode: punctMatch, src });
      cursor = matchEnd;
    }
  }

  if (cursor < text.length) {
    parts.push({ type: 'text', value: text.slice(cursor) });
  }

  return parts.length > 0 ? parts : [{ type: 'text', value: text }];
}
