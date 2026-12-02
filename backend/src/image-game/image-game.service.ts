import * as crypto from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  hasExplicitSequelIndicator,
  matchesAnimeFranchise,
} from '../anime/anime-franchise.util';
import { AnimeService } from '../anime/anime.service';
import { RevealedAnimeAnswer, UserGameStats } from '../game/game.service';
import { RatingService } from '../leaderboard/rating.service';
import { RedisService } from '../redis/redis.service';
import { UsersService } from '../users/users.service';
import {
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
  roundToken: string;
  category: ImageGameCategory;
  status: ImageRoundStatus;
  currentStep: number;
  totalSteps: number;
  streak: number;
  images: ClientImageItem[];
  newImage?: ClientImageItem;
  guesses: ImageGameGuessEntry[];
  earnedPoints?: number;
  ratingDelta?: number;
  newRating?: number;
  userStats: UserGameStats;
  answer: RevealedAnimeAnswer | null;
}

export interface ProxiedImageResult {
  buffer: Buffer;
  contentType: string;
}

@Injectable()
export class ImageGameService {
  private readonly logger = new Logger(ImageGameService.name);
  private static readonly TOTAL_STEPS = 4;
  private static readonly MAX_CANDIDATE_RETRIES = 10;
  private static readonly SESSION_TTL_SECONDS = 2 * 60 * 60; // 2 hours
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
  ) {}

  /**
   * Starts a new endless 4-step image guessing round for the authenticated user.
   * Retries up to 10 random eligible root anime until a valid 4-image pack is resolved,
   * preserves endless streak when continuing, and NEVER leaks animeId, labels, or raw URLs.
   */
  async startRound(
    userId: string,
    dto: StartImageGameDto,
  ): Promise<ImageGameResponse> {
    const category = dto.category;
    const user = await this.usersService.findById(userId);
    const existingState = await this.getSessionState(userId);

    const prevRecentIds = existingState?.recentAnimeIds ?? [];

    // Preserve endless streak when continuing after a WIN or switching category before any action on step 1
    let currentStreak = 0;
    if (existingState) {
      if (existingState.status === 'WON') {
        currentStreak = existingState.streak;
      } else if (
        existingState.status === 'PLAYING' &&
        existingState.currentStep === 1 &&
        existingState.guesses.length === 0
      ) {
        currentStreak = existingState.streak;
      }
    }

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

    const roundToken = crypto.randomBytes(16).toString('hex');
    const updatedRecentIds = [
      ...prevRecentIds.filter((id) => id !== selectedAnimeId),
      selectedAnimeId,
    ].slice(-ImageGameService.RECENT_HISTORY_LIMIT);

    const newState: RedisImageGameState = {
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

    await this.saveSessionState(userId, newState);

    return {
      roundToken,
      category,
      status: 'PLAYING',
      currentStep: 1,
      totalSteps: ImageGameService.TOTAL_STEPS,
      streak: newState.streak,
      images: this.buildClientImages(newState, false),
      guesses: [],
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
   * Unlocks the next progressive image (up to Step 4) for the active round.
   */
  async revealNextImage(userId: string): Promise<ImageGameResponse> {
    const state = await this.getSessionState(userId);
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
    await this.saveSessionState(userId, state);

    const user = await this.usersService.findById(userId);
    const images = this.buildClientImages(state, false);
    const newImage = images[images.length - 1];

    return {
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
   * Submits an anime guess using franchise-forgiving matching.
   * - Correct: increments streak, updates rating/stats, reveals answer + all 4 labels.
   * - Wrong on steps 1..3: automatically reveals next image step.
   * - Wrong on step 4: ends round as LOST, resets streak to 0, reveals answer + all 4 labels.
   */
  async submitGuess(
    userId: string,
    dto: ImageGuessDto,
  ): Promise<ImageGameResponse> {
    const state = await this.getSessionState(userId);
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

    const { displayTitle, matchesFranchise } = await this.evaluateGuessedAnime(
      guessedId,
      state.animeId,
    );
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
      const outcome = await this.ratingService.applySoloOutcome(
        userId,
        true,
        ratingDelta,
      );
      await this.saveSessionState(userId, state);
      const answer = await this.buildRevealedAnswer(state.animeId);

      return {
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
      await this.saveSessionState(userId, state);
      const user = await this.usersService.findById(userId);
      const images = this.buildClientImages(state, false);
      const newImage = images[images.length - 1];

      return {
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
    const outcome = await this.ratingService.applySoloOutcome(
      userId,
      false,
      lossDelta,
    );
    await this.saveSessionState(userId, state);
    const answer = await this.buildRevealedAnswer(state.animeId);

    return {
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
  async surrender(userId: string): Promise<ImageGameResponse> {
    const state = await this.getSessionState(userId);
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
    const outcome = await this.ratingService.applySoloOutcome(
      userId,
      false,
      lossDelta,
    );
    await this.saveSessionState(userId, state);
    const answer = await this.buildRevealedAnswer(state.animeId);

    return {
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

    const userId = await this.redisService
      .getClient()
      .get(this.buildTokenKey(token));
    if (!userId) {
      throw new NotFoundException('Image round session expired or not found');
    }

    const state = await this.getSessionState(userId);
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

  private async evaluateGuessedAnime(
    guessedAnimeId: string,
    targetAnimeId: string,
  ): Promise<{ displayTitle: string; matchesFranchise: boolean }> {
    const guessedNumericId = Number.parseInt(guessedAnimeId, 10);
    const targetNumericId = Number.parseInt(targetAnimeId, 10);

    if (!Number.isInteger(guessedNumericId) || guessedNumericId <= 0) {
      return { displayTitle: 'Unknown Anime', matchesFranchise: false };
    }

    try {
      const [guessedAnime, targetAnime] = await Promise.all([
        this.animeService.findPublicById(guessedNumericId),
        Number.isInteger(targetNumericId) && targetNumericId > 0
          ? this.animeService.findPublicById(targetNumericId)
          : Promise.resolve(null),
      ]);

      const displayTitle =
        guessedAnime.titleEn ||
        guessedAnime.titleRomaji ||
        guessedAnime.titleUk ||
        guessedAnime.titleRu ||
        `Anime #${guessedAnimeId}`;

      if (!targetAnime) {
        return { displayTitle, matchesFranchise: false };
      }

      const matchesFranchise = matchesAnimeFranchise(guessedAnime, targetAnime);

      return { displayTitle, matchesFranchise };
    } catch {
      return {
        displayTitle: `Anime #${guessedAnimeId}`,
        matchesFranchise: false,
      };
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
    };
  }

  private buildSessionKey(userId: string): string {
    return `game:image:${userId}`;
  }

  private buildTokenKey(roundToken: string): string {
    return `game:image:token:${roundToken}`;
  }

  private async getSessionState(
    userId: string,
  ): Promise<RedisImageGameState | null> {
    try {
      const raw = await this.redisService
        .getClient()
        .get(this.buildSessionKey(userId));
      if (!raw) return null;
      return JSON.parse(raw) as RedisImageGameState;
    } catch {
      return null;
    }
  }

  private async saveSessionState(
    userId: string,
    state: RedisImageGameState,
  ): Promise<void> {
    const client = this.redisService.getClient();
    await Promise.all([
      client.set(
        this.buildSessionKey(userId),
        JSON.stringify(state),
        'EX',
        ImageGameService.SESSION_TTL_SECONDS,
      ),
      client.set(
        this.buildTokenKey(state.roundToken),
        userId,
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
