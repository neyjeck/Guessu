/**
 * Local Collectible Cards Sync & Rarity Balancing Script
 *
 * Syncs `CardType.ANIME` cards from the local PostgreSQL `Anime` catalog and
 * `CardType.CHARACTER` cards from AniList GraphQL in polite rate-limited batches,
 * applying rank-based anime rarity and 3-factor character rarity balancing.
 *
 * Designed to run locally so production (1 GB RAM) only needs a SQL dump of `Card`.
 *
 * Usage:
 *   npm run sync:cards
 *   npm run sync:cards -- --limit=50
 *   npx ts-node scripts/sync-cards.ts --limit=200 --batch-size=35 --delay-ms=1200
 */

import * as fs from 'fs';
import * as path from 'path';
import { CardRarity, CardType, PrismaClient } from '@prisma/client';

interface CliOptions {
  limit: number | null;
  batchSize: number;
  delayMs: number;
  animeOnly: boolean;
  skipAnime: boolean;
}

interface EligibleAnimeRow {
  id: number;
  anilistId: number;
  titleEn: string | null;
  titleRomaji: string | null;
  titleJa: string | null;
  titleRu: string | null;
  titleUk: string | null;
  coverUrl: string;
  popularity: number;
}

interface RankedAnime {
  anime: EligibleAnimeRow;
  rank: number;
  tierIndex: number;
  rarity: CardRarity;
  nameEn: string;
  nameRu: string | null;
  nameUk: string | null;
}

interface AniListCharacterEdge {
  role?: string | null;
  node?: {
    id?: number | null;
    name?: {
      full?: string | null;
    } | null;
    favourites?: number | null;
    image?: {
      large?: string | null;
    } | null;
  } | null;
}

interface AniListMediaCharacters {
  id?: number | null;
  characters?: {
    edges?: AniListCharacterEdge[] | null;
  } | null;
}

interface AniListBatchResponse {
  data?: {
    Page?: {
      media?: AniListMediaCharacters[] | null;
    } | null;
  };
  errors?: Array<{ message?: string; status?: number }>;
}

type CharacterRole = 'MAIN' | 'SUPPORTING';

interface ValidCharacterCandidate {
  externalId: number;
  role: CharacterRole;
  nameEn: string;
  favourites: number;
  imageUrl: string;
}

interface ResolvedCharacterCard {
  externalId: number;
  animeId: number;
  role: CharacterRole;
  tierIndex: number;
  rarity: CardRarity;
  nameEn: string;
  nameRu: string;
  nameUk: string;
  animeNameEn: string;
  animeNameRu: string | null;
  animeNameUk: string | null;
  imageUrl: string;
  popularity: number;
  parentPopularity: number;
}

interface FetchBatchResult {
  mediaList: AniListMediaCharacters[];
  rateLimitRemaining: number | null;
  rateLimitResetMs: number | null;
}

const ANILIST_GRAPHQL = 'https://graphql.anilist.co';
const USER_AGENT = 'GuessuCardSync/1.0 (+https://github.com/guessu)';
const REQUEST_TIMEOUT_MS = 20_000;
const UPSERT_TX_CHUNK_SIZE = 75;

/**
 * Ordered rarity tiers from lowest (`0 = E`) to highest (`7 = SSS`).
 */
const RARITY_TIERS: readonly CardRarity[] = [
  CardRarity.E,
  CardRarity.D,
  CardRarity.C,
  CardRarity.B,
  CardRarity.A,
  CardRarity.S,
  CardRarity.SS,
  CardRarity.SSS,
] as const;

/**
 * Standard anime rank cutoffs for catalogs with > 4,000 eligible anime:
 * 1..100 -> SSS, 101..250 -> SS, 251..500 -> S, 501..900 -> A,
 * 901..1500 -> B, 1501..2500 -> C, 2501..4000 -> D, 4001+ -> E.
 */
const STANDARD_ANIME_CUTOFFS: ReadonlyArray<{
  tierIndex: number;
  maxRank: number;
}> = [
  { tierIndex: 7, maxRank: 100 }, // SSS
  { tierIndex: 6, maxRank: 250 }, // SS
  { tierIndex: 5, maxRank: 500 }, // S
  { tierIndex: 4, maxRank: 900 }, // A
  { tierIndex: 3, maxRank: 1500 }, // B
  { tierIndex: 2, maxRank: 2500 }, // C
  { tierIndex: 1, maxRank: 4000 }, // D
  { tierIndex: 0, maxRank: Number.POSITIVE_INFINITY }, // E
];

/**
 * Proportional weights for scaling SS..E when total catalog size is <= 4,000
 * (while keeping ranks 1..100 fixed as SSS so no bucket is ever empty).
 */
const SCALED_LOWER_TIERS: ReadonlyArray<{
  tierIndex: number;
  weight: number;
}> = [
  { tierIndex: 6, weight: 150 }, // SS
  { tierIndex: 5, weight: 250 }, // S
  { tierIndex: 4, weight: 400 }, // A
  { tierIndex: 3, weight: 600 }, // B
  { tierIndex: 2, weight: 1000 }, // C
  { tierIndex: 1, weight: 1500 }, // D
  { tierIndex: 0, weight: 2100 }, // E
];

/**
 * Hard ceiling for SUPPORTING characters:
 * 4 = A (never SSS=7, SS=6, or S=5).
 */
const SUPPORTING_MAX_TIER_INDEX = 4; // A
const SUPPORTING_ICONIC_FAVOURITES = 5_000;
const SUPPORTING_POPULAR_FAVOURITES = 1_000;
const SUPPORTING_REGULAR_FAVOURITES = 150;

const ANILIST_BATCH_CHARACTERS_QUERY = `
  query BatchAnimeCharacters($ids: [Int!], $perPage: Int!) {
    Page(page: 1, perPage: $perPage) {
      media(id_in: $ids, type: ANIME) {
        id
        characters(sort: [ROLE, FAVOURITES_DESC], perPage: 8) {
          edges {
            role
            node {
              id
              name {
                full
              }
              favourites
              image {
                large
              }
            }
          }
        }
      }
    }
  }
`;

function loadEnvFiles(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(__dirname, '../.env'),
    path.resolve(__dirname, '../../.env'),
  ];

  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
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
  }
}

function parseArgs(argv: string[]): CliOptions {
  let limit: number | null = null;
  let batchSize = 35;
  let delayMs = 1200;
  let animeOnly = false;
  let skipAnime = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--limit' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (Number.isInteger(parsed) && parsed > 0) limit = parsed;
      i += 1;
    } else if (arg.startsWith('--limit=')) {
      const parsed = Number.parseInt(arg.slice('--limit='.length), 10);
      if (Number.isInteger(parsed) && parsed > 0) limit = parsed;
    } else if (arg === '--batch-size' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 50) {
        batchSize = parsed;
      }
      i += 1;
    } else if (arg.startsWith('--batch-size=')) {
      const parsed = Number.parseInt(arg.slice('--batch-size='.length), 10);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 50) {
        batchSize = parsed;
      }
    } else if (arg === '--delay-ms' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (Number.isInteger(parsed) && parsed >= 100) delayMs = parsed;
      i += 1;
    } else if (arg.startsWith('--delay-ms=')) {
      const parsed = Number.parseInt(arg.slice('--delay-ms='.length), 10);
      if (Number.isInteger(parsed) && parsed >= 100) delayMs = parsed;
    } else if (arg === '--anime-only') {
      animeOnly = true;
    } else if (arg === '--skip-anime') {
      skipAnime = true;
    }
  }

  return { limit, batchSize, delayMs, animeOnly, skipAnime };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cleanOptionalText(value?: string | null): string | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isValidImageUrl(url?: string | null): url is string {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  const lowered = trimmed.toLowerCase();
  if (
    lowered.includes('/default.') ||
    lowered.endsWith('default.jpg') ||
    lowered.endsWith('default.png') ||
    lowered.includes('placeholder')
  ) {
    return false;
  }
  return true;
}

function tierIndexToRarity(tierIndex: number): CardRarity {
  const clamped = Math.max(0, Math.min(RARITY_TIERS.length - 1, tierIndex));
  return RARITY_TIERS[clamped];
}

/**
 * Computes inclusive upper-rank boundaries for each anime rarity tier.
 *
 * - For catalogs with > 4,000 anime, uses exact fixed cutoffs:
 *   1..100 (SSS), 101..250 (SS), 251..500 (S), 501..900 (A),
 *   901..1500 (B), 1501..2500 (C), 2501..4000 (D), 4001+ (E).
 * - For catalogs with <= 4,000 anime, keeps ranks 1..100 fixed as SSS and
 *   proportionally scales SS..E across the remaining items so every bucket
 *   receives at least 1 anime (whenever remaining >= 7).
 */
function buildAnimeRarityCutoffs(
  totalCatalogSize: number,
): ReadonlyArray<{ tierIndex: number; maxRank: number }> {
  if (totalCatalogSize > 4000) {
    return STANDARD_ANIME_CUTOFFS;
  }

  if (totalCatalogSize <= 100) {
    return [{ tierIndex: 7, maxRank: Number.POSITIVE_INFINITY }];
  }

  const remaining = totalCatalogSize - 100;
  const bucketCount = SCALED_LOWER_TIERS.length; // 7 (SS..E)
  const allocations = new Array<number>(bucketCount).fill(0);

  if (remaining < bucketCount) {
    for (let i = 0; i < remaining; i += 1) {
      allocations[i] = 1;
    }
  } else {
    // Guarantee at least 1 item per bucket, then distribute remainder proportionally
    for (let i = 0; i < bucketCount; i += 1) {
      allocations[i] = 1;
    }
    const extra = remaining - bucketCount;
    const totalWeight = SCALED_LOWER_TIERS.reduce(
      (sum, t) => sum + t.weight,
      0,
    );

    const exactExtras = SCALED_LOWER_TIERS.map(
      (t) => (extra * t.weight) / totalWeight,
    );
    let distributed = 0;
    const remainders: Array<{ idx: number; frac: number }> = [];

    for (let i = 0; i < bucketCount; i += 1) {
      const floored = Math.floor(exactExtras[i]);
      allocations[i] += floored;
      distributed += floored;
      remainders.push({ idx: i, frac: exactExtras[i] - floored });
    }

    remainders.sort((a, b) => b.frac - a.frac);
    let leftover = extra - distributed;
    for (let i = 0; i < remainders.length && leftover > 0; i += 1) {
      allocations[remainders[i].idx] += 1;
      leftover -= 1;
    }
  }

  const cutoffs: Array<{ tierIndex: number; maxRank: number }> = [
    { tierIndex: 7, maxRank: 100 },
  ];
  let cursor = 100;
  for (let i = 0; i < bucketCount; i += 1) {
    cursor += allocations[i];
    const isLast = i === bucketCount - 1;
    cutoffs.push({
      tierIndex: SCALED_LOWER_TIERS[i].tierIndex,
      maxRank: isLast ? Number.POSITIVE_INFINITY : cursor,
    });
  }

  return cutoffs;
}

function getAnimeTierIndexForRank(
  rank: number,
  cutoffs: ReadonlyArray<{ tierIndex: number; maxRank: number }>,
): number {
  for (const cutoff of cutoffs) {
    if (rank <= cutoff.maxRank) {
      return cutoff.tierIndex;
    }
  }
  return 0;
}

/**
 * 3-factor character rarity formula (`0=E` .. `7=SSS`):
 *   1. Parent anime tier (`animeTier`, 0..7)
 *   2. Character role (`MAIN` vs `SUPPORTING`)
 *   3. AniList `favourites` (relative to anime top character for MAIN,
 *      absolute iconic thresholds for SUPPORTING)
 *
 * Guarantees:
 * - MAIN top 1–2 by favourites receive `animeTier` (with `-1` if #2 is <5% of a
 *   popular solo-lead anime's top character); secondary MAIN characters (#3+)
 *   with significantly lower favourites receive `-1` or `-2` penalty.
 * - SUPPORTING receives a mandatory base penalty of at least `-3` tiers
 *   (`max(0, animeTier - 3)`) and a strict hard ceiling of `A` (`4`) only for
 *   iconic high-favourites supporting characters (`>= 5,000` favs), while
 *   regular supporting characters are capped at `B`/`C`/`D`.
 *   SUPPORTING characters can NEVER receive `SSS`, `SS`, or `S`.
 */
function calculateCharacterTierIndex(params: {
  animeTier: number;
  role: CharacterRole;
  favourites: number;
  mainRank: number;
  topAnimeFavourites: number;
}): number {
  const { animeTier, role, favourites, mainRank, topAnimeFavourites } = params;

  if (role === 'MAIN') {
    const ratio =
      topAnimeFavourites > 0 ? favourites / topAnimeFavourites : 1;

    let penalty = 0;
    if (mainRank === 1) {
      penalty = 0;
    } else if (mainRank === 2) {
      // Top 1-2 MAIN receive full animeTier unless #2 is overwhelmingly overshadowed
      // in a solo-protagonist show (<5% of #1's favourites when #1 is popular).
      penalty = topAnimeFavourites >= 1_000 && ratio < 0.05 ? 1 : 0;
    } else {
      // Secondary MAIN characters (#3+) with significantly lower favourites receive -1 or -2
      if (ratio >= 0.45) {
        penalty = 0;
      } else if (ratio >= 0.15) {
        penalty = 1;
      } else {
        penalty = 2;
      }
    }

    return Math.max(0, Math.min(7, animeTier - penalty));
  }

  // SUPPORTING: mandatory base penalty of at least -3 tiers from animeTier
  const baseTier = Math.max(0, animeTier - 3);

  let cap: number;
  let extraPenalty = 0;
  if (favourites >= SUPPORTING_ICONIC_FAVOURITES) {
    // Iconic supporting characters (e.g. Levi, Erwin, Itachi, Roy Mustang): max A
    cap = SUPPORTING_MAX_TIER_INDEX; // 4 (A)
  } else if (favourites >= SUPPORTING_POPULAR_FAVOURITES) {
    // Well-known supporting characters: capped at B
    cap = 3; // B
  } else if (favourites >= SUPPORTING_REGULAR_FAVOURITES) {
    // Regular supporting characters: capped at C
    cap = 2; // C
  } else {
    // Minor supporting characters: extra -1 penalty, capped at D
    cap = 1; // D
    extraPenalty = 1;
  }

  const tier = Math.min(Math.max(0, baseTier - extraPenalty), cap);
  // Enforce invariant: SUPPORTING must never exceed A (4) -> never SSS (7) or SS (6)
  return Math.max(0, Math.min(SUPPORTING_MAX_TIER_INDEX, tier));
}

async function fetchAniListCharactersBatch(
  anilistIds: number[],
): Promise<FetchBatchResult> {
  const maxRetries = 6;

  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(ANILIST_GRAPHQL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        body: JSON.stringify({
          query: ANILIST_BATCH_CHARACTERS_QUERY,
          variables: { ids: anilistIds, perPage: anilistIds.length },
        }),
        signal: controller.signal,
      });

      const remainingHeader = response.headers.get('x-ratelimit-remaining');
      const resetHeader = response.headers.get('x-ratelimit-reset');
      const rateLimitRemaining =
        remainingHeader !== null ? Number.parseInt(remainingHeader, 10) : null;
      const rateLimitResetSec =
        resetHeader !== null ? Number.parseInt(resetHeader, 10) : null;
      const rateLimitResetMs =
        rateLimitResetSec !== null && Number.isFinite(rateLimitResetSec)
          ? rateLimitResetSec * 1000
          : null;

      if (response.status === 429) {
        const retryAfterSec = Number.parseInt(
          response.headers.get('retry-after') ?? '',
          10,
        );
        const headerWaitMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? retryAfterSec * 1000
            : rateLimitResetMs !== null
              ? Math.max(2000, rateLimitResetMs - Date.now() + 1000)
              : 0;
        const expBackoffMs = 3000 * Math.pow(2, attempt - 1);
        const waitMs = Math.min(
          120_000,
          Math.max(headerWaitMs, expBackoffMs) + 500,
        );
        console.warn(
          `[AniList 429] Rate limited (attempt ${attempt}/${maxRetries}). Waiting ${Math.ceil(waitMs / 1000)}s...`,
        );
        await sleep(waitMs);
        continue;
      }

      if (!response.ok) {
        if (attempt < maxRetries && response.status >= 500) {
          const waitMs = 2000 * Math.pow(2, attempt - 1);
          console.warn(
            `[AniList HTTP ${response.status}] Retrying batch in ${waitMs}ms (attempt ${attempt}/${maxRetries})...`,
          );
          await sleep(waitMs);
          continue;
        }
        throw new Error(`AniList GraphQL HTTP ${response.status}`);
      }

      const payload = (await response.json()) as AniListBatchResponse;
      if (payload.errors?.length && !payload.data?.Page?.media) {
        const hasRateLimitError = payload.errors.some(
          (e) =>
            e.status === 429 ||
            (e.message ?? '').toLowerCase().includes('too many requests'),
        );
        if (hasRateLimitError && attempt < maxRetries) {
          const waitMs = 5000 * Math.pow(2, attempt - 1);
          console.warn(
            `[AniList GraphQL 429] Waiting ${Math.ceil(waitMs / 1000)}s before retry...`,
          );
          await sleep(waitMs);
          continue;
        }
        throw new Error(
          `AniList GraphQL errors: ${payload.errors.map((e) => e.message).join('; ')}`,
        );
      }

      return {
        mediaList: payload.data?.Page?.media ?? [],
        rateLimitRemaining: Number.isFinite(rateLimitRemaining)
          ? rateLimitRemaining
          : null,
        rateLimitResetMs,
      };
    } catch (err) {
      if (attempt === maxRetries) {
        throw err;
      }
      const waitMs = 2000 * Math.pow(2, attempt - 1);
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(
        `[AniList Error] ${msg} — retrying in ${waitMs}ms (attempt ${attempt}/${maxRetries})...`,
      );
      await sleep(waitMs);
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    mediaList: [],
    rateLimitRemaining: null,
    rateLimitResetMs: null,
  };
}

function extractRankedCharactersFromMedia(
  media: AniListMediaCharacters,
  parent: RankedAnime,
): ResolvedCharacterCard[] {
  const edges = media.characters?.edges ?? [];
  if (edges.length === 0) return [];

  const seenCharIds = new Set<number>();
  const candidates: ValidCharacterCandidate[] = [];

  for (const edge of edges) {
    const rawRole = (edge?.role ?? '').toUpperCase();
    // Skip BACKGROUND and unknown roles
    if (rawRole !== 'MAIN' && rawRole !== 'SUPPORTING') {
      continue;
    }

    const node = edge?.node;
    const externalId = Number(node?.id);
    const nameEn = cleanOptionalText(node?.name?.full);
    const imageUrl = node?.image?.large?.trim();
    const favourites =
      typeof node?.favourites === 'number' &&
      Number.isFinite(node.favourites) &&
      node.favourites >= 0
        ? Math.floor(node.favourites)
        : 0;

    if (!Number.isInteger(externalId) || externalId <= 0 || !nameEn) {
      continue;
    }
    if (!isValidImageUrl(imageUrl)) {
      continue;
    }
    if (seenCharIds.has(externalId)) {
      continue;
    }

    seenCharIds.add(externalId);
    candidates.push({
      externalId,
      role: rawRole,
      nameEn,
      favourites,
      imageUrl,
    });
  }

  if (candidates.length === 0) return [];

  const mainCandidates = candidates
    .filter((c) => c.role === 'MAIN')
    .sort((a, b) => b.favourites - a.favourites);
  const mainRankById = new Map<number, number>();
  mainCandidates.forEach((c, idx) => mainRankById.set(c.externalId, idx + 1));

  const topAnimeFavourites = candidates.reduce(
    (max, c) => (c.favourites > max ? c.favourites : max),
    0,
  );

  const resolved: ResolvedCharacterCard[] = [];
  for (const candidate of candidates) {
    const mainRank = mainRankById.get(candidate.externalId) ?? 0;
    const tierIndex = calculateCharacterTierIndex({
      animeTier: parent.tierIndex,
      role: candidate.role,
      favourites: candidate.favourites,
      mainRank,
      topAnimeFavourites,
    });

    resolved.push({
      externalId: candidate.externalId,
      animeId: parent.anime.anilistId,
      role: candidate.role,
      tierIndex,
      rarity: tierIndexToRarity(tierIndex),
      nameEn: candidate.nameEn,
      // Localized character names are not present in the anime table; fallback to nameEn
      nameRu: candidate.nameEn,
      nameUk: candidate.nameEn,
      animeNameEn: parent.nameEn,
      animeNameRu: parent.nameRu,
      animeNameUk: parent.nameUk,
      imageUrl: candidate.imageUrl,
      popularity: candidate.favourites,
      parentPopularity: parent.anime.popularity,
    });
  }

  return resolved;
}

function shouldReplaceExistingCharacter(
  existing: { tierIndex: number; role: CharacterRole; parentPopularity: number },
  incoming: ResolvedCharacterCard,
): boolean {
  if (incoming.tierIndex !== existing.tierIndex) {
    return incoming.tierIndex > existing.tierIndex;
  }
  if (incoming.role !== existing.role) {
    return incoming.role === 'MAIN' && existing.role === 'SUPPORTING';
  }
  return incoming.parentPopularity > existing.parentPopularity;
}

async function upsertAnimeCards(
  prisma: PrismaClient,
  rankedAnime: RankedAnime[],
): Promise<number> {
  let upserted = 0;

  for (let i = 0; i < rankedAnime.length; i += UPSERT_TX_CHUNK_SIZE) {
    const chunk = rankedAnime.slice(i, i + UPSERT_TX_CHUNK_SIZE);
    await prisma.$transaction(
      chunk.map((item) =>
        prisma.card.upsert({
          where: {
            type_externalId: {
              type: CardType.ANIME,
              externalId: item.anime.anilistId,
            },
          },
          create: {
            type: CardType.ANIME,
            rarity: item.rarity,
            externalId: item.anime.anilistId,
            animeId: item.anime.anilistId,
            nameEn: item.nameEn,
            nameRu: item.nameRu,
            nameUk: item.nameUk,
            animeNameEn: null,
            animeNameRu: null,
            animeNameUk: null,
            imageUrl: item.anime.coverUrl.trim(),
            popularity: item.anime.popularity,
          },
          update: {
            rarity: item.rarity,
            animeId: item.anime.anilistId,
            nameEn: item.nameEn,
            nameRu: item.nameRu,
            nameUk: item.nameUk,
            imageUrl: item.anime.coverUrl.trim(),
            popularity: item.anime.popularity,
          },
        }),
      ),
    );
    upserted += chunk.length;
  }

  return upserted;
}

async function upsertCharacterCards(
  prisma: PrismaClient,
  cards: ResolvedCharacterCard[],
): Promise<number> {
  if (cards.length === 0) return 0;
  let upserted = 0;

  for (let i = 0; i < cards.length; i += UPSERT_TX_CHUNK_SIZE) {
    const chunk = cards.slice(i, i + UPSERT_TX_CHUNK_SIZE);
    await prisma.$transaction(
      chunk.map((card) =>
        prisma.card.upsert({
          where: {
            type_externalId: {
              type: CardType.CHARACTER,
              externalId: card.externalId,
            },
          },
          create: {
            type: CardType.CHARACTER,
            rarity: card.rarity,
            externalId: card.externalId,
            animeId: card.animeId,
            nameEn: card.nameEn,
            nameRu: card.nameRu,
            nameUk: card.nameUk,
            animeNameEn: card.animeNameEn,
            animeNameRu: card.animeNameRu,
            animeNameUk: card.animeNameUk,
            imageUrl: card.imageUrl,
            popularity: card.popularity,
          },
          update: {
            rarity: card.rarity,
            animeId: card.animeId,
            nameEn: card.nameEn,
            nameRu: card.nameRu,
            nameUk: card.nameUk,
            animeNameEn: card.animeNameEn,
            animeNameRu: card.animeNameRu,
            animeNameUk: card.animeNameUk,
            imageUrl: card.imageUrl,
            popularity: card.popularity,
          },
        }),
      ),
    );
    upserted += chunk.length;
  }

  return upserted;
}

async function printDatabaseSummaryTable(prisma: PrismaClient): Promise<void> {
  const grouped = await prisma.card.groupBy({
    by: ['type', 'rarity'],
    _count: { _all: true },
  });

  const counts = new Map<string, number>();
  for (const row of grouped) {
    counts.set(`${row.type}:${row.rarity}`, row._count._all);
  }

  const raritiesDesc = [...RARITY_TIERS].reverse();
  let totalAnime = 0;
  let totalCharacter = 0;

  console.log('\n=== Card Table Summary by (type, rarity) ===');
  console.log('+--------+--------+-----------+-------+');
  console.log('| Rarity | ANIME  | CHARACTER | Total |');
  console.log('+--------+--------+-----------+-------+');

  for (const rarity of raritiesDesc) {
    const animeCount = counts.get(`${CardType.ANIME}:${rarity}`) ?? 0;
    const charCount = counts.get(`${CardType.CHARACTER}:${rarity}`) ?? 0;
    const rowTotal = animeCount + charCount;
    totalAnime += animeCount;
    totalCharacter += charCount;

    console.log(
      `| ${rarity.padEnd(6)} | ${String(animeCount).padStart(6)} | ${String(charCount).padStart(9)} | ${String(rowTotal).padStart(5)} |`,
    );
  }

  console.log('+--------+--------+-----------+-------+');
  console.log(
    `| TOTAL  | ${String(totalAnime).padStart(6)} | ${String(totalCharacter).padStart(9)} | ${String(totalAnime + totalCharacter).padStart(5)} |`,
  );
  console.log('+--------+--------+-----------+-------+');
}

function printRoleDistributionTable(
  bestByCharId: Map<
    number,
    { tierIndex: number; role: CharacterRole; parentPopularity: number }
  >,
): void {
  const mainCounts = new Map<CardRarity, number>();
  const suppCounts = new Map<CardRarity, number>();

  for (const entry of bestByCharId.values()) {
    const rarity = tierIndexToRarity(entry.tierIndex);
    if (entry.role === 'MAIN') {
      mainCounts.set(rarity, (mainCounts.get(rarity) ?? 0) + 1);
    } else {
      suppCounts.set(rarity, (suppCounts.get(rarity) ?? 0) + 1);
    }
  }

  const raritiesDesc = [...RARITY_TIERS].reverse();
  let mainTotal = 0;
  let suppTotal = 0;

  console.log('\n=== Session Character Breakdown by Role ===');
  console.log('+--------+------+------------+-------+');
  console.log('| Rarity | MAIN | SUPPORTING | Total |');
  console.log('+--------+------+------------+-------+');

  for (const rarity of raritiesDesc) {
    const m = mainCounts.get(rarity) ?? 0;
    const s = suppCounts.get(rarity) ?? 0;
    mainTotal += m;
    suppTotal += s;
    console.log(
      `| ${rarity.padEnd(6)} | ${String(m).padStart(4)} | ${String(s).padStart(10)} | ${String(m + s).padStart(5)} |`,
    );
  }

  console.log('+--------+------+------------+-------+');
  console.log(
    `| TOTAL  | ${String(mainTotal).padStart(4)} | ${String(suppTotal).padStart(10)} | ${String(mainTotal + suppTotal).padStart(5)} |`,
  );
  console.log('+--------+------+------------+-------+');

  const forbiddenSupporting =
    (suppCounts.get(CardRarity.SSS) ?? 0) +
    (suppCounts.get(CardRarity.SS) ?? 0) +
    (suppCounts.get(CardRarity.S) ?? 0);
  if (forbiddenSupporting > 0) {
    throw new Error(
      `Invariant violation: ${forbiddenSupporting} SUPPORTING characters landed in S/SS/SSS`,
    );
  }
}

async function main(): Promise<void> {
  loadEnvFiles();
  const options = parseArgs(process.argv.slice(2));
  const prisma = new PrismaClient();

  try {
    console.log(
      `[sync:cards] Starting card sync (limit=${options.limit ?? 'ALL'}, batchSize=${options.batchSize}, delayMs=${options.delayMs})`,
    );

    const eligibleWhere = {
      anilistId: { not: null },
      coverUrl: { not: null },
    };

    const totalCatalogSize = await prisma.anime.count({
      where: eligibleWhere,
    });

    if (totalCatalogSize === 0) {
      console.warn('[sync:cards] No eligible anime found in PostgreSQL.');
      return;
    }

    const cutoffs = buildAnimeRarityCutoffs(totalCatalogSize);
    console.log(
      `[sync:cards] Eligible anime catalog size: ${totalCatalogSize} (${totalCatalogSize > 4000 ? 'standard cutoffs' : 'proportionally scaled SS..E'})`,
    );

    const rawAnimeRows = await prisma.anime.findMany({
      where: eligibleWhere,
      orderBy: [{ popularity: 'desc' }, { id: 'asc' }],
      ...(options.limit !== null ? { take: options.limit } : {}),
      select: {
        id: true,
        anilistId: true,
        titleEn: true,
        titleRomaji: true,
        titleJa: true,
        titleRu: true,
        titleUk: true,
        coverUrl: true,
        popularity: true,
      },
    });

    const rankedAnime: RankedAnime[] = [];
    let rank = 0;

    for (const row of rawAnimeRows) {
      if (row.anilistId === null || !isValidImageUrl(row.coverUrl)) {
        continue;
      }
      rank += 1;
      const tierIndex = getAnimeTierIndexForRank(rank, cutoffs);
      const nameEn =
        cleanOptionalText(row.titleEn) ??
        cleanOptionalText(row.titleRomaji) ??
        cleanOptionalText(row.titleJa) ??
        cleanOptionalText(row.titleRu) ??
        cleanOptionalText(row.titleUk) ??
        `Anime #${row.anilistId}`;

      rankedAnime.push({
        anime: {
          id: row.id,
          anilistId: row.anilistId,
          titleEn: row.titleEn,
          titleRomaji: row.titleRomaji,
          titleJa: row.titleJa,
          titleRu: row.titleRu,
          titleUk: row.titleUk,
          coverUrl: row.coverUrl,
          popularity: row.popularity,
        },
        rank,
        tierIndex,
        rarity: tierIndexToRarity(tierIndex),
        nameEn,
        nameRu: cleanOptionalText(row.titleRu),
        nameUk: cleanOptionalText(row.titleUk),
      });
    }

    if (!options.skipAnime) {
      const animeUpserted = await upsertAnimeCards(prisma, rankedAnime);
      console.log(`[sync:cards] Upserted ${animeUpserted} ANIME cards.`);
    }

    const bestCharacterState = new Map<
      number,
      { tierIndex: number; role: CharacterRole; parentPopularity: number }
    >();

    if (!options.animeOnly) {
      const rankedByAnilistId = new Map<number, RankedAnime>();
      for (const item of rankedAnime) {
        rankedByAnilistId.set(item.anime.anilistId, item);
      }

      const totalBatches = Math.ceil(rankedAnime.length / options.batchSize);
      let totalCharUpserts = 0;

      for (let b = 0; b < totalBatches; b += 1) {
        const slice = rankedAnime.slice(
          b * options.batchSize,
          (b + 1) * options.batchSize,
        );
        const ids = slice.map((item) => item.anime.anilistId);

        const { mediaList, rateLimitRemaining, rateLimitResetMs } =
          await fetchAniListCharactersBatch(ids);

        const batchUpserts = new Map<number, ResolvedCharacterCard>();

        for (const media of mediaList) {
          const mediaId = Number(media?.id);
          const parent = rankedByAnilistId.get(mediaId);
          if (!parent) continue;

          const extracted = extractRankedCharactersFromMedia(media, parent);
          for (const charCard of extracted) {
            const existing = bestCharacterState.get(charCard.externalId);
            if (
              !existing ||
              shouldReplaceExistingCharacter(existing, charCard)
            ) {
              bestCharacterState.set(charCard.externalId, {
                tierIndex: charCard.tierIndex,
                role: charCard.role,
                parentPopularity: charCard.parentPopularity,
              });
              batchUpserts.set(charCard.externalId, charCard);
            }
          }
        }

        const toUpsert = Array.from(batchUpserts.values());
        const count = await upsertCharacterCards(prisma, toUpsert);
        totalCharUpserts += count;

        console.log(
          `[sync:cards] Batch ${b + 1}/${totalBatches} (${ids.length} anime) -> ${count} character upserts (unique chars so far: ${bestCharacterState.size}${rateLimitRemaining !== null ? `, RL remaining: ${rateLimitRemaining}` : ''})`,
        );

        if (b < totalBatches - 1) {
          if (
            rateLimitRemaining !== null &&
            rateLimitRemaining <= 2 &&
            rateLimitResetMs !== null
          ) {
            const waitMs = Math.max(
              options.delayMs,
              rateLimitResetMs - Date.now() + 750,
            );
            console.log(
              `[sync:cards] Rate limit low (${rateLimitRemaining} left), pausing ${Math.ceil(waitMs / 1000)}s until reset...`,
            );
            await sleep(waitMs);
          } else {
            await sleep(options.delayMs);
          }
        }
      }

      console.log(
        `[sync:cards] Completed CHARACTER sync (${bestCharacterState.size} unique characters, ${totalCharUpserts} upserts).`,
      );
      printRoleDistributionTable(bestCharacterState);
    }

    await printDatabaseSummaryTable(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('[sync:cards] Fatal error:', err);
  process.exit(1);
});
