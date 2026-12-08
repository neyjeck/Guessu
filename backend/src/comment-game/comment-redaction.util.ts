import type {
  ClientCommentItem,
  CommentTextSegment,
  RedactedSpan,
  StoredRoundComment,
} from './dto/comment-game.dto';

/**
 * Safely parses and normalizes stored `redactedSpans` JSON into non-overlapping
 * sorted spans clamped to `[0, textLength]`.
 */
export function normalizeRedactedSpans(
  raw: unknown,
  textLength: number,
): RedactedSpan[] {
  if (!Array.isArray(raw) || textLength <= 0) return [];
  const valid: RedactedSpan[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const start = Number(rec.start);
    const end = Number(rec.end);
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end <= start
    ) {
      continue;
    }
    const clampedStart = Math.min(textLength, Math.max(0, start));
    const clampedEnd = Math.min(textLength, Math.max(clampedStart, end));
    if (clampedEnd > clampedStart) {
      valid.push({ start: clampedStart, end: clampedEnd });
    }
  }
  if (valid.length === 0) return [];

  valid.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: RedactedSpan[] = [valid[0]];
  for (let i = 1; i < valid.length; i += 1) {
    const curr = valid[i];
    const prev = merged[merged.length - 1];
    if (curr.start <= prev.end) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push({ start: curr.start, end: curr.end });
    }
  }
  return merged;
}

/**
 * Splits `rawText` into wire-safe segments:
 * - When `revealRedacted === false` (Stages 1..4): redacted spans emit ONLY
 *   `{ type: 'redacted', length }` with ZERO unmasked text in the payload.
 * - When `revealRedacted === true` (Stage 5 or Round End): redacted spans emit
 *   `{ type: 'revealed', text, length }` so the client can smoothly un-redact inline.
 */
export function buildCommentSegments(
  rawText: string,
  spans: RedactedSpan[],
  revealRedacted: boolean,
): CommentTextSegment[] {
  const normalized = normalizeRedactedSpans(spans, rawText.length);
  if (normalized.length === 0) {
    return [
      {
        type: 'text',
        text: rawText,
        length: rawText.length,
      },
    ];
  }

  const segments: CommentTextSegment[] = [];
  let cursor = 0;

  for (const span of normalized) {
    if (span.start > cursor) {
      const plain = rawText.slice(cursor, span.start);
      segments.push({
        type: 'text',
        text: plain,
        length: plain.length,
      });
    }

    const sliceLength = span.end - span.start;
    if (revealRedacted) {
      segments.push({
        type: 'revealed',
        text: rawText.slice(span.start, span.end),
        length: sliceLength,
      });
    } else {
      segments.push({
        type: 'redacted',
        length: sliceLength,
      });
    }
    cursor = span.end;
  }

  if (cursor < rawText.length) {
    const tail = rawText.slice(cursor);
    segments.push({
      type: 'text',
      text: tail,
      length: tail.length,
    });
  }

  return segments;
}

/**
 * Serializes a 4-comment round pack for client consumption at a given stage (1..5)
 * or round completion (`revealAll = true`).
 *
 * Security guarantee:
 * - Stages 1..4 only transmit comments with `comment.stage <= currentStep`, with
 *   all redacted words stripped server-side.
 * - Stage 5 (or `revealAll = true`) transmits all 4 comments with `revealed` spans.
 */
export function serializeCommentsForClient(
  comments: StoredRoundComment[],
  currentStep: number,
  revealAll: boolean,
): ClientCommentItem[] {
  const isUnredacted = revealAll || currentStep >= 5;
  const maxVisibleStage = isUnredacted ? 4 : Math.min(4, Math.max(1, currentStep));

  return comments
    .filter((c) => c.stage <= maxVisibleStage)
    .sort((a, b) => a.stage - b.stage)
    .map((c) => ({
      id: c.id,
      stage: c.stage,
      authorNickname: c.authorNickname,
      authorAvatarUrl: c.authorAvatarUrl,
      segments: buildCommentSegments(c.rawText, c.redactedSpans, isUnredacted),
      isUnredacted,
    }));
}
