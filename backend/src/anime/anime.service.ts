import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { Anime, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  cleanAnimeDisplayTitles,
  extractFranchisePrefix,
  hasExplicitSequelIndicator,
  matchesAnimeFranchise,
  normalizeFranchiseBaseTitle,
} from './anime-franchise.util';
import { SearchAnimeDto } from './dto/search-anime.dto';

export interface AnimeSearchResult {
  id: number;
  anilistId: number | null;
  titleEn: string | null;
  titleRomaji: string | null;
  titleJa: string | null;
  titleUk: string | null;
  titleRu: string | null;
  synonyms: string[];
  coverUrl: string | null;
  type?: string | null;
  year?: number | null;
  isSequel?: boolean;
  rootAnilistId?: number | null;
}

export interface AnimeIndexEntry {
  id: number;
  anilistId: number | null;
  rootAnilistId: number | null;
  titleRomaji: string | null;
  titleEn: string | null;
  titleJa: string | null;
  titleUk: string | null;
  titleRu: string | null;
  synonyms: string[];
  coverUrl: string | null;
  type: string | null;
  popularity: number;
  seasonYear: number | null;
  /** Pre-lowercased primary localized titles */
  primaryLower: string[];
  /** Punctuation-normalized lowercase primary titles */
  primaryNorm: string[];
  /** Pre-lowercased synonyms */
  synonymsLower: string[];
  /** Punctuation-normalized lowercase synonyms */
  synonymsNorm: string[];
  /** Pre-lowercased titles of linked sequels for sequel-to-root autocomplete */
  sequelLower: string[];
  /** Pure 1-byte Latin/ASCII lowercase blob for SIMD-fast V8 indexOf rejection */
  asciiBlob: string;
  /** Non-ASCII (Cyrillic/Japanese/etc.) lowercase blob */
  intlBlob: string;
  /** Concatenated punctuation-normalized blob for punctuation-insensitive matching */
  fastNormBlob: string;
  /** Pre-allocated API response payload */
  searchResult: AnimeSearchResult;
}

interface CompactSequelEntry {
  id: number;
  anilistId: number | null;
  rootAnilistId: number | null;
  titleEn: string | null;
  titleRomaji: string | null;
  titleUk: string | null;
  titleRu: string | null;
}

export interface CharacterSearchResult {
  id: number;
  name: string;
  imageUrl: string;
  animeTitle?: string;
}

function normalizeSearchString(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\s:;\-–—_.,!?/()'\"`’・]+/g, ' ')
    .trim();
}

function isWordBoundaryChar(code: number): boolean {
  return (
    code === 32 || // space
    code === 45 || // -
    code === 58 || // :
    code === 47 || // /
    code === 40 || // (
    code === 91 || // [
    code === 34 || // "
    code === 39 || // '
    code === 46 || // .
    code === 44 || // ,
    code === 95 || // _
    code === 33 || // !
    code === 63 || // ?
    code === 8211 || // –
    code === 8212 || // —
    code === 12539 || // ・
    code === 12300 || // 「
    code === 12302 // 『
  );
}

function hasWordStartMatch(text: string, needle: string): boolean {
  let idx = text.indexOf(needle);
  while (idx !== -1) {
    if (idx === 0 || isWordBoundaryChar(text.charCodeAt(idx - 1))) {
      return true;
    }
    idx = text.indexOf(needle, idx + 1);
  }
  return false;
}

const ANILIST_CHARACTER_SEARCH_QUERY = `
query ($q: String) {
  Page(page: 1, perPage: 12) {
    characters(search: $q, sort: FAVOURITES_DESC) {
      id
      name {
        full
      }
      image {
        large
      }
      media(perPage: 1, sort: POPULARITY_DESC) {
        nodes {
          title {
            romaji
            english
          }
        }
      }
    }
  }
}
`;

@Injectable()
export class AnimeService implements OnModuleInit {
  private readonly logger = new Logger(AnimeService.name);
  private static readonly DEFAULT_SEARCH_LIMIT = 12;
  private static readonly CHAR_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour in-memory
  private static readonly CHAR_REDIS_TTL_SECONDS = 24 * 60 * 60; // 24 hours Redis
  private readonly characterSearchCache = new Map<
    string,
    { expiresAt: number; data: CharacterSearchResult[] }
  >();

  // Compact in-memory search index & O(1) franchise lookup maps (1 GB RAM VPS friendly)
  private static readonly MAX_SEARCH_QUERY_CACHE = 500;
  private searchIndex: AnimeIndexEntry[] = [];
  private indexById = new Map<number, AnimeIndexEntry>();
  private indexByAnilistId = new Map<number, AnimeIndexEntry>();
  private sequelIdToRootAnilistId = new Map<number, number>();
  private sequelAnilistIdToRootAnilistId = new Map<number, number>();
  private sequelIdToRootId = new Map<number, number>();
  private sequelCompactById = new Map<number, CompactSequelEntry>();
  private readonly searchQueryCache = new Map<string, AnimeSearchResult[]>();
  private indexLoaded = false;
  private refreshPromise: Promise<void> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redisService?: RedisService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.refreshSearchIndex();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `Failed to load initial in-memory anime search index: ${msg}`,
      );
    }
  }

  /**
   * Builds (or rebuilds) the compact in-memory search index and O(1) franchise
   * lookup maps from PostgreSQL. Safe to call after admin catalog updates.
   * Concurrent invocations coalesce into a single DB pass.
   */
  async refreshSearchIndex(): Promise<void> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    const loadTask = (async () => {
      const startedAt = Date.now();
      const [rootRows, sequelRows] = await Promise.all([
        this.prisma.anime.findMany({
          where: { isSequel: false },
          orderBy: [{ popularity: 'desc' }, { id: 'asc' }],
          select: {
            id: true,
            anilistId: true,
            rootAnilistId: true,
            titleRomaji: true,
            titleEn: true,
            titleJa: true,
            titleUk: true,
            titleRu: true,
            synonyms: true,
            coverUrl: true,
            type: true,
            popularity: true,
            year: true,
          },
        }),
        this.prisma.anime.findMany({
          where: { isSequel: true },
          select: {
            id: true,
            anilistId: true,
            rootAnilistId: true,
            titleRomaji: true,
            titleEn: true,
            titleUk: true,
            titleRu: true,
            synonyms: true,
          },
        }),
      ]);

      const nextById = new Map<number, AnimeIndexEntry>();
      const nextByAnilistId = new Map<number, AnimeIndexEntry>();
      const nextSequelIdToRootAnilistId = new Map<number, number>();
      const nextSequelAnilistIdToRootAnilistId = new Map<number, number>();
      const nextSequelIdToRootId = new Map<number, number>();
      const nextSequelCompactById = new Map<number, CompactSequelEntry>();

      // Group compact sequel search titles by rootAnilistId so queries like
      // "Shippuden" or "Mugen Train" still resolve to their root franchise in RAM
      const sequelTermsByRootAnilist = new Map<number, Set<string>>();

      for (const seq of sequelRows) {
        nextSequelCompactById.set(seq.id, {
          id: seq.id,
          anilistId: seq.anilistId,
          rootAnilistId: seq.rootAnilistId,
          titleEn: seq.titleEn,
          titleRomaji: seq.titleRomaji,
          titleUk: seq.titleUk,
          titleRu: seq.titleRu,
        });

        if (seq.rootAnilistId != null) {
          nextSequelIdToRootAnilistId.set(seq.id, seq.rootAnilistId);
          if (seq.anilistId != null) {
            nextSequelAnilistIdToRootAnilistId.set(
              seq.anilistId,
              seq.rootAnilistId,
            );
          }

          let terms = sequelTermsByRootAnilist.get(seq.rootAnilistId);
          if (!terms) {
            terms = new Set<string>();
            sequelTermsByRootAnilist.set(seq.rootAnilistId, terms);
          }
          const rawSeqTitles = [
            seq.titleEn,
            seq.titleRomaji,
            seq.titleUk,
            seq.titleRu,
          ];
          for (const rawTitle of rawSeqTitles) {
            const lower = rawTitle?.trim().toLowerCase();
            if (lower && lower.length >= 2 && terms.size < 20) {
              terms.add(lower);
            }
          }
        }
      }

      const nextSearchIndex: AnimeIndexEntry[] = [];
      const seenRootAnilistIds = new Set<number>();
      const seenBaseTitles = new Set<string>();

      for (const row of rootRows) {
        const cleaned = cleanAnimeDisplayTitles(row);
        const rawPrimary = [
          cleaned.titleEn,
          cleaned.titleRomaji,
          cleaned.titleUk,
          cleaned.titleRu,
          cleaned.titleJa,
        ];

        const primaryLowerSet = new Set<string>();
        const primaryNormSet = new Set<string>();
        for (const t of rawPrimary) {
          const trimmed = t?.trim();
          if (!trimmed) continue;
          const lower = trimmed.toLowerCase();
          primaryLowerSet.add(lower);
          const norm = normalizeSearchString(trimmed);
          if (norm) primaryNormSet.add(norm);
        }

        const synonymsList = Array.isArray(cleaned.synonyms)
          ? cleaned.synonyms.filter(
              (s): s is string => typeof s === 'string' && s.trim().length > 0,
            )
          : [];
        const synonymsLowerSet = new Set<string>();
        const synonymsNormSet = new Set<string>();
        for (const syn of synonymsList) {
          const lower = syn.trim().toLowerCase();
          if (lower && !primaryLowerSet.has(lower)) {
            synonymsLowerSet.add(lower);
            const norm = normalizeSearchString(syn);
            if (norm && !primaryNormSet.has(norm)) {
              synonymsNormSet.add(norm);
            }
          }
        }

        const effectiveRootAnilistId =
          cleaned.rootAnilistId ?? cleaned.anilistId ?? null;
        const sequelSet =
          effectiveRootAnilistId != null
            ? sequelTermsByRootAnilist.get(effectiveRootAnilistId)
            : undefined;
        const sequelLower: string[] = [];
        if (sequelSet) {
          for (const term of sequelSet) {
            if (!primaryLowerSet.has(term) && !synonymsLowerSet.has(term)) {
              sequelLower.push(term);
            }
          }
        }

        const primaryLower = Array.from(primaryLowerSet);
        const primaryNorm = Array.from(primaryNormSet);
        const synonymsLower = Array.from(synonymsLowerSet);
        const synonymsNorm = Array.from(synonymsNormSet);

        const searchResult: AnimeSearchResult = {
          id: cleaned.id,
          anilistId: cleaned.anilistId,
          titleEn: cleaned.titleEn,
          titleRomaji: cleaned.titleRomaji,
          titleJa: cleaned.titleJa,
          titleUk: cleaned.titleUk,
          titleRu: cleaned.titleRu,
          synonyms: synonymsList,
          coverUrl: cleaned.coverUrl,
          type: cleaned.type,
          year: cleaned.year,
          isSequel: false,
          rootAnilistId: cleaned.rootAnilistId,
        };

        const allSearchTerms = [
          ...primaryLower,
          ...synonymsLower,
          ...sequelLower,
        ];
        const asciiTerms: string[] = [];
        const intlTerms: string[] = [];
        for (const term of allSearchTerms) {
          // Separate pure Latin-1 (<= 0xFF) strings from two-byte Unicode strings
          // so V8 keeps asciiBlob as a 1-byte SeqOneByteString for SIMD indexOf
          let isLatin1 = true;
          for (let c = 0; c < term.length; c++) {
            if (term.charCodeAt(c) > 255) {
              isLatin1 = false;
              break;
            }
          }
          if (isLatin1) {
            asciiTerms.push(term);
          } else {
            intlTerms.push(term);
          }
        }

        const entry: AnimeIndexEntry = {
          id: cleaned.id,
          anilistId: cleaned.anilistId,
          rootAnilistId: cleaned.rootAnilistId,
          titleRomaji: cleaned.titleRomaji,
          titleEn: cleaned.titleEn,
          titleJa: cleaned.titleJa,
          titleUk: cleaned.titleUk,
          titleRu: cleaned.titleRu,
          synonyms: synonymsList,
          coverUrl: cleaned.coverUrl,
          type: cleaned.type,
          popularity: cleaned.popularity ?? 0,
          seasonYear: cleaned.year ?? null,
          primaryLower,
          primaryNorm,
          synonymsLower,
          synonymsNorm,
          sequelLower,
          asciiBlob: asciiTerms.join('\n'),
          intlBlob: intlTerms.join('\n'),
          fastNormBlob: [...primaryNorm, ...synonymsNorm].join('\n'),
          searchResult,
        };

        // Always index in O(1) ID maps so guess validation / answer reveal works for every root row
        nextById.set(entry.id, entry);
        if (entry.anilistId != null && !nextByAnilistId.has(entry.anilistId)) {
          nextByAnilistId.set(entry.anilistId, entry);
        }

        // Only expose clean, deduplicated whole-franchise entries in search autocomplete
        if (hasExplicitSequelIndicator(row)) {
          continue;
        }
        if (
          effectiveRootAnilistId != null &&
          seenRootAnilistIds.has(effectiveRootAnilistId)
        ) {
          continue;
        }

        const baseKeys = Array.from(
          new Set(
            [
              normalizeFranchiseBaseTitle(cleaned.titleEn),
              normalizeFranchiseBaseTitle(cleaned.titleRomaji),
              normalizeFranchiseBaseTitle(cleaned.titleUk),
              normalizeFranchiseBaseTitle(cleaned.titleRu),
            ].filter((k) => k.length >= 2),
          ),
        );
        if (baseKeys.some((k) => seenBaseTitles.has(k))) {
          continue;
        }

        const prefixKeys = Array.from(
          new Set(
            [
              extractFranchisePrefix(cleaned.titleEn),
              extractFranchisePrefix(cleaned.titleRomaji),
              extractFranchisePrefix(cleaned.titleUk),
              extractFranchisePrefix(cleaned.titleRu),
            ].filter((p) => p.length >= 5),
          ),
        );
        if (prefixKeys.some((p) => seenBaseTitles.has(p))) {
          continue;
        }

        if (effectiveRootAnilistId != null) {
          seenRootAnilistIds.add(effectiveRootAnilistId);
        }
        for (const k of baseKeys) {
          seenBaseTitles.add(k);
        }

        nextSearchIndex.push(entry);
      }

      // Link sequel DB id -> root DB id using the completed nextByAnilistId map
      for (const [sequelId, rootAnilistId] of nextSequelIdToRootAnilistId) {
        const rootEntry = nextByAnilistId.get(rootAnilistId);
        if (rootEntry) {
          nextSequelIdToRootId.set(sequelId, rootEntry.id);
        }
      }

      // Atomic swap so concurrent readers never observe partial state
      this.searchIndex = nextSearchIndex;
      this.indexById = nextById;
      this.indexByAnilistId = nextByAnilistId;
      this.sequelIdToRootAnilistId = nextSequelIdToRootAnilistId;
      this.sequelAnilistIdToRootAnilistId = nextSequelAnilistIdToRootAnilistId;
      this.sequelIdToRootId = nextSequelIdToRootId;
      this.sequelCompactById = nextSequelCompactById;
      this.searchQueryCache.clear();
      this.indexLoaded = true;

      const elapsedMs = Date.now() - startedAt;
      this.logger.log(
        `In-memory anime search index loaded: ${nextSearchIndex.length} searchable franchises, ${nextById.size} root entries, ${nextSequelIdToRootAnilistId.size} sequel mappings in ${elapsedMs}ms`,
      );
    })();

    this.refreshPromise = loadTask;
    try {
      await loadTask;
    } finally {
      if (this.refreshPromise === loadTask) {
        this.refreshPromise = null;
      }
    }
  }

  /**
   * O(1) in-memory lookup by internal Anime DB ID.
   */
  getIndexEntryById(id: number): AnimeIndexEntry | undefined {
    return this.indexById.get(id);
  }

  /**
   * O(1) in-memory lookup by AniList ID.
   */
  getIndexEntryByAnilistId(anilistId: number): AnimeIndexEntry | undefined {
    return this.indexByAnilistId.get(anilistId);
  }

  /**
   * Resolves any anime DB ID (root or sequel) to its canonical franchise root AniList ID
   * in O(1) from RAM, following chained root relations if present.
   */
  resolveFranchiseRootAnilistId(animeId: number): number | null {
    const rootEntry = this.indexById.get(animeId);
    let candidate = rootEntry
      ? (rootEntry.rootAnilistId ?? rootEntry.anilistId ?? null)
      : (this.sequelIdToRootAnilistId.get(animeId) ?? null);

    if (candidate == null) {
      const seq = this.sequelCompactById.get(animeId);
      candidate = seq?.rootAnilistId ?? seq?.anilistId ?? null;
    }

    // Follow up to 4 hops in case of chained rootAnilistId relations
    for (let hop = 0; hop < 4 && candidate != null; hop += 1) {
      const next = this.resolveRootAnilistIdByAnilistId(candidate);
      if (next == null || next === candidate) break;
      candidate = next;
    }

    return candidate;
  }

  /**
   * Resolves any anime AniList ID (root or sequel) to its franchise root AniList ID in O(1).
   */
  resolveRootAnilistIdByAnilistId(anilistId: number): number | null {
    const rootEntry = this.indexByAnilistId.get(anilistId);
    if (rootEntry) {
      return rootEntry.rootAnilistId ?? rootEntry.anilistId ?? null;
    }
    return this.sequelAnilistIdToRootAnilistId.get(anilistId) ?? null;
  }

  /**
   * Resolves any sequel DB ID to its parent root DB ID in O(1).
   */
  resolveRootAnimeId(animeId: number): number | null {
    if (this.indexById.has(animeId)) {
      return animeId;
    }
    return this.sequelIdToRootId.get(animeId) ?? null;
  }

  /**
   * O(1) in-memory localized display title lookup (zero DB queries when indexed).
   */
  getDisplayTitleFromIndex(
    animeId: number,
    lang: 'uk' | 'en' | 'ru' = 'en',
  ): string | null {
    const entry = this.indexById.get(animeId) ?? this.sequelCompactById.get(animeId);
    if (!entry) return null;
    if (lang === 'uk' && entry.titleUk) return entry.titleUk;
    if (lang === 'ru' && entry.titleRu) return entry.titleRu;
    return (
      entry.titleEn ||
      entry.titleRomaji ||
      entry.titleUk ||
      entry.titleRu ||
      null
    );
  }

  /**
   * Ultra-fast O(1) franchise-forgiving guess evaluator backed by in-memory Maps.
   * Performs ZERO PostgreSQL queries on the hot path; falls back to DB only if
   * the index has not finished loading or an ID is missing from RAM.
   *
   * Optionally accepts an explicit `targetRootAnilistId` (e.g. from `AnimeOpening`)
   * so franchise clusters match reliably even if a player submits any season row.
   */
  async evaluateGuessFast(
    guessedAnimeId: string | number,
    targetAnimeId: string | number,
    lang: 'uk' | 'en' | 'ru' = 'en',
    targetRootAnilistId?: number | null,
  ): Promise<{ displayTitle: string; matchesFranchise: boolean }> {
    const guessedNumericId =
      typeof guessedAnimeId === 'number'
        ? guessedAnimeId
        : Number.parseInt(String(guessedAnimeId), 10);
    const targetNumericId =
      typeof targetAnimeId === 'number'
        ? targetAnimeId
        : Number.parseInt(String(targetAnimeId), 10);

    if (!Number.isInteger(guessedNumericId) || guessedNumericId <= 0) {
      return { displayTitle: 'Unknown Anime', matchesFranchise: false };
    }

    if (this.indexLoaded) {
      const guessedEntry =
        this.indexById.get(guessedNumericId) ??
        this.sequelCompactById.get(guessedNumericId);
      const targetEntry =
        Number.isInteger(targetNumericId) && targetNumericId > 0
          ? (this.indexById.get(targetNumericId) ??
            this.sequelCompactById.get(targetNumericId))
          : undefined;

      if (guessedEntry) {
        const displayTitle =
          (lang === 'uk' && guessedEntry.titleUk) ||
          (lang === 'ru' && guessedEntry.titleRu) ||
          guessedEntry.titleEn ||
          guessedEntry.titleRomaji ||
          guessedEntry.titleUk ||
          guessedEntry.titleRu ||
          `Anime #${guessedNumericId}`;

        if (guessedNumericId === targetNumericId) {
          return { displayTitle, matchesFranchise: true };
        }

        const guessedCanonicalRoot =
          this.resolveFranchiseRootAnilistId(guessedNumericId);
        const resolvedTargetRoot =
          targetRootAnilistId != null
            ? (this.resolveRootAnilistIdByAnilistId(targetRootAnilistId) ??
              targetRootAnilistId)
            : Number.isInteger(targetNumericId) && targetNumericId > 0
              ? this.resolveFranchiseRootAnilistId(targetNumericId)
              : null;

        if (
          guessedCanonicalRoot != null &&
          resolvedTargetRoot != null &&
          guessedCanonicalRoot === resolvedTargetRoot
        ) {
          return { displayTitle, matchesFranchise: true };
        }

        if (
          targetRootAnilistId != null &&
          (guessedEntry.anilistId === targetRootAnilistId ||
            guessedEntry.rootAnilistId === targetRootAnilistId)
        ) {
          return { displayTitle, matchesFranchise: true };
        }

        if (targetEntry) {
          const matchesFranchise = matchesAnimeFranchise(
            guessedEntry,
            targetEntry,
          );
          return { displayTitle, matchesFranchise };
        }
      }
    }

    // Fallback when index is not yet warmed or a newly inserted ID isn't in RAM
    try {
      const [guessedAnime, targetAnime] = await Promise.all([
        this.findPublicById(guessedNumericId),
        Number.isInteger(targetNumericId) && targetNumericId > 0
          ? this.findPublicById(targetNumericId)
          : Promise.resolve(null),
      ]);

      const displayTitle =
        (lang === 'uk' && guessedAnime.titleUk) ||
        (lang === 'ru' && guessedAnime.titleRu) ||
        guessedAnime.titleEn ||
        guessedAnime.titleRomaji ||
        guessedAnime.titleUk ||
        guessedAnime.titleRu ||
        `Anime #${guessedNumericId}`;

      if (
        targetRootAnilistId != null &&
        (guessedAnime.anilistId === targetRootAnilistId ||
          guessedAnime.rootAnilistId === targetRootAnilistId)
      ) {
        return { displayTitle, matchesFranchise: true };
      }

      if (!targetAnime) {
        return {
          displayTitle,
          matchesFranchise: guessedNumericId === targetNumericId,
        };
      }

      return {
        displayTitle,
        matchesFranchise: matchesAnimeFranchise(guessedAnime, targetAnime),
      };
    } catch {
      return {
        displayTitle: `Anime #${guessedNumericId}`,
        matchesFranchise: guessedNumericId === targetNumericId,
      };
    }
  }

  /**
   * Proxies anime character search to the public AniList GraphQL API with
   * two-tier caching (in-memory + Redis) so users can search and showcase
   * any anime character with portrait images and source anime title.
   */
  async searchCharacters(rawQuery: string): Promise<CharacterSearchResult[]> {
    const query = (rawQuery ?? '').trim();
    if (query.length < 2) {
      return [];
    }

    const cacheKey = query.toLowerCase();
    const now = Date.now();
    const memCached = this.characterSearchCache.get(cacheKey);
    if (memCached && memCached.expiresAt > now) {
      return memCached.data;
    }

    const redisKey = `anime:char_search:${cacheKey}`;
    if (this.redisService) {
      try {
        const rawCached = await this.redisService.getClient().get(redisKey);
        if (rawCached) {
          const parsed = JSON.parse(rawCached) as CharacterSearchResult[];
          if (Array.isArray(parsed)) {
            this.setCharacterMemoryCache(cacheKey, parsed);
            return parsed;
          }
        }
      } catch {
        // Proceed to AniList live fetch on Redis error
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'AnimeGuesser/1.0 (https://github.com/anime-guesser)',
        },
        body: JSON.stringify({
          query: ANILIST_CHARACTER_SEARCH_QUERY,
          variables: { q: query },
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`AniList HTTP ${response.status}`);
      }

      const payload = (await response.json()) as {
        data?: {
          Page?: {
            characters?: Array<{
              id?: number;
              name?: { full?: string | null };
              image?: { large?: string | null };
              media?: {
                nodes?: Array<{
                  title?: {
                    romaji?: string | null;
                    english?: string | null;
                  };
                }>;
              };
            }>;
          };
        };
      };

      const characters = payload.data?.Page?.characters ?? [];
      const mapped: CharacterSearchResult[] = [];

      for (const char of characters) {
        const id = Number(char?.id);
        const name = char?.name?.full?.trim();
        const imageUrl = char?.image?.large?.trim();
        if (!Number.isInteger(id) || id <= 0 || !name || !imageUrl) {
          continue;
        }
        const mediaNode = char?.media?.nodes?.[0];
        const animeTitle =
          mediaNode?.title?.english?.trim() ||
          mediaNode?.title?.romaji?.trim() ||
          undefined;

        mapped.push({
          id,
          name,
          imageUrl,
          ...(animeTitle ? { animeTitle } : {}),
        });
      }

      this.setCharacterMemoryCache(cacheKey, mapped);
      if (this.redisService && mapped.length > 0) {
        try {
          await this.redisService
            .getClient()
            .set(
              redisKey,
              JSON.stringify(mapped),
              'EX',
              AnimeService.CHAR_REDIS_TTL_SECONDS,
            );
        } catch {
          // Ignore Redis cache write error
        }
      }

      return mapped;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `AniList character search failed for query="${query}": ${msg}`,
      );
      return [];
    } finally {
      clearTimeout(timer);
    }
  }

  private setCharacterMemoryCache(
    key: string,
    data: CharacterSearchResult[],
  ): void {
    if (this.characterSearchCache.size >= 500) {
      const oldestKey = this.characterSearchCache.keys().next().value;
      if (oldestKey) {
        this.characterSearchCache.delete(oldestKey);
      }
    }
    this.characterSearchCache.set(key, {
      expiresAt: Date.now() + AnimeService.CHAR_CACHE_TTL_MS,
      data,
    });
  }

  /**
   * Convenience wrapper accepting a raw query string (defaults to top 15 results).
   */
  async search(
    query: string,
    limit: number = AnimeService.DEFAULT_SEARCH_LIMIT,
  ): Promise<AnimeSearchResult[]> {
    return this.searchMultilingual({ q: query, limit });
  }

  /**
   * Serves multilingual anime autocomplete purely from RAM (0 PostgreSQL queries
   * per keystroke, < 10ms even under concurrent 10-30 player multiplayer load).
   *
   * Ranking priority:
   *   1) Exact primary title match (500)
   *   2) Prefix primary title match (400)
   *   3) Word-start primary title match (300)
   *   4) Exact/prefix synonym match (250)
   *   5) Substring primary title match (220)
   *   6) Substring synonym or linked sequel title match -> resolves to root (200)
   *   7) Multi-token all-words match (150)
   * Ties broken by `popularity DESC`, then `id ASC`. Returns top `limit` (default 12).
   */
  async searchMultilingual(dto: SearchAnimeDto): Promise<AnimeSearchResult[]> {
    const query = (dto.q ?? '').trim();
    const limit = Math.min(
      Math.max(dto.limit ?? AnimeService.DEFAULT_SEARCH_LIMIT, 1),
      25,
    );

    if (query.length < 2) {
      return [];
    }

    if (!this.indexLoaded) {
      await this.refreshSearchIndex();
    }

    if (this.searchIndex.length === 0) {
      return [];
    }

    const qLower = query.toLowerCase();
    const cacheKey = `${limit}:${qLower}`;
    const cachedHit = this.searchQueryCache.get(cacheKey);
    if (cachedHit) {
      // Refresh LRU recency
      this.searchQueryCache.delete(cacheKey);
      this.searchQueryCache.set(cacheKey, cachedHit);
      return cachedHit;
    }

    let isLatin1Query = true;
    for (let c = 0; c < qLower.length; c++) {
      if (qLower.charCodeAt(c) > 255) {
        isLatin1Query = false;
        break;
      }
    }

    const qNorm = normalizeSearchString(query);
    const qTokens = qNorm ? qNorm.split(' ').filter((t) => t.length > 0) : [];
    const hasMultiTokens = qTokens.length > 1;
    const useNorm = qNorm.length >= 2 && qNorm !== qLower;

    const scored: Array<{ entry: AnimeIndexEntry; score: number }> = [];

    for (let i = 0; i < this.searchIndex.length; i++) {
      const entry = this.searchIndex[i];

      // Single-pass 1-byte SIMD (or intl) fast-reject
      const primaryBlob = isLatin1Query ? entry.asciiBlob : entry.intlBlob;
      const blobHit =
        (primaryBlob.length > 0 && primaryBlob.indexOf(qLower) !== -1) ||
        (useNorm &&
          entry.fastNormBlob.length > 0 &&
          entry.fastNormBlob.indexOf(qNorm) !== -1);

      if (!blobHit) {
        if (!hasMultiTokens) {
          continue;
        }
        // Check if every query token appears in the normalized title/synonym blob
        if (entry.fastNormBlob.length === 0) {
          continue;
        }
        let allTokensFound = true;
        for (let t = 0; t < qTokens.length; t++) {
          if (entry.fastNormBlob.indexOf(qTokens[t]) === -1) {
            allTokensFound = false;
            break;
          }
        }
        if (!allTokensFound) {
          continue;
        }
        scored.push({ entry, score: 150 });
        continue;
      }

      let bestScore = 0;

      // Primary localized titles: exact (500) -> prefix (400) -> word-start (300) -> substring (220)
      for (let j = 0; j < entry.primaryLower.length; j++) {
        const title = entry.primaryLower[j];
        if (title === qLower) {
          bestScore = 500;
          break;
        }
        if (title.startsWith(qLower)) {
          if (bestScore < 400) bestScore = 400;
        } else if (hasWordStartMatch(title, qLower)) {
          if (bestScore < 300) bestScore = 300;
        } else if (title.indexOf(qLower) !== -1) {
          if (bestScore < 220) bestScore = 220;
        }
      }

      if (bestScore < 500 && useNorm) {
        for (let j = 0; j < entry.primaryNorm.length; j++) {
          const normTitle = entry.primaryNorm[j];
          if (normTitle === qNorm) {
            bestScore = 500;
            break;
          }
          if (normTitle.startsWith(qNorm)) {
            if (bestScore < 400) bestScore = 400;
          } else if (hasWordStartMatch(normTitle, qNorm)) {
            if (bestScore < 300) bestScore = 300;
          } else if (normTitle.indexOf(qNorm) !== -1) {
            if (bestScore < 220) bestScore = 220;
          }
        }
      }

      // Synonyms: exact/prefix (250) -> substring (200)
      if (bestScore < 250) {
        for (let j = 0; j < entry.synonymsLower.length; j++) {
          const syn = entry.synonymsLower[j];
          if (syn === qLower || syn.startsWith(qLower)) {
            bestScore = 250;
            break;
          }
          if (syn.indexOf(qLower) !== -1 && bestScore < 200) {
            bestScore = 200;
          }
        }
        if (bestScore < 250 && useNorm) {
          for (let j = 0; j < entry.synonymsNorm.length; j++) {
            const syn = entry.synonymsNorm[j];
            if (syn === qNorm || syn.startsWith(qNorm)) {
              bestScore = 250;
              break;
            }
            if (syn.indexOf(qNorm) !== -1 && bestScore < 200) {
              bestScore = 200;
            }
          }
        }
      }

      // Linked sequel titles -> resolves cleanly to root franchise (200)
      if (bestScore < 200) {
        for (let j = 0; j < entry.sequelLower.length; j++) {
          if (entry.sequelLower[j].indexOf(qLower) !== -1) {
            bestScore = 200;
            break;
          }
        }
      }

      if (bestScore > 0) {
        scored.push({ entry, score: bestScore });
      }
    }

    if (scored.length === 0) {
      this.setSearchQueryCache(cacheKey, []);
      return [];
    }

    scored.sort(
      (a, b) =>
        b.score - a.score ||
        b.entry.popularity - a.entry.popularity ||
        a.entry.id - b.entry.id,
    );

    const results: AnimeSearchResult[] = [];
    const maxScan = Math.min(scored.length, limit * 2);
    for (let i = 0; i < maxScan && results.length < limit; i++) {
      results.push(scored[i].entry.searchResult);
    }

    this.setSearchQueryCache(cacheKey, results);
    return results;
  }

  private setSearchQueryCache(
    key: string,
    results: AnimeSearchResult[],
  ): void {
    if (this.searchQueryCache.size >= AnimeService.MAX_SEARCH_QUERY_CACHE) {
      const oldestKey = this.searchQueryCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.searchQueryCache.delete(oldestKey);
      }
    }
    this.searchQueryCache.set(key, results);
  }

  /**
   * Maps a player's current streak to the maximum top-popularity catalog pool size:
   *  - streak < 4  (Rounds 1–4):   top 100 mainstream root TV/MOVIE hits (`popularity > 0`)
   *  - streak < 10 (Rounds 5–10):  top 400 mainstream root TV/MOVIE hits (`popularity > 0`)
   *  - streak < 20 (Rounds 11–20): top 1,500 ranked root titles (`popularity > 0`)
   *  - streak >= 20:               entire 30,000+ eligible root catalog (`null` = uncapped)
   */
  getPopularityPoolLimit(currentStreak: number): number | null {
    if (currentStreak < 4) return 100;
    if (currentStreak < 10) return 400;
    if (currentStreak < 20) return 1500;
    return null;
  }

  /**
   * Selects a random eligible root/base anime (`isSequel: false`, non-null `coverUrl`
   * and `anilistId`) ordered by `popularity DESC` within a strict streak-scaled mainstream
   * difficulty pool while excluding `excludeIds` (the last 30 played anime IDs).
   *
   * Optionally pre-filters candidates to titles matching at least one tag in `requiredAnyTags`
   * (e.g. Action/Fantasy/Supernatural/Sci-Fi/Magic/Super Power/Mecha for Powers image mode)
   * while preserving `isSequel: false` and streak-based popularity scaling.
   *
   * Never picks sequels, Season 2+, Part 2+, or Final Season entries.
   */
  async getRandomAnime(
    excludeIds: Array<string | number> = [],
    currentStreak = 0,
    requiredAnyTags?: string[],
  ): Promise<Anime> {
    const parsedExcludeIds = excludeIds
      .map((rawId) =>
        typeof rawId === 'number' ? rawId : Number.parseInt(String(rawId), 10),
      )
      .filter((id) => Number.isInteger(id) && id > 0);

    const expandedTags =
      requiredAnyTags && requiredAnyTags.length > 0
        ? Array.from(
            new Set(
              requiredAnyTags.flatMap((t) => {
                const trimmed = t.trim();
                return trimmed ? [trimmed, trimmed.toLowerCase()] : [];
              }),
            ),
          )
        : [];

    const baseEligibleWhere: Prisma.AnimeWhereInput = {
      coverUrl: { not: null },
      NOT: { coverUrl: '' },
      anilistId: { not: null },
      isSequel: false,
      ...(expandedTags.length > 0 ? { tags: { hasSome: expandedTags } } : {}),
    };

    const withExclusions = (
      where: Prisma.AnimeWhereInput,
    ): Prisma.AnimeWhereInput =>
      parsedExcludeIds.length > 0
        ? { ...where, id: { notIn: parsedExcludeIds } }
        : where;

    const poolLimit = this.getPopularityPoolLimit(currentStreak);
    const requiresPopularity = currentStreak < 20;
    const requiresMainstreamFormat = currentStreak < 10;

    // Build ordered candidate filter stages from strictest to most permissive fallback
    // (all stages strictly enforce `isSequel: false`)
    const candidateStages: Prisma.AnimeWhereInput[] = [];

    if (requiresPopularity && requiresMainstreamFormat) {
      const mainstreamRanked: Prisma.AnimeWhereInput = {
        ...baseEligibleWhere,
        popularity: { gt: 0 },
        type: { in: ['TV', 'MOVIE'] },
      };
      candidateStages.push(withExclusions(mainstreamRanked));
      candidateStages.push(mainstreamRanked);
    }

    if (requiresPopularity) {
      const anyRanked: Prisma.AnimeWhereInput = {
        ...baseEligibleWhere,
        popularity: { gt: 0 },
      };
      candidateStages.push(withExclusions(anyRanked));
      candidateStages.push(anyRanked);

      // Graceful fallback when popularity scores haven't been synced yet:
      // prefer well-known localized root titles (titleUk or titleRu populated)
      const localizedFallback: Prisma.AnimeWhereInput = {
        ...baseEligibleWhere,
        ...(requiresMainstreamFormat ? { type: { in: ['TV', 'MOVIE'] } } : {}),
        OR: [{ titleUk: { not: null } }, { titleRu: { not: null } }],
      };
      candidateStages.push(withExclusions(localizedFallback));
      candidateStages.push(localizedFallback);
    }

    candidateStages.push(withExclusions(baseEligibleWhere));
    candidateStages.push(baseEligibleWhere);

    let activeWhere: Prisma.AnimeWhereInput | null = null;
    let eligibleCount = 0;

    for (const stageWhere of candidateStages) {
      const count = await this.prisma.anime.count({ where: stageWhere });
      if (count > 0) {
        activeWhere = stageWhere;
        eligibleCount = count;
        break;
      }
    }

    if (!activeWhere || eligibleCount === 0) {
      throw new BadRequestException(
        'No eligible root anime entries available in database. Import the catalog first.',
      );
    }

    const effectivePoolSize =
      poolLimit !== null ? Math.min(eligibleCount, poolLimit) : eligibleCount;

    // Defensive guard against any unmarked season/part/OVA/special entries slipping into random selection
    const triedOffsets = new Set<number>();
    const maxAttempts = Math.min(25, effectivePoolSize);
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      let randomOffset = Math.floor(Math.random() * effectivePoolSize);
      if (triedOffsets.has(randomOffset)) {
        randomOffset = (randomOffset + attempt + 1) % effectivePoolSize;
      }
      triedOffsets.add(randomOffset);

      const [candidate] = await this.prisma.anime.findMany({
        where: activeWhere,
        orderBy: [{ popularity: 'desc' }, { id: 'asc' }],
        skip: randomOffset,
        take: 1,
      });
      if (!candidate) continue;
      if (candidate.isSequel || hasExplicitSequelIndicator(candidate)) {
        continue;
      }
      return candidate;
    }

    // Deterministic clean scan fallback within the active pool (never returns a sequel-titled row)
    const fallbackBatch = await this.prisma.anime.findMany({
      where: activeWhere,
      orderBy: [{ popularity: 'desc' }, { id: 'asc' }],
      take: Math.min(100, effectivePoolSize),
    });
    const cleanCandidates = fallbackBatch.filter(
      (c) => !c.isSequel && !hasExplicitSequelIndicator(c),
    );
    if (cleanCandidates.length > 0) {
      return cleanCandidates[
        Math.floor(Math.random() * cleanCandidates.length)
      ];
    }

    throw new BadRequestException(
      'No eligible root anime entries available in database. Import the catalog first.',
    );
  }

  async findPublicById(id: number): Promise<AnimeSearchResult> {
    const cached = this.indexById.get(id);
    if (cached) {
      return cached.searchResult;
    }

    const anime = await this.prisma.anime.findUnique({
      where: { id },
      select: {
        id: true,
        anilistId: true,
        titleEn: true,
        titleRomaji: true,
        titleJa: true,
        titleUk: true,
        titleRu: true,
        synonyms: true,
        coverUrl: true,
        type: true,
        year: true,
        isSequel: true,
        rootAnilistId: true,
      },
    });
    if (!anime) {
      throw new NotFoundException(`Anime with ID ${id} not found`);
    }
    return cleanAnimeDisplayTitles(anime);
  }
}
