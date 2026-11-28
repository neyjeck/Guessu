import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Anime, Prisma } from '@prisma/client';
import {
  DEFAULT_GEMINI_MODEL,
  resolveGeminiModel,
} from '../ai/gemini-model.util';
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
  /(?:\.svg\b|default\.(?:jpg|jpeg|png|webp)|placeholder|no[-_]?image|site[-_]?logo|wikia|fandom|icon|badge|stub|flag|button|navbox|emblem|arrow|bullet|pixel|spacer|transparent)/i;

const BAD_PAGE_TITLE_PREFIXES =
  /^(?:list of|category:|file:|template:|user:|talk:|episode\s+\d|chapter\s+\d|volume\s+\d|gallery|portal:|help:)/i;

@Injectable()
export class ImageSourceService {
  private readonly logger = new Logger(ImageSourceService.name);
  private static readonly NEGATIVE_CACHE_TTL_SECONDS = 24 * 60 * 60; // 24 hours
  private static readonly EXTERNAL_TIMEOUT_MS = 6_000;
  private static readonly GEMINI_TIMEOUT_MS = 18_000;
  private static readonly MAX_FANDOM_CANDIDATES = 25;
  private static readonly USER_AGENT =
    'AnimeGuesserImageSource/1.0 (https://github.com/anime-guesser)';
  private static readonly GEMINI_FALLBACK_MODELS = [DEFAULT_GEMINI_MODEL];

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
   * Sources up to 25 valid `{ title, url }` candidates for `locations` or `powers`
   * from the anime's Fandom wiki and calls Gemini (`gemini-3.8-flash`) ONCE to filter
   * and classify ALL valid candidates into the 4 difficulty buckets (`>= 1` per bucket).
   */
  private async sourceFandomPoolWithGemini(
    anime: Anime,
    category: 'locations' | 'powers',
  ): Promise<{ pool: TieredImagePool | null; shouldNegativeCache: boolean }> {
    const slugs = this.collectCandidateFandomSlugs(anime);
    if (slugs.length === 0) {
      return { pool: null, shouldNegativeCache: true };
    }

    const activeSlug = await this.discoverLiveFandomSlug(slugs);
    if (!activeSlug) {
      return { pool: null, shouldNegativeCache: true };
    }

    const candidates = await this.fetchFandomCategoryCandidates(
      activeSlug,
      category,
      anime,
    );

    if (candidates.length < 4) {
      return { pool: null, shouldNegativeCache: true };
    }

    const cappedCandidates = candidates.slice(
      0,
      ImageSourceService.MAX_FANDOM_CANDIDATES,
    );
    const pool = await this.classifyCandidatesWithGemini(
      anime,
      category,
      cappedCandidates,
    );

    if (!pool) {
      return { pool: null, shouldNegativeCache: true };
    }

    return { pool, shouldNegativeCache: false };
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

  private async discoverLiveFandomSlug(slugs: string[]): Promise<string | null> {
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
        if (!resp.ok) continue;
        if (resp.url.includes('community.fandom.com')) continue;
        const json = (await resp.json()) as {
          query?: { general?: { sitename?: string } };
        };
        if (json.query?.general?.sitename) {
          return slug;
        }
      } catch {
        continue;
      }
    }
    return null;
  }

  private async fetchFandomCategoryCandidates(
    slug: string,
    category: 'locations' | 'powers',
    anime: Anime,
  ): Promise<FandomImageCandidate[]> {
    const apiBase = `https://${slug}.fandom.com/api.php`;
    const keywords = FANDOM_CATEGORY_KEYWORDS[category];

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
      }
    } catch {
      // Proceed with direct canonical category names
    }

    const forbiddenTitleTokens = this.extractForbiddenTitleTokens(anime);
    const seenTitles = new Set<string>();
    const seenUrls = new Set<string>();
    const candidates: FandomImageCandidate[] = [];

    const addPages = (
      pages: Record<
        string,
        {
          title?: string;
          thumbnail?: { source?: string; width?: number; height?: number };
        }
      >,
    ) => {
      for (const page of Object.values(pages)) {
        if (candidates.length >= ImageSourceService.MAX_FANDOM_CANDIDATES) {
          break;
        }
        const title = page.title?.trim();
        const thumbUrl = page.thumbnail?.source?.trim();
        const width = page.thumbnail?.width;
        const height = page.thumbnail?.height;

        if (!title || !thumbUrl) continue;
        if (seenTitles.has(title.toLowerCase()) || seenUrls.has(thumbUrl)) {
          continue;
        }
        if (
          !this.isValidFandomCandidate(
            title,
            thumbUrl,
            width,
            height,
            forbiddenTitleTokens,
          )
        ) {
          continue;
        }

        seenTitles.add(title.toLowerCase());
        seenUrls.add(thumbUrl);
        candidates.push({ title, url: thumbUrl });
      }
    };

    // Query category members + pageimages in small parallel batches
    const categoriesToQuery = Array.from(categoryTitles).slice(0, 10);
    const batchResults = await Promise.allSettled(
      categoriesToQuery.map(async (catTitle) => {
        const params = new URLSearchParams({
          action: 'query',
          generator: 'categorymembers',
          gcmtitle: catTitle,
          gcmnamespace: '0',
          gcmlimit: '25',
          prop: 'pageimages',
          piprop: 'thumbnail',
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
        if (!resp.ok) return {};
        const json = (await resp.json()) as {
          query?: {
            pages?: Record<
              string,
              {
                title?: string;
                thumbnail?: { source?: string; width?: number; height?: number };
              }
            >;
          };
        };
        return json.query?.pages ?? {};
      }),
    );

    for (const settled of batchResults) {
      if (settled.status === 'fulfilled' && settled.value) {
        addPages(settled.value);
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
          prop: 'pageimages',
          piprop: 'thumbnail',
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
              pages?: Record<
                string,
                {
                  title?: string;
                  thumbnail?: {
                    source?: string;
                    width?: number;
                    height?: number;
                  };
                }
              >;
            };
          };
          if (json.query?.pages) {
            addPages(json.query.pages);
          }
        }
      } catch {
        // Ignore fallback search failure
      }
    }

    return candidates;
  }

  /**
   * Passes up to 25 Fandom `{ title, url }` candidates to Gemini (`gemini-3.8-flash`)
   * in a single call to filter and classify ALL authentic entries into the 4 difficulty buckets.
   */
  private async classifyCandidatesWithGemini(
    anime: Anime,
    category: 'locations' | 'powers',
    candidates: FandomImageCandidate[],
  ): Promise<TieredImagePool | null> {
    const apiKey = this.configService.get<string>('GEMINI_API_KEY')?.trim();
    if (!apiKey || apiKey.startsWith('your_')) {
      throw new Error(
        'GEMINI_API_KEY is missing or placeholder; cannot classify Fandom image candidates',
      );
    }

    const configuredModel = resolveGeminiModel(this.configService);
    const candidateModels = Array.from(
      new Set([configuredModel, ...ImageSourceService.GEMINI_FALLBACK_MODELS]),
    );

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
      .map((c, idx) => `${idx}: title="${c.title}" | url="${c.url}"`)
      .join('\n');

    const userPrompt = [
      `Anime: ${animeTitle}`,
      `Category: ${category}`,
      'Candidates:',
      candidateLines,
    ].join('\n');

    let lastError: Error | null = null;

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
          lastError = new Error(
            `Gemini HTTP ${resp.status} (model=${model}): ${errBody.slice(0, 300)}`,
          );
          if (
            resp.status === 404 ||
            resp.status === 429 ||
            resp.status === 503
          ) {
            continue;
          }
          throw lastError;
        }

        const data = (await resp.json()) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
          }>;
        };
        const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!rawText) {
          lastError = new Error(`Gemini returned empty output (model=${model})`);
          continue;
        }

        const parsed = this.parseJsonObject(rawText);
        return this.buildValidatedPoolFromGemini(parsed, candidates);
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }

    if (lastError) {
      throw lastError;
    }
    return null;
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

    for (const token of forbiddenTitleTokens) {
      if (normalizedFilename.includes(token)) {
        return false;
      }
      if (normalizedPageTitle === token) {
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
