import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Anime } from '@prisma/client';
import {
  AiClueService,
  GeneratedClueSet,
  SupportedLanguage,
} from '../ai/ai-clue.service';
import { AnimeEnrichmentService } from '../anime/anime-enrichment.service';
import {
  hasExplicitSequelIndicator,
  matchesAnimeFranchise,
} from '../anime/anime-franchise.util';
import { AnimeService } from '../anime/anime.service';
import { RatingService } from '../leaderboard/rating.service';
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
}

export interface RedisSoloGameState {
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
  status: RoundStatus;
  lang: SupportedLanguage;
  isFallback?: boolean;
  unlockedStep: number;
  maxSteps: number;
  unlockedClues: GameClueItem[];
  allClues?: GameClueItem[];
  guesses: GameGuessEntry[];
  earnedPoints?: number;
  ratingDelta?: number;
  newRating?: number;
  userStats: UserGameStats;
  answer: RevealedAnimeAnswer | null;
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
  private static readonly SOLO_SESSION_TTL_SECONDS = 2 * 60 * 60; // 2 hours
  private static readonly RECENT_HISTORY_LIMIT = 30;

  constructor(
    private readonly usersService: UsersService,
    private readonly animeService: AnimeService,
    private readonly animeEnrichmentService: AnimeEnrichmentService,
    private readonly aiClueService: AiClueService,
    private readonly redisService: RedisService,
    private readonly ratingService: RatingService,
  ) {}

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
   * Starts a new solo anime-guessing round for the authenticated user.
   * Ensures the chosen anime is lazily enriched via AniList/Wikipedia/Fandom before
   * generating 6 clues in the requested language, stores state in Redis (`game:solo:<userId>`,
   * TTL 2h, 30-item recent history), and returns ONLY Clue #1 (zero answer leakage).
   */
  async startSoloRound(
    userId: string,
    dto: StartGameDto,
  ): Promise<SoloGameResponse> {
    const lang: SupportedLanguage =
      dto.lang === 'uk' || dto.lang === 'ru' || dto.lang === 'en'
        ? dto.lang
        : 'en';

    const user = await this.usersService.findById(userId);
    const existingState = await this.getSoloStateFromRedis(userId);
    const prevRecentIds = existingState?.recentAnimeIds ?? [];
    const currentPoolLimit = this.animeService.getPopularityPoolLimit(
      user.currentStreak,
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
        user.currentStreak,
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

    const updatedRecentIds = [
      ...prevRecentIds.filter((id) => id !== targetAnimeId),
      targetAnimeId,
    ].slice(-GameService.RECENT_HISTORY_LIMIT);

    const newState: RedisSoloGameState = {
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

    // Pre-warm the next round in the background matching the user's current streak tier
    void this.prewarmNextRound(
      userId,
      lang,
      updatedRecentIds,
      user.currentStreak,
    );

    return {
      status: 'IN_PROGRESS',
      lang,
      isFallback,
      unlockedStep: 1,
      maxSteps: GameService.MAX_STEPS,
      unlockedClues: newState.clues.slice(0, 1),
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
        await this.evaluateGuessedAnime(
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
      });
    }

    // Case 1: Correct Guess -> WON
    if (isCorrect) {
      state.status = 'WON';
      const ratingDelta = this.ratingService.calculateSoloTextDelta(
        true,
        state.unlockedStep,
      );
      const outcome = await this.ratingService.applySoloOutcome(
        userId,
        true,
        ratingDelta,
      );
      await this.saveSoloStateToRedis(userId, state);
      const answer = await this.buildRevealedAnswer(state.targetAnimeId);

      return {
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
      await this.saveSoloStateToRedis(userId, state);
      const user = await this.usersService.findById(userId);

      return {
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
    const outcome = await this.ratingService.applySoloOutcome(
      userId,
      false,
      lossDelta,
    );
    await this.saveSoloStateToRedis(userId, state);
    const answer = await this.buildRevealedAnswer(state.targetAnimeId);

    return {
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
    const outcome = await this.ratingService.applySoloOutcome(
      userId,
      false,
      lossDelta,
    );
    await this.saveSoloStateToRedis(userId, state);
    const answer = await this.buildRevealedAnswer(state.targetAnimeId);

    return {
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
    const targetLang: SupportedLanguage =
      dto.lang === 'uk' || dto.lang === 'ru' || dto.lang === 'en'
        ? dto.lang
        : 'en';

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

  /**
   * Resolves the guessed anime's localized display title and performs forgiving
   * franchise-level matching: counts as correct if `guessedAnime.id === targetAnime.id`
   * OR if `guessedAnime.rootAnilistId === targetAnime.anilistId` (or both belong to the
   * same franchise root).
   */
  private async evaluateGuessedAnime(
    guessedAnimeId: string,
    targetAnimeId: string,
    lang: SupportedLanguage,
  ): Promise<{ displayTitle: string; matchesFranchise: boolean }> {
    const guessedNumericId = Number.parseInt(guessedAnimeId, 10);
    const targetNumericId = Number.parseInt(targetAnimeId, 10);

    if (!Number.isInteger(guessedNumericId) || guessedNumericId <= 0) {
      return { displayTitle: 'Unknown Anime', matchesFranchise: false };
    }

    if (guessedAnimeId === targetAnimeId) {
      const displayTitle = await this.resolveAnimeDisplayTitle(
        guessedAnimeId,
        lang,
      );
      return { displayTitle, matchesFranchise: true };
    }

    try {
      const [guessedAnime, targetAnime] = await Promise.all([
        this.animeService.findPublicById(guessedNumericId),
        Number.isInteger(targetNumericId) && targetNumericId > 0
          ? this.animeService.findPublicById(targetNumericId)
          : Promise.resolve(null),
      ]);

      const displayTitle =
        (lang === 'uk' && guessedAnime.titleUk) ||
        (lang === 'ru' && guessedAnime.titleRu) ||
        guessedAnime.titleEn ||
        guessedAnime.titleRomaji ||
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

  private async resolveAnimeDisplayTitle(
    animeId: string,
    lang: SupportedLanguage,
  ): Promise<string> {
    const numericId = Number.parseInt(animeId, 10);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return 'Unknown Anime';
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
    };
  }
}
