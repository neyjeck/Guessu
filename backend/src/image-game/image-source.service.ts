import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Anime, Prisma } from '@prisma/client';
import { AnimeEnrichmentService } from '../anime/anime-enrichment.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  ImageDifficultyTier,
  ImageGameCategory,
  ImagePackItem,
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

const STEP_TIERS: readonly [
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
  private static readonly USER_AGENT =
    'AnimeGuesserImageSource/1.0 (https://github.com/anime-guesser)';
  private static readonly GEMINI_FALLBACK_MODELS = [
    'gemini-3.8-flash',
    'gemini-2.5-flash',
  ];

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService,
    private readonly animeEnrichmentService: AnimeEnrichmentService,
  ) {}

  /**
   * Returns a cached 4-image pack from PostgreSQL (`AnimeImagePack`) or lazily sources,
   * ranks (Step 1 HARD -> Step 4 EASY), and persists one for the given anime + category.
   *
   * Returns `null` if the anime cannot yield 4 valid images and records a 24h negative
   * cache key in Redis (`img_pack_skip:<animeId>:<category>`) so the game loop skips it.
   */
  async getOrCreateImagePack(
    anime: Anime,
    category: ImageGameCategory,
  ): Promise<ImagePackItem[] | null> {
    // 1. Check PostgreSQL cache first
    const cached = await this.prisma.animeImagePack.findUnique({
      where: {
        animeId_category: {
          animeId: anime.id,
          category,
        },
      },
    });

    if (cached) {
      const parsed = this.validateStoredItems(cached.items);
      if (parsed) {
        return parsed;
      }
    }

    // 2. Check Redis 24h negative skip cache
    const skipKey = this.buildSkipKey(anime.id, category);
    if (await this.isNegativeCached(skipKey)) {
      return null;
    }

    // 3. Source & rank 4 items
    let items: ImagePackItem[] | null = null;
    let shouldNegativeCache = true;

    try {
      if (
        category === 'characters' ||
        category === 'female' ||
        category === 'male'
      ) {
        items = await this.sourceCharactersFromAniList(anime, category);
      } else {
        const result = await this.sourceFromFandomAndGemini(anime, category);
        items = result.items;
        shouldNegativeCache = result.shouldNegativeCache;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Image sourcing failed for animeId=${anime.id} category=${category}: ${msg}`,
      );
      shouldNegativeCache = false;
      items = null;
    }

    if (items && items.length === 4) {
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
            items: items as unknown as Prisma.InputJsonValue,
          },
          update: {
            items: items as unknown as Prisma.InputJsonValue,
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(
          `Failed to persist AnimeImagePack for animeId=${anime.id} category=${category}: ${msg}`,
        );
      }
      return items;
    }

    if (shouldNegativeCache) {
      await this.setNegativeCache(skipKey);
    }

    return null;
  }

  /**
   * Sources characters from AniList GraphQL API for `characters`, `female`, or `male`
   * categories and selects 4 distinct characters ranked strictly from Hard to Easy.
   */
  private async sourceCharactersFromAniList(
    anime: Anime,
    category: 'characters' | 'female' | 'male',
  ): Promise<ImagePackItem[] | null> {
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
      if (seenIds.has(id) || seenUrls.has(imageUrl)) {
        continue;
      }

      seenIds.add(id);
      seenUrls.add(imageUrl);
      validCharacters.push({
        id,
        name,
        role,
        gender,
        favourites,
        imageUrl,
      });
    }

    if (validCharacters.length < 4) {
      return null;
    }

    const selected = this.selectFourCharactersHardToEasy(validCharacters);
    if (!selected) {
      return null;
    }

    return selected.map((char, idx) => ({
      step: (idx + 1) as 1 | 2 | 3 | 4,
      tier: STEP_TIERS[idx],
      url: char.imageUrl,
      label: char.name,
    }));
  }

  /**
   * Selects 4 distinct characters ordered strictly from Hard (obscure) to Easy (iconic):
   *  - Step 1 (HARD): BACKGROUND character or lowest-favourites character
   *  - Step 2 (MEDIUM_HARD): lower-popularity SUPPORTING character
   *  - Step 3 (MEDIUM): well-known SUPPORTING or secondary MAIN character
   *  - Step 4 (EASY): highest-favourites MAIN protagonist
   */
  private selectFourCharactersHardToEasy(
    characters: AniListCharacterNode[],
  ):
    | [
        AniListCharacterNode,
        AniListCharacterNode,
        AniListCharacterNode,
        AniListCharacterNode,
      ]
    | null {
    if (characters.length < 4) {
      return null;
    }

    const roleWeight = (role: string): number => {
      if (role === 'MAIN') return 3;
      if (role === 'SUPPORTING') return 2;
      return 1; // BACKGROUND or other
    };

    const pickedIds = new Set<number>();
    const pick = (candidate: AniListCharacterNode | undefined): AniListCharacterNode | null => {
      if (!candidate || pickedIds.has(candidate.id)) return null;
      pickedIds.add(candidate.id);
      return candidate;
    };

    const mainsDesc = characters
      .filter((c) => c.role === 'MAIN')
      .sort((a, b) => b.favourites - a.favourites);

    const supportingsDesc = characters
      .filter((c) => c.role === 'SUPPORTING')
      .sort((a, b) => b.favourites - a.favourites);

    const backgroundsAsc = characters
      .filter((c) => c.role === 'BACKGROUND')
      .sort((a, b) => a.favourites - b.favourites);

    const allDesc = [...characters].sort(
      (a, b) =>
        b.favourites - a.favourites ||
        roleWeight(b.role) - roleWeight(a.role),
    );
    const allAsc = [...characters].sort(
      (a, b) =>
        roleWeight(a.role) - roleWeight(b.role) ||
        a.favourites - b.favourites,
    );

    // Step 4 (EASY): highest-favourites MAIN protagonist (fallback: highest-favourites overall)
    const step4 = pick(mainsDesc[0] ?? allDesc[0]);
    if (!step4) return null;

    // Step 1 (HARD): lowest-favourites BACKGROUND character (fallback: most obscure remaining)
    const step1Candidate =
      backgroundsAsc.find((c) => !pickedIds.has(c.id)) ??
      allAsc.find((c) => !pickedIds.has(c.id));
    const step1 = pick(step1Candidate);
    if (!step1) return null;

    // Step 3 (MEDIUM): well-known SUPPORTING or secondary MAIN character
    const remainingMainAndSupportDesc = [
      ...mainsDesc.filter((c) => !pickedIds.has(c.id)),
      ...supportingsDesc.filter((c) => !pickedIds.has(c.id)),
    ].sort((a, b) => b.favourites - a.favourites);

    const step3Candidate =
      remainingMainAndSupportDesc[0] ??
      allDesc.find((c) => !pickedIds.has(c.id));
    const step3 = pick(step3Candidate);
    if (!step3) return null;

    // Step 2 (MEDIUM_HARD): lower-popularity SUPPORTING character
    const remainingSupportAsc = supportingsDesc
      .filter((c) => !pickedIds.has(c.id))
      .reverse(); // ascending favourites

    let step2Candidate: AniListCharacterNode | undefined;
    if (remainingSupportAsc.length > 0) {
      // Pick from the lower popularity band of supporting characters
      const targetIdx = Math.floor(remainingSupportAsc.length * 0.25);
      step2Candidate = remainingSupportAsc[targetIdx] ?? remainingSupportAsc[0];
    } else {
      step2Candidate = allAsc.find((c) => !pickedIds.has(c.id));
    }
    const step2 = pick(step2Candidate);
    if (!step2) return null;

    // Ensure Step 2 is not more famous than Step 3
    if (step2.favourites > step3.favourites) {
      return [step1, step3, step2, step4];
    }

    return [step1, step2, step3, step4];
  }

  /**
   * Sources `locations` or `powers` image candidates from the anime's Fandom wiki
   * (reusing Fandom slug discovery from `AnimeEnrichmentService`) and asks Gemini
   * to pick 4 distinct, valid entries ranked strictly from Hard to Easy.
   */
  private async sourceFromFandomAndGemini(
    anime: Anime,
    category: 'locations' | 'powers',
  ): Promise<{ items: ImagePackItem[] | null; shouldNegativeCache: boolean }> {
    const slugs = this.collectCandidateFandomSlugs(anime);
    if (slugs.length === 0) {
      return { items: null, shouldNegativeCache: true };
    }

    const activeSlug = await this.discoverLiveFandomSlug(slugs);
    if (!activeSlug) {
      return { items: null, shouldNegativeCache: true };
    }

    const candidates = await this.fetchFandomCategoryCandidates(
      activeSlug,
      category,
      anime,
    );

    if (candidates.length < 4) {
      return { items: null, shouldNegativeCache: true };
    }

    const cappedCandidates = candidates.slice(0, 20);
    const ranked = await this.rankCandidatesWithGemini(
      anime,
      category,
      cappedCandidates,
    );

    if (!ranked) {
      return { items: null, shouldNegativeCache: true };
    }

    return { items: ranked, shouldNegativeCache: false };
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
      if (candidates.length >= 25) break;
    }

    // Fallback search within the same wiki if category pages yielded fewer than 6 candidates
    if (candidates.length < 6) {
      try {
        const fallbackQuery = keywords.slice(0, 5).join(' OR ');
        const params = new URLSearchParams({
          action: 'query',
          generator: 'search',
          gsrsearch: fallbackQuery,
          gsrnamespace: '0',
          gsrlimit: '20',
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
   * Passes up to 20 Fandom `{ title, url }` candidates to Gemini and asks it to pick
   * 4 distinct, authentic entries for the category ranked strictly Hard -> Easy.
   */
  private async rankCandidatesWithGemini(
    anime: Anime,
    category: 'locations' | 'powers',
    candidates: FandomImageCandidate[],
  ): Promise<ImagePackItem[] | null> {
    const apiKey = this.configService.get<string>('GEMINI_API_KEY')?.trim();
    if (!apiKey || apiKey.startsWith('your_')) {
      throw new Error(
        'GEMINI_API_KEY is missing or placeholder; cannot rank Fandom image candidates',
      );
    }

    const configuredModel =
      this.configService.get<string>('GEMINI_MODEL')?.trim() ||
      'gemini-3.8-flash';
    const candidateModels = Array.from(
      new Set([configuredModel, ...ImageSourceService.GEMINI_FALLBACK_MODELS]),
    );

    const animeTitle =
      anime.titleEn ?? anime.titleRomaji ?? `Anime #${anime.id}`;
    const categoryDescription =
      category === 'locations'
        ? 'iconic LOCATIONS, PLACES, SETTINGS, CITIES, or LANDMARKS (reject characters, episodes, or meta pages)'
        : 'iconic POWERS, ABILITIES, TECHNIQUES, MAGIC, WEAPONS, JUTSU, QUIRKS, STANDS, DEVIL FRUITS, or SPELLS (reject characters, episodes, or meta pages)';

    const systemPrompt = [
      'You are an anime trivia game curator.',
      `Select exactly 4 DISTINCT, authentic entries from the provided candidate list that genuinely belong to the category "${category}": ${categoryDescription}.`,
      'Rank the 4 selected entries STRICTLY from HARD (obscure/minor) to EASY (most iconic/recognizable):',
      '- step 1 (HARD): obscure, minor, or rarely seen entry',
      '- step 2 (MEDIUM_HARD): moderately obscure or mid-tier entry',
      '- step 3 (MEDIUM): well-known entry recognizable by fans',
      '- step 4 (EASY): the most iconic, flagship, instantly recognizable entry',
      'Return STRICT JSON ONLY in this exact format:',
      '{"selected":[{"step":1,"tier":"HARD","index":0,"label":"Clean Name"},{"step":2,"tier":"MEDIUM_HARD","index":1,"label":"Clean Name"},{"step":3,"tier":"MEDIUM","index":2,"label":"Clean Name"},{"step":4,"tier":"EASY","index":3,"label":"Clean Name"}]}',
      'If fewer than 4 candidates genuinely match the category, return {"selected":[]}.',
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
                maxOutputTokens: 700,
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
        return this.buildValidatedPackFromGemini(parsed, candidates);
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }

    if (lastError) {
      throw lastError;
    }
    return null;
  }

  private buildValidatedPackFromGemini(
    parsed: unknown,
    candidates: FandomImageCandidate[],
  ): ImagePackItem[] | null {
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }

    const rawSelected = (parsed as { selected?: unknown }).selected;
    if (!Array.isArray(rawSelected) || rawSelected.length !== 4) {
      return null;
    }

    const usedIndices = new Set<number>();
    const items: ImagePackItem[] = [];

    for (let i = 0; i < 4; i++) {
      const entry = rawSelected[i] as Record<string, unknown> | null;
      if (!entry || typeof entry !== 'object') {
        return null;
      }

      const idx = Number(entry.index);
      if (
        !Number.isInteger(idx) ||
        idx < 0 ||
        idx >= candidates.length ||
        usedIndices.has(idx)
      ) {
        return null;
      }
      usedIndices.add(idx);

      const candidate = candidates[idx];
      const rawLabel =
        typeof entry.label === 'string' && entry.label.trim().length > 0
          ? entry.label.trim()
          : candidate.title;

      items.push({
        step: (i + 1) as 1 | 2 | 3 | 4,
        tier: STEP_TIERS[i],
        url: candidate.url,
        label: rawLabel.slice(0, 120),
      });
    }

    return items;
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

  private validateStoredItems(raw: Prisma.JsonValue): ImagePackItem[] | null {
    if (!Array.isArray(raw) || raw.length !== 4) {
      return null;
    }
    const items: ImagePackItem[] = [];
    for (let i = 0; i < 4; i++) {
      const entry = raw[i];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        return null;
      }
      const rec = entry as Record<string, unknown>;
      const url = typeof rec.url === 'string' ? rec.url.trim() : '';
      const label = typeof rec.label === 'string' ? rec.label.trim() : '';
      if (!url || !label) {
        return null;
      }
      items.push({
        step: (i + 1) as 1 | 2 | 3 | 4,
        tier: STEP_TIERS[i],
        url,
        label,
      });
    }
    return items;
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
