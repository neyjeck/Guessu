import * as crypto from 'crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { GameMode, GameStatus } from '@prisma/client';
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
  normalizeRedactedSpans,
  serializeCommentsForClient,
} from './comment-redaction.util';
import {
  ClientCommentItem,
  COMMENT_GAME_STAGES,
  CommentGuessDto,
  CommentStageSpec,
  StartCommentGameDto,
  StoredRoundComment,
} from './dto/comment-game.dto';

export type CommentRoundStatus = 'PLAYING' | 'WON' | 'LOST';

export interface CommentGameGuessEntry {
  animeId: string;
  title: string;
  isCorrect: boolean;
}

export interface SelectedCommentRoundPack {
  animeId: number;
  rootAnilistId: number;
  comments: StoredRoundComment[];
}

export interface PickCommentPackOptions {
  excludeRootAnilistIds?: number[];
  /** Franchises that MUST NEVER repeat (e.g., active match in Online Multiplayer). */
  hardExcludeRootAnilistIds?: number[];
  excludeAnimeIds?: number[];
  /** Chronological list of seen commentIds (oldest first, most recently seen last). */
  seenCommentIds?: string[];
  currentStreak?: number;
  category?: string;
  resetKeepRecentCount?: number;
}

export interface PickCommentPackResult {
  pack: SelectedCommentRoundPack;
  didResetExclusionWindow: boolean;
  eligibleFranchiseCount: number;
}

export interface RedisCommentGameState {
  sessionId?: string;
  roundToken: string;
  animeId: string;
  rootAnilistId: number;
  category: string;
  comments: StoredRoundComment[];
  currentStep: number;
  streak: number;
  guesses: CommentGameGuessEntry[];
  recentRootAnilistIds: number[];
  status: CommentRoundStatus;
  startedAt: string;
}

export interface CommentGameResponse {
  sessionId?: string;
  roundToken: string;
  status: CommentRoundStatus;
  restored?: boolean;
  currentStep: number;
  totalSteps: number;
  isUnredacted: boolean;
  stages: CommentStageSpec[];
  comments: ClientCommentItem[];
  streak: number;
  guesses: CommentGameGuessEntry[];
  earnedPoints?: number;
  ratingDelta?: number;
  newRating?: number;
  droppedPack?: DroppedPack | null;
  forfeitedPrevious?: ForfeitedRoundPenalty;
  userStats: UserGameStats;
  answer: RevealedAnimeAnswer | null;
}

export interface ActiveCommentGameResponse {
  active: boolean;
  session: CommentGameResponse | null;
}

interface CachedCommentFranchise {
  rootAnilistId: number;
  animeId: number;
  popularity: number;
  tagsLower: string[];
  byStage: Record<1 | 2 | 3 | 4, StoredRoundComment[]>;
}

function normalizeCommentCategory(raw?: string | null): string {
  const cleaned = (raw ?? '').trim().toLowerCase();
  if (!cleaned || cleaned === 'all' || cleaned === 'default') {
    return 'all';
  }
  return cleaned.replace(/[^a-z0-9_-]/g, '').slice(0, 32) || 'all';
}

@Injectable()
export class CommentGameService implements OnModuleInit {
  private readonly logger = new Logger(CommentGameService.name);

  private static readonly TOTAL_STEPS = 5;
  private static readonly SESSION_TTL_SECONDS = 24 * 60 * 60; // 24 hours
  private static readonly RECENT_HISTORY_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
  private static readonly RECENT_FRANCHISE_HISTORY_LIMIT = 80;
  private static readonly RECENT_FRANCHISE_RESET_KEEP = 5;
  private static readonly SEEN_COMMENTS_HISTORY_LIMIT = 2000;
  private static readonly POOL_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes RAM cache

  /** Compact in-memory franchise comment pool (1 GB RAM VPS safe). */
  private cachedFranchises: CachedCommentFranchise[] = [];
  private poolLoadedAt = 0;
  private poolRefreshPromise: Promise<CachedCommentFranchise[]> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    private readonly usersService: UsersService,
    private readonly animeService: AnimeService,
    private readonly ratingService: RatingService,
    @Optional() private readonly packDropService?: PackDropService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.refreshEligiblePool();
    } catch (err) {
      this.logger.warn(
        `Initial comment pool load skipped: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /**
   * Loads active `AnimeComment` rows from PostgreSQL and groups them strictly by
   * canonical `rootAnilistId`. Only franchises with >= 1 active comment in EVERY
   * stage (1, 2, 3, and 4) are eligible.
   */
  async refreshEligiblePool(): Promise<CachedCommentFranchise[]> {
    if (this.poolRefreshPromise) {
      return this.poolRefreshPromise;
    }

    const task = (async () => {
      const rows = await this.prisma.animeComment.findMany({
        where: { isActive: true },
        select: {
          id: true,
          animeId: true,
          rootAnilistId: true,
          stage: true,
          authorNickname: true,
          authorAvatarUrl: true,
          rawText: true,
          redactedSpans: true,
          sourceUrl: true,
          anime: {
            select: {
              popularity: true,
              tags: true,
            },
          },
        },
        orderBy: [{ anime: { popularity: 'desc' } }, { id: 'asc' }],
      });

      const buckets = new Map<number, CachedCommentFranchise>();

      for (const row of rows) {
        if (
          row.stage !== 1 &&
          row.stage !== 2 &&
          row.stage !== 3 &&
          row.stage !== 4
        ) {
          continue;
        }
        const canonicalRoot =
          this.animeService.resolveRootAnilistIdByAnilistId?.(
            row.rootAnilistId,
          ) ?? row.rootAnilistId;

        const commentEntry: StoredRoundComment = {
          id: row.id,
          stage: row.stage,
          authorNickname: row.authorNickname,
          authorAvatarUrl: row.authorAvatarUrl ?? null,
          rawText: row.rawText,
          redactedSpans: normalizeRedactedSpans(
            row.redactedSpans,
            row.rawText.length,
          ),
          sourceUrl: row.sourceUrl ?? null,
        };

        const pop = row.anime?.popularity ?? 0;
        const tagsLower = (row.anime?.tags ?? []).map((t) =>
          t.trim().toLowerCase(),
        );

        let bucket = buckets.get(canonicalRoot);
        if (!bucket) {
          bucket = {
            rootAnilistId: canonicalRoot,
            animeId: row.animeId,
            popularity: pop,
            tagsLower,
            byStage: { 1: [], 2: [], 3: [], 4: [] },
          };
          buckets.set(canonicalRoot, bucket);
        } else if (pop > bucket.popularity) {
          bucket.popularity = pop;
          bucket.animeId = row.animeId;
        }

        bucket.byStage[row.stage].push(commentEntry);
      }

      const eligible: CachedCommentFranchise[] = [];
      for (const bucket of buckets.values()) {
        if (
          bucket.byStage[1].length > 0 &&
          bucket.byStage[2].length > 0 &&
          bucket.byStage[3].length > 0 &&
          bucket.byStage[4].length > 0
        ) {
          eligible.push(bucket);
        }
      }

      eligible.sort(
        (a, b) =>
          b.popularity - a.popularity || a.rootAnilistId - b.rootAnilistId,
      );

      this.cachedFranchises = eligible;
      this.poolLoadedAt = Date.now();
      this.logger.log(
        `Loaded ${eligible.length} eligible comment franchises (${rows.length} active comments) into RAM cache`,
      );
      return eligible;
    })();

    this.poolRefreshPromise = task;
    try {
      return await task;
    } finally {
      if (this.poolRefreshPromise === task) {
        this.poolRefreshPromise = null;
      }
    }
  }

  private async getEligibleFranchises(): Promise<CachedCommentFranchise[]> {
    const isFresh =
      this.cachedFranchises.length > 0 &&
      Date.now() - this.poolLoadedAt < CommentGameService.POOL_CACHE_TTL_MS;
    if (isFresh) {
      return this.cachedFranchises;
    }
    return this.refreshEligiblePool();
  }

  /**
   * 2-step strict uniform franchise selection + non-repeating per-stage comments:
   *  Step 1: Pick one `rootAnilistId` UNIFORMLY (`crypto.randomInt`) from the
   *          deduplicated eligible franchises (so a franchise with 16 comments has
   *          the exact same weight as a franchise with 4 comments!).
   *  Step 2: For each stage 1..4 of that franchise, pick 1 unseen comment uniformly.
   *          If all comments for that stage have been seen, rotate by picking the
   *          least-recently-seen comment.
   */
  async pickRandomCommentPackWithMeta(
    options: PickCommentPackOptions = {},
  ): Promise<PickCommentPackResult> {
    const category = normalizeCommentCategory(options.category);
    const currentStreak = options.currentStreak ?? 0;
    const keepRecent = Math.max(
      0,
      options.resetKeepRecentCount ??
        CommentGameService.RECENT_FRANCHISE_RESET_KEEP,
    );

    const allEligible = await this.getEligibleFranchises();
    if (allEligible.length === 0) {
      throw new ServiceUnavailableException(
        'No active anime comment packs available in database. Run `npm run comments:sync` first.',
      );
    }

    const categoryFiltered =
      category === 'all'
        ? allEligible
        : allEligible.filter((f) => f.tagsLower.includes(category));
    const sourceFranchises =
      categoryFiltered.length > 0 ? categoryFiltered : allEligible;

    const poolLimit = this.animeService.getPopularityPoolLimit(currentStreak);
    const difficultyFranchises =
      poolLimit !== null && sourceFranchises.length > poolLimit
        ? sourceFranchises.slice(0, poolLimit)
        : sourceFranchises;

    const cleanExcludeRoots = this.dedupePositiveIntsPreserveRecency(
      options.excludeRootAnilistIds ?? [],
    );
    const cleanHardExcludeRoots = this.dedupePositiveIntsPreserveRecency(
      options.hardExcludeRootAnilistIds ?? [],
    );
    const excludeAnimeSet = new Set<number>(
      this.dedupePositiveIntsPreserveRecency(options.excludeAnimeIds ?? []),
    );

    const primaryExcludeRoots = new Set<number>([
      ...cleanExcludeRoots,
      ...cleanHardExcludeRoots,
    ]);
    const hardExcludeRootSet = new Set<number>(cleanHardExcludeRoots);

    let candidateFranchises = difficultyFranchises.filter(
      (f) =>
        !primaryExcludeRoots.has(f.rootAnilistId) &&
        !excludeAnimeSet.has(f.animeId),
    );
    let didResetExclusionWindow = false;

    if (candidateFranchises.length === 0) {
      didResetExclusionWindow = true;
      const recentTail = new Set<number>(
        keepRecent > 0 ? cleanExcludeRoots.slice(-keepRecent) : [],
      );

      // Priority 1: Preserve active-match hard exclusions + recent tail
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

      // Priority 2: Clean Solo/room wrap while still excluding the last 5 rounds
      if (candidateFranchises.length === 0 && recentTail.size > 0) {
        candidateFranchises = difficultyFranchises.filter(
          (f) => !recentTail.has(f.rootAnilistId),
        );
      }

      // Priority 3: Tiny pool (<= 5 franchises): avoid immediate back-to-back repeat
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

    // Step 1: Uniform franchise selection
    const chosenFranchise =
      candidateFranchises[crypto.randomInt(0, candidateFranchises.length)];

    // Step 2: Non-repeating per-stage comment selection (unseen first, else least-recently-seen)
    const seenRecencyIndex = new Map<string, number>();
    const seenList = options.seenCommentIds ?? [];
    for (let i = 0; i < seenList.length; i += 1) {
      seenRecencyIndex.set(seenList[i], i);
    }

    const pickedComments: StoredRoundComment[] = [];
    for (const stage of [1, 2, 3, 4] as const) {
      const stagePool = chosenFranchise.byStage[stage];
      const unseen = stagePool.filter((c) => !seenRecencyIndex.has(c.id));

      let picked: StoredRoundComment;
      if (unseen.length > 0) {
        picked = unseen[crypto.randomInt(0, unseen.length)];
      } else {
        // Rotate gracefully from the least-recently-seen comment(s)
        let minIdx = Number.POSITIVE_INFINITY;
        for (const c of stagePool) {
          const idx = seenRecencyIndex.get(c.id) ?? -1;
          if (idx < minIdx) minIdx = idx;
        }
        const lruCandidates = stagePool.filter(
          (c) => (seenRecencyIndex.get(c.id) ?? -1) === minIdx,
        );
        picked = lruCandidates[crypto.randomInt(0, lruCandidates.length)];
      }
      pickedComments.push(picked);
    }

    return {
      pack: {
        animeId: chosenFranchise.animeId,
        rootAnilistId: chosenFranchise.rootAnilistId,
        comments: pickedComments,
      },
      didResetExclusionWindow,
      eligibleFranchiseCount: difficultyFranchises.length,
    };
  }

  /**
   * Restores an active PLAYING solo comment round for the user (F5 protection).
   */
  async getActiveRound(userId: string): Promise<ActiveCommentGameResponse> {
    const [user, state] = await Promise.all([
      this.usersService.findById(userId),
      this.getSessionState(userId),
    ]);

    if (!state || state.status !== 'PLAYING') {
      return { active: false, session: null };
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
      }),
    };
  }

  /**
   * Starts a new Solo Comment round, or restores an active round unless `forceNew: true`.
   * Explicit mid-round `forceNew: true` applies the -10 MMR forfeit penalty.
   */
  async startRound(
    userId: string,
    dto: StartCommentGameDto = {},
  ): Promise<CommentGameResponse> {
    const forceNew = dto.forceNew === true;
    const category = normalizeCommentCategory(dto.category);

    const [user, existingState, storedRecentRoots, storedSeenComments] =
      await Promise.all([
        this.usersService.findById(userId),
        this.getSessionState(userId),
        this.getRecentRootIds(userId, category),
        this.getSeenCommentIds(userId),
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
        });
      }

      const lossDelta = this.ratingService.calculateSoloCommentDelta(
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

    const { pack, didResetExclusionWindow } =
      await this.pickRandomCommentPackWithMeta({
        excludeRootAnilistIds: prevRecentRoots,
        seenCommentIds: storedSeenComments,
        currentStreak,
        category,
        resetKeepRecentCount: CommentGameService.RECENT_FRANCHISE_RESET_KEEP,
      });

    const sessionId = crypto.randomUUID();
    const roundToken = crypto.randomBytes(16).toString('hex');

    const baseRecentRoots = didResetExclusionWindow
      ? prevRecentRoots.slice(-CommentGameService.RECENT_FRANCHISE_RESET_KEEP)
      : prevRecentRoots;
    const updatedRecentRoots = [
      ...baseRecentRoots.filter((id) => id !== pack.rootAnilistId),
      pack.rootAnilistId,
    ].slice(-CommentGameService.RECENT_FRANCHISE_HISTORY_LIMIT);

    const newCommentIds = pack.comments.map((c) => c.id);
    const newCommentIdSet = new Set(newCommentIds);
    const updatedSeenComments = [
      ...storedSeenComments.filter((id) => !newCommentIdSet.has(id)),
      ...newCommentIds,
    ].slice(-CommentGameService.SEEN_COMMENTS_HISTORY_LIMIT);

    const newState: RedisCommentGameState = {
      sessionId,
      roundToken,
      animeId: String(pack.animeId),
      rootAnilistId: pack.rootAnilistId,
      category,
      comments: pack.comments,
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
      this.saveSeenCommentIds(userId, updatedSeenComments),
    ]);

    void this.persistSessionStart(sessionId, userId, String(pack.animeId));

    return this.buildResponse(newState, {
      restored: false,
      forfeitedPrevious,
      userStats: effectiveStats,
      answer: null,
    });
  }

  /**
   * Unlocks the next stage:
   * - Stage 1 -> 2 -> 3 -> 4 (reveals next masked comment)
   * - Stage 4 -> 5 (Final Chance: lifts ALL redaction masks across all 4 comments)
   */
  async unlockNextStage(userId: string): Promise<CommentGameResponse> {
    const state = await this.getSessionState(userId);
    if (!state) {
      throw new NotFoundException(
        'No active comment game session found. Start a new round first.',
      );
    }
    if (state.status !== 'PLAYING') {
      throw new BadRequestException(
        'This round has already ended. Start a new round to continue playing.',
      );
    }
    if (state.currentStep >= CommentGameService.TOTAL_STEPS) {
      throw new BadRequestException(
        'All 5 stages (including unredacted final chance) are already unlocked.',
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
    });
  }

  /**
   * O(1) franchise-level answer validation (< 50ms, zero DB joins on hot path).
   */
  async submitGuess(
    userId: string,
    dto: CommentGuessDto,
  ): Promise<CommentGameResponse> {
    const state = await this.getSessionState(userId);
    if (!state) {
      throw new NotFoundException(
        'No active comment game session found. Start a new round first.',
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
      const ratingDelta = this.ratingService.calculateSoloCommentDelta(
        true,
        state.currentStep,
      );
      const roundKey = `solo:comments:${state.roundToken || state.sessionId || state.startedAt}`;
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
      });
    }

    // Wrong guess on Stages 1..4 -> automatically unlock next stage (up to Stage 5 unredacted!)
    if (state.currentStep < CommentGameService.TOTAL_STEPS) {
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
      });
    }

    // Wrong guess on Stage 5 (Final Chance) -> LOST + full Verdict Card + unredacted comments
    state.status = 'LOST';
    state.streak = 0;
    const lossDelta = this.ratingService.calculateSoloCommentDelta(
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
    });
  }

  /**
   * Surrenders the active comment round, sets LOST (-10 MMR), un-redacts all 4
   * comments, and always returns the full RevealedAnimeAnswer for Verdict Card.
   */
  async surrender(userId: string): Promise<CommentGameResponse> {
    const state = await this.getSessionState(userId);
    if (!state) {
      throw new NotFoundException(
        'No active comment game session found. Start a new round first.',
      );
    }
    if (state.status !== 'PLAYING') {
      throw new BadRequestException('This round has already concluded.');
    }

    state.status = 'LOST';
    state.streak = 0;
    const lossDelta = this.ratingService.calculateSoloCommentDelta(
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
    });
  }

  private buildResponse(
    state: RedisCommentGameState,
    opts: {
      restored?: boolean;
      earnedPoints?: number;
      ratingDelta?: number;
      newRating?: number;
      droppedPack?: DroppedPack | null;
      forfeitedPrevious?: ForfeitedRoundPenalty;
      userStats: UserGameStats;
      answer: RevealedAnimeAnswer | null;
    },
  ): CommentGameResponse {
    const revealAll = state.status !== 'PLAYING';
    const isUnredacted = revealAll || state.currentStep >= 5;
    const comments = serializeCommentsForClient(
      state.comments,
      state.currentStep,
      revealAll,
    );

    return {
      sessionId: state.sessionId,
      roundToken: state.roundToken,
      status: state.status,
      ...(opts.restored !== undefined ? { restored: opts.restored } : {}),
      currentStep: state.currentStep,
      totalSteps: CommentGameService.TOTAL_STEPS,
      isUnredacted,
      stages: [...COMMENT_GAME_STAGES],
      comments,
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
    };
  }

  private sessionKey(userId: string): string {
    return `comment_game:session:${userId}`;
  }

  private recentKey(userId: string, category = 'all'): string {
    return `comment_game:recent:${userId}:${normalizeCommentCategory(category)}`;
  }

  private seenCommentsKey(userId: string): string {
    return `comment_game:seen_comments:${userId}`;
  }

  private dedupePositiveIntsPreserveRecency(ids: number[]): number[] {
    const seen = new Set<number>();
    const out: number[] = [];
    for (let i = ids.length - 1; i >= 0; i -= 1) {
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
  ): Promise<RedisCommentGameState | null> {
    const raw = await this.redisService
      .getClient()
      .get(this.sessionKey(userId));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as RedisCommentGameState;
    } catch {
      return null;
    }
  }

  private async saveSessionState(
    userId: string,
    state: RedisCommentGameState,
  ): Promise<void> {
    await this.redisService
      .getClient()
      .set(
        this.sessionKey(userId),
        JSON.stringify(state),
        'EX',
        CommentGameService.SESSION_TTL_SECONDS,
      );
  }

  /**
   * Reads the user's last 80 played `rootAnilistId` values per `(userId, category)`
   * from Redis, falling back to recent PostgreSQL `GameSession` rows when Redis is cold.
   */
  private async getRecentRootIds(
    userId: string,
    category = 'all',
  ): Promise<number[]> {
    const normalizedCategory = normalizeCommentCategory(category);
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
              -CommentGameService.RECENT_FRANCHISE_HISTORY_LIMIT,
            );
          }
        }
      } catch {
        // Fall through to DB fallback
      }
    }

    if (typeof this.prisma.gameSession?.findMany !== 'function') {
      return [];
    }

    try {
      const recentSessions = await this.prisma.gameSession.findMany({
        where: {
          userId,
          mode: GameMode.COMMENTS,
        },
        orderBy: { createdAt: 'desc' },
        take: CommentGameService.RECENT_FRANCHISE_HISTORY_LIMIT,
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
      if (recentSessions.length === 0) return [];

      const chronologicalRoots: number[] = [];
      for (let i = recentSessions.length - 1; i >= 0; i -= 1) {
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
            this.animeService.resolveRootAnilistIdByAnilistId?.(rawRoot) ??
            rawRoot;
          chronologicalRoots.push(canonical);
        }
      }

      const deduped = this.dedupePositiveIntsPreserveRecency(
        chronologicalRoots,
      ).slice(-CommentGameService.RECENT_FRANCHISE_HISTORY_LIMIT);

      if (deduped.length > 0) {
        void this.saveRecentRootIds(userId, normalizedCategory, deduped);
      }
      return deduped;
    } catch {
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
          rootIds.slice(-CommentGameService.RECENT_FRANCHISE_HISTORY_LIMIT),
        ),
        'EX',
        CommentGameService.RECENT_HISTORY_TTL_SECONDS,
      );
  }

  private async getSeenCommentIds(userId: string): Promise<string[]> {
    const raw = await this.redisService
      .getClient()
      .get(this.seenCommentsKey(userId));
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed
          .filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0,
          )
          .slice(-CommentGameService.SEEN_COMMENTS_HISTORY_LIMIT);
      }
      return [];
    } catch {
      return [];
    }
  }

  private async saveSeenCommentIds(
    userId: string,
    commentIds: string[],
  ): Promise<void> {
    await this.redisService
      .getClient()
      .set(
        this.seenCommentsKey(userId),
        JSON.stringify(
          commentIds.slice(-CommentGameService.SEEN_COMMENTS_HISTORY_LIMIT),
        ),
        'EX',
        CommentGameService.RECENT_HISTORY_TTL_SECONDS,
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
          mode: GameMode.COMMENTS,
          targetAnimeId: numericTargetId,
          currentStep: 1,
          status: GameStatus.IN_PROGRESS,
          attempts: 0,
        },
      });
    } catch (err) {
      this.logger.warn(
        `Failed to persist comment GameSession start (${sessionId}): ${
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
          mode: GameMode.COMMENTS,
          targetAnimeId: numericTargetId,
          currentStep,
          status,
          attempts,
        },
      });
    } catch (err) {
      this.logger.warn(
        `Failed to persist comment GameSession outcome: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }
}
