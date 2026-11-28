import { Injectable, Logger } from '@nestjs/common';
import { Anime, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  ImageDifficultyTier,
  ImageGameCategory,
  ImagePoolEntry,
  TieredImagePool,
  TieredImagePoolBuckets,
} from './dto/image-game.dto';

interface AniListCharacterNode {
  id: number;
  name: string;
  role: 'MAIN' | 'SUPPORTING' | 'BACKGROUND' | string;
  gender: string | null;
  favourites: number;
  imageUrl: string;
}

const ANILIST_MEDIA_CHARACTERS_QUERY = `
query ($anilistId: Int) {
  Media(id: $anilistId, type: ANIME) {
    characters(sort: [ROLE, FAVOURITES_DESC], perPage: 50) {
      edges {
        role
        node {
          id
          name {
            full
          }
          gender
          favourites
          image {
            large
          }
        }
      }
    }
  }
}
`;

export const STEP_TIERS: readonly [
  ImageDifficultyTier,
  ImageDifficultyTier,
  ImageDifficultyTier,
  ImageDifficultyTier,
] = ['HARD', 'MEDIUM_HARD', 'MEDIUM', 'EASY'];

@Injectable()
export class ImageSourceService {
  private readonly logger = new Logger(ImageSourceService.name);
  private static readonly NEGATIVE_CACHE_TTL_SECONDS = 24 * 60 * 60; // 24 hours
  private static readonly EXTERNAL_TIMEOUT_MS = 6_000;
  private static readonly USER_AGENT =
    'AnimeGuesserImageSource/1.0 (https://github.com/anime-guesser)';

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
  ) {}

  /**
   * Returns a cached `version: 2` tiered image pool from PostgreSQL (`AnimeImagePack`)
   * or lazily sources characters from AniList GraphQL, classifies them into
   * `HARD` / `MEDIUM_HARD` / `MEDIUM` / `EASY` buckets, and persists the pool.
   *
   * Legacy flat 4-item arrays (`Array.isArray(pack.items)`) are treated as stale and
   * lazily rebuilt into the `version: 2` tiered pool format.
   *
   * Returns `null` if the anime cannot yield >= 4 valid character images and records
   * a 24h negative cache key in Redis (`img_pack_skip:<animeId>:<category>`) unless
   * sourcing failed due to a transient error.
   */
  async getOrCreateImagePool(
    anime: Anime,
    category: ImageGameCategory,
  ): Promise<TieredImagePool | null> {
    // 1. Check PostgreSQL cache first (legacy flat arrays are treated as stale and rebuilt)
    const cached = await this.prisma.animeImagePack.findUnique({
      where: {
        animeId_category: {
          animeId: anime.id,
          category,
        },
      },
    });

    if (cached) {
      const parsed = this.validateStoredPool(cached.items);
      if (parsed) {
        return parsed;
      }
      this.logger.debug(
        `Rebuilding stale/legacy AnimeImagePack into version:2 pool for animeId=${anime.id} category=${category}`,
      );
    }

    // 2. Check Redis 24h negative skip cache
    const skipKey = this.buildSkipKey(anime.id, category);
    if (await this.isNegativeCached(skipKey)) {
      return null;
    }

    // 3. Source & classify all valid AniList character candidates into 4 difficulty buckets
    let pool: TieredImagePool | null = null;
    let shouldNegativeCache = true;

    try {
      pool = await this.sourceCharacterPoolFromAniList(anime, category);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Image pool sourcing failed for animeId=${anime.id} category=${category}: ${msg}`,
      );
      shouldNegativeCache = false;
      pool = null;
    }

    if (pool) {
      try {
        await this.prisma.animeImagePack.upsert({
          where: {
            animeId_category: {
              animeId: anime.id,
              category,
            },
          },
          create: {
            animeId: anime.id,
            category,
            items: pool as unknown as Prisma.InputJsonValue,
          },
          update: {
            items: pool as unknown as Prisma.InputJsonValue,
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(
          `Failed to persist AnimeImagePack pool for animeId=${anime.id} category=${category}: ${msg}`,
        );
      }
      return pool;
    }

    if (shouldNegativeCache) {
      await this.setNegativeCache(skipKey);
    }

    return null;
  }

  /**
   * Deletes a cached `AnimeImagePack` row (e.g. when a previously cached upstream
   * image fails during playback) so the anime can be freshly re-sourced next time.
   */
  async invalidateCachedPool(
    animeId: number,
    category: ImageGameCategory,
  ): Promise<void> {
    if (!Number.isInteger(animeId) || animeId <= 0) {
      return;
    }

    try {
      const deleted = await this.prisma.animeImagePack.deleteMany({
        where: { animeId, category },
      });
      if (deleted.count > 0) {
        this.logger.warn(
          `Invalidated cached AnimeImagePack for animeId=${animeId} category=${category} after upstream playback failure`,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Failed to invalidate AnimeImagePack for animeId=${animeId} category=${category}: ${msg}`,
      );
    }
  }

  /**
   * Fetches up to 50 valid characters from AniList GraphQL API for `characters`, `female`,
   * or `male` categories, sorts them by obscurity (`role` weight + `favourites` ascending),
   * and distributes ALL valid candidates across the 4 difficulty buckets (`>= 1` per bucket).
   */
  private async sourceCharacterPoolFromAniList(
    anime: Anime,
    category: ImageGameCategory,
  ): Promise<TieredImagePool | null> {
    if (!anime.anilistId) {
      return null;
    }

    const response = await this.fetchWithTimeout(
      'https://graphql.anilist.co',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': ImageSourceService.USER_AGENT,
        },
        body: JSON.stringify({
          query: ANILIST_MEDIA_CHARACTERS_QUERY,
          variables: { anilistId: anime.anilistId },
        }),
      },
      ImageSourceService.EXTERNAL_TIMEOUT_MS,
    );

    if (!response.ok) {
      throw new Error(`AniList GraphQL HTTP ${response.status}`);
    }

    const payload = (await response.json()) as {
      data?: {
        Media?: {
          characters?: {
            edges?: Array<{
              role?: string | null;
              node?: {
                id?: number | null;
                name?: { full?: string | null } | null;
                gender?: string | null;
                favourites?: number | null;
                image?: { large?: string | null } | null;
              } | null;
            }>;
          } | null;
        } | null;
      };
    };

    const edges = payload.data?.Media?.characters?.edges ?? [];
    if (edges.length < 4) {
      return null;
    }

    const seenIds = new Set<number>();
    const seenUrls = new Set<string>();
    const seenNames = new Set<string>();
    const validCharacters: AniListCharacterNode[] = [];

    for (const edge of edges) {
      const node = edge?.node;
      const id = Number(node?.id);
      const name = node?.name?.full?.trim();
      const imageUrl = node?.image?.large?.trim();
      const gender = node?.gender?.trim() ?? null;
      const favourites = Number.isFinite(node?.favourites)
        ? Number(node?.favourites)
        : 0;
      const role = (edge?.role ?? 'SUPPORTING').toUpperCase();

      if (!Number.isInteger(id) || id <= 0 || !name || !imageUrl) {
        continue;
      }
      if (!this.isValidAniListImageUrl(imageUrl)) {
        continue;
      }
      if (category === 'female' && gender?.toLowerCase() !== 'female') {
        continue;
      }
      if (category === 'male' && gender?.toLowerCase() !== 'male') {
        continue;
      }
      const normalizedName = name.toLowerCase();
      if (
        seenIds.has(id) ||
        seenUrls.has(imageUrl) ||
        seenNames.has(normalizedName)
      ) {
        continue;
      }

      seenIds.add(id);
      seenUrls.add(imageUrl);
      seenNames.add(normalizedName);
      validCharacters.push({
        id,
        name,
        role,
        gender,
        favourites,
        imageUrl,
      });

      if (validCharacters.length >= 50) {
        break;
      }
    }

    if (validCharacters.length < 4) {
      return null;
    }

    return this.distributeCharactersIntoTieredPool(validCharacters);
  }

  /**
   * Sorts all valid characters by obscurity (role weight + favourites ascending,
   * from most obscure BACKGROUND to most iconic MAIN) and distributes ALL of them
   * across `HARD`, `MEDIUM_HARD`, `MEDIUM`, and `EASY` (guaranteeing >= 1 per bucket).
   */
  private distributeCharactersIntoTieredPool(
    characters: AniListCharacterNode[],
  ): TieredImagePool | null {
    if (characters.length < 4) {
      return null;
    }

    const roleWeight = (role: string): number => {
      if (role === 'MAIN') return 2;
      if (role === 'SUPPORTING') return 1;
      return 0; // BACKGROUND or other
    };

    const sortedByObscurity = [...characters].sort(
      (a, b) =>
        roleWeight(a.role) - roleWeight(b.role) ||
        a.favourites - b.favourites ||
        a.id - b.id,
    );

    const buckets: TieredImagePoolBuckets = {
      HARD: [],
      MEDIUM_HARD: [],
      MEDIUM: [],
      EASY: [],
    };

    const total = sortedByObscurity.length;
    for (let i = 0; i < total; i++) {
      const tierIdx = Math.min(3, Math.floor((i * 4) / total));
      const tier = STEP_TIERS[tierIdx];
      const char = sortedByObscurity[i];
      buckets[tier].push({
        url: char.imageUrl,
        label: char.name,
      });
    }

    return {
      version: 2,
      buckets,
    };
  }

  private isValidAniListImageUrl(url: string): boolean {
    if (!/^https?:\/\//i.test(url)) return false;
    const lowered = url.toLowerCase();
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

  /**
   * Validates that stored `AnimeImagePack.items` matches the `version: 2` tiered pool format.
   * Any legacy flat 4-item array (`Array.isArray(raw)`) returns `null` so it is lazily rebuilt.
   */
  private validateStoredPool(raw: Prisma.JsonValue): TieredImagePool | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return null;
    }

    const rec = raw as Record<string, unknown>;
    if (rec.version !== 2) {
      return null;
    }

    const rawBuckets = rec.buckets;
    if (
      !rawBuckets ||
      typeof rawBuckets !== 'object' ||
      Array.isArray(rawBuckets)
    ) {
      return null;
    }

    const bucketsRec = rawBuckets as Record<string, unknown>;
    const buckets: TieredImagePoolBuckets = {
      HARD: [],
      MEDIUM_HARD: [],
      MEDIUM: [],
      EASY: [],
    };

    for (const tier of STEP_TIERS) {
      const list = bucketsRec[tier];
      if (!Array.isArray(list) || list.length === 0) {
        return null;
      }

      const validEntries: ImagePoolEntry[] = [];
      for (const item of list) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          continue;
        }
        const entry = item as Record<string, unknown>;
        const url = typeof entry.url === 'string' ? entry.url.trim() : '';
        const label = typeof entry.label === 'string' ? entry.label.trim() : '';
        if (url && label) {
          validEntries.push({ url, label });
        }
      }

      if (validEntries.length === 0) {
        return null;
      }

      buckets[tier] = validEntries;
    }

    return {
      version: 2,
      buckets,
    };
  }

  private buildSkipKey(animeId: number, category: ImageGameCategory): string {
    return `img_pack_skip:${animeId}:${category}`;
  }

  private async isNegativeCached(key: string): Promise<boolean> {
    try {
      const val = await this.redisService.getClient().get(key);
      return val === '1';
    } catch {
      return false;
    }
  }

  private async setNegativeCache(key: string): Promise<void> {
    try {
      await this.redisService
        .getClient()
        .set(key, '1', 'EX', ImageSourceService.NEGATIVE_CACHE_TTL_SECONDS);
    } catch {
      // Ignore Redis cache write failure
    }
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit = {},
    timeoutMs: number = ImageSourceService.EXTERNAL_TIMEOUT_MS,
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        ...init,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }
}
