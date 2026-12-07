/**
 * Idempotent AnimeThemes Opening Sync Script
 *
 * Fetches top-popularity root anime (and their linked franchise seasons) from PostgreSQL,
 * queries the AnimeThemes GraphQL API (`https://graphql.animethemes.moe/`) in polite
 * rate-limited batches by AniList external ID (with REST fallback), extracts direct `.ogg`
 * audio URLs (falling back to `.webm` video URLs), and upserts them into `AnimeOpening`
 * strictly normalized to the franchise root (`animeId` + `rootAnilistId`).
 *
 * Usage:
 *   npm run openings:sync
 *   npm run openings:sync -- --limit 1000
 *   npx ts-node scripts/sync-openings.ts --limit 250 --batch-size 25 --delay-ms 750
 */

import { PrismaClient } from '@prisma/client';

interface CliOptions {
  limit: number;
  batchSize: number;
  delayMs: number;
  includeSequels: boolean;
}

interface GraphQLArtistName {
  main?: string | null;
  native?: string | null;
}

interface GraphQLPerformance {
  as?: string | null;
  artist?: {
    name?: GraphQLArtistName | null;
  } | null;
}

interface GraphQLVideoNode {
  link?: string | null;
  audio?: {
    link?: string | null;
  } | null;
}

interface GraphQLThemeEntry {
  version?: number | null;
  spoiler?: boolean | null;
  videos?: {
    nodes?: GraphQLVideoNode[] | null;
  } | null;
}

interface GraphQLAnimeTheme {
  type?: string | null;
  slug?: string | null;
  song?: {
    title?: {
      romaji?: string | null;
      native?: string | null;
    } | null;
    performances?: GraphQLPerformance[] | null;
  } | null;
  animethemeentries?: GraphQLThemeEntry[] | null;
}

interface GraphQLAnimeNode {
  slug?: string | null;
  resources?: {
    nodes?: Array<{
      site?: string | null;
      externalId?: number | null;
    }> | null;
  } | null;
  animethemes?: GraphQLAnimeTheme[] | null;
}

interface ExtractedOpening {
  sourceAnilistId: number;
  slug: string;
  songTitle: string;
  artistName: string | null;
  audioUrl: string;
  videoUrl: string | null;
}

const GRAPHQL_ENDPOINT = 'https://graphql.animethemes.moe/';
const REST_ENDPOINT = 'https://api.animethemes.moe/anime';
const USER_AGENT = 'Guessu/1.0 (+https://github.com/guessu; opening-sync)';

const FIND_BY_ANILIST_QUERY = `
  query FindByAniList($ids: [Int!]) {
    findAnimeByExternalSite(site: ANILIST, id: $ids) {
      slug
      resources {
        nodes {
          site
          externalId
        }
      }
      animethemes {
        type
        slug
        song {
          title {
            romaji
            native
          }
          performances {
            as
            artist {
              ... on Artist {
                name {
                  main
                  native
                }
              }
            }
          }
        }
        animethemeentries {
          version
          spoiler
          videos {
            nodes {
              link
              audio {
                link
              }
            }
          }
        }
      }
    }
  }
`;

function parseArgs(argv: string[]): CliOptions {
  let limit = 200;
  let batchSize = 25;
  let delayMs = 700;
  let includeSequels = true;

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
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 50) {
        batchSize = parsed;
      }
      i += 1;
    } else if (arg.startsWith('--batch-size=')) {
      const parsed = Number.parseInt(arg.slice('--batch-size='.length), 10);
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 50) {
        batchSize = parsed;
      }
    } else if (arg === '--delay-ms' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (Number.isInteger(parsed) && parsed >= 100) delayMs = parsed;
      i += 1;
    } else if (arg.startsWith('--delay-ms=')) {
      const parsed = Number.parseInt(arg.slice('--delay-ms='.length), 10);
      if (Number.isInteger(parsed) && parsed >= 100) delayMs = parsed;
    } else if (arg === '--roots-only') {
      includeSequels = false;
    }
  }

  return { limit, batchSize, delayMs, includeSequels };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isValidHttpUrl(url?: string | null): url is string {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  return trimmed.startsWith('https://') || trimmed.startsWith('http://');
}

function pickBestMediaFromEntries(
  entries: GraphQLThemeEntry[] | null | undefined,
): { audioUrl: string; videoUrl: string | null } | null {
  if (!Array.isArray(entries) || entries.length === 0) return null;

  // Prefer non-spoiler entries and lowest version number (OP1 v1)
  const sorted = [...entries].sort((a, b) => {
    const aSpoiler = a.spoiler ? 1 : 0;
    const bSpoiler = b.spoiler ? 1 : 0;
    if (aSpoiler !== bSpoiler) return aSpoiler - bSpoiler;
    return (a.version ?? 99) - (b.version ?? 99);
  });

  // Pass 1: Look for direct .ogg audio link
  for (const entry of sorted) {
    const videos = entry.videos?.nodes ?? [];
    for (const vid of videos) {
      const audioLink = vid?.audio?.link?.trim();
      const videoLink = isValidHttpUrl(vid?.link) ? vid.link.trim() : null;
      if (isValidHttpUrl(audioLink)) {
        return { audioUrl: audioLink, videoUrl: videoLink };
      }
    }
  }

  // Pass 2: Fall back to direct video link
  for (const entry of sorted) {
    const videos = entry.videos?.nodes ?? [];
    for (const vid of videos) {
      const videoLink = vid?.link?.trim();
      if (isValidHttpUrl(videoLink)) {
        return { audioUrl: videoLink, videoUrl: videoLink };
      }
    }
  }

  return null;
}

function extractOpeningsFromGraphQLAnime(
  anime: GraphQLAnimeNode,
  queriedAnilistIds: Set<number>,
): ExtractedOpening[] {
  const resources = anime.resources?.nodes ?? [];
  const anilistResource = resources.find(
    (r) =>
      r?.site === 'ANILIST' &&
      typeof r.externalId === 'number' &&
      queriedAnilistIds.has(r.externalId),
  );
  const fallbackResource = resources.find(
    (r) => r?.site === 'ANILIST' && typeof r.externalId === 'number',
  );
  const sourceAnilistId =
    anilistResource?.externalId ?? fallbackResource?.externalId ?? null;
  if (!sourceAnilistId) return [];

  const themes = anime.animethemes ?? [];
  const results: ExtractedOpening[] = [];
  const seenSlugs = new Set<string>();

  for (const theme of themes) {
    if ((theme.type ?? '').toUpperCase() !== 'OP') continue;
    const slug = (theme.slug ?? '').trim();
    if (!slug || seenSlugs.has(slug)) continue;

    const media = pickBestMediaFromEntries(theme.animethemeentries);
    if (!media) continue;

    const songTitle =
      theme.song?.title?.romaji?.trim() ||
      theme.song?.title?.native?.trim() ||
      `${anime.slug ?? 'Opening'} ${slug}`;

    const artistNames = Array.from(
      new Set(
        (theme.song?.performances ?? [])
          .map(
            (p) =>
              p?.artist?.name?.main?.trim() ||
              p?.artist?.name?.native?.trim() ||
              p?.as?.trim() ||
              '',
          )
          .filter((n) => n.length > 0),
      ),
    );

    seenSlugs.add(slug);
    results.push({
      sourceAnilistId,
      slug,
      songTitle,
      artistName: artistNames.length > 0 ? artistNames.join(', ') : null,
      audioUrl: media.audioUrl,
      videoUrl: media.videoUrl,
    });
  }

  return results;
}

async function fetchBatchGraphQL(
  anilistIds: number[],
): Promise<ExtractedOpening[]> {
  const maxRetries = 3;
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await fetch(GRAPHQL_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        body: JSON.stringify({
          query: FIND_BY_ANILIST_QUERY,
          variables: { ids: anilistIds },
        }),
        signal: controller.signal,
      });

      if (response.status === 429) {
        const retryAfterSec = Number.parseInt(
          response.headers.get('retry-after') ?? '5',
          10,
        );
        const waitMs = Math.max(2000, (retryAfterSec || 5) * 1000);
        console.warn(
          `[RateLimit] 429 from AnimeThemes GraphQL — waiting ${waitMs}ms...`,
        );
        await sleep(waitMs);
        continue;
      }

      if (!response.ok) {
        if (attempt < maxRetries && response.status >= 500) {
          await sleep(1500 * attempt);
          continue;
        }
        throw new Error(`GraphQL HTTP ${response.status}`);
      }

      const payload = (await response.json()) as {
        data?: { findAnimeByExternalSite?: GraphQLAnimeNode[] | null };
        errors?: Array<{ message?: string }>;
      };

      if (payload.errors?.length && !payload.data?.findAnimeByExternalSite) {
        throw new Error(
          `GraphQL errors: ${payload.errors.map((e) => e.message).join('; ')}`,
        );
      }

      const queriedSet = new Set<number>(anilistIds);
      const animeList = payload.data?.findAnimeByExternalSite ?? [];
      const extracted: ExtractedOpening[] = [];
      for (const animeNode of animeList) {
        extracted.push(...extractOpeningsFromGraphQLAnime(animeNode, queriedSet));
      }
      return extracted;
    } catch (err) {
      if (attempt === maxRetries) {
        throw err;
      }
      await sleep(1500 * attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  return [];
}

async function fetchBatchRestFallback(
  anilistIds: number[],
): Promise<ExtractedOpening[]> {
  const url = `${REST_ENDPOINT}?filter[has]=resources&filter[site]=AniList&filter[external_id]=${anilistIds.join(',')}&include=animethemes.animethemeentries.videos.audio,animethemes.song.artists,resources&page[size]=100`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`REST HTTP ${response.status}`);
    }
    const payload = (await response.json()) as {
      anime?: Array<{
        slug?: string;
        resources?: Array<{ site?: string; external_id?: number }>;
        animethemes?: Array<{
          type?: string;
          slug?: string;
          song?: {
            title?: string;
            artists?: Array<{ name?: string }>;
          };
          animethemeentries?: Array<{
            version?: number;
            spoiler?: boolean;
            videos?: Array<{
              link?: string;
              audio?: { link?: string };
            }>;
          }>;
        }>;
      }>;
    };

    const queriedSet = new Set<number>(anilistIds);
    const results: ExtractedOpening[] = [];

    for (const anime of payload.anime ?? []) {
      const resource =
        anime.resources?.find(
          (r) =>
            r.site === 'AniList' &&
            typeof r.external_id === 'number' &&
            queriedSet.has(r.external_id),
        ) ??
        anime.resources?.find(
          (r) => r.site === 'AniList' && typeof r.external_id === 'number',
        );
      if (!resource?.external_id) continue;

      const seenSlugs = new Set<string>();
      for (const theme of anime.animethemes ?? []) {
        if ((theme.type ?? '').toUpperCase() !== 'OP') continue;
        const slug = (theme.slug ?? '').trim();
        if (!slug || seenSlugs.has(slug)) continue;

        const entries = (theme.animethemeentries ?? []).map((e) => ({
          version: e.version,
          spoiler: e.spoiler,
          videos: { nodes: e.videos ?? [] },
        }));
        const media = pickBestMediaFromEntries(entries);
        if (!media) continue;

        const artistNames = Array.from(
          new Set(
            (theme.song?.artists ?? [])
              .map((a) => a.name?.trim() ?? '')
              .filter(Boolean),
          ),
        );

        seenSlugs.add(slug);
        results.push({
          sourceAnilistId: resource.external_id,
          slug,
          songTitle: theme.song?.title?.trim() || `${anime.slug ?? 'Opening'} ${slug}`,
          artistName: artistNames.length > 0 ? artistNames.join(', ') : null,
          audioUrl: media.audioUrl,
          videoUrl: media.videoUrl,
        });
      }
    }

    return results;
  } finally {
    clearTimeout(timer);
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const prisma = new PrismaClient();

  console.log(
    `[SyncOpenings] Starting sync: limit=${options.limit} root franchises, batchSize=${options.batchSize}, delayMs=${options.delayMs}, includeSequels=${options.includeSequels}`,
  );

  try {
    // 1. Fetch top popular root anime franchises
    const rootAnimeRows = await prisma.anime.findMany({
      where: {
        isSequel: false,
        anilistId: { not: null },
        coverUrl: { not: null },
      },
      orderBy: [{ popularity: 'desc' }, { id: 'asc' }],
      take: options.limit,
      select: {
        id: true,
        anilistId: true,
        rootAnilistId: true,
        titleEn: true,
        titleRomaji: true,
        popularity: true,
      },
    });

    if (rootAnimeRows.length === 0) {
      console.log('[SyncOpenings] No eligible root anime found in database.');
      return;
    }

    // Build sourceAnilistId -> { rootAnimeId, rootAnilistId } normalization map
    const sourceToRoot = new Map<
      number,
      { rootAnimeId: number; rootAnilistId: number }
    >();
    const rootAnilistIds: number[] = [];

    for (const root of rootAnimeRows) {
      if (root.anilistId == null) continue;
      const canonicalRootAnilistId = root.rootAnilistId ?? root.anilistId;
      sourceToRoot.set(root.anilistId, {
        rootAnimeId: root.id,
        rootAnilistId: canonicalRootAnilistId,
      });
      rootAnilistIds.push(canonicalRootAnilistId);
      if (root.anilistId !== canonicalRootAnilistId) {
        rootAnilistIds.push(root.anilistId);
      }
    }

    // 2. Also include linked franchise seasons so OP2/S2/S3/Final Season openings
    //    are linked strictly to the franchise root (`animeId` + `rootAnilistId`)
    if (options.includeSequels && rootAnilistIds.length > 0) {
      const uniqueRootIds = Array.from(new Set(rootAnilistIds));
      const rootByAnilistId = new Map<
        number,
        { rootAnimeId: number; rootAnilistId: number }
      >();
      for (const root of rootAnimeRows) {
        if (root.anilistId == null) continue;
        const canonical = root.rootAnilistId ?? root.anilistId;
        rootByAnilistId.set(canonical, {
          rootAnimeId: root.id,
          rootAnilistId: canonical,
        });
        rootByAnilistId.set(root.anilistId, {
          rootAnimeId: root.id,
          rootAnilistId: canonical,
        });
      }

      const sequelRows = await prisma.anime.findMany({
        where: {
          isSequel: true,
          anilistId: { not: null },
          rootAnilistId: { in: uniqueRootIds },
          type: { in: ['TV', 'ONA', 'MOVIE'] },
        },
        orderBy: [{ popularity: 'desc' }, { id: 'asc' }],
        take: options.limit * 2,
        select: {
          anilistId: true,
          rootAnilistId: true,
        },
      });

      for (const seq of sequelRows) {
        if (seq.anilistId == null || seq.rootAnilistId == null) continue;
        if (sourceToRoot.has(seq.anilistId)) continue;
        const parent = rootByAnilistId.get(seq.rootAnilistId);
        if (parent) {
          sourceToRoot.set(seq.anilistId, parent);
        }
      }
    }

    const allAnilistIds = Array.from(sourceToRoot.keys());
    console.log(
      `[SyncOpenings] Prepared ${allAnilistIds.length} AniList IDs across ${rootAnimeRows.length} root franchises.`,
    );

    let totalUpserted = 0;
    let totalBatches = Math.ceil(allAnilistIds.length / options.batchSize);
    let failedBatches = 0;

    for (let b = 0; b < totalBatches; b += 1) {
      const slice = allAnilistIds.slice(
        b * options.batchSize,
        (b + 1) * options.batchSize,
      );

      let openings: ExtractedOpening[] = [];
      try {
        openings = await fetchBatchGraphQL(slice);
      } catch (gqlErr) {
        const msg = gqlErr instanceof Error ? gqlErr.message : String(gqlErr);
        console.warn(
          `[SyncOpenings] Batch ${b + 1}/${totalBatches} GraphQL failed (${msg}), trying REST fallback...`,
        );
        try {
          openings = await fetchBatchRestFallback(slice);
        } catch (restErr) {
          failedBatches += 1;
          const restMsg =
            restErr instanceof Error ? restErr.message : String(restErr);
          console.error(
            `[SyncOpenings] Batch ${b + 1}/${totalBatches} REST fallback also failed (${restMsg}). Skipping batch.`,
          );
          await sleep(options.delayMs);
          continue;
        }
      }

      let batchUpserted = 0;
      for (const op of openings) {
        const mapping = sourceToRoot.get(op.sourceAnilistId);
        if (!mapping) continue;

        await prisma.animeOpening.upsert({
          where: {
            sourceAnilistId_slug: {
              sourceAnilistId: op.sourceAnilistId,
              slug: op.slug,
            },
          },
          create: {
            animeId: mapping.rootAnimeId,
            rootAnilistId: mapping.rootAnilistId,
            sourceAnilistId: op.sourceAnilistId,
            slug: op.slug,
            songTitle: op.songTitle,
            artistName: op.artistName,
            audioUrl: op.audioUrl,
            videoUrl: op.videoUrl,
            isActive: true,
          },
          update: {
            animeId: mapping.rootAnimeId,
            rootAnilistId: mapping.rootAnilistId,
            songTitle: op.songTitle,
            artistName: op.artistName,
            audioUrl: op.audioUrl,
            videoUrl: op.videoUrl,
            isActive: true,
          },
        });
        batchUpserted += 1;
        totalUpserted += 1;
      }

      console.log(
        `[SyncOpenings] Batch ${b + 1}/${totalBatches}: fetched ${openings.length}, upserted ${batchUpserted} (running total: ${totalUpserted})`,
      );

      if (b < totalBatches - 1) {
        await sleep(options.delayMs);
      }
    }

    const totalInDb = await prisma.animeOpening.count({
      where: { isActive: true },
    });
    const distinctFranchises = await prisma.animeOpening.groupBy({
      by: ['rootAnilistId'],
      where: { isActive: true },
    });

    console.log(
      `[SyncOpenings] Done! Upserted ${totalUpserted} openings (${failedBatches} failed batches). Active DB total: ${totalInDb} openings across ${distinctFranchises.length} franchises.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((err) => {
  console.error('[SyncOpenings] Fatal error:', err);
  process.exit(1);
});
