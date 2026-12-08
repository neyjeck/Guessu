/**
 * Idempotent Shikimori Russian Comment Sync Script (Ultra-Low AI Token Usage)
 *
 * Fetches top-popularity root franchises from PostgreSQL (skipping already-synced
 * `rootAnilistId` franchises), resolves `malId` (DB or AniList fallback), fetches
 * Russian user comments from Shikimori API with polite rate limiting & backoff,
 * applies strict local BBCode stripping & pre-filtering (1–10 sentences, Cyrillic
 * check, untouched formatting/slang/profanity), makes ONE compact JSON-only LLM
 * call per franchise on up to 16 diverse candidates, computes exact `{start, end}`
 * redaction spans in TypeScript against the untouched `rawText`, and stores up to
 * 4 comments per stage (1..4) in `AnimeComment` (requiring >= 1 comment per stage).
 *
 * Usage:
 *   npm run comments:sync
 *   npm run comments:sync -- --limit 5
 *   npx ts-node scripts/sync-comments.ts --limit 25 --delay-ms 700
 */

import * as fs from 'fs';
import * as path from 'path';
import { PrismaClient } from '@prisma/client';

interface CliOptions {
  limit: number;
  delayMs: number;
  force: boolean;
  maxPerStage: number;
}

interface RedactedSpan {
  start: number;
  end: number;
}

interface ShikimoriTopic {
  id: number;
  topic_title?: string | null;
  comments_count?: number | null;
  type?: string | null;
  linked_id?: number | null;
  linked_type?: string | null;
}

interface ShikimoriCommentUser {
  id?: number | null;
  nickname?: string | null;
  avatar?: string | null;
  image?: {
    x160?: string | null;
    x148?: string | null;
    x80?: string | null;
    x64?: string | null;
    x48?: string | null;
  } | null;
}

interface ShikimoriCommentRaw {
  id: number;
  user_id?: number | null;
  body?: string | null;
  is_offtopic?: boolean | null;
  is_summary?: boolean | null;
  created_at?: string | null;
  user?: ShikimoriCommentUser | null;
}

interface FilteredCandidate {
  shikimoriCommentId: number;
  authorNickname: string;
  authorAvatarUrl: string | null;
  rawText: string;
  sourceUrl: string;
  heuristicBucket: 1 | 2 | 3 | 4;
  heuristicScore: number;
}

interface LlmTaggedEntry {
  id: number;
  stage: 1 | 2 | 3 | 4;
  redact: string[];
}

interface RootFranchiseRow {
  id: number;
  anilistId: number;
  malId: number | null;
  titleEn: string | null;
  titleRomaji: string | null;
  titleRu: string | null;
  titleUk: string | null;
  synonyms: string[];
  popularity: number;
}

const SHIKIMORI_BASE = (
  process.env.SHIKIMORI_BASE_URL || 'https://shikimori.one'
).replace(/\/+$/, '');
const ANILIST_GRAPHQL = 'https://graphql.anilist.co';
const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const USER_AGENT = 'GuessuCommentSync/1.0 (+https://github.com/guessu)';

const DEFAULT_GROQ_MODELS = [
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-20b',
];
const DEFAULT_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
];
const CIRCUIT_BREAKER_THRESHOLD = 5;
const SKIPPED_CACHE_PATH = path.resolve(
  __dirname,
  '../.cache/skipped-comments.json',
);

export type PermanentSkipReason = 'insufficient_comments';

export interface SkippedCommentCacheEntry {
  title: string;
  reason: string;
  skippedAt: string;
}

export type SkippedCommentCache = Record<string, SkippedCommentCacheEntry>;

export interface RateLimitDetails {
  isDailyLimit: boolean;
  limitType: 'DAILY_TPD_RPD' | 'MINUTE_TPM_RPM';
  retryAfterHeader: string | null;
  retryAfterSec: number | null;
  errorMessage: string;
}

export interface LlmRuntimeState {
  groqModels: string[];
  geminiModels: string[];
  exhaustedGroqModels: Set<string>;
  exhaustedGeminiModels: Set<string>;
  hasGroqKey: boolean;
  hasGeminiKey: boolean;
}

/**
 * Generic Russian anime words and common profanity that MUST NEVER be redacted
 * even if an LLM accidentally puts them in `redact`.
 */
const NEVER_REDACT_WORDS = new Set([
  'аниме',
  'тайтл',
  'тайтла',
  'тайтле',
  'тайтлу',
  'сезон',
  'сезона',
  'сезоне',
  'сезоны',
  'серия',
  'серии',
  'серий',
  'серию',
  'сюжет',
  'сюжета',
  'сюжете',
  'манга',
  'манги',
  'мангу',
  'ранобэ',
  'персонаж',
  'персонажи',
  'персонажей',
  'герой',
  'герои',
  'героев',
  'гг',
  'рисовка',
  'рисовки',
  'рисовку',
  'опенинг',
  'эндинг',
  'музыка',
  'саундтрек',
  'концовка',
  'финал',
  'арка',
  'арки',
  'шедевр',
  'классика',
  'проходняк',
  'говно',
  'дерьмо',
  'шлак',
  'кал',
  'кала',
  'калом',
  'калу',
  'параша',
  'мусор',
  'хрень',
  'фигня',
  'бред',
  'кринж',
  'дроп',
  'хуйня',
  'пиздец',
  'блядь',
  'блять',
  'сука',
  'ебать',
  'нахуй',
  'пизда',
  'хуй',
  'ёбаный',
  'ебаный',
  'заебал',
  'охуенно',
  'ахуенно',
  'пиздато',
  'уебан',
  'дебил',
  'тупой',
  'идиот',
]);

const PROFANITY_STEMS = [
  'хуй',
  'хуе',
  'хуё',
  'хуи',
  'пизд',
  'ебан',
  'ёбан',
  'ебат',
  'ебл',
  'заеб',
  'наеб',
  'выеб',
  'охуе',
  'ахуе',
  'бляд',
  'блят',
  'сучк',
  'говн',
  'дерьм',
  'мудак',
  'уеб',
  'уёб',
];

const HATE_PATTERNS: RegExp[] = [
  /(?:говн|дерьм|кал\b|шлак|параш|мусор|днищ|отврат|блевот|убог|уныл|несмотриб)/i,
  /(?:хуйн|пиздец|ебан|ёбан|заеб|уеб|хрень|фигн|бредятин|кринж|высер)/i,
  /(?:дроп|бросил|не осилил|потратил время|жаль времени|скукота|скучн|тупейш|бесит|раздража)/i,
  /(?:\b[1-4]\s*\/\s*10\b|единиц|двойк|тройк|слив|слили|разочар)/i,
];

const MIXED_PATTERNS: RegExp[] = [
  /(?:проходняк|на раз|средн|середняк|норм|нормальн|пойд[её]т|неоднознач|спорн)/i,
  /(?:местами|однако|но\s+(?:под конец|потом|в целом|есть)|слабоват|затянут|могло быть лучше)/i,
  /(?:\b[5-7]\s*\/\s*10\b|под пиво|на любител|ничего особенн|не шедевр)/i,
];

const POSITIVE_PATTERNS: RegExp[] = [
  /(?:хорош|понрав|достойн|интересн|приятн|годно|годнот|классн|крут|зашл[оа]|рекоменд)/i,
  /(?:атмосфер|душевн|цепля|увлекат|не пожалел|отличн|сильн|качествен|стоит посмотреть)/i,
  /(?:\b[89]\s*\/\s*10\b|очень даже|порадовал|впечатлил)/i,
];

const PRAISE_PATTERNS: RegExp[] = [
  /(?:шедевр|гениальн|великолеп|идеальн|бесподоб|потрясающ|легенд|культов)/i,
  /(?:10\s*(?:из|\/)\s*10|десять из десяти|лучше[её]?\s+аниме|одно из лучших|любим[оае]й?)/i,
  /(?:до мурашек|до сл[её]з|плакал|рыдал|пересматрива|обожа|восторг|охуенн|ахуенн|пиздат|топ\s*1)/i,
];

function loadDotEnv(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(__dirname, '../.env'),
    path.resolve(__dirname, '../../.env'),
  ];

  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) continue;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
    break;
  }
}

function parseArgs(argv: string[]): CliOptions {
  let limit = 25;
  let delayMs = 650;
  let force = false;
  let maxPerStage = 4;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--limit' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (Number.isInteger(parsed) && parsed > 0) limit = parsed;
      i += 1;
    } else if (arg.startsWith('--limit=')) {
      const parsed = Number.parseInt(arg.slice('--limit='.length), 10);
      if (Number.isInteger(parsed) && parsed > 0) limit = parsed;
    } else if (arg === '--delay-ms' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (Number.isInteger(parsed) && parsed >= 200) delayMs = parsed;
      i += 1;
    } else if (arg.startsWith('--delay-ms=')) {
      const parsed = Number.parseInt(arg.slice('--delay-ms='.length), 10);
      if (Number.isInteger(parsed) && parsed >= 200) delayMs = parsed;
    } else if (arg === '--max-per-stage' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 4) {
        maxPerStage = parsed;
      }
      i += 1;
    } else if (arg === '--force') {
      force = true;
    }
  }

  return { limit, delayMs, force, maxPerStage };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&laquo;/g, '«')
    .replace(/&raquo;/g, '»')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–');
}

/**
 * Strips Shikimori BBCode quotes, spoilers, images, videos, and reply pings
 * while strictly preserving original line breaks, punctuation, capitalization,
 * slang, and profanity.
 */
export function cleanShikimoriComment(rawBody: string): string {
  let text = decodeHtmlEntities(rawBody).replace(/\r\n?/g, '\n');

  // Remove nested [quote...]...[/quote] blocks completely (innermost first)
  for (let pass = 0; pass < 6; pass += 1) {
    const next = text.replace(
      /\[quote(?:=[^\]]*)?\](?:(?!\[quote\b)[\s\S])*?\[\/quote\]/gi,
      '\n',
    );
    if (next === text) break;
    text = next;
  }

  // Remove nested [spoiler...]...[/spoiler] blocks completely
  for (let pass = 0; pass < 6; pass += 1) {
    const next = text.replace(
      /\[spoiler(?:=[^\]]*)?\](?:(?!\[spoiler\b)[\s\S])*?\[\/spoiler\]/gi,
      ' ',
    );
    if (next === text) break;
    text = next;
  }

  // Remove embedded media / images / video / replies / comment pings
  text = text
    .replace(/\[(?:img|image|poster|video|youtube|audio|code)(?:=[^\]]*)?\][\s\S]*?\[\/(?:img|image|poster|video|youtube|audio|code)\]/gi, ' ')
    .replace(/\[(?:image|poster|video|youtube|img|ban|warn)=[^\]]*\]/gi, ' ')
    .replace(/\[replies=[^\]]*\]/gi, '')
    .replace(/\[comment=[^\]]*\](?:[^\[]*)\[\/comment\]\s*,?\s*/gi, '')
    .replace(/\[comment=[^\]]*\]\s*,?\s*/gi, '')
    .replace(/\[user=[^\]]*\](?:[^\[]*)\[\/user\]\s*,?\s*/gi, '');

  // Unwrap URL tags: keep readable label if it's not a raw URL
  text = text.replace(
    /\[url=([^\]]+)\]([\s\S]*?)\[\/url\]/gi,
    (_m, _href: string, label: string) => {
      const cleaned = label.trim();
      return /^https?:\/\//i.test(cleaned) ? ' ' : cleaned;
    },
  );
  text = text.replace(/\[url\][\s\S]*?\[\/url\]/gi, ' ');

  // Unwrap Shikimori entity tags keeping visible text (so LLM can accurately redact names/titles)
  text = text
    .replace(
      /\[(?:character|anime|manga|ranobe|person|topic|club)=[^\]]*\]([\s\S]*?)\[\/(?:character|anime|manga|ranobe|person|topic|club)\]/gi,
      '$1',
    )
    .replace(
      /\[(?:character|anime|manga|ranobe|person|topic|club)=[^\]]*\]/gi,
      '',
    );

  // Unwrap simple formatting tags (keep inner text verbatim)
  text = text.replace(
    /\[\/?(?:b|i|u|s|size|color|center|left|right|div|span|list|\*|quote|spoiler|sm|smile|offtopic)(?:=[^\]]*)?\]/gi,
    '',
  );

  // Strip raw URLs & leftover HTML tags
  text = text
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[^>]+>/g, '');

  // Clean horizontal whitespace per line while preserving original line breaks
  const lines = text
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim());

  // Collapse 3+ consecutive empty lines into at most 1 blank line
  const compactLines: string[] = [];
  let emptyRun = 0;
  for (const line of lines) {
    if (line.length === 0) {
      emptyRun += 1;
      if (emptyRun <= 1 && compactLines.length > 0) {
        compactLines.push('');
      }
    } else {
      emptyRun = 0;
      compactLines.push(line);
    }
  }

  return compactLines.join('\n').trim();
}

export function countSentences(text: string): number {
  // Strip common abbreviations/numeric ratings (e.g. "10/10", "т.д.", "т.п.")
  const normalized = text
    .replace(/\bт\.\s*[дпк]\./gi, 'тд')
    .replace(/\bи\s+т\.\s*д\./gi, 'итд')
    .replace(/\b\d+\.\d+\b/g, 'NUM');

  const chunks = normalized
    .split(/(?:[.!?…]+(?:\s+|$)|\n+)/)
    .map((s) => s.trim())
    .filter((s) => /[а-яА-ЯёЁa-zA-Z0-9]{2,}/.test(s));

  return chunks.length;
}

function isRussianReviewCandidate(text: string): boolean {
  if (text.length < 30 || text.length > 900) return false;

  const words = text.split(/\s+/).filter((w) => /[а-яА-ЯёЁa-zA-Z0-9]/.test(w));
  if (words.length < 5) return false;

  const sentences = countSentences(text);
  if (sentences < 1 || sentences > 10) return false;

  const ruMatches = text.match(/[а-яА-ЯёЁ]/g) ?? [];
  const ukOnlyMatches = text.match(/[іїєґІЇЄҐ]/g) ?? [];
  const allLetterMatches = text.match(/[a-zA-Zа-яА-ЯёЁіїєґІЇЄҐ]/g) ?? [];

  if (allLetterMatches.length < 20) return false;
  if (ukOnlyMatches.length > 1) return false;

  const cyrillicRatio = ruMatches.length / allLetterMatches.length;
  if (cyrillicRatio < 0.72) return false;

  // Skip pure questions / site-meta / release-schedule chatter
  const lower = text.toLowerCase();
  if (
    /^(?:подскажите|скажите|кто знает|где посмотреть|где можно|когда выйдет|а когда|вышла \d+|в какой озвучке|стоит ли смотреть)/i.test(
      lower,
    )
  ) {
    return false;
  }
  const questionMarks = (text.match(/\?/g) ?? []).length;
  if (questionMarks >= 2 && text.length < 110) return false;

  return true;
}

function scoreHeuristicSentiment(text: string): {
  bucket: 1 | 2 | 3 | 4;
  score: number;
} {
  let hate = 0;
  let mixed = 0;
  let pos = 0;
  let praise = 0;

  for (const re of HATE_PATTERNS) {
    if (re.test(text)) hate += 2;
  }
  for (const re of MIXED_PATTERNS) {
    if (re.test(text)) mixed += 2;
  }
  for (const re of POSITIVE_PATTERNS) {
    if (re.test(text)) pos += 2;
  }
  for (const re of PRAISE_PATTERNS) {
    if (re.test(text)) praise += 2;
  }

  // Explicit ratings like "2/10" or "10/10"
  const ratingMatch = text.match(/\b(10|[1-9])\s*(?:\/|из)\s*10\b/i);
  if (ratingMatch) {
    const scoreVal = Number.parseInt(ratingMatch[1], 10);
    if (scoreVal <= 4) hate += 4;
    else if (scoreVal <= 6) mixed += 4;
    else if (scoreVal <= 8) pos += 4;
    else praise += 4;
  }

  const net = praise * 2 + pos - mixed * 0.4 - hate * 2;
  if (hate >= 2 && hate >= pos && hate >= praise) {
    return { bucket: 1, score: -10 - hate + Math.min(3, text.length / 250) };
  }
  if (praise >= 2 && praise > hate) {
    return { bucket: 4, score: 10 + praise + Math.min(3, text.length / 250) };
  }
  if (mixed >= 2 || (hate > 0 && pos > 0)) {
    return { bucket: 2, score: net };
  }
  if (pos >= 2) {
    return { bucket: 3, score: 5 + pos };
  }
  // Neutral fallback distributed by length/punctuation
  return { bucket: net < 0 ? 2 : 3, score: net };
}

function selectDiverseCandidatePool(
  candidates: FilteredCandidate[],
  maxPoolSize = 16,
): FilteredCandidate[] {
  const buckets: Record<1 | 2 | 3 | 4, FilteredCandidate[]> = {
    1: [],
    2: [],
    3: [],
    4: [],
  };

  for (const c of candidates) {
    buckets[c.heuristicBucket].push(c);
  }

  // Sort bucket 1 most toxic first, bucket 4 highest praise first, 2 & 3 richest detail first
  buckets[1].sort((a, b) => a.heuristicScore - b.heuristicScore);
  buckets[2].sort((a, b) => b.rawText.length - a.rawText.length);
  buckets[3].sort((a, b) => b.rawText.length - a.rawText.length);
  buckets[4].sort((a, b) => b.heuristicScore - a.heuristicScore);

  const selected: FilteredCandidate[] = [];
  const usedIds = new Set<number>();

  // Round-robin pick up to 4 per bucket so we get balanced coverage across Stages 1..4
  const perBucketTarget = Math.ceil(maxPoolSize / 4);
  for (let round = 0; round < perBucketTarget; round += 1) {
    for (const stage of [1, 2, 3, 4] as const) {
      const item = buckets[stage][round];
      if (item && !usedIds.has(item.shikimoriCommentId) && selected.length < maxPoolSize) {
        usedIds.add(item.shikimoriCommentId);
        selected.push(item);
      }
    }
  }

  // Top up remaining slots from any leftover candidates
  if (selected.length < maxPoolSize) {
    const leftovers = candidates
      .filter((c) => !usedIds.has(c.shikimoriCommentId))
      .sort((a, b) => Math.abs(b.heuristicScore) - Math.abs(a.heuristicScore));
    for (const item of leftovers) {
      if (selected.length >= maxPoolSize) break;
      usedIds.add(item.shikimoriCommentId);
      selected.push(item);
    }
  }

  return selected;
}

function normalizeShikimoriAvatarUrl(
  user?: ShikimoriCommentUser | null,
): string | null {
  const candidate =
    user?.image?.x80 ||
    user?.image?.x148 ||
    user?.image?.x64 ||
    user?.avatar ||
    null;
  if (!candidate || typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.includes('missing_')) return null;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`;
  }
  if (trimmed.startsWith('/')) {
    return `${SHIKIMORI_BASE}${trimmed}`;
  }
  return null;
}

async function fetchJsonWithRetry<T>(
  url: string,
  init: RequestInit = {},
  maxRetries = 4,
): Promise<T | null> {
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await fetch(url, {
        ...init,
        headers: {
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
          ...(init.headers ?? {}),
        },
        signal: controller.signal,
      });

      if (response.status === 429) {
        const retryAfterRaw = response.headers.get('retry-after');
        const retrySec = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : 0;
        const waitMs = Math.max(2000 * attempt, (retrySec || 3) * 1000);
        console.warn(`[RateLimit] 429 on ${url} — backing off ${waitMs}ms`);
        await sleep(waitMs);
        continue;
      }

      if (response.status === 404) {
        return null;
      }

      if (!response.ok) {
        if (attempt < maxRetries && response.status >= 500) {
          await sleep(1500 * attempt);
          continue;
        }
        return null;
      }

      return (await response.json()) as T;
    } catch {
      if (attempt < maxRetries) {
        await sleep(1500 * attempt);
        continue;
      }
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function resolveMalIdFromAniList(
  anilistId: number,
): Promise<number | null> {
  const payload = await fetchJsonWithRetry<{
    data?: { Media?: { idMal?: number | null } | null };
  }>(ANILIST_GRAPHQL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: `query ($id: Int) { Media(id: $id, type: ANIME) { idMal } }`,
      variables: { id: anilistId },
    }),
  });

  const idMal = payload?.data?.Media?.idMal;
  return typeof idMal === 'number' && idMal > 0 ? idMal : null;
}

async function fetchShikimoriCandidates(
  malId: number,
  delayMs: number,
): Promise<FilteredCandidate[]> {
  // Step 1: Fetch anime detail first to get the canonical main anime comments `topic_id`
  // (avoids unrelated news/adaptation topics from `/api/animes/:id/topics`).
  const topicIds: number[] = [];
  const animeDetail = await fetchJsonWithRetry<{ topic_id?: number | null }>(
    `${SHIKIMORI_BASE}/api/animes/${malId}`,
  );
  await sleep(delayMs);

  if (typeof animeDetail?.topic_id === 'number' && animeDetail.topic_id > 0) {
    topicIds.push(animeDetail.topic_id);
  }

  // Fallback: inspect `/api/animes/:malId/topics` strictly for main Entry/Review topics
  if (topicIds.length === 0) {
    const topics = await fetchJsonWithRetry<ShikimoriTopic[]>(
      `${SHIKIMORI_BASE}/api/animes/${malId}/topics?limit=15`,
    );
    await sleep(delayMs);

    if (Array.isArray(topics) && topics.length > 0) {
      const sorted = [...topics]
        .filter(
          (t) =>
            typeof t?.id === 'number' &&
            (t.comments_count ?? 0) > 0 &&
            !(t.type ?? '').includes('News'),
        )
        .sort((a, b) => {
          const aEntry = (a.type ?? '').includes('Entry') ? 1 : 0;
          const bEntry = (b.type ?? '').includes('Entry') ? 1 : 0;
          if (aEntry !== bEntry) return bEntry - aEntry;
          return (b.comments_count ?? 0) - (a.comments_count ?? 0);
        });
      for (const t of sorted.slice(0, 2)) {
        if (!topicIds.includes(t.id)) topicIds.push(t.id);
      }
    }
  }

  if (topicIds.length === 0) return [];

  const rawComments: ShikimoriCommentRaw[] = [];
  for (const topicId of topicIds) {
    for (const page of [1, 2, 3]) {
      const pageItems = await fetchJsonWithRetry<ShikimoriCommentRaw[]>(
        `${SHIKIMORI_BASE}/api/comments?commentable_id=${topicId}&commentable_type=Topic&limit=100&desc=1&page=${page}`,
      );
      await sleep(delayMs);

      if (!Array.isArray(pageItems) || pageItems.length === 0) break;
      rawComments.push(...pageItems);
      if (pageItems.length < 100 || rawComments.length >= 260) break;
    }
    if (rawComments.length >= 200) break;
  }

  // Strict local pre-filtering
  const filtered: FilteredCandidate[] = [];
  const seenAuthors = new Set<string>();
  const seenTextNorm = new Set<string>();

  for (const item of rawComments) {
    if (!item || typeof item.id !== 'number' || item.id <= 0) continue;
    if (item.is_offtopic || item.is_summary) continue;
    if (!item.body || typeof item.body !== 'string') continue;

    const authorNickname = (item.user?.nickname ?? '').trim();
    if (!authorNickname) continue;
    const authorKey = authorNickname.toLowerCase();
    if (seenAuthors.has(authorKey)) continue;

    const cleaned = cleanShikimoriComment(item.body);
    if (!isRussianReviewCandidate(cleaned)) continue;

    const dedupeKey = cleaned
      .toLowerCase()
      .replace(/[^а-яёa-z0-9]/g, '')
      .slice(0, 64);
    if (dedupeKey.length < 15 || seenTextNorm.has(dedupeKey)) continue;

    const sentiment = scoreHeuristicSentiment(cleaned);
    seenAuthors.add(authorKey);
    seenTextNorm.add(dedupeKey);

    filtered.push({
      shikimoriCommentId: item.id,
      authorNickname,
      authorAvatarUrl: normalizeShikimoriAvatarUrl(item.user),
      rawText: cleaned,
      sourceUrl: `${SHIKIMORI_BASE}/comments/${item.id}`,
      heuristicBucket: sentiment.bucket,
      heuristicScore: sentiment.score,
    });
  }

  return filtered;
}

export function resolveGroqModelList(): string[] {
  const models: string[] = [];
  const envLists = [
    process.env.GROQ_COMMENT_MODELS?.trim(),
    process.env.GROQ_MODELS?.trim(),
  ];
  for (const rawList of envLists) {
    if (!rawList) continue;
    for (const m of rawList.split(',')) {
      const c = m.trim();
      if (c && !models.includes(c)) {
        models.push(c);
      }
    }
  }
  const rawSingle = process.env.GROQ_MODEL?.trim();
  if (rawSingle && !models.includes(rawSingle)) {
    models.push(rawSingle);
  }
  for (const fallback of DEFAULT_GROQ_MODELS) {
    if (!models.includes(fallback)) models.push(fallback);
  }
  return models;
}

export function resolveGeminiModelList(): string[] {
  const models: string[] = [];
  const rawList = process.env.GEMINI_MODELS?.trim();
  if (rawList) {
    for (const m of rawList.split(',')) {
      const c = m.trim();
      if (c && !models.includes(c)) models.push(c);
    }
  }
  const rawSingle = process.env.GEMINI_MODEL?.trim();
  if (rawSingle && !models.includes(rawSingle)) {
    models.push(rawSingle);
  }
  for (const fallback of DEFAULT_GEMINI_MODELS) {
    if (!models.includes(fallback)) models.push(fallback);
  }
  return models;
}

export function createLlmRuntimeState(): LlmRuntimeState {
  return {
    groqModels: resolveGroqModelList(),
    geminiModels: resolveGeminiModelList(),
    exhaustedGroqModels: new Set<string>(),
    exhaustedGeminiModels: new Set<string>(),
    hasGroqKey: Boolean(process.env.GROQ_API_KEY?.trim()),
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
  };
}

export function countAvailableLlmModels(state: LlmRuntimeState): {
  groq: number;
  gemini: number;
  total: number;
} {
  const groq = state.hasGroqKey
    ? state.groqModels.filter((m) => !state.exhaustedGroqModels.has(m)).length
    : 0;
  const gemini = state.hasGeminiKey
    ? state.geminiModels.filter((m) => !state.exhaustedGeminiModels.has(m))
        .length
    : 0;
  return { groq, gemini, total: groq + gemini };
}

export function parseErrorBodyMessage(rawBody: string): string {
  const trimmed = rawBody.trim();
  if (!trimmed) return '(empty error body)';
  try {
    const parsed = JSON.parse(trimmed) as {
      error?: { message?: string; code?: string; type?: string } | string;
      message?: string;
    };
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error.trim();
    }
    if (parsed.error && typeof parsed.error === 'object') {
      const parts = [
        parsed.error.type,
        parsed.error.code,
        parsed.error.message,
      ].filter((p): p is string => Boolean(p && p.trim()));
      if (parts.length > 0) return parts.join(' | ');
    }
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return parsed.message.trim();
    }
  } catch {
    // Fall back to raw text snippet
  }
  return trimmed.slice(0, 400);
}

export function classify429RateLimit(
  errorMessage: string,
  retryAfterHeader: string | null,
): RateLimitDetails {
  const parsedRetry =
    retryAfterHeader !== null && retryAfterHeader.trim() !== ''
      ? Number.parseFloat(retryAfterHeader)
      : Number.NaN;
  const retryAfterSec = Number.isFinite(parsedRetry) ? parsedRetry : null;

  const isDailyByMessage =
    /(?:tokens?\s+per\s+day|\bTPD\b|requests?\s+per\s+day|\bRPD\b|daily\s+(?:limit|quota)|per\s+day|GenerateRequestsPerDay|PerDay)/i.test(
      errorMessage,
    );
  const isLongRetryInMessage =
    /try again in\s+(?:\d+\s*h|\d{2,}\s*m|[3-9]\s*m)/i.test(errorMessage);
  const isDailyLimit =
    isDailyByMessage ||
    isLongRetryInMessage ||
    (retryAfterSec !== null && retryAfterSec >= 180);

  return {
    isDailyLimit,
    limitType: isDailyLimit ? 'DAILY_TPD_RPD' : 'MINUTE_TPM_RPM',
    retryAfterHeader,
    retryAfterSec,
    errorMessage,
  };
}

export function isPermanentSkipReason(
  reason: string,
): reason is PermanentSkipReason {
  return reason === 'insufficient_comments';
}

export function loadSkippedCache(
  cachePath = SKIPPED_CACHE_PATH,
): SkippedCommentCache {
  if (!fs.existsSync(cachePath)) {
    return {};
  }
  try {
    const raw = fs.readFileSync(cachePath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }

    const cleaned: SkippedCommentCache = {};
    let prunedCount = 0;

    for (const [key, value] of Object.entries(
      parsed as Record<string, unknown>,
    )) {
      if (!value || typeof value !== 'object') continue;
      const entry = value as Partial<SkippedCommentCacheEntry>;
      const reason = typeof entry.reason === 'string' ? entry.reason : '';
      if (!isPermanentSkipReason(reason)) {
        prunedCount += 1;
        continue;
      }
      cleaned[key] = {
        title: typeof entry.title === 'string' ? entry.title : `#${key}`,
        reason,
        skippedAt:
          typeof entry.skippedAt === 'string'
            ? entry.skippedAt
            : new Date().toISOString(),
      };
    }

    if (prunedCount > 0) {
      saveSkippedCache(cleaned, cachePath);
      console.log(
        `[sync-comments] Pruned ${prunedCount} non-permanent skip entries from ${path.relative(
          process.cwd(),
          cachePath,
        )} so they will be retried.`,
      );
    }

    return cleaned;
  } catch (err) {
    console.warn(
      `[sync-comments] Failed to read ${cachePath}: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
    return {};
  }
}

export function saveSkippedCache(
  cache: SkippedCommentCache,
  cachePath = SKIPPED_CACHE_PATH,
): void {
  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  fs.writeFileSync(cachePath, `${JSON.stringify(cache, null, 2)}\n`, 'utf8');
}

export function recordSkippedFranchise(
  cache: SkippedCommentCache,
  rootAnilistId: number,
  title: string,
  reason: PermanentSkipReason | string,
  cachePath = SKIPPED_CACHE_PATH,
): boolean {
  // Only cache franchises where Shikimori returned < 4 valid candidates before calling the LLM
  if (!isPermanentSkipReason(reason)) {
    return false;
  }
  cache[String(rootAnilistId)] = {
    title,
    reason,
    skippedAt: new Date().toISOString(),
  };
  saveSkippedCache(cache, cachePath);
  return true;
}

function buildCompactLlmPrompts(
  franchise: RootFranchiseRow,
  candidates: FilteredCandidate[],
): { system: string; user: string } {
  const titles = [
    franchise.titleRu,
    franchise.titleEn,
    franchise.titleRomaji,
    ...franchise.synonyms.slice(0, 3),
  ]
    .filter((t): t is string => Boolean(t && t.trim()))
    .join(' | ');

  const system = [
    'You classify Russian anime comments for a guessing game and list exact leaking substrings to redact.',
    'STRICT RULES:',
    '1. NEVER rewrite, summarize, censor profanity, fix grammar, or echo comment text.',
    '2. Classify valid comments into 4 stages by sentiment:',
    '   1 = harshest/most toxic hate, rage, calling it trash/boring garbage',
    '   2 = skeptical, critical, mediocre, mixed/flawed ("better than trash")',
    '   3 = moderately positive, good/solid with caveats',
    '   4 = highest praise, masterpiece, emotional 10/10 love',
    '3. Select up to 4 best distinct comments per stage (up to 16 total), ensuring EVERY stage 1, 2, 3, 4 has at least 1 comment if possible. Skip irrelevant/meta/off-topic comments.',
    '4. For each selected comment, "redact" MUST list ONLY exact verbatim substrings copied character-for-character from that comment that leak the anime identity: anime title/abbreviations/translations, character names/nicknames, unique fictional places/organizations/items/techniques, author/studio names.',
    '5. NEVER put profanity/swears or generic words ("аниме","сезон","сюжет","гг","манга","рисовка","опенинг","концовка") in "redact".',
    '6. Return ONLY raw valid JSON with no markdown code fences, no prose, and no extra text: {"tagged":[{"id":123,"stage":1,"redact":["exact substring"]}]}',
  ].join('\n');

  const lines = candidates.map(
    (c) => `[${c.shikimoriCommentId}] ${c.rawText.replace(/\n+/g, ' \\n ')}`,
  );

  const user = `Anime: ${titles}\nCandidates:\n${lines.join('\n')}`;
  return { system, user };
}

export function parseLlmTaggedResponse(
  rawContent: string,
  validIds: Set<number>,
): LlmTaggedEntry[] {
  const cleaned = rawContent
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  const jsonSlice =
    firstBrace >= 0 && lastBrace > firstBrace
      ? cleaned.slice(firstBrace, lastBrace + 1)
      : cleaned;

  const parsed = JSON.parse(jsonSlice) as {
    tagged?: unknown;
    selected?: unknown;
  };
  const arr = Array.isArray(parsed.tagged)
    ? parsed.tagged
    : Array.isArray(parsed.selected)
      ? parsed.selected
      : [];

  const out: LlmTaggedEntry[] = [];
  const seenIds = new Set<number>();

  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = Number(rec.id);
    const stage = Number(rec.stage);
    if (
      !Number.isInteger(id) ||
      !validIds.has(id) ||
      seenIds.has(id) ||
      (stage !== 1 && stage !== 2 && stage !== 3 && stage !== 4)
    ) {
      continue;
    }

    const redact = Array.isArray(rec.redact)
      ? rec.redact
          .filter((s): s is string => typeof s === 'string')
          .map((s) => s.trim())
          .filter((s) => s.length >= 2 && s.length <= 80)
      : [];

    seenIds.add(id);
    out.push({ id, stage, redact });
  }

  return out;
}

export function buildGroqRequestPayload(
  model: string,
  system: string,
  user: string,
  options?: { disableResponseFormat?: boolean },
): Record<string, unknown> {
  const lower = model.toLowerCase();
  const isGptOss = lower.startsWith('openai/gpt-oss-');
  const isQwen3 = lower === 'qwen/qwen3.8-27b' || lower.startsWith('qwen/qwen3');

  const payload: Record<string, unknown> = {
    model,
    temperature: 0.1,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  };

  if (isQwen3) {
    payload.reasoning_effort = 'none';
    payload.max_completion_tokens = 2048;
  } else if (isGptOss) {
    payload.reasoning_effort = 'low';
    payload.max_completion_tokens = 4096;
  } else {
    payload.max_completion_tokens = 2048;
  }

  // Never send response_format for openai/gpt-oss-* (causes 400 json_validate_failed);
  // also omit when retrying after a json_validate_failed error.
  if (!isGptOss && !options?.disableResponseFormat) {
    payload.response_format = { type: 'json_object' };
  }

  return payload;
}

export async function callLlmTagging(
  franchise: RootFranchiseRow,
  candidates: FilteredCandidate[],
  llmState: LlmRuntimeState = createLlmRuntimeState(),
): Promise<LlmTaggedEntry[]> {
  const { system, user } = buildCompactLlmPrompts(franchise, candidates);
  const validIds = new Set(candidates.map((c) => c.shikimoriCommentId));

  // Try Groq first with automatic model fallback & per-run exhaustion tracking
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey && llmState.hasGroqKey) {
    for (const model of llmState.groqModels) {
      if (llmState.exhaustedGroqModels.has(model)) {
        continue;
      }

      let rateLimitHits = 0;
      let disableResponseFormat = false;
      let retriedWithoutResponseFormat = false;

      for (let attempt = 1; attempt <= 2; attempt += 1) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30_000);
        try {
          const payload = buildGroqRequestPayload(model, system, user, {
            disableResponseFormat,
          });
          const res = await fetch(GROQ_API_URL, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${groqKey}`,
            },
            body: JSON.stringify(payload),
            signal: controller.signal,
          });

          clearTimeout(timer);

          if (res.status === 429) {
            rateLimitHits += 1;
            const retryAfterHeader = res.headers.get('retry-after');
            const rawBody = await res.text().catch(() => '');
            const details = classify429RateLimit(
              parseErrorBodyMessage(rawBody),
              retryAfterHeader,
            );

            console.warn(
              `  [LLM:Groq] 429 on ${model} (attempt ${attempt}/2, ${details.limitType}, retry-after=${details.retryAfterHeader ?? 'none'}): ${details.errorMessage}`,
            );

            if (details.isDailyLimit) {
              llmState.exhaustedGroqModels.add(model);
              console.warn(
                `  [LLM:Groq] Daily limit (TPD/RPD) reached on ${model} — marked exhausted for this run, switching to next model.`,
              );
              break;
            }

            if (rateLimitHits >= 2 || attempt >= 2) {
              llmState.exhaustedGroqModels.add(model);
              console.warn(
                `  [LLM:Groq] ${model} hit 429 twice — marked exhausted for this run, switching to next model.`,
              );
              break;
            }

            const waitMs = Math.min(
              15_000,
              Math.max(2500, Math.ceil((details.retryAfterSec || 4) * 1000)),
            );
            console.warn(
              `  [LLM:Groq] Minute limit on ${model} — waiting ${waitMs}ms before retry...`,
            );
            await sleep(waitMs);
            continue;
          }

          if (!res.ok) {
            const rawBody = await res.text().catch(() => '');
            const errMsg = parseErrorBodyMessage(rawBody);
            console.warn(
              `  [LLM:Groq] HTTP ${res.status} on ${model}: ${errMsg}`,
            );

            if (
              res.status === 400 &&
              !retriedWithoutResponseFormat &&
              'response_format' in payload &&
              /json_validate_failed/i.test(errMsg)
            ) {
              retriedWithoutResponseFormat = true;
              disableResponseFormat = true;
              console.warn(
                `  [LLM:Groq] Retrying ${model} without response_format after json_validate_failed...`,
              );
              continue;
            }

            if (res.status === 401 || res.status === 403) {
              for (const m of llmState.groqModels) {
                llmState.exhaustedGroqModels.add(m);
              }
              console.warn(
                '  [LLM:Groq] Auth error — marking all Groq models unavailable for this run.',
              );
            } else if (
              res.status === 404 ||
              /(?:model_decommissioned|model_not_found|does not exist|decommissioned)/i.test(
                errMsg,
              )
            ) {
              llmState.exhaustedGroqModels.add(model);
              console.warn(
                `  [LLM:Groq] Model ${model} unavailable — marked exhausted for this run.`,
              );
            }
            break;
          }

          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string | null } }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };
          const content = data.choices?.[0]?.message?.content;
          if (!content) {
            console.warn(`  [LLM:Groq] Empty content from ${model}`);
            break;
          }

          const parsed = parseLlmTaggedResponse(content, validIds);
          if (parsed.length > 0) {
            const pTok = data.usage?.prompt_tokens ?? '?';
            const cTok = data.usage?.completion_tokens ?? '?';
            console.log(
              `  [LLM:Groq:${model}] tagged=${parsed.length} tokens=${pTok}in/${cTok}out`,
            );
            return parsed;
          }
          console.warn(
            `  [LLM:Groq] ${model} returned 0 valid tagged entries; trying next model.`,
          );
          break;
        } catch (err) {
          clearTimeout(timer);
          console.warn(
            `  [LLM:Groq] Request error on ${model} (attempt ${attempt}/2): ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
          if (attempt < 2) {
            await sleep(1500);
          }
        }
      }
    }
  }

  // Fallback to Gemini API if configured
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey && llmState.hasGeminiKey) {
    for (const model of llmState.geminiModels) {
      if (llmState.exhaustedGeminiModels.has(model)) {
        continue;
      }

      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model,
      )}:generateContent?key=${encodeURIComponent(geminiKey)}`;

      let rateLimitHits = 0;
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30_000);
        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: system }] },
              contents: [{ role: 'user', parts: [{ text: user }] }],
              generationConfig: {
                temperature: 0.1,
                maxOutputTokens: 2048,
                responseMimeType: 'application/json',
              },
            }),
            signal: controller.signal,
          });

          clearTimeout(timer);

          if (res.status === 429) {
            rateLimitHits += 1;
            const retryAfterHeader = res.headers.get('retry-after');
            const rawBody = await res.text().catch(() => '');
            const details = classify429RateLimit(
              parseErrorBodyMessage(rawBody),
              retryAfterHeader,
            );

            console.warn(
              `  [LLM:Gemini] 429 on ${model} (attempt ${attempt}/2, ${details.limitType}, retry-after=${details.retryAfterHeader ?? 'none'}): ${details.errorMessage}`,
            );

            if (details.isDailyLimit || rateLimitHits >= 2 || attempt >= 2) {
              llmState.exhaustedGeminiModels.add(model);
              console.warn(
                `  [LLM:Gemini] Marking ${model} exhausted for this run; switching to next model.`,
              );
              break;
            }

            const waitMs = Math.min(
              15_000,
              Math.max(2500, Math.ceil((details.retryAfterSec || 4) * 1000)),
            );
            await sleep(waitMs);
            continue;
          }

          if (!res.ok) {
            const rawBody = await res.text().catch(() => '');
            const errMsg = parseErrorBodyMessage(rawBody);
            console.warn(
              `  [LLM:Gemini] HTTP ${res.status} on ${model}: ${errMsg}`,
            );
            if (res.status === 404) {
              llmState.exhaustedGeminiModels.add(model);
            } else if (res.status === 401 || res.status === 403) {
              for (const m of llmState.geminiModels) {
                llmState.exhaustedGeminiModels.add(m);
              }
            }
            break;
          }

          const data = (await res.json()) as {
            candidates?: Array<{
              content?: { parts?: Array<{ text?: string }> };
            }>;
          };
          const content = data.candidates?.[0]?.content?.parts?.[0]?.text;
          if (!content) break;

          const parsed = parseLlmTaggedResponse(content, validIds);
          if (parsed.length > 0) {
            console.log(`  [LLM:Gemini:${model}] tagged=${parsed.length}`);
            return parsed;
          }
          break;
        } catch (err) {
          clearTimeout(timer);
          console.warn(
            `  [LLM:Gemini] Request error on ${model} (attempt ${attempt}/2): ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
          if (attempt < 2) {
            await sleep(1500);
          }
        }
      }
    }
  }

  const exhaustedSummary = [
    llmState.exhaustedGroqModels.size > 0
      ? `exhausted Groq=[${Array.from(llmState.exhaustedGroqModels).join(', ')}]`
      : null,
    llmState.exhaustedGeminiModels.size > 0
      ? `exhausted Gemini=[${Array.from(llmState.exhaustedGeminiModels).join(', ')}]`
      : null,
  ]
    .filter(Boolean)
    .join('; ');

  throw new Error(
    `No LLM provider succeeded (check GROQ_API_KEY or GEMINI_API_KEY in backend/.env${
      exhaustedSummary ? `; ${exhaustedSummary}` : ''
    })`,
  );
}

function isProtectedNonLeakWord(term: string): boolean {
  const lower = term.trim().toLowerCase();
  if (lower.length < 2) return true;
  if (NEVER_REDACT_WORDS.has(lower)) return true;
  for (const stem of PROFANITY_STEMS) {
    if (lower.includes(stem)) return true;
  }
  return false;
}

function isWordChar(ch: string | undefined): boolean {
  if (!ch) return false;
  return /[a-zA-Z0-9а-яА-ЯёЁіїєґІЇЄҐ]/.test(ch);
}

/**
 * Computes exact non-overlapping sorted `{ start, end }` index spans against
 * the untouched `rawText`. Never modifies `rawText` and never censors profanity.
 */
export function computeRedactedSpans(
  rawText: string,
  llmRedacts: string[],
  franchiseTitles: Array<string | null | undefined>,
): RedactedSpan[] {
  const needles: string[] = [];

  for (const term of llmRedacts) {
    const trimmed = term.trim();
    if (!trimmed || isProtectedNonLeakWord(trimmed)) continue;
    needles.push(trimmed);
  }

  // Safety pass: explicit anime title mentions >= 4 chars (excluding generic single words)
  for (const title of franchiseTitles) {
    const trimmed = (title ?? '').trim();
    if (trimmed.length >= 4 && !isProtectedNonLeakWord(trimmed)) {
      needles.push(trimmed);
    }
  }

  const lowerText = rawText.toLowerCase();
  const rawSpans: RedactedSpan[] = [];

  for (const needle of needles) {
    const lowerNeedle = needle.toLowerCase();
    if (lowerNeedle.length < 2) continue;
    const requireWordBoundary = lowerNeedle.length <= 4;

    let cursor = 0;
    while (cursor < lowerText.length) {
      const idx = lowerText.indexOf(lowerNeedle, cursor);
      if (idx === -1) break;
      const end = idx + lowerNeedle.length;

      if (
        !requireWordBoundary ||
        (!isWordChar(rawText[idx - 1]) && !isWordChar(rawText[end]))
      ) {
        rawSpans.push({ start: idx, end });
      }
      cursor = end;
    }
  }

  if (rawSpans.length === 0) return [];

  rawSpans.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: RedactedSpan[] = [rawSpans[0]];
  for (let i = 1; i < rawSpans.length; i += 1) {
    const curr = rawSpans[i];
    const prev = merged[merged.length - 1];
    if (curr.start <= prev.end) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push({ start: curr.start, end: curr.end });
    }
  }

  return merged;
}

async function main(): Promise<void> {
  loadDotEnv();
  const opts = parseArgs(process.argv.slice(2));
  const prisma = new PrismaClient();

  console.log(
    `[sync-comments] Starting (limit=${opts.limit}, delayMs=${opts.delayMs}, maxPerStage=${opts.maxPerStage}, force=${opts.force})`,
  );

  try {
    // Identify already-synced rootAnilistIds so script is strictly idempotent
    const existingGrouped = await prisma.animeComment.groupBy({
      by: ['rootAnilistId', 'stage'],
      where: { isActive: true },
      _count: { _all: true },
    });

    const stagesByRoot = new Map<number, Set<number>>();
    for (const row of existingGrouped) {
      let set = stagesByRoot.get(row.rootAnilistId);
      if (!set) {
        set = new Set<number>();
        stagesByRoot.set(row.rootAnilistId, set);
      }
      set.add(row.stage);
    }

    const fullySyncedRoots = new Set<number>();
    for (const [rootId, stageSet] of stagesByRoot.entries()) {
      if (
        stageSet.has(1) &&
        stageSet.has(2) &&
        stageSet.has(3) &&
        stageSet.has(4)
      ) {
        fullySyncedRoots.add(rootId);
      }
    }

    const llmState = createLlmRuntimeState();
    const skippedCache = loadSkippedCache(SKIPPED_CACHE_PATH);
    const cachedSkippedIds = new Set<number>(
      Object.keys(skippedCache)
        .map((k) => Number.parseInt(k, 10))
        .filter((n) => Number.isInteger(n) && n > 0),
    );

    console.log(
      `[sync-comments] Already synced eligible franchises: ${fullySyncedRoots.size}, cached permanent skips: ${cachedSkippedIds.size}`,
    );
    console.log(
      `[sync-comments] LLM fallback chain — Groq (${llmState.hasGroqKey ? llmState.groqModels.join(' -> ') : 'disabled'}), Gemini (${llmState.hasGeminiKey ? llmState.geminiModels.join(' -> ') : 'disabled'})`,
    );

    const excludedIds = Array.from(
      new Set([...fullySyncedRoots, ...cachedSkippedIds]),
    );
    const scanCap = Math.max(opts.limit * 4, opts.limit + 20);
    const rootAnimes = await prisma.anime.findMany({
      where: {
        isSequel: false,
        anilistId: { not: null },
        ...(opts.force || excludedIds.length === 0
          ? {}
          : { anilistId: { notIn: excludedIds } }),
      },
      orderBy: [{ popularity: 'desc' }, { id: 'asc' }],
      take: scanCap,
      select: {
        id: true,
        anilistId: true,
        malId: true,
        titleEn: true,
        titleRomaji: true,
        titleRu: true,
        titleUk: true,
        synonyms: true,
        popularity: true,
      },
    });

    let syncedFranchises = 0;
    let skippedFranchises = 0;
    let failedLlmFranchises = 0;
    let consecutiveLlmFailures = 0;
    let circuitBreakerTripped = false;
    let totalSavedComments = 0;

    for (const row of rootAnimes) {
      if (syncedFranchises >= opts.limit) break;
      if (row.anilistId == null) continue;

      const franchise: RootFranchiseRow = {
        ...row,
        anilistId: row.anilistId,
      };
      const label =
        franchise.titleEn || franchise.titleRomaji || `#${franchise.anilistId}`;

      if (
        !opts.force &&
        (fullySyncedRoots.has(franchise.anilistId) ||
          cachedSkippedIds.has(franchise.anilistId))
      ) {
        continue;
      }

      // Fast-fail before hitting Shikimori if every configured model/provider is already exhausted
      const remainingModels = countAvailableLlmModels(llmState);
      if (remainingModels.total === 0) {
        failedLlmFranchises += 1;
        consecutiveLlmFailures += 1;
        console.error(
          `  [error] LLM failed for ${label}: all configured models/providers are exhausted for this run (consecutive LLM failures: ${consecutiveLlmFailures}/${CIRCUIT_BREAKER_THRESHOLD}; not cached — will retry next run)`,
        );
        if (consecutiveLlmFailures >= CIRCUIT_BREAKER_THRESHOLD) {
          circuitBreakerTripped = true;
          console.error(
            `[sync-comments] CIRCUIT BREAKER TRIPPED: All configured LLM models/providers failed for ${CIRCUIT_BREAKER_THRESHOLD} franchises in a row. Stopping immediately (none of the failed titles were added to .cache/skipped-comments.json).`,
          );
          break;
        }
        continue;
      }

      // 1. Resolve MAL ID (DB or AniList fallback)
      let malId = franchise.malId;
      if (!malId) {
        malId = await resolveMalIdFromAniList(franchise.anilistId);
        await sleep(300);
        if (malId) {
          try {
            await prisma.anime.update({
              where: { id: franchise.id },
              data: { malId },
            });
          } catch {
            // Ignore unique constraint if another row already holds this malId
          }
        }
      }

      if (!malId) {
        console.log(`[skip] ${label} (anilist=${franchise.anilistId}): no malId`);
        skippedFranchises += 1;
        continue;
      }

      // 2. Fetch & locally pre-filter Russian Shikimori comments
      console.log(
        `[fetch] ${label} (anilist=${franchise.anilistId}, mal=${malId})...`,
      );
      const filteredCandidates = await fetchShikimoriCandidates(
        malId,
        opts.delayMs,
      );

      if (filteredCandidates.length < 4) {
        console.log(
          `  [skip] Only ${filteredCandidates.length} valid RU comments after pre-filter (< 4).`,
        );
        recordSkippedFranchise(
          skippedCache,
          franchise.anilistId,
          label,
          'insufficient_comments',
          SKIPPED_CACHE_PATH,
        );
        cachedSkippedIds.add(franchise.anilistId);
        skippedFranchises += 1;
        continue;
      }

      const pool = selectDiverseCandidatePool(filteredCandidates, 16);
      const poolById = new Map(pool.map((c) => [c.shikimoriCommentId, c]));

      // 3. Single ultra-compact JSON-only LLM tagging call
      let tagged: LlmTaggedEntry[];
      try {
        tagged = await callLlmTagging(franchise, pool, llmState);
        consecutiveLlmFailures = 0;
      } catch (err) {
        failedLlmFranchises += 1;
        consecutiveLlmFailures += 1;
        console.error(
          `  [error] LLM failed for ${label} (consecutive LLM failures: ${consecutiveLlmFailures}/${CIRCUIT_BREAKER_THRESHOLD}; not cached — will retry next run): ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
        if (consecutiveLlmFailures >= CIRCUIT_BREAKER_THRESHOLD) {
          circuitBreakerTripped = true;
          console.error(
            `[sync-comments] CIRCUIT BREAKER TRIPPED: All configured LLM models/providers failed for ${CIRCUIT_BREAKER_THRESHOLD} franchises in a row. Stopping immediately (none of the failed titles were added to .cache/skipped-comments.json).`,
          );
          break;
        }
        continue;
      }

      // Group by stage and enforce maxPerStage cap (target 2-4 per stage, min 1 per stage 1..4)
      const byStage: Record<1 | 2 | 3 | 4, LlmTaggedEntry[]> = {
        1: [],
        2: [],
        3: [],
        4: [],
      };
      for (const entry of tagged) {
        if (byStage[entry.stage].length < opts.maxPerStage) {
          byStage[entry.stage].push(entry);
        }
      }

      const missingStages = ([1, 2, 3, 4] as const).filter(
        (s) => byStage[s].length === 0,
      );
      if (missingStages.length > 0) {
        console.log(
          `  [skip] Incomplete stage coverage for ${label} (missing stages: ${missingStages.join(',')}; not cached — will retry next run).`,
        );
        skippedFranchises += 1;
        continue;
      }

      // 4. Compute exact spans against untouched rawText & persist to PostgreSQL
      const entriesToSave = [
        ...byStage[1],
        ...byStage[2],
        ...byStage[3],
        ...byStage[4],
      ];

      await prisma.$transaction(async (tx) => {
        if (opts.force) {
          await tx.animeComment.deleteMany({
            where: { rootAnilistId: franchise.anilistId },
          });
        }

        for (const entry of entriesToSave) {
          const candidate = poolById.get(entry.id);
          if (!candidate) continue;

          const spans = computeRedactedSpans(candidate.rawText, entry.redact, [
            franchise.titleRu,
            franchise.titleEn,
            franchise.titleRomaji,
          ]);

          await tx.animeComment.upsert({
            where: { shikimoriCommentId: candidate.shikimoriCommentId },
            create: {
              animeId: franchise.id,
              rootAnilistId: franchise.anilistId,
              sourceAnilistId: franchise.anilistId,
              shikimoriCommentId: candidate.shikimoriCommentId,
              stage: entry.stage,
              authorNickname: candidate.authorNickname,
              authorAvatarUrl: candidate.authorAvatarUrl,
              rawText: candidate.rawText,
              redactedSpans: spans as unknown as object,
              sourceUrl: candidate.sourceUrl,
              isActive: true,
            },
            update: {
              animeId: franchise.id,
              rootAnilistId: franchise.anilistId,
              stage: entry.stage,
              authorNickname: candidate.authorNickname,
              authorAvatarUrl: candidate.authorAvatarUrl,
              rawText: candidate.rawText,
              redactedSpans: spans as unknown as object,
              sourceUrl: candidate.sourceUrl,
              isActive: true,
            },
          });
        }
      });

      syncedFranchises += 1;
      totalSavedComments += entriesToSave.length;
      fullySyncedRoots.add(franchise.anilistId);
      if (skippedCache[String(franchise.anilistId)]) {
        delete skippedCache[String(franchise.anilistId)];
        cachedSkippedIds.delete(franchise.anilistId);
        saveSkippedCache(skippedCache, SKIPPED_CACHE_PATH);
      }
      console.log(
        `  [saved] ${label}: ${entriesToSave.length} comments (S1=${byStage[1].length}, S2=${byStage[2].length}, S3=${byStage[3].length}, S4=${byStage[4].length})`,
      );
    }

    console.log(
      `[sync-comments] ${circuitBreakerTripped ? 'Stopped early (circuit breaker)' : 'Done!'} Synced ${syncedFranchises} franchises (${totalSavedComments} comments), permanently skipped ${skippedFranchises}, retryable LLM failures ${failedLlmFranchises}.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[sync-comments] Fatal error:', err);
    process.exit(1);
  });
}
