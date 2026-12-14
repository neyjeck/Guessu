import * as crypto from 'crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Anime, GameMode, GameStatus } from '@prisma/client';
import {
  AiClueService,
  GeneratedClueSet,
  normalizeSupportedLanguage,
  SupportedLanguage,
} from '../ai/ai-clue.service';
import { AnimeEnrichmentService } from '../anime/anime-enrichment.service';
import { hasExplicitSequelIndicator } from '../anime/anime-franchise.util';
import { AnimeService } from '../anime/anime.service';
import type { DroppedPack } from '../cards/cards.constants';
import { PackDropService } from '../cards/pack-drop.service';
import { RatingService } from '../leaderboard/rating.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { UsersService } from '../users/users.service';
import { StartGameDto } from './dto/start-game.dto';
import { SubmitGuessDto } from './dto/submit-guess.dto';

export type ClueDifficulty = 'HARD' | 'MEDIUM' | 'EASY';
export type RoundStatus = 'IN_PROGRESS' | 'WON' | 'LOST';

export interface GameClueItem {
  step: number;
  difficulty: ClueDifficulty;
  text: string;
}

export interface GameGuessEntry {
  animeId: string;
  title: string;
  isCorrect: boolean;
  step?: number;
}

export interface UserGameStats {
  currentStreak: number;
  maxStreak: number;
  rating: number;
  gamesPlayed?: number;
  gamesWon?: number;
}

export interface RevealedAnimeAnswer {
  id: string;
  anilistId: number | null;
  titleEn: string | null;
  titleRomaji: string | null;
  titleJa: string | null;
  titleUk: string | null;
  titleRu: string | null;
  synonyms: string[];
  coverUrl: string | null;
  year?: number | null;
}

export interface ForfeitedRoundPenalty {
  ratingDelta: number;
  newRating: number;
  previousAnswer?: RevealedAnimeAnswer | null;
}

export interface RedisSoloGameState {
  sessionId?: string;
  targetAnimeId: string;
  lang: SupportedLanguage;
  isFallback?: boolean;
  clues: GameClueItem[];
  cluesByLang?: Partial<
    Record<SupportedLanguage, { clues: GameClueItem[]; isFallback?: boolean }>
  >;
  unlockedStep: number;
  guesses: GameGuessEntry[];
  recentAnimeIds: string[];
  status: RoundStatus;
  startedAt: string;
}

export interface SoloGameResponse {
  sessionId?: string;
  status: RoundStatus;
  lang: SupportedLanguage;
  isFallback?: boolean;
  restored?: boolean;
  unlockedStep: number;
  maxSteps: number;
  unlockedClues: GameClueItem[];
  allClues?: GameClueItem[];
  guesses: GameGuessEntry[];
  earnedPoints?: number;
  ratingDelta?: number;
  newRating?: number;
  droppedPack?: DroppedPack | null;
  forfeitedPrevious?: ForfeitedRoundPenalty;
  userStats: UserGameStats;
  answer: RevealedAnimeAnswer | null;
}

export interface ActiveSoloGameResponse {
  active: boolean;
  session: SoloGameResponse | null;
}

interface BufferedRoundPayload {
  targetAnimeId: string;
  lang: SupportedLanguage;
  poolLimit: number | null;
  isFallback?: boolean;
  clues: GameClueItem[];
}

@Injectable()
export class GameService {
  private readonly logger = new Logger(GameService.name);
  private static readonly MAX_STEPS = 6;
  private static readonly SOLO_SESSION_TTL_SECONDS = 24 * 60 * 60; // 24 hours
  private static readonly RECENT_HISTORY_LIMIT = 30;

  constructor(
    private readonly usersService: UsersService,
    private readonly animeService: AnimeService,
    private readonly animeEnrichmentService: AnimeEnrichmentService,
    private readonly aiClueService: AiClueService,
    private readonly redisService: RedisService,
    private readonly ratingService: RatingService,
    private readonly prisma: PrismaService,
    @Optional() private readonly packDropService?: PackDropService,
  ) {}

  /**
   * Returns the user's currently active IN_PROGRESS solo text round, if any,
   * so page reloads (F5) always restore the exact same anime, clues, and guesses.
   */
  async getActiveSoloRound(
    userId: string,
    rawLang?: string,
  ): Promise<ActiveSoloGameResponse> {
    const [user, existingState] = await Promise.all([
      this.usersService.findById(userId),
      this.getSoloStateFromRedis(userId),
    ]);

    if (!existingState || existingState.status !== 'IN_PROGRESS') {
      return { active: false, session: null };
    }

    const requestedLang: SupportedLanguage | null =
      rawLang ? normalizeSupportedLanguage(rawLang, existingState.lang) : null;

    if (requestedLang && requestedLang !== existingState.lang) {
      const switched = await this.switchSoloRoundLanguage(userId, {
        lang: requestedLang,
      });
      return {
        active: true,
        session: {
          ...switched,
          sessionId: existingState.sessionId,
          restored: true,
        },
      };
    }

    return {
      active: true,
      session: {
        sessionId: existingState.sessionId,
        status: existingState.status,
        lang: existingState.lang,
        isFallback: existingState.isFallback === true,
        restored: true,
        unlockedStep: existingState.unlockedStep,
        maxSteps: GameService.MAX_STEPS,
        unlockedClues: existingState.clues.slice(0, existingState.unlockedStep),
        guesses: existingState.guesses,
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
   * Alias for `startSoloRound` so both callers and internal references resolve consistently.
   */
  async startRound(
    userId: string,
    dto: StartGameDto,
  ): Promise<SoloGameResponse> {
    return this.startSoloRound(userId, dto);
  }

  /**
   * Starts a new solo anime-guessing round for the authenticated user, OR restores
   * the active unsolved round if one already exists and `forceNew` is not true.
   *
   * Anti-abuse enforcement (100% server-side):
   *  - Calling `POST /api/game/start` while an `IN_PROGRESS` round exists WITHOUT
   *    `forceNew: true` returns the exact active round (never rolls a free anime).
   *  - Calling `POST /api/game/start` WITH `forceNew: true` while an `IN_PROGRESS`
   *    round exists strictly treats it as a forfeit/surrender: deducts the standard
   *    loss rating penalty (-10), resets streak to 0, records the abandoned round as
   *    LOST, and only then issues the next round.
   */
  async startSoloRound(
    userId: string,
    dto: StartGameDto,
  ): Promise<SoloGameResponse> {
    const lang: SupportedLanguage = normalizeSupportedLanguage(dto.lang, 'en');
    const forceNew = dto.forceNew === true;

    const [user, existingState] = await Promise.all([
      this.usersService.findById(userId),
      this.getSoloStateFromRedis(userId),
    ]);

    let effectiveStats: UserGameStats = {
      currentStreak: user.currentStreak,
      maxStreak: user.maxStreak,
      rating: user.rating,
      gamesPlayed: user.gamesPlayed,
      gamesWon: user.gamesWon,
    };
    let forfeitedPrevious: ForfeitedRoundPenalty | undefined;

    if (existingState && existingState.status === 'IN_PROGRESS') {
      if (!forceNew) {
        // Reload / implicit start while unsolved: ALWAYS restore the exact same active round
        if (existingState.lang !== lang) {
          const switched = await this.switchSoloRoundLanguage(userId, { lang });
          return {
            ...switched,
            sessionId: existingState.sessionId,
            restored: true,
          };
        }

        return {
          sessionId: existingState.sessionId,
          status: existingState.status,
          lang: existingState.lang,
          isFallback: existingState.isFallback === true,
          restored: true,
          unlockedStep: existingState.unlockedStep,
          maxSteps: GameService.MAX_STEPS,
          unlockedClues: existingState.clues.slice(0, existingState.unlockedStep),
          guesses: existingState.guesses,
          userStats: effectiveStats,
          answer: null,
        };
      }

      // Explicit abandon/new round while unsolved -> strict forfeit penalty
      const lossDelta = this.ratingService.calculateSoloTextDelta(
        false,
        existingState.unlockedStep,
      );
      const [outcome, previousAnswer] = await Promise.all([
        this.ratingService.applySoloOutcome(userId, false, lossDelta),
        this.buildRevealedAnswer(existingState.targetAnimeId).catch(() => null),
      ]);

      void this.persistSessionOutcome(
        existingState.sessionId,
        userId,
        existingState.targetAnimeId,
        GameMode.CLUES,
        GameStatus.LOST,
        existingState.unlockedStep,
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
    }

    const prevRecentIds = existingState?.recentAnimeIds ?? [];
    const currentPoolLimit = this.animeService.getPopularityPoolLimit(
      effectiveStats.currentStreak,
    );

    let targetAnimeId: string;
    let clues: GameClueItem[];
    let isFallback = false;

    const buffered = await this.popBufferedRound(
      userId,
      lang,
      prevRecentIds,
      currentPoolLimit,
    );
    if (buffered) {
      targetAnimeId = buffered.targetAnimeId;
      clues = buffered.clues;
      isFallback = buffered.isFallback === true;
    } else {
      const randomAnime = await this.animeService.getRandomAnime(
        prevRecentIds,
        effectiveStats.currentStreak,
      );
      const enrichedAnime = await this.animeEnrichmentService.ensureEnriched(
        String(randomAnime.id),
      );
      const generated = await this.aiClueService.generateClues(
        enrichedAnime,
        lang,
      );
      targetAnimeId = String(enrichedAnime.id);
      clues = this.formatClueItems(generated);
      isFallback = generated.isFallback === true;
    }

    const sessionId = crypto.randomUUID();
    const updatedRecentIds = [
      ...prevRecentIds.filter((id) => id !== targetAnimeId),
      targetAnimeId,
    ].slice(-GameService.RECENT_HISTORY_LIMIT);

    const newState: RedisSoloGameState = {
      sessionId,
      targetAnimeId,
      lang,
      isFallback,
      clues,
      cluesByLang: {
        [lang]: { clues, isFallback },
      },
      unlockedStep: 1,
      guesses: [],
      recentAnimeIds: updatedRecentIds,
      status: 'IN_PROGRESS',
      startedAt: new Date().toISOString(),
    };

    await this.saveSoloStateToRedis(userId, newState);

    // Record session creation in PostgreSQL without blocking start response
    void this.persistSessionStart(
      sessionId,
      userId,
      targetAnimeId,
      GameMode.CLUES,
    );

    // Pre-warm the next round in the background matching the user's current streak tier
    void this.prewarmNextRound(
      userId,
      lang,
      updatedRecentIds,
      effectiveStats.currentStreak,
    );

    return {
      sessionId,
      status: 'IN_PROGRESS',
      lang,
      isFallback,
      restored: false,
      unlockedStep: 1,
      maxSteps: GameService.MAX_STEPS,
      unlockedClues: newState.clues.slice(0, 1),
      guesses: [],
      ...(forfeitedPrevious ? { forfeitedPrevious } : {}),
      userStats: effectiveStats,
      answer: null,
    };
  }

  /**
   * Processes a player's guess or clue skip against their active Redis session.
   */
  async submitSoloGuess(
    userId: string,
    dto: SubmitGuessDto,
  ): Promise<SoloGameResponse> {
    const state = await this.getSoloStateFromRedis(userId);
    if (!state) {
      throw new NotFoundException(
        'No active solo game session found. Please start a new round.',
      );
    }

    if (state.status !== 'IN_PROGRESS') {
      throw new BadRequestException(
        'This round has already ended. Start a new round to continue playing.',
      );
    }

    const isSkip = dto.skip === true;
    const guessedId = dto.animeId?.trim();

    if (!isSkip && !guessedId) {
      throw new BadRequestException(
        'Provide either an animeId to guess or set skip: true.',
      );
    }

    // Prevent duplicate guesses of the exact same anime in the same round
    if (
      !isSkip &&
      guessedId &&
      state.guesses.some((g) => g.animeId === guessedId)
    ) {
      throw new BadRequestException(
        'You have already guessed this anime in the current round.',
      );
    }

    let isCorrect = !isSkip && guessedId === state.targetAnimeId;

    if (!isSkip && guessedId) {
      const { displayTitle, matchesFranchise } =
        await this.animeService.evaluateGuessFast(
          guessedId,
          state.targetAnimeId,
          state.lang,
        );
      if (matchesFranchise) {
        isCorrect = true;
      }
      state.guesses.push({
        animeId: guessedId,
        title: displayTitle,
        isCorrect,
        step: state.unlockedStep,
      });
    }

    // Case 1: Correct Guess -> WON
    if (isCorrect) {
      state.status = 'WON';
      const ratingDelta = this.ratingService.calculateSoloTextDelta(
        true,
        state.unlockedStep,
      );
      const roundKey = `solo:clues:${state.sessionId ?? state.startedAt}`;
      const [outcome, , answer, droppedPack] = await Promise.all([
        this.ratingService.applySoloOutcome(userId, true, ratingDelta),
        this.saveSoloStateToRedis(userId, state),
        this.buildRevealedAnswer(state.targetAnimeId),
        this.packDropService
          ? this.packDropService.rollAndAward(userId, roundKey)
          : Promise.resolve(null),
      ]);
      void this.persistSessionOutcome(
        state.sessionId,
        userId,
        state.targetAnimeId,
        GameMode.CLUES,
        GameStatus.WON,
        state.unlockedStep,
        state.guesses.length,
      );

      return {
        sessionId: state.sessionId,
        status: 'WON',
        lang: state.lang,
        isFallback: state.isFallback === true,
        unlockedStep: state.unlockedStep,
        maxSteps: GameService.MAX_STEPS,
        unlockedClues: state.clues.slice(0, state.unlockedStep),
        allClues: state.clues,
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

    // Case 2: Wrong guess or Skip while unlockedStep < 6 -> unlock next clue, keep streak intact
    if (state.unlockedStep < GameService.MAX_STEPS) {
      state.unlockedStep += 1;
      const [, user] = await Promise.all([
        this.saveSoloStateToRedis(userId, state),
        this.usersService.findById(userId),
      ]);

      return {
        sessionId: state.sessionId,
        status: 'IN_PROGRESS',
        lang: state.lang,
        isFallback: state.isFallback === true,
        unlockedStep: state.unlockedStep,
        maxSteps: GameService.MAX_STEPS,
        unlockedClues: state.clues.slice(0, state.unlockedStep),
        guesses: state.guesses,
        userStats: {
          currentStreak: user.currentStreak,
          maxStreak: user.maxStreak,
          rating: user.rating,
        },
        answer: null,
      };
    }

    // Case 3: unlockedStep === 6 and 6th attempt was wrong/skipped -> LOST, reset streak to 0
    state.status = 'LOST';
    const lossDelta = this.ratingService.calculateSoloTextDelta(
      false,
      state.unlockedStep,
    );
    const [outcome, , answer] = await Promise.all([
      this.ratingService.applySoloOutcome(userId, false, lossDelta),
      this.saveSoloStateToRedis(userId, state),
      this.buildRevealedAnswer(state.targetAnimeId),
    ]);
    void this.persistSessionOutcome(
      state.sessionId,
      userId,
      state.targetAnimeId,
      GameMode.CLUES,
      GameStatus.LOST,
      state.unlockedStep,
      state.guesses.length,
    );

    return {
      sessionId: state.sessionId,
      status: 'LOST',
      lang: state.lang,
      isFallback: state.isFallback === true,
      unlockedStep: state.unlockedStep,
      maxSteps: GameService.MAX_STEPS,
      unlockedClues: state.clues,
      allClues: state.clues,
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
   * Immediately marks the active round as LOST, resets currentStreak to 0,
   * applies the loss rating penalty, and reveals the target anime answer and all 6 clues.
   */
  async giveUpSoloRound(userId: string): Promise<SoloGameResponse> {
    const state = await this.getSoloStateFromRedis(userId);
    if (!state) {
      throw new NotFoundException(
        'No active solo game session found. Please start a new round.',
      );
    }

    if (state.status !== 'IN_PROGRESS') {
      throw new BadRequestException('This round has already concluded.');
    }

    state.status = 'LOST';
    const lossDelta = this.ratingService.calculateSoloTextDelta(
      false,
      state.unlockedStep,
    );
    const [outcome, , answer] = await Promise.all([
      this.ratingService.applySoloOutcome(userId, false, lossDelta),
      this.saveSoloStateToRedis(userId, state),
      this.buildRevealedAnswer(state.targetAnimeId),
    ]);
    void this.persistSessionOutcome(
      state.sessionId,
      userId,
      state.targetAnimeId,
      GameMode.CLUES,
      GameStatus.LOST,
      state.unlockedStep,
      state.guesses.length,
    );

    return {
      sessionId: state.sessionId,
      status: 'LOST',
      lang: state.lang,
      isFallback: state.isFallback === true,
      unlockedStep: state.unlockedStep,
      maxSteps: GameService.MAX_STEPS,
      unlockedClues: state.clues,
      allClues: state.clues,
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
   * Refreshes the active solo round's clues in a newly selected language (`uk` | `en` | `ru`)
   * WITHOUT resetting the round, target anime, unlocked step, guesses, or streak.
   */
  async switchSoloRoundLanguage(
    userId: string,
    dto: StartGameDto,
  ): Promise<SoloGameResponse> {
    const targetLang: SupportedLanguage = normalizeSupportedLanguage(
      dto.lang,
      'en',
    );

    const state = await this.getSoloStateFromRedis(userId);
    if (!state) {
      throw new NotFoundException(
        'No active solo game session found. Please start a new round.',
      );
    }

    const user = await this.usersService.findById(userId);

    if (state.lang !== targetLang) {
      const cachedInSession = state.cluesByLang?.[targetLang];
      let nextClues: GameClueItem[];
      let nextIsFallback = false;

      if (cachedInSession && cachedInSession.clues.length === GameService.MAX_STEPS) {
        nextClues = cachedInSession.clues;
        nextIsFallback = cachedInSession.isFallback === true;
      } else {
        const enrichedAnime = await this.animeEnrichmentService.ensureEnriched(
          state.targetAnimeId,
        );
        const generated = await this.aiClueService.generateClues(
          enrichedAnime,
          targetLang,
        );
        nextClues = this.formatClueItems(generated);
        nextIsFallback = generated.isFallback === true;
      }

      const updatedGuesses = await Promise.all(
        state.guesses.map(async (g) => ({
          ...g,
          title: await this.resolveAnimeDisplayTitle(g.animeId, targetLang),
        })),
      );

      state.cluesByLang = {
        ...(state.cluesByLang ?? {}),
        [state.lang]: { clues: state.clues, isFallback: state.isFallback },
        [targetLang]: { clues: nextClues, isFallback: nextIsFallback },
      };
      state.lang = targetLang;
      state.clues = nextClues;
      state.isFallback = nextIsFallback;
      state.guesses = updatedGuesses;

      await this.saveSoloStateToRedis(userId, state);

      if (state.status === 'IN_PROGRESS') {
        void this.prewarmNextRound(
          userId,
          targetLang,
          state.recentAnimeIds,
          user.currentStreak,
        );
      }
    }

    const isEnded = state.status !== 'IN_PROGRESS';
    const answer = isEnded
      ? await this.buildRevealedAnswer(state.targetAnimeId)
      : null;

    return {
      status: state.status,
      lang: state.lang,
      isFallback: state.isFallback === true,
      unlockedStep: state.unlockedStep,
      maxSteps: GameService.MAX_STEPS,
      unlockedClues:
        state.status === 'LOST'
          ? state.clues
          : state.clues.slice(0, state.unlockedStep),
      ...(isEnded ? { allClues: state.clues } : {}),
      guesses: state.guesses,
      userStats: {
        currentStreak: user.currentStreak,
        maxStreak: user.maxStreak,
        rating: user.rating,
        gamesPlayed: user.gamesPlayed,
        gamesWon: user.gamesWon,
      },
      answer,
    };
  }

  private formatClueItems(generated: GeneratedClueSet): GameClueItem[] {
    return [
      { step: 1, difficulty: 'HARD', text: generated.hard[0] },
      { step: 2, difficulty: 'HARD', text: generated.hard[1] },
      { step: 3, difficulty: 'MEDIUM', text: generated.medium[0] },
      { step: 4, difficulty: 'MEDIUM', text: generated.medium[1] },
      { step: 5, difficulty: 'EASY', text: generated.easy[0] },
      { step: 6, difficulty: 'EASY', text: generated.easy[1] },
    ];
  }

  private buildSoloKey(userId: string): string {
    return `game:solo:${userId}`;
  }

  private buildBufferKey(userId: string, lang: SupportedLanguage): string {
    return `game:solo:next:${userId}:${lang}`;
  }

  private async getSoloStateFromRedis(
    userId: string,
  ): Promise<RedisSoloGameState | null> {
    try {
      const raw = await this.redisService
        .getClient()
        .get(this.buildSoloKey(userId));
      if (!raw) return null;
      return JSON.parse(raw) as RedisSoloGameState;
    } catch {
      return null;
    }
  }

  private async saveSoloStateToRedis(
    userId: string,
    state: RedisSoloGameState,
  ): Promise<void> {
    await this.redisService
      .getClient()
      .set(
        this.buildSoloKey(userId),
        JSON.stringify(state),
        'EX',
        GameService.SOLO_SESSION_TTL_SECONDS,
      );
  }

  private async popBufferedRound(
    userId: string,
    lang: SupportedLanguage,
    recentIds: string[],
    expectedPoolLimit: number | null,
  ): Promise<BufferedRoundPayload | null> {
    try {
      const key = this.buildBufferKey(userId, lang);
      const raw = await this.redisService.getClient().get(key);
      if (!raw) return null;
      await this.redisService.getClient().del(key);
      const parsed = JSON.parse(raw) as BufferedRoundPayload;
      if (
        parsed?.targetAnimeId &&
        parsed.lang === lang &&
        parsed.poolLimit === expectedPoolLimit &&
        Array.isArray(parsed.clues) &&
        parsed.clues.length === 6 &&
        !recentIds.includes(parsed.targetAnimeId)
      ) {
        const numericId = Number.parseInt(parsed.targetAnimeId, 10);
        if (Number.isInteger(numericId) && numericId > 0) {
          const anime = await this.animeService.findPublicById(numericId);
          if (anime.isSequel || hasExplicitSequelIndicator(anime)) {
            return null;
          }
        }
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  private async prewarmNextRound(
    userId: string,
    lang: SupportedLanguage,
    recentIds: string[],
    currentStreak: number,
  ): Promise<void> {
    try {
      const poolLimit = this.animeService.getPopularityPoolLimit(currentStreak);
      const nextAnime: Anime = await this.animeService.getRandomAnime(
        recentIds,
        currentStreak,
      );
      const enrichedAnime = await this.animeEnrichmentService.ensureEnriched(
        String(nextAnime.id),
      );
      const generated = await this.aiClueService.generateClues(
        enrichedAnime,
        lang,
      );
      const payload: BufferedRoundPayload = {
        targetAnimeId: String(enrichedAnime.id),
        lang,
        poolLimit,
        isFallback: generated.isFallback === true,
        clues: this.formatClueItems(generated),
      };
      await this.redisService
        .getClient()
        .set(
          this.buildBufferKey(userId, lang),
          JSON.stringify(payload),
          'EX',
          GameService.SOLO_SESSION_TTL_SECONDS,
        );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.debug(`Background round pre-warm skipped: ${msg}`);
    }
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

  private async resolveAnimeDisplayTitle(
    animeId: string,
    lang: SupportedLanguage,
  ): Promise<string> {
    const numericId = Number.parseInt(animeId, 10);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return 'Unknown Anime';
    }
    const fastTitle = this.animeService.getDisplayTitleFromIndex(
      numericId,
      lang,
    );
    if (fastTitle) {
      return fastTitle;
    }
    try {
      const anime = await this.animeService.findPublicById(numericId);
      if (lang === 'uk' && anime.titleUk) return anime.titleUk;
      if (lang === 'ru' && anime.titleRu) return anime.titleRu;
      return anime.titleEn ?? anime.titleRomaji ?? `Anime #${animeId}`;
    } catch {
      return `Anime #${animeId}`;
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
}
