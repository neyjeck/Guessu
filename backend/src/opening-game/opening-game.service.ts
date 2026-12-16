import * as crypto from 'crypto';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import type { ReadableStream as WebReadableStream } from 'stream/web';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { GameMode, GameStatus } from '@prisma/client';
import type { Request, Response } from 'express';
import { AnimeService } from '../anime/anime.service';
import type { DroppedPack } from '../cards/cards.constants';
import { PackDropService } from '../cards/pack-drop.service';
import type {
  ForfeitedRoundPenalty,
  RevealedAnimeAnswer,
  UserGameStats,
} from '../game/game.service';
import { RatingService } from '../leaderboard/rating.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { UsersService } from '../users/users.service';
import {
  getOpeningTierForStep,
  OPENING_AUDIO_TIERS,
  OpeningAudioTier,
  OpeningGuessDto,
  OpeningMetadata,
  StartOpeningGameDto,
} from './dto/opening-game.dto';

export type OpeningRoundStatus = 'PLAYING' | 'WON' | 'LOST';

export interface OpeningGameGuessEntry {
  animeId: string;
  title: string;
  isCorrect: boolean;
}

export interface SelectedOpeningRecord {
  id: string;
  animeId: number;
  rootAnilistId: number;
  sourceAnilistId: number;
  slug: string;
  songTitle: string;
  artistName: string | null;
  audioUrl: string;
  videoUrl: string | null;
}

export interface PickOpeningOptions {
  excludeRootAnilistIds?: number[];
  /** Franchises that must never repeat (e.g., active match in Online Multiplayer). */
  hardExcludeRootAnilistIds?: number[];
  excludeAnimeIds?: number[];
  excludeOpeningIds?: string[];
  currentStreak?: number;
  category?: string;
  /** When the eligible pool is exhausted, retain the last N franchises to prevent immediate repeats. */
  resetKeepRecentCount?: number;
}

export interface PickOpeningResult {
  opening: SelectedOpeningRecord;
  didResetExclusionWindow: boolean;
  eligibleFranchiseCount: number;
}

export interface RedisOpeningGameState {
  sessionId?: string;
  roundToken: string;
  audioToken: string;
  openingId: string;
  animeId: string;
  rootAnilistId: number;
  sourceAnilistId: number;
  slug: string;
  songTitle: string;
  artistName: string | null;
  audioUrl: string;
  videoUrl: string | null;
  category?: string;
  currentStep: number;
  streak: number;
  guesses: OpeningGameGuessEntry[];
  recentRootAnilistIds: number[];
  status: OpeningRoundStatus;
  startedAt: string;
}

export interface OpeningGameResponse {
  sessionId?: string;
  roundToken: string;
  audioUrl: string;
  status: OpeningRoundStatus;
  restored?: boolean;
  currentStep: number;
  totalSteps: number;
  unlockedEndSec: number;
  tiers: OpeningAudioTier[];
  streak: number;
  guesses: OpeningGameGuessEntry[];
  earnedPoints?: number;
  ratingDelta?: number;
  newRating?: number;
  droppedPack?: DroppedPack | null;
  forfeitedPrevious?: ForfeitedRoundPenalty;
  userStats: UserGameStats;
  answer: RevealedAnimeAnswer | null;
  openingMeta: OpeningMetadata | null;
}

export interface ActiveOpeningGameResponse {
  active: boolean;
  session: OpeningGameResponse | null;
}

interface StoredAudioTokenRecord {
  audioUrl: string;
  videoUrl: string | null;
}

interface CachedAudioTokenRecord extends StoredAudioTokenRecord {
  expiresAt: number;
}

function normalizeOpeningCategory(raw?: string | null): string {
  const cleaned = (raw ?? '').trim().toLowerCase();
  if (!cleaned || cleaned === 'all' || cleaned === 'default') {
    return 'all';
  }
  return cleaned.replace(/[^a-z0-9_-]/g, '').slice(0, 32) || 'all';
}

@Injectable()
export class OpeningGameService {
  private readonly logger = new Logger(OpeningGameService.name);

  private static readonly TOTAL_STEPS = 4;
  private static readonly SESSION_TTL_SECONDS = 24 * 60 * 60; // 24 hours
  private static readonly AUDIO_TOKEN_TTL_SECONDS = 24 * 60 * 60; // 24 hours
  private static readonly RECENT_HISTORY_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
  private static readonly RECENT_FRANCHISE_HISTORY_LIMIT = 80;
  private static readonly RECENT_FRANCHISE_RESET_KEEP = 5;
  private static readonly RECENT_OPENING_HISTORY_LIMIT = 120;
  private static readonly AUDIO_TOKEN_CACHE_MAX_SIZE = 500;
  private static readonly STREAM_HIGH_WATER_MARK_BYTES = 32 * 1024; // 32 KB per stream (1 GB RAM safe)
  private static readonly PROXY_TIMEOUT_MS = 12_000;
  private static readonly PROXY_USER_AGENT =
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

  /** Bounded O(1) in-memory token -> upstream URL cache to avoid Redis/DB roundtrips on every Range request. */
  private readonly audioTokenCache = new Map<string, CachedAudioTokenRecord>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    private readonly usersService: UsersService,
    private readonly animeService: AnimeService,
    private readonly ratingService: RatingService,
    @Optional() private readonly packDropService?: PackDropService,
  ) {}

  private setAudioTokenCacheEntry(
    token: string,
    record: StoredAudioTokenRecord,
    ttlSeconds: number,
  ): void {
    const expiresAt = Date.now() + Math.max(300, ttlSeconds) * 1000;
    if (this.audioTokenCache.has(token)) {
      this.audioTokenCache.delete(token);
    } else if (
      this.audioTokenCache.size >= OpeningGameService.AUDIO_TOKEN_CACHE_MAX_SIZE
    ) {
      const oldestKey = this.audioTokenCache.keys().next().value;
      if (oldestKey) {
        this.audioTokenCache.delete(oldestKey);
      }
    }
    this.audioTokenCache.set(token, { ...record, expiresAt });
  }

  private async resolveAudioToken(
    token: string,
  ): Promise<StoredAudioTokenRecord | null> {
    const cached = this.audioTokenCache.get(token);
    if (cached) {
      if (cached.expiresAt > Date.now()) {
        // Refresh LRU position in O(1)
        this.audioTokenCache.delete(token);
        this.audioTokenCache.set(token, cached);
        return { audioUrl: cached.audioUrl, videoUrl: cached.videoUrl };
      }
      this.audioTokenCache.delete(token);
    }

    const rawRecord = await this.redisService
      .getClient()
      .get(this.audioTokenKey(token));
    if (!rawRecord) {
      return null;
    }

    try {
      const parsed = JSON.parse(rawRecord) as StoredAudioTokenRecord;
      if (!parsed || typeof parsed.audioUrl !== 'string') {
        return null;
      }
      this.setAudioTokenCacheEntry(
        token,
        parsed,
        OpeningGameService.AUDIO_TOKEN_TTL_SECONDS,
      );
      return parsed;
    } catch {
      return null;
    }
  }

  /**
   * Registers an opaque, spoiler-free audio proxy token in Redis and bounded RAM cache.
   * Shared by both Solo Opening Mode and Online Multiplayer Opening Mode.
   */
  async registerAudioToken(
    audioUrl: string,
    videoUrl: string | null,
    ttlSeconds: number = OpeningGameService.AUDIO_TOKEN_TTL_SECONDS,
  ): Promise<{ token: string; proxyUrl: string }> {
    const token = crypto.randomBytes(16).toString('hex');
    const payload: StoredAudioTokenRecord = { audioUrl, videoUrl };
    const effectiveTtl = Math.max(300, ttlSeconds);
    this.setAudioTokenCacheEntry(token, payload, effectiveTtl);
    await this.redisService
      .getClient()
      .set(
        this.audioTokenKey(token),
        JSON.stringify(payload),
        'EX',
        effectiveTtl,
      );
    return {
      token,
      proxyUrl: `/api/opening-game/audio/${token}`,
    };
  }

  /**
   * Removes an obsolete audio proxy token from RAM cache and Redis.
   */
  async deleteAudioToken(token: string): Promise<void> {
    if (!token) return;
    this.audioTokenCache.delete(token);
    await this.redisService.getClient().del(this.audioTokenKey(token));
  }

  /**
   * Fair 2-step uniform franchise selection with anti-repetition:
   *  Step 1: Collect distinct eligible `rootAnilistId` franchises matching the active
   *          category/difficulty filter, excluding recently played franchises. If the
   *          pool becomes empty, cleanly reset the exclusion window while preserving
   *          hard match exclusions and the last `resetKeepRecentCount` (default 5) rounds.
   *  Step 2: Pick one random franchise uniformly (`crypto.randomInt`), then pick one
   *          random active `AnimeOpening` from that franchise (preferring openings not
   *          recently played).
   */
  async pickRandomOpeningWithMeta(
    options: PickOpeningOptions = {},
  ): Promise<PickOpeningResult> {
    const category = normalizeOpeningCategory(options.category);
    const currentStreak = options.currentStreak ?? 0;
    const keepRecent = Math.max(
      0,
      options.resetKeepRecentCount ??
        OpeningGameService.RECENT_FRANCHISE_RESET_KEEP,
    );

    const cleanExcludeRoots = this.dedupePositiveIntsPreserveRecency(
      options.excludeRootAnilistIds ?? [],
    );
    const cleanHardExcludeRoots = this.dedupePositiveIntsPreserveRecency(
      options.hardExcludeRootAnilistIds ?? [],
    );
    const cleanExcludeAnimeIds = this.dedupePositiveIntsPreserveRecency(
      options.excludeAnimeIds ?? [],
    );
    const excludeOpeningSet = new Set(
      (options.excludeOpeningIds ?? []).filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0,
      ),
    );

    const allEligible = await this.prisma.animeOpening.findMany({
      where: {
        isActive: true,
        audioUrl: { not: '' },
      },
      select: {
        id: true,
        animeId: true,
        rootAnilistId: true,
        sourceAnilistId: true,
        slug: true,
        songTitle: true,
        artistName: true,
        audioUrl: true,
        videoUrl: true,
        anime: {
          select: {
            popularity: true,
            tags: true,
          },
        },
      },
      orderBy: [{ anime: { popularity: 'desc' } }, { id: 'asc' }],
    });

    if (allEligible.length === 0) {
      throw new ServiceUnavailableException(
        'No active anime openings available in database. Run `npm run openings:sync` first.',
      );
    }

    // Apply optional category filter (case-insensitive tag match when category !== 'all')
    const categoryFiltered =
      category === 'all'
        ? allEligible
        : allEligible.filter((row) =>
            (row.anime?.tags ?? []).some(
              (tag) => tag.trim().toLowerCase() === category,
            ),
          );

    const sourceRows =
      categoryFiltered.length > 0 ? categoryFiltered : allEligible;

    // Group active openings by canonical franchise (`rootAnilistId`) so long-running
    // anime with 15+ openings have the exact same selection weight as 1-opening anime
    const franchiseBuckets = new Map<
      number,
      { popularity: number; openings: SelectedOpeningRecord[] }
    >();

    for (const row of sourceRows) {
      const canonicalRoot =
        this.animeService.resolveRootAnilistIdByAnilistId(row.rootAnilistId) ??
        row.rootAnilistId;
      const record: SelectedOpeningRecord = {
        id: row.id,
        animeId: row.animeId,
        rootAnilistId: canonicalRoot,
        sourceAnilistId: row.sourceAnilistId,
        slug: row.slug,
        songTitle: row.songTitle,
        artistName: row.artistName,
        audioUrl: row.audioUrl,
        videoUrl: row.videoUrl,
      };
      const existing = franchiseBuckets.get(canonicalRoot);
      const pop = row.anime?.popularity ?? 0;
      if (existing) {
        existing.popularity = Math.max(existing.popularity, pop);
        existing.openings.push(record);
      } else {
        franchiseBuckets.set(canonicalRoot, {
          popularity: pop,
          openings: [record],
        });
      }
    }

    const sortedFranchises = Array.from(franchiseBuckets.entries())
      .map(([rootAnilistId, bucket]) => ({
        rootAnilistId,
        popularity: bucket.popularity,
        openings: bucket.openings,
      }))
      .sort(
        (a, b) =>
          b.popularity - a.popularity || a.rootAnilistId - b.rootAnilistId,
      );

    // Apply active difficulty pool limit BEFORE exclusion so streak difficulty
    // tiers remain faithful and pool exhaustion resets cleanly
    const poolLimit = this.animeService.getPopularityPoolLimit(currentStreak);
    const difficultyFranchises =
      poolLimit !== null && sortedFranchises.length > poolLimit
        ? sortedFranchises.slice(0, poolLimit)
        : sortedFranchises;

    const primaryExcludeRoots = new Set<number>([
      ...cleanExcludeRoots,
      ...cleanHardExcludeRoots,
    ]);
    const hardExcludeRootSet = new Set<number>(cleanHardExcludeRoots);
    const excludeAnimeSet = new Set<number>(cleanExcludeAnimeIds);

    let candidateFranchises = difficultyFranchises.filter(
      (f) =>
        !primaryExcludeRoots.has(f.rootAnilistId) &&
        !f.openings.some((o) => excludeAnimeSet.has(o.animeId)),
    );
    let didResetExclusionWindow = false;

    if (candidateFranchises.length === 0) {
      didResetExclusionWindow = true;
      const recentTail = new Set<number>(
        keepRecent > 0 ? cleanExcludeRoots.slice(-keepRecent) : [],
      );

      // Priority 1: Preserve active-match hard exclusions + recent tail if possible
      if (hardExcludeRootSet.size > 0) {
        const hardPlusTail = difficultyFranchises.filter(
          (f) =>
            !hardExcludeRootSet.has(f.rootAnilistId) &&
            !recentTail.has(f.rootAnilistId),
        );
        if (hardPlusTail.length > 0) {
          candidateFranchises = hardPlusTail;
        } else {
          const hardOnly = difficultyFranchises.filter(
            (f) => !hardExcludeRootSet.has(f.rootAnilistId),
          );
          if (hardOnly.length > 0) {
            candidateFranchises = hardOnly;
          }
        }
      }

      // Priority 2: Clean Solo/room reset while still excluding the last 5 rounds
      if (candidateFranchises.length === 0 && recentTail.size > 0) {
        candidateFranchises = difficultyFranchises.filter(
          (f) => !recentTail.has(f.rootAnilistId),
        );
      }

      // Priority 3: Tiny pool fallback (<= 5 franchises): avoid back-to-back repeat
      if (candidateFranchises.length === 0 && cleanExcludeRoots.length > 0) {
        const lastRoot = cleanExcludeRoots[cleanExcludeRoots.length - 1];
        candidateFranchises = difficultyFranchises.filter(
          (f) => f.rootAnilistId !== lastRoot,
        );
      }

      // Priority 4: Single-franchise catalog fallback
      if (candidateFranchises.length === 0) {
        candidateFranchises = difficultyFranchises;
      }
    }

    // Step 2a: Pick one franchise uniformly at random
    const chosenFranchise =
      candidateFranchises[crypto.randomInt(0, candidateFranchises.length)];

    // Step 2b: Pick one active opening from that franchise, preferring unplayed openings
    const freshOpenings = chosenFranchise.openings.filter(
      (o) => !excludeOpeningSet.has(o.id),
    );
    const openingPool =
      freshOpenings.length > 0 ? freshOpenings : chosenFranchise.openings;
    const chosenOpening = openingPool[crypto.randomInt(0, openingPool.length)];

    return {
      opening: chosenOpening,
      didResetExclusionWindow,
      eligibleFranchiseCount: difficultyFranchises.length,
    };
  }

  /**
   * Convenience wrapper preserving direct `SelectedOpeningRecord` return shape.
   */
  async pickRandomOpening(
    excludeRootAnilistIds: number[] = [],
    excludeAnimeIds: number[] = [],
    currentStreak = 0,
    excludeOpeningIds: string[] = [],
    category = 'all',
  ): Promise<SelectedOpeningRecord> {
    const { opening } = await this.pickRandomOpeningWithMeta({
      excludeRootAnilistIds,
      excludeAnimeIds,
      excludeOpeningIds,
      currentStreak,
      category,
    });
    return opening;
  }

  /**
   * Restores an active PLAYING solo opening round for the user (F5 reload protection).
   */
  async getActiveRound(userId: string): Promise<ActiveOpeningGameResponse> {
    const [user, state] = await Promise.all([
      this.usersService.findById(userId),
      this.getSessionState(userId),
    ]);

    if (!state || state.status !== 'PLAYING') {
      return { active: false, session: null };
    }

    // Re-ensure audio token exists in RAM cache and Redis in case TTL drifted
    const tokenExists = await this.redisService
      .getClient()
      .exists(this.audioTokenKey(state.audioToken));
    const tokenPayload: StoredAudioTokenRecord = {
      audioUrl: state.audioUrl,
      videoUrl: state.videoUrl,
    };
    this.setAudioTokenCacheEntry(
      state.audioToken,
      tokenPayload,
      OpeningGameService.AUDIO_TOKEN_TTL_SECONDS,
    );
    if (!tokenExists) {
      await this.redisService.getClient().set(
        this.audioTokenKey(state.audioToken),
        JSON.stringify(tokenPayload),
        'EX',
        OpeningGameService.AUDIO_TOKEN_TTL_SECONDS,
      );
    }

    return {
      active: true,
      session: this.buildResponse(state, {
        restored: true,
        userStats: {
          currentStreak: user.currentStreak,
          maxStreak: user.maxStreak,
          rating: user.rating,
          gamesPlayed: user.gamesPlayed,
          gamesWon: user.gamesWon,
        },
        answer: null,
        openingMeta: null,
      }),
    };
  }

  /**
   * Starts a new Solo Opening round, or restores the exact active round if one
   * is already in progress and `forceNew` is not true.
   * Calling with `forceNew: true` during an active round applies the -10 MMR
   * forfeit penalty and resets streak to 0.
   */
  async startRound(
    userId: string,
    dto: StartOpeningGameDto = {},
  ): Promise<OpeningGameResponse> {
    const forceNew = dto.forceNew === true;
    const category = normalizeOpeningCategory(dto.category);

    const [user, existingState, storedRecentRoots, storedRecentOpeningIds] =
      await Promise.all([
        this.usersService.findById(userId),
        this.getSessionState(userId),
        this.getRecentRootIds(userId, category),
        this.getRecentOpeningIds(userId, category),
      ]);

    let effectiveStats: UserGameStats = {
      currentStreak: user.currentStreak,
      maxStreak: user.maxStreak,
      rating: user.rating,
      gamesPlayed: user.gamesPlayed,
      gamesWon: user.gamesWon,
    };
    let forfeitedPrevious: ForfeitedRoundPenalty | undefined;
    let currentStreak = 0;

    if (existingState && existingState.status === 'PLAYING') {
      if (!forceNew) {
        return this.buildResponse(existingState, {
          restored: true,
          userStats: effectiveStats,
          answer: null,
          openingMeta: null,
        });
      }

      // Strict anti-abuse forfeit penalty on explicit mid-round abandon
      const lossDelta = this.ratingService.calculateSoloOpeningDelta(
        false,
        existingState.currentStep,
      );
      const [outcome, previousAnswer] = await Promise.all([
        this.ratingService.applySoloOutcome(userId, false, lossDelta),
        this.buildRevealedAnswer(existingState.animeId).catch(() => null),
      ]);

      void this.persistSessionOutcome(
        existingState.sessionId,
        userId,
        existingState.animeId,
        GameStatus.LOST,
        existingState.currentStep,
        existingState.guesses.length,
      );

      effectiveStats = {
        currentStreak: outcome.currentStreak,
        maxStreak: outcome.maxStreak,
        rating: outcome.newRating,
        gamesPlayed: outcome.gamesPlayed,
        gamesWon: outcome.gamesWon,
      };
      forfeitedPrevious = {
        ratingDelta: outcome.ratingDelta,
        newRating: outcome.newRating,
        previousAnswer,
      };
      currentStreak = 0;
    } else if (existingState && existingState.status === 'WON') {
      currentStreak = existingState.streak;
    }

    const prevRecentRoots =
      storedRecentRoots.length > 0
        ? storedRecentRoots
        : (existingState?.recentRootAnilistIds ?? []);

    const { opening: selected, didResetExclusionWindow } =
      await this.pickRandomOpeningWithMeta({
        excludeRootAnilistIds: prevRecentRoots,
        excludeOpeningIds: storedRecentOpeningIds,
        currentStreak,
        category,
        resetKeepRecentCount: OpeningGameService.RECENT_FRANCHISE_RESET_KEEP,
      });

    if (existingState?.audioToken) {
      await this.deleteAudioToken(existingState.audioToken);
    }

    const { token: audioToken } = await this.registerAudioToken(
      selected.audioUrl,
      selected.videoUrl,
      OpeningGameService.AUDIO_TOKEN_TTL_SECONDS,
    );

    const sessionId = crypto.randomUUID();
    const roundToken = crypto.randomBytes(16).toString('hex');

    // If the eligible pool was exhausted, cleanly reset the exclusion window
    // while retaining the last 5 rounds (+ newly picked franchise)
    const baseRecentRoots = didResetExclusionWindow
      ? prevRecentRoots.slice(-OpeningGameService.RECENT_FRANCHISE_RESET_KEEP)
      : prevRecentRoots;
    const updatedRecentRoots = [
      ...baseRecentRoots.filter((id) => id !== selected.rootAnilistId),
      selected.rootAnilistId,
    ].slice(-OpeningGameService.RECENT_FRANCHISE_HISTORY_LIMIT);

    const updatedRecentOpeningIds = [
      ...storedRecentOpeningIds.filter((id) => id !== selected.id),
      selected.id,
    ].slice(-OpeningGameService.RECENT_OPENING_HISTORY_LIMIT);

    const newState: RedisOpeningGameState = {
      sessionId,
      roundToken,
      audioToken,
      openingId: selected.id,
      animeId: String(selected.animeId),
      rootAnilistId: selected.rootAnilistId,
      sourceAnilistId: selected.sourceAnilistId,
      slug: selected.slug,
      songTitle: selected.songTitle,
      artistName: selected.artistName,
      audioUrl: selected.audioUrl,
      videoUrl: selected.videoUrl,
      category,
      currentStep: 1,
      streak: currentStreak,
      guesses: [],
      recentRootAnilistIds: updatedRecentRoots,
      status: 'PLAYING',
      startedAt: new Date().toISOString(),
    };

    await Promise.all([
      this.saveSessionState(userId, newState),
      this.saveRecentRootIds(userId, category, updatedRecentRoots),
      this.saveRecentOpeningIds(userId, category, updatedRecentOpeningIds),
    ]);

    void this.persistSessionStart(sessionId, userId, String(selected.animeId));

    return this.buildResponse(newState, {
      restored: false,
      forfeitedPrevious,
      userStats: effectiveStats,
      answer: null,
      openingMeta: null,
    });
  }

  /**
   * Unlocks the next audio segment (2s -> 5s -> 10s -> 15s).
   */
  async unlockNextSegment(userId: string): Promise<OpeningGameResponse> {
    const state = await this.getSessionState(userId);
    if (!state) {
      throw new NotFoundException(
        'No active opening game session found. Start a new round first.',
      );
    }
    if (state.status !== 'PLAYING') {
      throw new BadRequestException(
        'This round has already ended. Start a new round to continue playing.',
      );
    }
    if (state.currentStep >= OpeningGameService.TOTAL_STEPS) {
      throw new BadRequestException(
        'All 4 audio segments (0-15s) are already unlocked for this round.',
      );
    }

    state.currentStep += 1;
    const [, user] = await Promise.all([
      this.saveSessionState(userId, state),
      this.usersService.findById(userId),
    ]);

    return this.buildResponse(state, {
      userStats: {
        currentStreak: user.currentStreak,
        maxStreak: user.maxStreak,
        rating: user.rating,
        gamesPlayed: user.gamesPlayed,
        gamesWon: user.gamesWon,
      },
      answer: null,
      openingMeta: null,
    });
  }

  /**
   * Validates a guess using strict franchise-level matching across root & sequel seasons.
   */
  async submitGuess(
    userId: string,
    dto: OpeningGuessDto,
  ): Promise<OpeningGameResponse> {
    const state = await this.getSessionState(userId);
    if (!state) {
      throw new NotFoundException(
        'No active opening game session found. Start a new round first.',
      );
    }
    if (state.status !== 'PLAYING') {
      throw new BadRequestException(
        'This round has already ended. Start a new round to continue playing.',
      );
    }

    const guessedId = dto.animeId.trim();
    if (state.guesses.some((g) => g.animeId === guessedId)) {
      throw new BadRequestException(
        'You have already guessed this anime in the current round.',
      );
    }

    const { displayTitle, matchesFranchise } =
      await this.animeService.evaluateGuessFast(
        guessedId,
        state.animeId,
        'en',
        state.rootAnilistId,
      );
    const isCorrect = guessedId === state.animeId || matchesFranchise;

    state.guesses.push({
      animeId: guessedId,
      title: displayTitle,
      isCorrect,
    });

    if (isCorrect) {
      state.status = 'WON';
      state.streak += 1;
      const ratingDelta = this.ratingService.calculateSoloOpeningDelta(
        true,
        state.currentStep,
      );
      const roundKey = `solo:opening:${state.roundToken || state.sessionId || state.startedAt}`;
      const [outcome, , answer, droppedPack] = await Promise.all([
        this.ratingService.applySoloOutcome(userId, true, ratingDelta),
        this.saveSessionState(userId, state),
        this.buildRevealedAnswer(state.animeId),
        this.packDropService
          ? this.packDropService.rollAndAward(userId, roundKey)
          : Promise.resolve(null),
      ]);
      void this.persistSessionOutcome(
        state.sessionId,
        userId,
        state.animeId,
        GameStatus.WON,
        state.currentStep,
        state.guesses.length,
      );

      return this.buildResponse(state, {
        earnedPoints: ratingDelta,
        ratingDelta: outcome.ratingDelta,
        newRating: outcome.newRating,
        droppedPack,
        userStats: {
          currentStreak: outcome.currentStreak,
          maxStreak: outcome.maxStreak,
          rating: outcome.newRating,
          gamesPlayed: outcome.gamesPlayed,
          gamesWon: outcome.gamesWon,
        },
        answer,
        openingMeta: this.extractOpeningMeta(state),
      });
    }

    // Wrong guess on step 1..3 -> auto-unlock next audio tier
    if (state.currentStep < OpeningGameService.TOTAL_STEPS) {
      state.currentStep += 1;
      const [, user] = await Promise.all([
        this.saveSessionState(userId, state),
        this.usersService.findById(userId),
      ]);
      return this.buildResponse(state, {
        userStats: {
          currentStreak: user.currentStreak,
          maxStreak: user.maxStreak,
          rating: user.rating,
          gamesPlayed: user.gamesPlayed,
          gamesWon: user.gamesWon,
        },
        answer: null,
        openingMeta: null,
      });
    }

    // Wrong guess on final Step 4 -> LOST
    state.status = 'LOST';
    state.streak = 0;
    const lossDelta = this.ratingService.calculateSoloOpeningDelta(
      false,
      state.currentStep,
    );
    const [outcome, , answer] = await Promise.all([
      this.ratingService.applySoloOutcome(userId, false, lossDelta),
      this.saveSessionState(userId, state),
      this.buildRevealedAnswer(state.animeId),
    ]);
    void this.persistSessionOutcome(
      state.sessionId,
      userId,
      state.animeId,
      GameStatus.LOST,
      state.currentStep,
      state.guesses.length,
    );

    return this.buildResponse(state, {
      earnedPoints: 0,
      ratingDelta: outcome.ratingDelta,
      newRating: outcome.newRating,
      userStats: {
        currentStreak: outcome.currentStreak,
        maxStreak: outcome.maxStreak,
        rating: outcome.newRating,
        gamesPlayed: outcome.gamesPlayed,
        gamesWon: outcome.gamesWon,
      },
      answer,
      openingMeta: this.extractOpeningMeta(state),
    });
  }

  /**
   * Surrenders the active opening round, sets LOST, applies -10 MMR penalty,
   * and reveals the franchise answer + opening song metadata + full playback.
   */
  async surrender(userId: string): Promise<OpeningGameResponse> {
    const state = await this.getSessionState(userId);
    if (!state) {
      throw new NotFoundException(
        'No active opening game session found. Start a new round first.',
      );
    }
    if (state.status !== 'PLAYING') {
      throw new BadRequestException('This round has already concluded.');
    }

    state.status = 'LOST';
    state.streak = 0;
    const lossDelta = this.ratingService.calculateSoloOpeningDelta(
      false,
      state.currentStep,
    );
    const [outcome, , answer] = await Promise.all([
      this.ratingService.applySoloOutcome(userId, false, lossDelta),
      this.saveSessionState(userId, state),
      this.buildRevealedAnswer(state.animeId),
    ]);
    void this.persistSessionOutcome(
      state.sessionId,
      userId,
      state.animeId,
      GameStatus.LOST,
      state.currentStep,
      state.guesses.length,
    );

    return this.buildResponse(state, {
      earnedPoints: 0,
      ratingDelta: outcome.ratingDelta,
      newRating: outcome.newRating,
      userStats: {
        currentStreak: outcome.currentStreak,
        maxStreak: outcome.maxStreak,
        rating: outcome.newRating,
        gamesPlayed: outcome.gamesPlayed,
        gamesWon: outcome.gamesWon,
      },
      answer,
      openingMeta: this.extractOpeningMeta(state),
    });
  }

  /**
   * Zero-buffering anti-spoiler streaming audio proxy (1 GB RAM VPS safe):
   * - Resolves `:token` -> upstream audio URL from O(1) RAM/Redis without querying PostgreSQL.
   * - Strictly pipes upstream bytes directly to `res` with a 32 KB `highWaterMark` and backpressure.
   * - Forwards `Range`, `Content-Range`, `Accept-Ranges`, `Content-Type`, and `Content-Length`
   *   (including `206 Partial Content` and `416 Range Not Satisfiable`) while stripping upstream
   *   `Content-Disposition` spoiler filenames.
   * - Aborts upstream sockets immediately on client disconnect/seek to prevent stream leaks.
   */
  async streamProxiedAudio(
    rawToken: string,
    req: Request,
    res: Response,
  ): Promise<void> {
    const token = (rawToken ?? '').trim();
    if (!/^[a-f0-9]{16,64}$/i.test(token)) {
      throw new NotFoundException('Invalid audio token');
    }

    const record = await this.resolveAudioToken(token);
    if (!record) {
      throw new NotFoundException('Audio stream not found or expired');
    }

    const candidates = [record.audioUrl, record.videoUrl].filter(
      (u, idx, arr): u is string =>
        typeof u === 'string' &&
        u.trim().length > 0 &&
        arr.indexOf(u) === idx,
    );
    if (candidates.length === 0) {
      throw new NotFoundException('Audio URL unavailable');
    }

    const rawRange =
      typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
    const rangeHeader = /^bytes=[\d,\s-]+$/i.test(rawRange)
      ? rawRange
      : undefined;
    const isHeadRequest = req.method?.toUpperCase() === 'HEAD';

    let clientAborted = false;
    let activeController: AbortController | null = null;
    let activeStream: Readable | null = null;

    const handleClientDisconnect = () => {
      if (res.writableEnded) return;
      clientAborted = true;
      activeController?.abort();
      if (activeStream && !activeStream.destroyed) {
        activeStream.destroy();
      }
    };

    req.once('aborted', handleClientDisconnect);
    res.once('close', handleClientDisconnect);

    try {
      let upstream: globalThis.Response | null = null;

      for (const candidateUrl of candidates) {
        if (clientAborted || res.destroyed) {
          return;
        }

        const controller = new AbortController();
        activeController = controller;
        const timeout = setTimeout(
          () => controller.abort(),
          OpeningGameService.PROXY_TIMEOUT_MS,
        );

        try {
          const headers: Record<string, string> = {
            'User-Agent': OpeningGameService.PROXY_USER_AGENT,
            Accept: 'audio/ogg,audio/webm,audio/*;q=0.9,*/*;q=0.5',
          };
          if (rangeHeader) {
            headers.Range = rangeHeader;
          }

          const response = await fetch(candidateUrl, {
            method: isHeadRequest ? 'HEAD' : 'GET',
            redirect: 'follow',
            headers,
            signal: controller.signal,
          });

          clearTimeout(timeout);

          if (
            response.ok ||
            response.status === 206 ||
            response.status === 416
          ) {
            upstream = response;
            break;
          }

          // Release unsuccessful stream body before trying fallback URL
          try {
            await response.body?.cancel();
          } catch {
            // Ignore cancel error
          }
        } catch {
          clearTimeout(timeout);
          controller.abort();
          if (clientAborted || res.destroyed) {
            return;
          }
        }
      }

      if (clientAborted || res.destroyed) {
        if (upstream?.body) {
          try {
            await upstream.body.cancel();
          } catch {
            // Ignore cancel error
          }
        }
        activeController?.abort();
        return;
      }

      if (!upstream) {
        throw new ServiceUnavailableException(
          'Unable to stream opening audio from upstream media host',
        );
      }

      // Forward 416 Range Not Satisfiable cleanly
      if (upstream.status === 416) {
        const contentRange = upstream.headers.get('content-range');
        res.status(416);
        res.setHeader('Accept-Ranges', 'bytes');
        if (contentRange) {
          res.setHeader('Content-Range', contentRange);
        }
        try {
          await upstream.body?.cancel();
        } catch {
          // Ignore cancel error
        }
        res.end();
        return;
      }

      const contentType =
        upstream.headers.get('content-type')?.split(';')[0].trim() ||
        'audio/ogg';
      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      const acceptRanges =
        upstream.headers.get('accept-ranges')?.trim() || 'bytes';

      res.status(upstream.status);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', acceptRanges);
      if (contentLength) {
        res.setHeader('Content-Length', contentLength);
      }
      if (contentRange) {
        res.setHeader('Content-Range', contentRange);
      }
      // Strip upstream Content-Disposition (which contains the spoiler anime filename!)
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('X-Accel-Buffering', 'no');

      if (isHeadRequest) {
        try {
          await upstream.body?.cancel();
        } catch {
          // Ignore cancel error
        }
        res.end();
        return;
      }

      if (!upstream.body) {
        throw new ServiceUnavailableException(
          'Upstream media host returned an empty audio stream',
        );
      }

      const nodeStream = Readable.fromWeb(
        upstream.body as unknown as WebReadableStream<Uint8Array>,
        { highWaterMark: OpeningGameService.STREAM_HIGH_WATER_MARK_BYTES },
      );
      activeStream = nodeStream;

      try {
        await pipeline(nodeStream, res);
      } catch (err) {
        const code = (err as { code?: string })?.code ?? '';
        const name = (err as { name?: string })?.name ?? '';
        const isExpectedDisconnect =
          clientAborted ||
          res.destroyed ||
          code === 'ERR_STREAM_PREMATURE_CLOSE' ||
          code === 'ECONNRESET' ||
          name === 'AbortError';

        if (!isExpectedDisconnect) {
          this.logger.debug(
            `Audio stream error for token=${token.slice(0, 8)}: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
          if (!res.headersSent) {
            res.status(502).end();
          } else if (!res.writableEnded) {
            res.end();
          }
        }
        activeController?.abort();
      }
    } finally {
      req.off('aborted', handleClientDisconnect);
      res.off('close', handleClientDisconnect);
      if (activeStream && !activeStream.destroyed) {
        activeStream.destroy();
      }
    }
  }

  private buildResponse(
    state: RedisOpeningGameState,
    opts: {
      restored?: boolean;
      earnedPoints?: number;
      ratingDelta?: number;
      newRating?: number;
      droppedPack?: DroppedPack | null;
      forfeitedPrevious?: ForfeitedRoundPenalty;
      userStats: UserGameStats;
      answer: RevealedAnimeAnswer | null;
      openingMeta: OpeningMetadata | null;
    },
  ): OpeningGameResponse {
    const tier = getOpeningTierForStep(state.currentStep);
    return {
      sessionId: state.sessionId,
      roundToken: state.roundToken,
      audioUrl: `/api/opening-game/audio/${state.audioToken}`,
      status: state.status,
      ...(opts.restored !== undefined ? { restored: opts.restored } : {}),
      currentStep: state.currentStep,
      totalSteps: OpeningGameService.TOTAL_STEPS,
      unlockedEndSec: tier.endSec,
      tiers: [...OPENING_AUDIO_TIERS],
      streak: state.streak,
      guesses: state.guesses,
      ...(opts.earnedPoints !== undefined
        ? { earnedPoints: opts.earnedPoints }
        : {}),
      ...(opts.ratingDelta !== undefined
        ? { ratingDelta: opts.ratingDelta }
        : {}),
      ...(opts.newRating !== undefined ? { newRating: opts.newRating } : {}),
      ...(opts.droppedPack !== undefined
        ? { droppedPack: opts.droppedPack }
        : {}),
      ...(opts.forfeitedPrevious
        ? { forfeitedPrevious: opts.forfeitedPrevious }
        : {}),
      userStats: opts.userStats,
      answer: opts.answer,
      openingMeta: opts.openingMeta,
    };
  }

  private extractOpeningMeta(state: RedisOpeningGameState): OpeningMetadata {
    return {
      slug: state.slug,
      songTitle: state.songTitle,
      artistName: state.artistName,
      sourceAnilistId: state.sourceAnilistId,
    };
  }

  private sessionKey(userId: string): string {
    return `opening_game:session:${userId}`;
  }

  private recentKey(userId: string, category = 'all'): string {
    return `opening_game:recent:${userId}:${normalizeOpeningCategory(category)}`;
  }

  private recentOpeningIdsKey(userId: string, category = 'all'): string {
    return `opening_game:recent_openings:${userId}:${normalizeOpeningCategory(category)}`;
  }

  private audioTokenKey(token: string): string {
    return `opening_game:audio:${token}`;
  }

  private dedupePositiveIntsPreserveRecency(ids: number[]): number[] {
    const seen = new Set<number>();
    const out: number[] = [];
    for (let i = ids.length - 1; i >= 0; i--) {
      const id = ids[i];
      if (Number.isInteger(id) && id > 0 && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out.reverse();
  }

  private async getSessionState(
    userId: string,
  ): Promise<RedisOpeningGameState | null> {
    const raw = await this.redisService
      .getClient()
      .get(this.sessionKey(userId));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as RedisOpeningGameState;
    } catch {
      return null;
    }
  }

  private async saveSessionState(
    userId: string,
    state: RedisOpeningGameState,
  ): Promise<void> {
    await this.redisService
      .getClient()
      .set(
        this.sessionKey(userId),
        JSON.stringify(state),
        'EX',
        OpeningGameService.SESSION_TTL_SECONDS,
      );
  }

  /**
   * Reads the user's last 80 played `rootAnilistId` values per `(userId, category)` from Redis.
   * Falls back to recent persisted `GameSession` rows in PostgreSQL when Redis is cold.
   */
  private async getRecentRootIds(
    userId: string,
    category = 'all',
  ): Promise<number[]> {
    const normalizedCategory = normalizeOpeningCategory(category);
    const raw = await this.redisService
      .getClient()
      .get(this.recentKey(userId, normalizedCategory));
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          const valid = this.dedupePositiveIntsPreserveRecency(
            parsed.filter(
              (id): id is number =>
                typeof id === 'number' && Number.isInteger(id) && id > 0,
            ),
          );
          if (valid.length > 0) {
            return valid.slice(
              -OpeningGameService.RECENT_FRANCHISE_HISTORY_LIMIT,
            );
          }
        }
      } catch {
        // Fall through to DB fallback
      }
    }

    // Fallback to recent DB rounds if Redis key is absent or expired
    if (typeof this.prisma.gameSession?.findMany !== 'function') {
      return [];
    }
    try {
      const recentSessions = await this.prisma.gameSession.findMany({
        where: {
          userId,
          mode: GameMode.OPENING,
        },
        orderBy: { createdAt: 'desc' },
        take: OpeningGameService.RECENT_FRANCHISE_HISTORY_LIMIT,
        select: {
          targetAnimeId: true,
          targetAnime: {
            select: {
              rootAnilistId: true,
              anilistId: true,
            },
          },
        },
      });
      if (recentSessions.length === 0) {
        return [];
      }

      // Reverse so oldest is first and most recent is last (`.slice(-5)` = last 5 rounds)
      const chronologicalRoots: number[] = [];
      for (let i = recentSessions.length - 1; i >= 0; i--) {
        const row = recentSessions[i];
        const rawRoot =
          this.animeService.resolveFranchiseRootAnilistId?.(
            row.targetAnimeId,
          ) ??
          row.targetAnime?.rootAnilistId ??
          row.targetAnime?.anilistId ??
          null;
        if (rawRoot != null && Number.isInteger(rawRoot) && rawRoot > 0) {
          const canonical =
            this.animeService.resolveRootAnilistIdByAnilistId(rawRoot) ??
            rawRoot;
          chronologicalRoots.push(canonical);
        }
      }

      const deduped = this.dedupePositiveIntsPreserveRecency(
        chronologicalRoots,
      ).slice(-OpeningGameService.RECENT_FRANCHISE_HISTORY_LIMIT);

      if (deduped.length > 0) {
        void this.saveRecentRootIds(userId, normalizedCategory, deduped);
      }
      return deduped;
    } catch (err) {
      this.logger.debug(
        `DB fallback for recent opening franchises failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return [];
    }
  }

  private async saveRecentRootIds(
    userId: string,
    category: string,
    rootIds: number[],
  ): Promise<void> {
    await this.redisService
      .getClient()
      .set(
        this.recentKey(userId, category),
        JSON.stringify(
          rootIds.slice(-OpeningGameService.RECENT_FRANCHISE_HISTORY_LIMIT),
        ),
        'EX',
        OpeningGameService.RECENT_HISTORY_TTL_SECONDS,
      );
  }

  private async getRecentOpeningIds(
    userId: string,
    category = 'all',
  ): Promise<string[]> {
    const raw = await this.redisService
      .getClient()
      .get(this.recentOpeningIdsKey(userId, category));
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed
          .filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0,
          )
          .slice(-OpeningGameService.RECENT_OPENING_HISTORY_LIMIT);
      }
      return [];
    } catch {
      return [];
    }
  }

  private async saveRecentOpeningIds(
    userId: string,
    category: string,
    openingIds: string[],
  ): Promise<void> {
    await this.redisService
      .getClient()
      .set(
        this.recentOpeningIdsKey(userId, category),
        JSON.stringify(
          openingIds.slice(-OpeningGameService.RECENT_OPENING_HISTORY_LIMIT),
        ),
        'EX',
        OpeningGameService.RECENT_HISTORY_TTL_SECONDS,
      );
  }

  private async buildRevealedAnswer(
    targetAnimeId: string,
  ): Promise<RevealedAnimeAnswer> {
    const numericId = Number.parseInt(targetAnimeId, 10);
    const anime = await this.animeService.findPublicById(numericId);
    return {
      id: String(anime.id),
      anilistId: anime.anilistId,
      titleEn: anime.titleEn,
      titleRomaji: anime.titleRomaji,
      titleJa: anime.titleJa,
      titleUk: anime.titleUk,
      titleRu: anime.titleRu,
      synonyms: anime.synonyms ?? [],
      coverUrl: anime.coverUrl,
      year: anime.year ?? null,
    };
  }

  private async persistSessionStart(
    sessionId: string,
    userId: string,
    targetAnimeId: string,
  ): Promise<void> {
    const numericTargetId = Number.parseInt(targetAnimeId, 10);
    if (!Number.isInteger(numericTargetId) || numericTargetId <= 0) return;
    try {
      await this.prisma.gameSession.create({
        data: {
          id: sessionId,
          userId,
          mode: GameMode.OPENING,
          targetAnimeId: numericTargetId,
          currentStep: 1,
          status: GameStatus.IN_PROGRESS,
          attempts: 0,
        },
      });
    } catch (err) {
      this.logger.warn(
        `Failed to persist opening GameSession start (${sessionId}): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  private async persistSessionOutcome(
    sessionId: string | undefined,
    userId: string,
    targetAnimeId: string,
    status: GameStatus,
    currentStep: number,
    attempts: number,
  ): Promise<void> {
    const numericTargetId = Number.parseInt(targetAnimeId, 10);
    if (!Number.isInteger(numericTargetId) || numericTargetId <= 0) return;
    try {
      if (sessionId) {
        const updated = await this.prisma.gameSession.updateMany({
          where: { id: sessionId, userId },
          data: { status, currentStep, attempts },
        });
        if (updated.count > 0) return;
      }
      await this.prisma.gameSession.create({
        data: {
          ...(sessionId ? { id: sessionId } : {}),
          userId,
          mode: GameMode.OPENING,
          targetAnimeId: numericTargetId,
          currentStep,
          status,
          attempts,
        },
      });
    } catch (err) {
      this.logger.warn(
        `Failed to persist opening GameSession outcome: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }
}
