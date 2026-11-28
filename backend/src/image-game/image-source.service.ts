import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Anime, Prisma } from '@prisma/client';
import {
  DEFAULT_GEMINI_MODEL,
  resolveGeminiModel,
} from '../ai/gemini-model.util';
import { resolveGroqModels } from '../ai/groq-model.util';
import { AnimeEnrichmentService } from '../anime/anime-enrichment.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  ImageDifficultyTier,
  ImageGameCategory,
  ImagePoolEntry,
  TieredImagePool,
  TieredImagePoolBuckets,
} from './dto/image-game.dto';
import {
  fetchUpstreamImage,
  normalizeImageUrl,
  UpstreamImageFetchError,
} from './upstream-image.util';

interface AniListCharacterNode {
  id: number;
  name: string;
  role: 'MAIN' | 'SUPPORTING' | 'BACKGROUND' | string;
  gender: string | null;
  favourites: number;
  imageUrl: string;
}

interface FandomImageCandidate {
  title: string;
  url: string;
  length: number;
}

type AiClassificationResult =
  | { status: 'ok'; pool: TieredImagePool }
  | { status: 'insufficient' }
  | { status: 'unavailable'; reason: string };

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

const FANDOM_CATEGORY_KEYWORDS: Record<'locations' | 'powers', string[]> = {
  locations: ['Locations', 'Places', 'Settings', 'Cities', 'World'],
  powers: [
    'Abilities',
    'Powers',
    'Techniques',
    'Magic',
    'Weapons',
    'Skills',
    'Jutsu',
    'Quirks',
    'Stands',
    'Devil Fruits',
    'Bankai',
    'Spells',
  ],
};

export const POWERS_SMART_POOL_TAGS = [
  'Action',
  'Fantasy',
  'Supernatural',
  'Sci-Fi',
  'Magic',
  'Super Power',
  'Superpower',
  'Super Powers',
  'Mecha',
];

const BAD_FILENAME_PATTERNS =
  /(?:\.(?:svg|gif)\b|default\.(?:jpg|jpeg|png|webp)|placeholder|no[-_]?image|site[-_]?logo|wikia|fandom|icon|badge|stub|flag|button|navbox|emblem|arrow|bullet|pixel|spacer|transparent)/i;

const BAD_PAGE_TITLE_PREFIXES =
  /^(?:list of\b|category:|file:|template:|user:|user blog:|blog:|talk:|episode\b|chapter\b|volume\b|gallery\b|disambiguation\b|portal:|help:|special:|module:|mediawiki:|thread:|message wall:|forum:)/i;

const BAD_PAGE_TITLE_CONTAINS =
  /(?:\/gallery\b|\(disambiguation\)|\bdisambiguation\b|\bgallery\b|\bepisode\s+\d|\bchapter\s+\d|\bvolume\s+\d)/i;

@Injectable()
export class ImageSourceService {
  private readonly logger = new Logger(ImageSourceService.name);
  private static readonly NEGATIVE_CACHE_TTL_SECONDS = 24 * 60 * 60; // 24 hours
  private static readonly EXTERNAL_TIMEOUT_MS = 6_000;
  private static readonly GEMINI_TIMEOUT_MS = 18_000;
  private static readonly GROQ_TIMEOUT_MS = 18_000;
  private static readonly GEMINI_COOLDOWN_MS = 90_000; // 90 seconds
  private static readonly GROQ_COOLDOWN_MS = 90_000; // 90 seconds
  private static readonly MAX_FANDOM_CANDIDATES = 25;
  private static readonly IMAGE_VERIFY_CONCURRENCY = 5;
  private static readonly USER_AGENT =
    'AnimeGuesserImageSource/1.0 (https://github.com/anime-guesser)';
  private static readonly GEMINI_FALLBACK_MODELS = [DEFAULT_GEMINI_MODEL];

  private geminiCooldownUntil = 0;
  private groqCooldownUntil = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService,
    private readonly animeEnrichmentService: AnimeEnrichmentService,
  ) {}

  /**
   * Returns a cached `version: 2` tiered image pool from PostgreSQL (`AnimeImagePack`)
   * or lazily sources, classifies into `HARD` / `MEDIUM_HARD` / `MEDIUM` / `EASY` buckets,
   * and persists one for the given anime + category.
   *
   * Legacy flat 4-item arrays (`Array.isArray(pack.items)`) are treated as stale and
   * lazily rebuilt into the `version: 2` tiered pool format.
   *
   * Returns `null` if the anime cannot yield >= 4 valid images and records a 24h negative
   * cache key in Redis (`img_pack_skip:<animeId>:<category>`) so the game loop skips it.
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

    // 3. Source & classify all valid candidates into the 4 difficulty buckets
    let pool: TieredImagePool | null = null;
    let shouldNegativeCache = true;

    try {
      if (
        category === 'characters' ||
        category === 'female' ||
        category === 'male'
      ) {
        pool = await this.sourceCharacterPoolFromAniList(anime, category);
      } else {
        const result = await this.sourceFandomPoolWithGemini(anime, category);
        pool = result.pool;
        shouldNegativeCache = result.shouldNegativeCache;
      }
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
    category: 'characters' | 'female' | 'male',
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

  /**
   * Sources up to 25 valid `{ title, url, length }` candidates for `locations` or `powers`
   * from the anime's Fandom wiki, pre-validates their image URLs via `fetchUpstreamImage`
   * (concurrency ~5), and classifies ALL authentic verified entries into the 4 difficulty
   * buckets via a 3-stage quota-proof pipeline:
   *   1) Gemini (`gemini-3.8-flash`) with 90s in-memory cooldown on 429 / RESOURCE_EXHAUSTED
   *   2) Groq fallback chain (`openai/gpt-oss-120b`, `qwen/qwen3.8-27b`, `openai/gpt-oss-20b`, etc.)
   *   3) Zero-AI deterministic fallback sorted by wiki article byte length
   */
  private async sourceFandomPoolWithGemini(
    anime: Anime,
    category: 'locations' | 'powers',
  ): Promise<{ pool: TieredImagePool | null; shouldNegativeCache: boolean }> {
    const slugs = this.collectCandidateFandomSlugs(anime);
    if (slugs.length === 0) {
      return { pool: null, shouldNegativeCache: true };
    }

    const discovery = await this.discoverLiveFandomSlug(slugs);
    if (!discovery.slug) {
      return {
        pool: null,
        shouldNegativeCache: !discovery.hadTransientError,
      };
    }

    const fetchResult = await this.fetchFandomCategoryCandidates(
      discovery.slug,
      category,
      anime,
    );

    if (fetchResult.candidates.length < 4) {
      return {
        pool: null,
        shouldNegativeCache: !fetchResult.hadTransientError,
      };
    }

    const cappedCandidates = fetchResult.candidates.slice(
      0,
      ImageSourceService.MAX_FANDOM_CANDIDATES,
    );

    // Pre-validate candidate URLs before classifying/persisting so 403/404 images are never cached
    const verification = await this.verifyFandomCandidates(
      cappedCandidates,
      ImageSourceService.IMAGE_VERIFY_CONCURRENCY,
    );
    const hadTransientError =
      fetchResult.hadTransientError || verification.hadTransientNetworkError;

    if (verification.verified.length < 4) {
      this.logger.warn(
        `Fandom "${category}" pre-validation left only ${verification.verified.length}/${cappedCandidates.length} fetchable images for animeId=${anime.id}`,
      );
      return {
        pool: null,
        shouldNegativeCache: !hadTransientError,
      };
    }

    const verifiedCandidates = verification.verified;
    const { systemPrompt, userPrompt } = this.buildClassificationPrompts(
      anime,
      category,
      verifiedCandidates,
    );

    // Stage 1: Gemini (with 90s cooldown on 429 / RESOURCE_EXHAUSTED)
    const geminiResult = await this.classifyCandidatesWithGemini(
      systemPrompt,
      userPrompt,
      verifiedCandidates,
    );
    if (geminiResult.status === 'ok') {
      return { pool: geminiResult.pool, shouldNegativeCache: false };
    }
    if (geminiResult.status === 'insufficient') {
      return { pool: null, shouldNegativeCache: true };
    }

    // Stage 2: Groq fallback chain aligned with AiClueService
    this.logger.debug(
      `Gemini unavailable for animeId=${anime.id} category=${category} (${geminiResult.reason}); trying Groq fallback chain`,
    );
    const groqResult = await this.classifyCandidatesWithGroq(
      systemPrompt,
      userPrompt,
      verifiedCandidates,
    );
    if (groqResult.status === 'ok') {
      this.logger.log(
        `Classified Fandom "${category}" pool via Groq fallback for animeId=${anime.id}`,
      );
      return { pool: groqResult.pool, shouldNegativeCache: false };
    }
    if (groqResult.status === 'insufficient') {
      return { pool: null, shouldNegativeCache: true };
    }

    // Stage 3: Zero-AI deterministic fallback sorted by wiki article byte length
    this.logger.warn(
      `Both Gemini (${geminiResult.reason}) and Groq (${groqResult.reason}) unavailable for animeId=${anime.id} category=${category}; using deterministic length-based fallback`,
    );
    const deterministicPool = this.buildDeterministicFandomPool(
      anime,
      verifiedCandidates,
    );
    if (deterministicPool) {
      return { pool: deterministicPool, shouldNegativeCache: false };
    }

    return {
      pool: null,
      shouldNegativeCache: !hadTransientError,
    };
  }

  private collectCandidateFandomSlugs(anime: Anime): string[] {
    const slugs: string[] = [];

    // 1. Check already-discovered fandomUrl in enriched dossier first
    if (
      anime.dossier &&
      typeof anime.dossier === 'object' &&
      !Array.isArray(anime.dossier)
    ) {
      const fandomUrl = (anime.dossier as Record<string, unknown>).fandomUrl;
      if (typeof fandomUrl === 'string') {
        const match = fandomUrl.match(/^https?:\/\/([a-z0-9-]+)\.fandom\.com/i);
        if (match?.[1]) {
          slugs.push(match[1].toLowerCase());
        }
      }
    }

    // 2. Reuse slug generation from AnimeEnrichmentService
    const generated = this.animeEnrichmentService.buildFandomSlugs(
      anime.titleEn,
      anime.titleRomaji,
    );
    for (const slug of generated) {
      if (!slugs.includes(slug)) {
        slugs.push(slug);
      }
    }

    return slugs.slice(0, 5);
  }

  private async discoverLiveFandomSlug(
    slugs: string[],
  ): Promise<{ slug: string | null; hadTransientError: boolean }> {
    let hadTransientError = false;

    for (const slug of slugs) {
      const apiUrl = `https://${slug}.fandom.com/api.php?action=query&meta=siteinfo&siprop=general&format=json`;
      try {
        const resp = await this.fetchWithTimeout(
          apiUrl,
          {
            headers: {
              Accept: 'application/json',
              'User-Agent': ImageSourceService.USER_AGENT,
            },
          },
          3_000,
        );
        if (!resp.ok) {
          if (resp.status === 429 || resp.status >= 500) {
            hadTransientError = true;
          }
          continue;
        }
        if (resp.url.includes('community.fandom.com')) continue;
        const json = (await resp.json()) as {
          query?: { general?: { sitename?: string } };
        };
        if (json.query?.general?.sitename) {
          return { slug, hadTransientError: false };
        }
      } catch {
        hadTransientError = true;
        continue;
      }
    }
    return { slug: null, hadTransientError };
  }

  private async fetchFandomCategoryCandidates(
    slug: string,
    category: 'locations' | 'powers',
    anime: Anime,
  ): Promise<{ candidates: FandomImageCandidate[]; hadTransientError: boolean }> {
    const apiBase = `https://${slug}.fandom.com/api.php`;
    const keywords = FANDOM_CATEGORY_KEYWORDS[category];
    let hadTransientError = false;

    // Discover matching Category: namespaces on this wiki + direct canonical category names
    const categoryTitles = new Set<string>(
      keywords.map((kw) => `Category:${kw}`),
    );

    try {
      const searchQuery = keywords.slice(0, 6).join(' OR ');
      const catSearchParams = new URLSearchParams({
        action: 'query',
        list: 'search',
        srnamespace: '14',
        srsearch: searchQuery,
        srlimit: '10',
        format: 'json',
      });
      const catResp = await this.fetchWithTimeout(
        `${apiBase}?${catSearchParams.toString()}`,
        {
          headers: {
            Accept: 'application/json',
            'User-Agent': ImageSourceService.USER_AGENT,
          },
        },
        3_500,
      );
      if (catResp.ok) {
        const catJson = (await catResp.json()) as {
          query?: { search?: Array<{ title?: string }> };
        };
        for (const item of catJson.query?.search ?? []) {
          const title = item.title?.trim();
          if (title && title.startsWith('Category:')) {
            categoryTitles.add(title);
          }
        }
      } else if (catResp.status === 429 || catResp.status >= 500) {
        hadTransientError = true;
      }
    } catch {
      hadTransientError = true;
      // Proceed with direct canonical category names
    }

    const forbiddenTitleTokens = this.extractForbiddenTitleTokens(anime);
    const seenTitles = new Set<string>();
    const seenUrls = new Set<string>();
    const candidates: FandomImageCandidate[] = [];

    type FandomApiPage = {
      title?: string;
      length?: number;
      original?: { source?: string; width?: number; height?: number };
      thumbnail?: { source?: string; width?: number; height?: number };
    };

    const addPages = (pages: Record<string, FandomApiPage>) => {
      for (const page of Object.values(pages)) {
        if (candidates.length >= ImageSourceService.MAX_FANDOM_CANDIDATES) {
          break;
        }
        const title = page.title?.trim();
        if (!title || seenTitles.has(title.toLowerCase())) {
          continue;
        }

        const length =
          typeof page.length === 'number' &&
          Number.isFinite(page.length) &&
          page.length > 0
            ? page.length
            : 0;

        const imageOptions: Array<{
          url: string;
          width?: number;
          height?: number;
        }> = [];
        const normalizedThumb = page.thumbnail?.source
          ? normalizeImageUrl(page.thumbnail.source)
          : null;
        if (normalizedThumb) {
          imageOptions.push({
            url: normalizedThumb,
            width: page.thumbnail?.width,
            height: page.thumbnail?.height,
          });
        }
        const normalizedOrig = page.original?.source
          ? normalizeImageUrl(page.original.source)
          : null;
        if (normalizedOrig && normalizedOrig !== normalizedThumb) {
          imageOptions.push({
            url: normalizedOrig,
            width: page.original?.width,
            height: page.original?.height,
          });
        }

        const chosen = imageOptions.find(
          (opt) =>
            !seenUrls.has(opt.url) &&
            this.isValidFandomCandidate(
              title,
              opt.url,
              opt.width,
              opt.height,
              forbiddenTitleTokens,
            ),
        );
        if (!chosen) continue;

        seenTitles.add(title.toLowerCase());
        seenUrls.add(chosen.url);
        candidates.push({ title, url: chosen.url, length });
      }
    };

    // Query category members + pageimages|info (original|thumbnail) in small parallel batches
    const categoriesToQuery = Array.from(categoryTitles).slice(0, 10);
    const batchResults = await Promise.allSettled(
      categoriesToQuery.map(async (catTitle) => {
        const params = new URLSearchParams({
          action: 'query',
          generator: 'categorymembers',
          gcmtitle: catTitle,
          gcmnamespace: '0',
          gcmlimit: '25',
          prop: 'pageimages|info',
          piprop: 'original|thumbnail',
          pithumbsize: '700',
          format: 'json',
        });
        const resp = await this.fetchWithTimeout(
          `${apiBase}?${params.toString()}`,
          {
            headers: {
              Accept: 'application/json',
              'User-Agent': ImageSourceService.USER_AGENT,
            },
          },
          4_500,
        );
        if (!resp.ok) {
          return {
            pages: {} as Record<string, FandomApiPage>,
            transientError: resp.status === 429 || resp.status >= 500,
          };
        }
        const json = (await resp.json()) as {
          query?: {
            pages?: Record<string, FandomApiPage>;
          };
        };
        return {
          pages: json.query?.pages ?? {},
          transientError: false,
        };
      }),
    );

    for (const settled of batchResults) {
      if (settled.status === 'fulfilled') {
        if (settled.value.transientError) {
          hadTransientError = true;
        }
        addPages(settled.value.pages);
      } else {
        hadTransientError = true;
      }
      if (candidates.length >= ImageSourceService.MAX_FANDOM_CANDIDATES) break;
    }

    // Fallback search within the same wiki if category pages yielded fewer than 8 candidates
    if (candidates.length < 8) {
      try {
        const fallbackQuery = keywords.slice(0, 5).join(' OR ');
        const params = new URLSearchParams({
          action: 'query',
          generator: 'search',
          gsrsearch: fallbackQuery,
          gsrnamespace: '0',
          gsrlimit: '25',
          prop: 'pageimages|info',
          piprop: 'original|thumbnail',
          pithumbsize: '700',
          format: 'json',
        });
        const resp = await this.fetchWithTimeout(
          `${apiBase}?${params.toString()}`,
          {
            headers: {
              Accept: 'application/json',
              'User-Agent': ImageSourceService.USER_AGENT,
            },
          },
          4_500,
        );
        if (resp.ok) {
          const json = (await resp.json()) as {
            query?: {
              pages?: Record<string, FandomApiPage>;
            };
          };
          if (json.query?.pages) {
            addPages(json.query.pages);
          }
        } else if (resp.status === 429 || resp.status >= 500) {
          hadTransientError = true;
        }
      } catch {
        hadTransientError = true;
      }
    }

    return { candidates, hadTransientError };
  }

  /**
   * Verifies candidate Fandom image URLs with bounded concurrency using `fetchUpstreamImage`
   * so broken `403`/`404` URLs are dropped before classification and never cached.
   */
  private async verifyFandomCandidates(
    candidates: FandomImageCandidate[],
    concurrency: number = ImageSourceService.IMAGE_VERIFY_CONCURRENCY,
  ): Promise<{
    verified: FandomImageCandidate[];
    hadTransientNetworkError: boolean;
  }> {
    if (candidates.length === 0) {
      return { verified: [], hadTransientNetworkError: false };
    }

    const slots: Array<FandomImageCandidate | null> = new Array(
      candidates.length,
    ).fill(null);
    let nextIndex = 0;
    let hadTransientNetworkError = false;

    const workerCount = Math.min(Math.max(1, concurrency), candidates.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (true) {
        const currentIdx = nextIndex++;
        if (currentIdx >= candidates.length) {
          break;
        }

        const candidate = candidates[currentIdx];
        try {
          const fetched = await fetchUpstreamImage(candidate.url, this.logger);
          const bestUrl =
            fetched.strategy === 'stripped-revision-no-referer'
              ? fetched.resolvedUrl
              : candidate.url;
          slots[currentIdx] = {
            ...candidate,
            url: bestUrl,
          };
        } catch (err) {
          if (err instanceof UpstreamImageFetchError && err.isTransientNetworkError) {
            hadTransientNetworkError = true;
          }
          slots[currentIdx] = null;
        }
      }
    });

    await Promise.all(workers);

    const verified = slots.filter(
      (item): item is FandomImageCandidate => item !== null,
    );
    return { verified, hadTransientNetworkError };
  }

  private buildClassificationPrompts(
    anime: Anime,
    category: 'locations' | 'powers',
    candidates: FandomImageCandidate[],
  ): { systemPrompt: string; userPrompt: string } {
    const animeTitle =
      anime.titleEn ?? anime.titleRomaji ?? `Anime #${anime.id}`;
    const categoryDescription =
      category === 'locations'
        ? 'authentic LOCATIONS, PLACES, SETTINGS, CITIES, or LANDMARKS (strictly reject characters, episodes, volumes, or meta pages)'
        : 'authentic POWERS, ABILITIES, TECHNIQUES, MAGIC, WEAPONS, JUTSU, QUIRKS, STANDS, DEVIL FRUITS, or SPELLS (strictly reject characters, episodes, volumes, or meta pages)';

    const systemPrompt = [
      'You are an anime trivia game curator.',
      `Filter the provided candidate list to keep ALL authentic entries that genuinely belong to the category "${category}": ${categoryDescription}.`,
      'Classify ALL kept valid entries into 4 difficulty buckets (each candidate index used at most once, guaranteeing at least 1 entry per bucket whenever >= 4 valid candidates exist):',
      '- HARD: obscure, minor, or rarely seen entries',
      '- MEDIUM_HARD: moderately obscure or mid-tier entries',
      '- MEDIUM: well-known entries recognizable by fans',
      '- EASY: the most iconic, flagship, instantly recognizable entries',
      'Return STRICT JSON ONLY in this exact format:',
      '{"buckets":{"HARD":[{"index":0,"label":"Clean Name"}],"MEDIUM_HARD":[{"index":1,"label":"Clean Name"}],"MEDIUM":[{"index":2,"label":"Clean Name"}],"EASY":[{"index":3,"label":"Clean Name"}]}}',
      'If fewer than 4 candidates genuinely match the category, return {"buckets":{"HARD":[],"MEDIUM_HARD":[],"MEDIUM":[],"EASY":[]}}.',
      'NEVER invent new indices or URLs. Use only valid candidate indices from the list.',
    ].join('\n');

    const candidateLines = candidates
      .map(
        (c, idx) =>
          `${idx}: title="${c.title}" | bytes=${c.length} | url="${c.url}"`,
      )
      .join('\n');

    const userPrompt = [
      `Anime: ${animeTitle}`,
      `Category: ${category}`,
      'Candidates:',
      candidateLines,
    ].join('\n');

    return { systemPrompt, userPrompt };
  }

  /**
   * Stage 1: Passes up to 25 Fandom candidates to Gemini (`gemini-3.8-flash`).
   * Sets a 90-second in-memory cooldown on HTTP 429 or `RESOURCE_EXHAUSTED` so subsequent
   * attempts immediately skip Gemini instead of spamming the API in a retry loop.
   */
  private async classifyCandidatesWithGemini(
    systemPrompt: string,
    userPrompt: string,
    candidates: FandomImageCandidate[],
  ): Promise<AiClassificationResult> {
    const now = Date.now();
    if (now < this.geminiCooldownUntil) {
      const remainingSec = Math.ceil((this.geminiCooldownUntil - now) / 1000);
      return {
        status: 'unavailable',
        reason: `Gemini cooldown active (${remainingSec}s remaining)`,
      };
    }

    const apiKey = this.configService.get<string>('GEMINI_API_KEY')?.trim();
    if (!apiKey || apiKey.startsWith('your_')) {
      return {
        status: 'unavailable',
        reason: 'GEMINI_API_KEY missing or placeholder',
      };
    }

    const configuredModel = resolveGeminiModel(this.configService);
    const candidateModels = Array.from(
      new Set([configuredModel, ...ImageSourceService.GEMINI_FALLBACK_MODELS]),
    );

    let lastReason = 'Gemini classification failed';

    for (const model of candidateModels) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model,
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      try {
        const resp = await this.fetchWithTimeout(
          endpoint,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: {
                parts: [{ text: systemPrompt }],
              },
              contents: [
                {
                  role: 'user',
                  parts: [{ text: userPrompt }],
                },
              ],
              generationConfig: {
                temperature: 0.2,
                maxOutputTokens: 1400,
                responseMimeType: 'application/json',
              },
            }),
          },
          ImageSourceService.GEMINI_TIMEOUT_MS,
        );

        if (!resp.ok) {
          const errBody = await resp.text().catch(() => '');
          lastReason = `Gemini HTTP ${resp.status} (model=${model}): ${errBody.slice(0, 200)}`;
          if (resp.status === 429 || /RESOURCE_EXHAUSTED/i.test(errBody)) {
            this.geminiCooldownUntil =
              Date.now() + ImageSourceService.GEMINI_COOLDOWN_MS;
            this.logger.warn(
              `Gemini quota/rate limit hit (HTTP ${resp.status}, model=${model}); skipping Gemini for 90s`,
            );
            return { status: 'unavailable', reason: lastReason };
          }
          if (resp.status === 404 || resp.status === 503) {
            continue;
          }
          return { status: 'unavailable', reason: lastReason };
        }

        const data = (await resp.json()) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
          }>;
        };
        const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!rawText) {
          lastReason = `Gemini returned empty output (model=${model})`;
          continue;
        }

        const parsed = this.parseJsonObject(rawText);
        const evaluated = this.evaluateAiParsedPool(parsed, candidates);
        if (evaluated.status !== 'unavailable') {
          return evaluated;
        }
        lastReason = evaluated.reason;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastReason = `Gemini error (model=${model}): ${msg}`;
        if (/\b429\b|RESOURCE_EXHAUSTED/i.test(msg)) {
          this.geminiCooldownUntil =
            Date.now() + ImageSourceService.GEMINI_COOLDOWN_MS;
          this.logger.warn(
            `Gemini quota error detected (model=${model}); skipping Gemini for 90s`,
          );
          return { status: 'unavailable', reason: lastReason };
        }
      }
    }

    return { status: 'unavailable', reason: lastReason };
  }

  /**
   * Stage 2: Classifies Fandom candidates via Groq JSON mode using the same fallback
   * model chain as `AiClueService` (`openai/gpt-oss-120b`, `qwen/qwen3.8-27b`,
   * `openai/gpt-oss-20b`, plus `GROQ_MODELS` / `GROQ_MODEL` env overrides).
   * Iterates through models on `404` / `429` / `503` before falling back to Stage 3.
   */
  private async classifyCandidatesWithGroq(
    systemPrompt: string,
    userPrompt: string,
    candidates: FandomImageCandidate[],
  ): Promise<AiClassificationResult> {
    const now = Date.now();
    if (now < this.groqCooldownUntil) {
      const remainingSec = Math.ceil((this.groqCooldownUntil - now) / 1000);
      return {
        status: 'unavailable',
        reason: `Groq cooldown active (${remainingSec}s remaining)`,
      };
    }

    const apiKey = this.configService.get<string>('GROQ_API_KEY')?.trim();
    if (
      !apiKey ||
      apiKey.startsWith('gsk_your_') ||
      apiKey.startsWith('your_')
    ) {
      return {
        status: 'unavailable',
        reason: 'GROQ_API_KEY missing or placeholder',
      };
    }

    const candidateModels = resolveGroqModels(this.configService);
    let lastReason = 'Groq classification failed';
    let sawRateLimit = false;
    let sawNonRateLimitError = false;

    for (const model of candidateModels) {
      try {
        const bodyPayload: Record<string, unknown> = {
          model,
          temperature: 0.2,
          max_completion_tokens: 1400,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        };

        if (model.startsWith('openai/gpt-oss')) {
          bodyPayload.reasoning_effort = 'low';
        }

        const resp = await this.fetchWithTimeout(
          'https://api.groq.com/openai/v1/chat/completions',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(bodyPayload),
          },
          ImageSourceService.GROQ_TIMEOUT_MS,
        );

        if (!resp.ok) {
          const errBody = await resp.text().catch(() => '');
          lastReason = `Groq HTTP ${resp.status} (model=${model}): ${errBody.slice(0, 200)}`;
          const isRateLimit =
            resp.status === 429 || /rate_limit_exceeded/i.test(errBody);
          const isModelUnavailable =
            resp.status === 404 ||
            resp.status === 503 ||
            /model_not_found|model_decommissioned/i.test(errBody);

          if (isRateLimit) {
            sawRateLimit = true;
            this.logger.warn(
              `Groq model "${model}" rate-limited (HTTP ${resp.status}); trying next Groq model...`,
            );
            continue;
          }

          if (isModelUnavailable) {
            sawNonRateLimitError = true;
            this.logger.warn(
              `Groq model "${model}" unavailable (HTTP ${resp.status}); trying next Groq model...`,
            );
            continue;
          }

          sawNonRateLimitError = true;
          return { status: 'unavailable', reason: lastReason };
        }

        const data = (await resp.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const rawContent = data.choices?.[0]?.message?.content;
        if (!rawContent) {
          sawNonRateLimitError = true;
          lastReason = `Groq returned empty content (model=${model})`;
          continue;
        }

        const parsed = this.parseJsonObject(rawContent);
        const evaluated = this.evaluateAiParsedPool(parsed, candidates);
        if (evaluated.status !== 'unavailable') {
          return evaluated;
        }
        sawNonRateLimitError = true;
        lastReason = `${evaluated.reason} (model=${model})`;
      } catch (err) {
        sawNonRateLimitError = true;
        const msg = err instanceof Error ? err.message : String(err);
        lastReason = `Groq error (model=${model}): ${msg}`;
      }
    }

    if (sawRateLimit && !sawNonRateLimitError) {
      this.groqCooldownUntil = Date.now() + ImageSourceService.GROQ_COOLDOWN_MS;
      this.logger.warn(
        `All Groq fallback models were rate-limited; activating 90s Groq cooldown`,
      );
    }

    return { status: 'unavailable', reason: lastReason };
  }

  /**
   * Stage 3: Zero-AI deterministic fallback when both Gemini and Groq are unavailable.
   * Filters out non-content wiki titles and anime title matches, requires >= 4 clean
   * candidates with valid thumbnails, sorts ascending by wiki article byte `length`
   * (shorter stubs = HARD; longest comprehensive articles = EASY), and distributes ALL
   * valid candidates across the 4 buckets (`>= 1` item per bucket).
   */
  private buildDeterministicFandomPool(
    anime: Anime,
    candidates: FandomImageCandidate[],
  ): TieredImagePool | null {
    const forbiddenTitleTokens = this.extractForbiddenTitleTokens(anime);
    const seenTitles = new Set<string>();
    const seenUrls = new Set<string>();
    const clean: FandomImageCandidate[] = [];

    for (const candidate of candidates) {
      const title = candidate.title.trim();
      const url = candidate.url.trim();
      const normalizedTitle = title.toLowerCase();

      if (!title || !url) continue;
      if (seenTitles.has(normalizedTitle) || seenUrls.has(url)) continue;
      if (
        !this.isValidFandomCandidate(
          title,
          url,
          undefined,
          undefined,
          forbiddenTitleTokens,
        )
      ) {
        continue;
      }

      seenTitles.add(normalizedTitle);
      seenUrls.add(url);
      clean.push({
        title,
        url,
        length:
          Number.isFinite(candidate.length) && candidate.length > 0
            ? candidate.length
            : 0,
      });
    }

    if (clean.length < 4) {
      return null;
    }

    const sortedByLength = [...clean].sort(
      (a, b) => a.length - b.length || a.title.localeCompare(b.title),
    );

    const buckets: TieredImagePoolBuckets = {
      HARD: [],
      MEDIUM_HARD: [],
      MEDIUM: [],
      EASY: [],
    };

    const total = sortedByLength.length;
    for (let i = 0; i < total; i++) {
      const tierIdx = Math.min(3, Math.floor((i * 4) / total));
      const tier = STEP_TIERS[tierIdx];
      const item = sortedByLength[i];
      buckets[tier].push({
        url: item.url,
        label: item.title.slice(0, 120).trim(),
      });
    }

    return {
      version: 2,
      buckets,
    };
  }

  private evaluateAiParsedPool(
    parsed: unknown,
    candidates: FandomImageCandidate[],
  ): AiClassificationResult {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        status: 'unavailable',
        reason: 'AI response JSON is not an object',
      };
    }

    const rootObj = parsed as Record<string, unknown>;
    const rawBuckets =
      rootObj.buckets &&
      typeof rootObj.buckets === 'object' &&
      !Array.isArray(rootObj.buckets)
        ? (rootObj.buckets as Record<string, unknown>)
        : rootObj;

    const hasExpectedTierArray = STEP_TIERS.some((tier) => {
      const matchedKey = Object.keys(rawBuckets).find(
        (k) => k.toUpperCase() === tier,
      );
      return Boolean(matchedKey && Array.isArray(rawBuckets[matchedKey]));
    });

    if (!hasExpectedTierArray) {
      return {
        status: 'unavailable',
        reason: 'AI response missing expected difficulty bucket arrays',
      };
    }

    const pool = this.buildValidatedPoolFromGemini(parsed, candidates);
    if (!pool) {
      return { status: 'insufficient' };
    }
    return { status: 'ok', pool };
  }

  private buildValidatedPoolFromGemini(
    parsed: unknown,
    candidates: FandomImageCandidate[],
  ): TieredImagePool | null {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }

    const rootObj = parsed as Record<string, unknown>;
    const rawBuckets =
      rootObj.buckets &&
      typeof rootObj.buckets === 'object' &&
      !Array.isArray(rootObj.buckets)
        ? (rootObj.buckets as Record<string, unknown>)
        : rootObj;

    const usedIndices = new Set<number>();
    const usedUrls = new Set<string>();
    const usedLabels = new Set<string>();

    const buckets: TieredImagePoolBuckets = {
      HARD: [],
      MEDIUM_HARD: [],
      MEDIUM: [],
      EASY: [],
    };

    for (const tier of STEP_TIERS) {
      const matchedKey = Object.keys(rawBuckets).find(
        (k) => k.toUpperCase() === tier,
      );
      const rawList = matchedKey ? rawBuckets[matchedKey] : [];
      if (!Array.isArray(rawList)) {
        continue;
      }

      for (const rawEntry of rawList) {
        let idx = -1;
        let labelOverride = '';

        if (typeof rawEntry === 'number') {
          idx = rawEntry;
        } else if (
          rawEntry &&
          typeof rawEntry === 'object' &&
          !Array.isArray(rawEntry)
        ) {
          const rec = rawEntry as Record<string, unknown>;
          idx = Number(rec.index);
          if (typeof rec.label === 'string' && rec.label.trim().length > 0) {
            labelOverride = rec.label.trim();
          }
        }

        if (
          !Number.isInteger(idx) ||
          idx < 0 ||
          idx >= candidates.length ||
          usedIndices.has(idx)
        ) {
          continue;
        }

        const candidate = candidates[idx];
        const label = (labelOverride || candidate.title).slice(0, 120).trim();
        const normalizedLabel = label.toLowerCase();

        if (
          !label ||
          usedUrls.has(candidate.url) ||
          usedLabels.has(normalizedLabel)
        ) {
          continue;
        }

        usedIndices.add(idx);
        usedUrls.add(candidate.url);
        usedLabels.add(normalizedLabel);
        buckets[tier].push({
          url: candidate.url,
          label,
        });
      }
    }

    const totalItems = STEP_TIERS.reduce(
      (sum, tier) => sum + buckets[tier].length,
      0,
    );
    if (totalItems < 4) {
      return null;
    }

    // Guarantee >= 1 item per bucket by borrowing from the closest adjacent bucket with > 1 item
    for (let i = 0; i < STEP_TIERS.length; i++) {
      const tier = STEP_TIERS[i];
      if (buckets[tier].length > 0) continue;

      let donorIdx = -1;
      for (let dist = 1; dist < STEP_TIERS.length; dist++) {
        if (i - dist >= 0 && buckets[STEP_TIERS[i - dist]].length > 1) {
          donorIdx = i - dist;
          break;
        }
        if (
          i + dist < STEP_TIERS.length &&
          buckets[STEP_TIERS[i + dist]].length > 1
        ) {
          donorIdx = i + dist;
          break;
        }
      }

      if (donorIdx === -1) {
        return null;
      }

      const donorBucket = buckets[STEP_TIERS[donorIdx]];
      const moved =
        donorIdx < i ? donorBucket.pop() : donorBucket.shift();
      if (moved) {
        buckets[tier].push(moved);
      }
    }

    if (STEP_TIERS.some((tier) => buckets[tier].length === 0)) {
      return null;
    }

    return {
      version: 2,
      buckets,
    };
  }

  private parseJsonObject(rawText: string): unknown {
    let cleaned = rawText.trim();
    const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (fenceMatch?.[1]) {
      cleaned = fenceMatch[1].trim();
    }
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      cleaned = cleaned.slice(firstBrace, lastBrace + 1);
    }
    return JSON.parse(cleaned);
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

  private isValidFandomCandidate(
    title: string,
    url: string,
    width: number | undefined,
    height: number | undefined,
    forbiddenTitleTokens: string[],
  ): boolean {
    if (!/^https?:\/\//i.test(url)) return false;
    if (BAD_PAGE_TITLE_PREFIXES.test(title)) return false;
    if (BAD_PAGE_TITLE_CONTAINS.test(title)) return false;

    // Reject tiny thumbnails / icons
    if (typeof width === 'number' && width < 150) return false;
    if (typeof height === 'number' && height < 120) return false;

    // Extract actual image filename segment (after `/images/` and before `/revision/`)
    // so we don't falsely reject images simply because the wiki subdomain matches the anime title
    const filenameSegment = this.extractImageFilenameSegment(url);
    if (!filenameSegment) return false;
    if (BAD_FILENAME_PATTERNS.test(filenameSegment)) return false;

    const normalizedFilename = filenameSegment
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    const normalizedPageTitle = title.toLowerCase().replace(/[^a-z0-9]/g, '');
    const normalizedTitleBase = title
      .replace(/\s*\([^)]*\)\s*/g, ' ')
      .replace(/\bwiki\b/gi, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');

    for (const token of forbiddenTitleTokens) {
      if (normalizedFilename.includes(token)) {
        return false;
      }
      if (
        normalizedPageTitle === token ||
        (normalizedTitleBase.length >= 4 && normalizedTitleBase === token)
      ) {
        return false;
      }
    }

    return true;
  }

  private extractImageFilenameSegment(url: string): string {
    try {
      const parsed = new URL(url);
      let pathPart = decodeURIComponent(parsed.pathname);
      const revIdx = pathPart.indexOf('/revision/');
      if (revIdx !== -1) {
        pathPart = pathPart.slice(0, revIdx);
      }
      const segments = pathPart.split('/').filter(Boolean);
      return segments[segments.length - 1] ?? '';
    } catch {
      return '';
    }
  }

  private extractForbiddenTitleTokens(anime: Anime): string[] {
    const tokens = new Set<string>();
    for (const raw of [anime.titleEn, anime.titleRomaji]) {
      if (!raw) continue;
      const fullCompact = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (fullCompact.length >= 4) {
        tokens.add(fullCompact);
      }
      const beforeColon = raw
        .toLowerCase()
        .split(':')[0]
        .replace(/[^a-z0-9]/g, '');
      if (beforeColon.length >= 4) {
        tokens.add(beforeColon);
      }
    }
    return Array.from(tokens);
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
