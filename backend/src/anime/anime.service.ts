import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Anime, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  cleanAnimeDisplayTitles,
  extractFranchisePrefix,
  hasExplicitSequelIndicator,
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

export interface CharacterSearchResult {
  id: number;
  name: string;
  imageUrl: string;
  animeTitle?: string;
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
export class AnimeService {
  private readonly logger = new Logger(AnimeService.name);
  private static readonly DEFAULT_SEARCH_LIMIT = 15;
  private static readonly CHAR_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour in-memory
  private static readonly CHAR_REDIS_TTL_SECONDS = 24 * 60 * 60; // 24 hours Redis
  private readonly characterSearchCache = new Map<
    string,
    { expiresAt: number; data: CharacterSearchResult[] }
  >();

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redisService?: RedisService,
  ) {}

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
   * Performs fast, NULL-safe multilingual autocomplete across the 30,000+ anime catalog.
   * Strictly returns whole-anime franchises ONLY (`isSequel = FALSE` + defensive sequel
   * regex exclusion + deduplication by `rootAnilistId` / normalized base title) and
   * strips trailing `"Season 1"` / `"1st Season"` / `"Сезон 1"` display suffixes.
   *
   * Combines case-insensitive substring matching (`ILIKE '%query%'`) with PostgreSQL
   * `pg_trgm` trigram similarity (`SIMILARITY(...) > 0.15`) across all localized title
   * columns and `synonyms`, ranking:
   *   1) Exact title matches first, prefix matches second, substring matches third, fuzzy fourth
   *   2) Highest trigram similarity and popularity descending
   */
  async searchMultilingual(dto: SearchAnimeDto): Promise<AnimeSearchResult[]> {
    const query = (dto.q ?? '').trim();
    const limit = dto.limit ?? AnimeService.DEFAULT_SEARCH_LIMIT;

    if (query.length < 2) {
      return [];
    }

    const prefixPattern = `${query}%`;
    const substringPattern = `%${query}%`;
    const fetchLimit = Math.min(Math.max(limit * 4, 40), 100);

    type RankedSearchRow = AnimeSearchResult & {
      matchTier?: number;
      popularity?: number;
    };

    try {
      const [directResults, resolvedFromSequels] = await Promise.all([
        this.prisma.$queryRaw<RankedSearchRow[]>`
          SELECT
            a."id",
            a."anilistId",
            a."titleEn",
            a."titleRomaji",
            a."titleJa",
            a."titleUk",
            a."titleRu",
            a."synonyms",
            a."coverUrl",
            a."type",
            a."year",
            a."isSequel",
            a."rootAnilistId",
            a."popularity",
            CASE
              WHEN LOWER(COALESCE(a."titleEn", '')) = LOWER(${query})
                OR LOWER(COALESCE(a."titleRomaji", '')) = LOWER(${query})
                OR LOWER(COALESCE(a."titleUk", '')) = LOWER(${query})
                OR LOWER(COALESCE(a."titleRu", '')) = LOWER(${query})
                OR LOWER(COALESCE(a."titleJa", '')) = LOWER(${query})
              THEN 4
              WHEN COALESCE(a."titleEn", '') ILIKE ${prefixPattern}
                OR COALESCE(a."titleRomaji", '') ILIKE ${prefixPattern}
                OR COALESCE(a."titleUk", '') ILIKE ${prefixPattern}
                OR COALESCE(a."titleRu", '') ILIKE ${prefixPattern}
                OR COALESCE(a."titleJa", '') ILIKE ${prefixPattern}
              THEN 3
              WHEN COALESCE(a."titleEn", '') ILIKE ${substringPattern}
                OR COALESCE(a."titleRomaji", '') ILIKE ${substringPattern}
                OR COALESCE(a."titleUk", '') ILIKE ${substringPattern}
                OR COALESCE(a."titleRu", '') ILIKE ${substringPattern}
                OR COALESCE(a."titleJa", '') ILIKE ${substringPattern}
                OR COALESCE(array_to_string(a."synonyms", ' '), '') ILIKE ${substringPattern}
              THEN 2
              ELSE 1
            END AS "matchTier"
          FROM "Anime" a
          WHERE
            a."isSequel" = FALSE
            AND (
              COALESCE(a."titleEn", '') ILIKE ${substringPattern}
              OR COALESCE(a."titleRomaji", '') ILIKE ${substringPattern}
              OR COALESCE(a."titleUk", '') ILIKE ${substringPattern}
              OR COALESCE(a."titleRu", '') ILIKE ${substringPattern}
              OR COALESCE(a."titleJa", '') ILIKE ${substringPattern}
              OR COALESCE(array_to_string(a."synonyms", ' '), '') ILIKE ${substringPattern}
              OR SIMILARITY(COALESCE(a."titleEn", ''), ${query}) > 0.15
              OR SIMILARITY(COALESCE(a."titleRomaji", ''), ${query}) > 0.15
              OR SIMILARITY(COALESCE(a."titleUk", ''), ${query}) > 0.15
              OR SIMILARITY(COALESCE(a."titleRu", ''), ${query}) > 0.15
              OR SIMILARITY(COALESCE(a."titleJa", ''), ${query}) > 0.15
              OR SIMILARITY(COALESCE(array_to_string(a."synonyms", ' '), ''), ${query}) > 0.15
            )
          ORDER BY
            "matchTier" DESC,
            GREATEST(
              SIMILARITY(COALESCE(a."titleEn", ''), ${query}),
              SIMILARITY(COALESCE(a."titleRomaji", ''), ${query}),
              SIMILARITY(COALESCE(a."titleUk", ''), ${query}),
              SIMILARITY(COALESCE(a."titleRu", ''), ${query}),
              SIMILARITY(COALESCE(a."titleJa", ''), ${query}),
              SIMILARITY(COALESCE(array_to_string(a."synonyms", ' '), ''), ${query})
            ) DESC,
            a."popularity" DESC,
            a."id" ASC
          LIMIT ${fetchLimit};
        `,
        // Smart Sequel-to-Root Resolution: e.g. searching "Shippuden" or "Mugen Train"
        // resolves the matched sequel via rootAnilistId to its clean root franchise row
        // and ranks it ahead of fuzzy-only trigram matches.
        this.prisma.$queryRaw<RankedSearchRow[]>`
          SELECT * FROM (
            SELECT DISTINCT ON (r."id")
              r."id",
              r."anilistId",
              r."titleEn",
              r."titleRomaji",
              r."titleJa",
              r."titleUk",
              r."titleRu",
              r."synonyms",
              r."coverUrl",
              r."type",
              r."year",
              r."isSequel",
              r."rootAnilistId",
              r."popularity",
              2 AS "matchTier"
            FROM "Anime" s
            INNER JOIN "Anime" r
              ON r."anilistId" = s."rootAnilistId"
              AND r."isSequel" = FALSE
            WHERE
              s."isSequel" = TRUE
              AND s."rootAnilistId" IS NOT NULL
              AND (
                COALESCE(s."titleEn", '') ILIKE ${substringPattern}
                OR COALESCE(s."titleRomaji", '') ILIKE ${substringPattern}
                OR COALESCE(s."titleUk", '') ILIKE ${substringPattern}
                OR COALESCE(s."titleRu", '') ILIKE ${substringPattern}
                OR COALESCE(s."titleJa", '') ILIKE ${substringPattern}
                OR COALESCE(array_to_string(s."synonyms", ' '), '') ILIKE ${substringPattern}
              )
            ORDER BY r."id", r."popularity" DESC
          ) sub
          ORDER BY sub."popularity" DESC, sub."id" ASC
          LIMIT 25;
        `,
      ]);

      // Merge direct matches and sequel-resolved roots: exact/prefix/substring first,
      // then sequel-resolved substring hits (ranked by popularity), then fuzzy-only hits.
      const strongDirect = directResults.filter((r) => (r.matchTier ?? 0) >= 2);
      const fuzzyDirect = directResults.filter((r) => (r.matchTier ?? 0) < 2);
      const merged: AnimeSearchResult[] = [
        ...strongDirect,
        ...resolvedFromSequels,
        ...fuzzyDirect,
      ].map(({ matchTier: _m, popularity: _p, ...rest }) => rest);

      return this.filterAndDeduplicateFranchises(merged, limit);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Raw pg_trgm search failed for query="${query}", falling back to Prisma ILIKE: ${msg}`,
      );
      const [fallbackRoots, matchedSequels] = await Promise.all([
        this.prisma.anime.findMany({
          where: {
            isSequel: false,
            OR: [
              { titleRomaji: { contains: query, mode: 'insensitive' } },
              { titleEn: { contains: query, mode: 'insensitive' } },
              { titleJa: { contains: query, mode: 'insensitive' } },
              { titleUk: { contains: query, mode: 'insensitive' } },
              { titleRu: { contains: query, mode: 'insensitive' } },
              { synonyms: { has: query } },
            ],
          },
          orderBy: [{ popularity: 'desc' }, { id: 'asc' }],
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
          take: fetchLimit,
        }),
        this.prisma.anime.findMany({
          where: {
            isSequel: true,
            rootAnilistId: { not: null },
            OR: [
              { titleRomaji: { contains: query, mode: 'insensitive' } },
              { titleEn: { contains: query, mode: 'insensitive' } },
              { titleUk: { contains: query, mode: 'insensitive' } },
              { titleRu: { contains: query, mode: 'insensitive' } },
            ],
          },
          select: { rootAnilistId: true },
          take: 25,
        }),
      ]);

      const sequelRootIds = Array.from(
        new Set(
          matchedSequels
            .map((s) => s.rootAnilistId)
            .filter((id): id is number => typeof id === 'number'),
        ),
      );

      const resolvedRoots =
        sequelRootIds.length > 0
          ? await this.prisma.anime.findMany({
              where: {
                isSequel: false,
                anilistId: { in: sequelRootIds },
              },
              orderBy: [{ popularity: 'desc' }, { id: 'asc' }],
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
            })
          : [];

      return this.filterAndDeduplicateFranchises(
        [...fallbackRoots, ...resolvedRoots],
        limit,
      );
    }
  }

  /**
   * Defensively excludes any remaining season/part/OVA/movie/sequel titles, cleans trailing
   * `"Season 1"` / `", season 1"` / `"1st Season"` / `"Сезон 1"` / `"(TV)"` display suffixes,
   * and deduplicates results by `id`, `rootAnilistId`, normalized base title, AND shorter
   * franchise prefix (before `:` or ` - `) so each franchise appears at most once.
   */
  private filterAndDeduplicateFranchises(
    candidates: AnimeSearchResult[],
    limit: number,
  ): AnimeSearchResult[] {
    const seenIds = new Set<number>();
    const seenRootIds = new Set<number>();
    const seenBaseTitles = new Set<string>();
    const seenFullTitles: string[] = [];
    const deduped: AnimeSearchResult[] = [];

    for (const raw of candidates) {
      if (seenIds.has(raw.id)) continue;
      if (raw.isSequel) continue;
      if (hasExplicitSequelIndicator(raw)) continue;

      const cleaned = cleanAnimeDisplayTitles(raw);

      const franchiseRootId = cleaned.rootAnilistId ?? cleaned.anilistId;
      if (franchiseRootId != null && seenRootIds.has(franchiseRootId)) {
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

      if (baseKeys.some((key) => seenBaseTitles.has(key))) {
        continue;
      }

      // Prefix deduplication: if a shorter root franchise with the same prefix (before `:` / ` - `)
      // is already in the results, skip this child/spin-off subtitle entry.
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

      const matchesExistingPrefix =
        prefixKeys.some((prefix) => seenBaseTitles.has(prefix)) ||
        baseKeys.some((bk) =>
          seenFullTitles.some(
            (existing) =>
              existing.length >= 6 &&
              bk.length > existing.length &&
              bk.startsWith(`${existing} `),
          ),
        );

      if (matchesExistingPrefix) {
        continue;
      }

      seenIds.add(cleaned.id);
      if (franchiseRootId != null) {
        seenRootIds.add(franchiseRootId);
      }
      for (const key of baseKeys) {
        seenBaseTitles.add(key);
        if (key.length >= 6) {
          seenFullTitles.push(key);
        }
      }

      deduped.push(cleaned);
      if (deduped.length >= limit) {
        break;
      }
    }

    return deduped;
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
