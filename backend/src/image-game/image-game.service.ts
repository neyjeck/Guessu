import * as crypto from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { GameMode, GameStatus } from '@prisma/client';
import { hasExplicitSequelIndicator } from '../anime/anime-franchise.util';
import { AnimeService } from '../anime/anime.service';
import type { DroppedPack } from '../cards/cards.constants';
import { PackDropService } from '../cards/pack-drop.service';
import {
  ForfeitedRoundPenalty,
  RevealedAnimeAnswer,
  UserGameStats,
} from '../game/game.service';
import { RatingService } from '../leaderboard/rating.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { UsersService } from '../users/users.service';
import {
  IMAGE_GAME_CATEGORIES,
  ImageDifficultyTier,
  ImageGameCategory,
  ImageGuessDto,
  ImagePackItem,
  ImagePoolEntry,
  StartImageGameDto,
  TieredImagePool,
} from './dto/image-game.dto';
import { ImageSourceService, STEP_TIERS } from './image-source.service';

export type ImageRoundStatus = 'PLAYING' | 'WON' | 'LOST';

export interface ImageGameGuessEntry {
  animeId: string;
  title: string;
  isCorrect: boolean;
}

export interface ClientImageItem {
  step: 1 | 2 | 3 | 4;
  tier: ImageDifficultyTier;
  url: string;
  label?: string;
}

export interface RedisImageGameState {
  sessionId?: string;
  roundToken: string;
  category: ImageGameCategory;
  animeId: string;
  currentStep: number;
  items: ImagePackItem[];
  streak: number;
  guesses: ImageGameGuessEntry[];
  recentAnimeIds: string[];
  status: ImageRoundStatus;
  startedAt: string;
}

export interface ImageGameResponse {
  sessionId?: string;
  roundToken: string;
  category: ImageGameCategory;
  status: ImageRoundStatus;
  restored?: boolean;
  currentStep: number;
  totalSteps: number;
  streak: number;
  images: ClientImageItem[];
  newImage?: ClientImageItem;
  guesses: ImageGameGuessEntry[];
  earnedPoints?: number;
  ratingDelta?: number;
  newRating?: number;
  droppedPack?: DroppedPack | null;
  forfeitedPrevious?: ForfeitedRoundPenalty;
  userStats: UserGameStats;
  answer: RevealedAnimeAnswer | null;
}

export interface ActiveImageGameResponse {
  active: boolean;
  session: ImageGameResponse | null;
}

export interface ProxiedImageResult {
  buffer: Buffer;
  contentType: string;
}

function isValidImageCategory(value?: string): value is ImageGameCategory {
  return (
    value === 'characters' || value === 'female' || value === 'male'
  );
}

@Injectable()
export class ImageGameService {
  private readonly logger = new Logger(ImageGameService.name);
  private static readonly TOTAL_STEPS = 4;
  private static readonly MAX_CANDIDATE_RETRIES = 10;
  private static readonly SESSION_TTL_SECONDS = 24 * 60 * 60; // 24 hours
  private static readonly RECENT_HISTORY_LIMIT = 30;
  private static readonly PROXY_TIMEOUT_MS = 8_000;
  private static readonly PROXY_USER_AGENT =
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

  constructor(
    private readonly usersService: UsersService,
    private readonly animeService: AnimeService,
    private readonly imageSourceService: ImageSourceService,
    private readonly redisService: RedisService,
    private readonly ratingService: RatingService,
    private readonly prisma: PrismaService,
    @Optional() private readonly packDropService?: PackDropService,
  ) {}

  /**
   * Restores an active PLAYING image round for the authenticated user.
   * If `rawCategory` is provided, checks that specific category; otherwise checks
   * the user's last active category and falls back across all categories so F5
   * reloads always restore the exact active round.
   */
  async getActiveRound(
    userId: string,
    rawCategory?: string,
  ): Promise<ActiveImageGameResponse> {
    const requestedCategory = isValidImageCategory(rawCategory)
      ? rawCategory
      : null;

    const [user, state] = await Promise.all([
      this.usersService.findById(userId),
      requestedCategory
        ? this.getSessionState(userId, requestedCategory)
        : this.findAnyActivePlayingSession(userId),
    ]);

    if (!state || state.status !== 'PLAYING') {
      return { active: false, session: null };
    }

    await this.setActiveCategory(userId, state.category);

    return {
      active: true,
      session: {
        sessionId: state.sessionId,
        roundToken: state.roundToken,
        category: state.category,
        status: 'PLAYING',
        restored: true,
        currentStep: state.currentStep,
        totalSteps: ImageGameService.TOTAL_STEPS,
        streak: state.streak,
        images: this.buildClientImages(state, false),
        guesses: state.guesses,
        userStats: {
          currentStreak: user.currentStreak,
          maxStreak: user.maxStreak,
          rating: user.rating,
          gamesPlayed: user.gamesPlayed,
          gamesWon: user.gamesWon,
        },
        answer: null,
      },
    };
  }

  /**
   * Starts a new endless 4-step image guessing round for `(userId, category)`, OR
   * restores the active unsolved round if one already exists and `forceNew` is not true.
   *
   * Anti-abuse enforcement (100% server-side):
   *  - Calling `POST /api/image-game/start` while a `PLAYING` round exists for that
   *    category WITHOUT `forceNew: true` returns the exact active round (zero free rerolls).
   *  - Calling `POST /api/image-game/start` WITH `forceNew: true` while a `PLAYING` round
   *    exists strictly treats it as a surrender/forfeit (even at step 1 with 0 guesses):
   *    deducts the loss rating penalty (-10), resets streak to 0, records the abandoned
   *    round as LOST, and then issues the next round.
   */
  async startRound(
    userId: string,
    dto: StartImageGameDto,
  ): Promise<ImageGameResponse> {
    const category = dto.category;
    const forceNew = dto.forceNew === true;

    const [user, existingState, storedRecentIds] = await Promise.all([
      this.usersService.findById(userId),
      this.getSessionState(userId, category),
      this.getRecentAnimeIds(userId),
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
        // Reload / implicit start while unsolved -> restore the exact active round
        await this.setActiveCategory(userId, category);
        return {
          sessionId: existingState.sessionId,
          roundToken: existingState.roundToken,
          category: existingState.category,
          status: 'PLAYING',
          restored: true,
          currentStep: existingState.currentStep,
          totalSteps: ImageGameService.TOTAL_STEPS,
          streak: existingState.streak,
          images: this.buildClientImages(existingState, false),
          guesses: existingState.guesses,
          userStats: effectiveStats,
          answer: null,
        };
      }

      // Explicit abandon/new round while unsolved -> strict forfeit penalty
      const lossDelta = this.ratingService.calculateSoloImageDelta(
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
        GameMode.SCREENSHOT,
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
      // Continuing after a WIN preserves endless streak with zero penalty
      currentStreak = existingState.streak;
    }

    const prevRecentIds =
      storedRecentIds.length > 0
        ? storedRecentIds
        : (existingState?.recentAnimeIds ?? []);

    const triedIds = new Set<string>(prevRecentIds);
    let selectedAnimeId: string | null = null;
    let resolvedItems: ImagePackItem[] | null = null;

    for (
      let attempt = 1;
      attempt <= ImageGameService.MAX_CANDIDATE_RETRIES;
      attempt++
    ) {
      const candidate = await this.animeService.getRandomAnime(
        Array.from(triedIds),
        currentStreak,
      );
      triedIds.add(String(candidate.id));
      if (candidate.isSequel || hasExplicitSequelIndicator(candidate)) {
        continue;
      }

      const pool = await this.imageSourceService.getOrCreateImagePool(
        candidate,
        category,
      );
      const sampled = pool ? this.sampleFourItemsFromPool(pool) : null;
      if (sampled && sampled.length === ImageGameService.TOTAL_STEPS) {
        selectedAnimeId = String(candidate.id);
        resolvedItems = sampled;
        break;
      }
    }

    if (!selectedAnimeId || !resolvedItems) {
      throw new ServiceUnavailableException(
        `Could not find an anime with 4 valid "${category}" images after ${ImageGameService.MAX_CANDIDATE_RETRIES} attempts. Please try again.`,
      );
    }

    // Invalidate previous roundToken lookup if one existed
    if (existingState?.roundToken) {
      await this.deleteTokenLookup(existingState.roundToken);
    }

    const sessionId = crypto.randomUUID();
    const roundToken = crypto.randomBytes(16).toString('hex');
    const updatedRecentIds = [
      ...prevRecentIds.filter((id) => id !== selectedAnimeId),
      selectedAnimeId,
    ].slice(-ImageGameService.RECENT_HISTORY_LIMIT);

    const newState: RedisImageGameState = {
      sessionId,
      roundToken,
      category,
      animeId: selectedAnimeId,
      currentStep: 1,
      items: resolvedItems,
      streak: currentStreak,
      guesses: [],
      recentAnimeIds: updatedRecentIds,
      status: 'PLAYING',
      startedAt: new Date().toISOString(),
    };

    await Promise.all([
      this.saveSessionState(userId, newState),
      this.saveRecentAnimeIds(userId, updatedRecentIds),
    ]);

    void this.persistSessionStart(
      sessionId,
      userId,
      selectedAnimeId,
      GameMode.SCREENSHOT,
    );

    return {
      sessionId,
      roundToken,
      category,
      status: 'PLAYING',
      restored: false,
      currentStep: 1,
      totalSteps: ImageGameService.TOTAL_STEPS,
      streak: newState.streak,
      images: this.buildClientImages(newState, false),
      guesses: [],
      ...(forfeitedPrevious ? { forfeitedPrevious } : {}),
      userStats: effectiveStats,
      answer: null,
    };
  }

  /**
   * Unlocks the next progressive image (up to Step 4) for the active round.
   */
  async revealNextImage(
    userId: string,
    explicitCategory?: ImageGameCategory,
  ): Promise<ImageGameResponse> {
    const category = await this.resolveUserCategory(userId, explicitCategory);
    const state = await this.getSessionState(userId, category);
    if (!state) {
      throw new NotFoundException(
        'No active image game session found. Start a new round first.',
      );
    }
    if (state.status !== 'PLAYING') {
      throw new BadRequestException(
        'This round has already ended. Start a new round to continue playing.',
      );
    }
    if (state.currentStep >= ImageGameService.TOTAL_STEPS) {
      throw new BadRequestException(
        'All 4 images are already revealed for this round.',
      );
    }

    state.currentStep += 1;
    const [, user] = await Promise.all([
      this.saveSessionState(userId, state),
      this.usersService.findById(userId),
    ]);

    const images = this.buildClientImages(state, false);
    const newImage = images[images.length - 1];

    return {
      sessionId: state.sessionId,
      roundToken: state.roundToken,
      category: state.category,
      status: 'PLAYING',
      currentStep: state.currentStep,
      totalSteps: ImageGameService.TOTAL_STEPS,
      streak: state.streak,
      images,
      newImage,
      guesses: state.guesses,
      userStats: {
        currentStreak: user.currentStreak,
        maxStreak: user.maxStreak,
        rating: user.rating,
        gamesPlayed: user.gamesPlayed,
        gamesWon: user.gamesWon,
      },
      answer: null,
    };
  }

  /**
   * Submits an anime guess using O(1) in-memory franchise-forgiving matching.
   * - Correct: increments streak, updates rating/stats, reveals answer + all 4 labels.
   * - Wrong on steps 1..3: automatically reveals next image step.
   * - Wrong on step 4: ends round as LOST, resets streak to 0, reveals answer + all 4 labels.
   */
  async submitGuess(
    userId: string,
    dto: ImageGuessDto,
  ): Promise<ImageGameResponse> {
    const category = await this.resolveUserCategory(userId, dto.category);
    const state = await this.getSessionState(userId, category);
    if (!state) {
      throw new NotFoundException(
        'No active image game session found. Start a new round first.',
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
      await this.animeService.evaluateGuessFast(guessedId, state.animeId, 'en');
    const isCorrect = guessedId === state.animeId || matchesFranchise;

    state.guesses.push({
      animeId: guessedId,
      title: displayTitle,
      isCorrect,
    });

    // Case 1: Correct Guess -> WON
    if (isCorrect) {
      state.status = 'WON';
      state.streak += 1;
      const ratingDelta = this.ratingService.calculateSoloImageDelta(
        true,
        state.currentStep,
      );
      const roundKey = `solo:image:${state.roundToken || state.sessionId || state.startedAt}`;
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
        GameMode.SCREENSHOT,
        GameStatus.WON,
        state.currentStep,
        state.guesses.length,
      );

      return {
        sessionId: state.sessionId,
        roundToken: state.roundToken,
        category: state.category,
        status: 'WON',
        currentStep: state.currentStep,
        totalSteps: ImageGameService.TOTAL_STEPS,
        streak: state.streak,
        images: this.buildClientImages(state, true),
        guesses: state.guesses,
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
      };
    }

    // Case 2: Wrong guess on step 1..3 -> automatically reveal next image
    if (state.currentStep < ImageGameService.TOTAL_STEPS) {
      state.currentStep += 1;
      const [, user] = await Promise.all([
        this.saveSessionState(userId, state),
        this.usersService.findById(userId),
      ]);
      const images = this.buildClientImages(state, false);
      const newImage = images[images.length - 1];

      return {
        sessionId: state.sessionId,
        roundToken: state.roundToken,
        category: state.category,
        status: 'PLAYING',
        currentStep: state.currentStep,
        totalSteps: ImageGameService.TOTAL_STEPS,
        streak: state.streak,
        images,
        newImage,
        guesses: state.guesses,
        userStats: {
          currentStreak: user.currentStreak,
          maxStreak: user.maxStreak,
          rating: user.rating,
          gamesPlayed: user.gamesPlayed,
          gamesWon: user.gamesWon,
        },
        answer: null,
      };
    }

    // Case 3: Wrong guess on final Step 4 -> LOST, reset streak to 0
    state.status = 'LOST';
    state.streak = 0;
    const lossDelta = this.ratingService.calculateSoloImageDelta(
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
      GameMode.SCREENSHOT,
      GameStatus.LOST,
      state.currentStep,
      state.guesses.length,
    );

    return {
      sessionId: state.sessionId,
      roundToken: state.roundToken,
      category: state.category,
      status: 'LOST',
      currentStep: state.currentStep,
      totalSteps: ImageGameService.TOTAL_STEPS,
      streak: 0,
      images: this.buildClientImages(state, true),
      guesses: state.guesses,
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
    };
  }

  /**
   * Immediately surrenders the active round, sets status = LOST, resets streak to 0,
   * applies the loss rating penalty, and reveals the target anime answer + all 4 image labels.
   */
  async surrender(
    userId: string,
    explicitCategory?: ImageGameCategory,
  ): Promise<ImageGameResponse> {
    const category = await this.resolveUserCategory(userId, explicitCategory);
    const state = await this.getSessionState(userId, category);
    if (!state) {
      throw new NotFoundException(
        'No active image game session found. Start a new round first.',
      );
    }
    if (state.status !== 'PLAYING') {
      throw new BadRequestException('This round has already concluded.');
    }

    state.status = 'LOST';
    state.streak = 0;
    const lossDelta = this.ratingService.calculateSoloImageDelta(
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
      GameMode.SCREENSHOT,
      GameStatus.LOST,
      state.currentStep,
      state.guesses.length,
    );

    return {
      sessionId: state.sessionId,
      roundToken: state.roundToken,
      category: state.category,
      status: 'LOST',
      currentStep: state.currentStep,
      totalSteps: ImageGameService.TOTAL_STEPS,
      streak: 0,
      images: this.buildClientImages(state, true),
      guesses: state.guesses,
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
    };
  }

  /**
   * Anti-spoiler server-side media proxy:
   * - Validates `roundToken` against Redis
   * - Rejects locked steps (`step > currentStep` while `status === 'PLAYING'`)
   * - Fetches the upstream AniList image server-side (preventing DevTools URL spoilers)
   */
  async fetchProxiedImage(
    roundToken: string,
    rawStep: string,
  ): Promise<ProxiedImageResult> {
    const token = (roundToken ?? '').trim();
    if (!/^[a-f0-9]{16,64}$/i.test(token)) {
      throw new NotFoundException('Invalid round token');
    }

    const step = Number.parseInt(rawStep, 10);
    if (
      !Number.isInteger(step) ||
      step < 1 ||
      step > ImageGameService.TOTAL_STEPS
    ) {
      throw new BadRequestException('Step must be an integer between 1 and 4');
    }

    const rawTokenOwner = await this.redisService
      .getClient()
      .get(this.buildTokenKey(token));
    if (!rawTokenOwner) {
      throw new NotFoundException('Image round session expired or not found');
    }

    let ownerUserId = rawTokenOwner;
    let ownerCategory: ImageGameCategory | null = null;
    if (rawTokenOwner.startsWith('{')) {
      try {
        const parsed = JSON.parse(rawTokenOwner) as {
          userId?: string;
          category?: string;
        };
        if (parsed.userId) ownerUserId = parsed.userId;
        if (isValidImageCategory(parsed.category)) {
          ownerCategory = parsed.category;
        }
      } catch {
        // Fallback to raw string
      }
    }

    const state = ownerCategory
      ? await this.getSessionState(ownerUserId, ownerCategory)
      : await this.findSessionByTokenFallback(ownerUserId, token);
    if (!state || state.roundToken !== token) {
      throw new NotFoundException('Image round session expired or not found');
    }

    if (state.status === 'PLAYING' && step > state.currentStep) {
      throw new ForbiddenException('This image step has not been unlocked yet');
    }

    const item = state.items.find((i) => i.step === step);
    if (!item?.url) {
      throw new NotFoundException(`Image for step ${step} not found`);
    }

    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      ImageGameService.PROXY_TIMEOUT_MS,
    );

    try {
      const upstream = await fetch(item.url, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent': ImageGameService.PROXY_USER_AGENT,
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        signal: controller.signal,
      });

      if (!upstream.ok) {
        this.logger.warn(
          `Media proxy upstream HTTP ${upstream.status} for step=${step} token=${token.slice(0, 8)}...`,
        );
        if (upstream.status === 404 || upstream.status === 410) {
          await this.imageSourceService.invalidateCachedPool(
            Number.parseInt(state.animeId, 10),
            state.category,
          );
        }
        throw new ServiceUnavailableException(
          'Failed to fetch image from upstream media source',
        );
      }

      const rawType = (upstream.headers.get('content-type') ?? '').trim();
      const contentType = rawType.split(';')[0].trim().toLowerCase();
      if (!contentType.startsWith('image/')) {
        this.logger.warn(
          `Media proxy invalid content-type "${rawType || 'none'}" for step=${step} token=${token.slice(0, 8)}...`,
        );
        throw new ServiceUnavailableException(
          'Upstream media source returned non-image content',
        );
      }

      const arrayBuffer = await upstream.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      if (buffer.length === 0) {
        throw new ServiceUnavailableException(
          'Upstream media source returned an empty image',
        );
      }

      return {
        buffer,
        contentType,
      };
    } catch (err) {
      if (
        err instanceof ServiceUnavailableException ||
        err instanceof NotFoundException ||
        err instanceof ForbiddenException
      ) {
        throw err;
      }

      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Media proxy fetch failed: ${msg}`);
      throw new ServiceUnavailableException(
        'Failed to fetch image from upstream media source',
      );
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Purely random per-round sampling from the cached `version: 2` tiered pool:
   * picks 1 random candidate per tier (`HARD` -> step 1, `MEDIUM_HARD` -> step 2,
   * `MEDIUM` -> step 3, `EASY` -> step 4), guaranteeing all 4 items have unique
   * `url` and `label` (falling back to the closest adjacent bucket if needed).
   */
  private sampleFourItemsFromPool(
    pool: TieredImagePool,
  ): ImagePackItem[] | null {
    const usedUrls = new Set<string>();
    const usedLabels = new Set<string>();
    const sampled: ImagePackItem[] = [];

    const pickUnusedRandom = (
      entries: ImagePoolEntry[],
    ): ImagePoolEntry | null => {
      const available = entries.filter(
        (entry) =>
          !usedUrls.has(entry.url) &&
          !usedLabels.has(entry.label.toLowerCase()),
      );
      if (available.length === 0) return null;
      return available[Math.floor(Math.random() * available.length)];
    };

    for (let tierIdx = 0; tierIdx < STEP_TIERS.length; tierIdx++) {
      const targetTier = STEP_TIERS[tierIdx];
      let picked = pickUnusedRandom(pool.buckets[targetTier] ?? []);

      if (!picked) {
        // Fall back to the closest adjacent bucket if the target bucket has no unused entries
        for (let dist = 1; dist < STEP_TIERS.length; dist++) {
          const lowerIdx = tierIdx - dist;
          if (lowerIdx >= 0) {
            picked = pickUnusedRandom(pool.buckets[STEP_TIERS[lowerIdx]] ?? []);
            if (picked) break;
          }
          const upperIdx = tierIdx + dist;
          if (upperIdx < STEP_TIERS.length) {
            picked = pickUnusedRandom(pool.buckets[STEP_TIERS[upperIdx]] ?? []);
            if (picked) break;
          }
        }
      }

      if (!picked) {
        return null;
      }

      usedUrls.add(picked.url);
      usedLabels.add(picked.label.toLowerCase());
      sampled.push({
        step: (tierIdx + 1) as 1 | 2 | 3 | 4,
        tier: targetTier,
        url: picked.url,
        label: picked.label,
      });
    }

    return sampled.length === ImageGameService.TOTAL_STEPS ? sampled : null;
  }

  private buildClientImages(
    state: RedisImageGameState,
    revealAllWithLabels: boolean,
  ): ClientImageItem[] {
    const visibleItems = revealAllWithLabels
      ? state.items
      : state.items.filter((item) => item.step <= state.currentStep);

    return visibleItems.map((item) => ({
      step: item.step,
      tier: item.tier,
      url: `/api/image-game/media/${state.roundToken}/${item.step}`,
      ...(revealAllWithLabels ? { label: item.label } : {}),
    }));
  }

  private async persistSessionStart(
    sessionId: string,
    userId: string,
    targetAnimeId: string,
    mode: GameMode,
  ): Promise<void> {
    const numericTarget = Number.parseInt(targetAnimeId, 10);
    if (!Number.isInteger(numericTarget) || numericTarget <= 0) return;
    try {
      await this.prisma.gameSession.create({
        data: {
          id: sessionId,
          userId,
          mode,
          targetAnimeId: numericTarget,
          currentStep: 1,
          status: GameStatus.IN_PROGRESS,
          attempts: 0,
        },
      });
    } catch {
      // Non-critical audit write failure
    }
  }

  private async persistSessionOutcome(
    sessionId: string | undefined,
    userId: string,
    targetAnimeId: string,
    mode: GameMode,
    status: GameStatus,
    currentStep: number,
    attempts: number,
  ): Promise<void> {
    const numericTarget = Number.parseInt(targetAnimeId, 10);
    if (!Number.isInteger(numericTarget) || numericTarget <= 0) return;
    try {
      if (sessionId) {
        const updated = await this.prisma.gameSession.updateMany({
          where: { id: sessionId },
          data: { status, currentStep, attempts },
        });
        if (updated.count > 0) return;
      }
      await this.prisma.gameSession.create({
        data: {
          ...(sessionId ? { id: sessionId } : {}),
          userId,
          mode,
          targetAnimeId: numericTarget,
          currentStep,
          status,
          attempts,
        },
      });
    } catch {
      // Non-critical audit write failure
    }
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

  private buildSessionKey(userId: string, category: ImageGameCategory): string {
    return `game:image:${userId}:${category}`;
  }

  private buildLegacySessionKey(userId: string): string {
    return `game:image:${userId}`;
  }

  private buildActiveCategoryKey(userId: string): string {
    return `game:image:active_cat:${userId}`;
  }

  private buildRecentKey(userId: string): string {
    return `game:image:recent:${userId}`;
  }

  private buildTokenKey(roundToken: string): string {
    return `game:image:token:${roundToken}`;
  }

  private async getActiveCategory(
    userId: string,
  ): Promise<ImageGameCategory | null> {
    try {
      const raw = await this.redisService
        .getClient()
        .get(this.buildActiveCategoryKey(userId));
      return isValidImageCategory(raw ?? undefined) ? (raw as ImageGameCategory) : null;
    } catch {
      return null;
    }
  }

  private async setActiveCategory(
    userId: string,
    category: ImageGameCategory,
  ): Promise<void> {
    try {
      await this.redisService
        .getClient()
        .set(
          this.buildActiveCategoryKey(userId),
          category,
          'EX',
          ImageGameService.SESSION_TTL_SECONDS,
        );
    } catch {
      // Ignore Redis write error
    }
  }

  private async resolveUserCategory(
    userId: string,
    explicitCategory?: ImageGameCategory,
  ): Promise<ImageGameCategory> {
    if (explicitCategory && isValidImageCategory(explicitCategory)) {
      return explicitCategory;
    }
    const active = await this.getActiveCategory(userId);
    return active ?? 'characters';
  }

  private async getRecentAnimeIds(userId: string): Promise<string[]> {
    try {
      const raw = await this.redisService
        .getClient()
        .get(this.buildRecentKey(userId));
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === 'string')
        : [];
    } catch {
      return [];
    }
  }

  private async saveRecentAnimeIds(
    userId: string,
    ids: string[],
  ): Promise<void> {
    try {
      await this.redisService
        .getClient()
        .set(
          this.buildRecentKey(userId),
          JSON.stringify(ids),
          'EX',
          ImageGameService.SESSION_TTL_SECONDS,
        );
    } catch {
      // Ignore Redis write error
    }
  }

  private async getSessionState(
    userId: string,
    category: ImageGameCategory,
  ): Promise<RedisImageGameState | null> {
    try {
      const raw = await this.redisService
        .getClient()
        .get(this.buildSessionKey(userId, category));
      if (raw) {
        return JSON.parse(raw) as RedisImageGameState;
      }
      // Graceful fallback for legacy pre-category session keys
      const legacyRaw = await this.redisService
        .getClient()
        .get(this.buildLegacySessionKey(userId));
      if (!legacyRaw) return null;
      const legacyParsed = JSON.parse(legacyRaw) as RedisImageGameState;
      return legacyParsed.category === category ? legacyParsed : null;
    } catch {
      return null;
    }
  }

  private async findAnyActivePlayingSession(
    userId: string,
  ): Promise<RedisImageGameState | null> {
    const preferred = await this.getActiveCategory(userId);
    const orderedCategories: ImageGameCategory[] = preferred
      ? [
          preferred,
          ...IMAGE_GAME_CATEGORIES.filter((c) => c !== preferred),
        ]
      : [...IMAGE_GAME_CATEGORIES];

    const sessions = await Promise.all(
      orderedCategories.map((cat) => this.getSessionState(userId, cat)),
    );
    for (const session of sessions) {
      if (session && session.status === 'PLAYING') {
        return session;
      }
    }
    return null;
  }

  private async findSessionByTokenFallback(
    userId: string,
    token: string,
  ): Promise<RedisImageGameState | null> {
    const sessions = await Promise.all(
      IMAGE_GAME_CATEGORIES.map((cat) => this.getSessionState(userId, cat)),
    );
    return sessions.find((s) => s?.roundToken === token) ?? null;
  }

  private async saveSessionState(
    userId: string,
    state: RedisImageGameState,
  ): Promise<void> {
    const client = this.redisService.getClient();
    await Promise.all([
      client.set(
        this.buildSessionKey(userId, state.category),
        JSON.stringify(state),
        'EX',
        ImageGameService.SESSION_TTL_SECONDS,
      ),
      client.set(
        this.buildActiveCategoryKey(userId),
        state.category,
        'EX',
        ImageGameService.SESSION_TTL_SECONDS,
      ),
      client.set(
        this.buildTokenKey(state.roundToken),
        JSON.stringify({ userId, category: state.category }),
        'EX',
        ImageGameService.SESSION_TTL_SECONDS,
      ),
    ]);
  }

  private async deleteTokenLookup(roundToken: string): Promise<void> {
    try {
      await this.redisService.getClient().del(this.buildTokenKey(roundToken));
    } catch {
      // Ignore cleanup error
    }
  }
}
