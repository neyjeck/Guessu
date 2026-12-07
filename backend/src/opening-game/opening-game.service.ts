import * as crypto from 'crypto';
import { Readable } from 'stream';
import type { ReadableStream as WebReadableStream } from 'stream/web';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { GameMode, GameStatus } from '@prisma/client';
import type { Request, Response } from 'express';
import { AnimeService } from '../anime/anime.service';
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

@Injectable()
export class OpeningGameService {
  private readonly logger = new Logger(OpeningGameService.name);

  private static readonly TOTAL_STEPS = 4;
  private static readonly SESSION_TTL_SECONDS = 24 * 60 * 60; // 24 hours
  private static readonly AUDIO_TOKEN_TTL_SECONDS = 24 * 60 * 60; // 24 hours
  private static readonly RECENT_HISTORY_LIMIT = 35;
  private static readonly PROXY_TIMEOUT_MS = 12_000;
  private static readonly PROXY_USER_AGENT =
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    private readonly usersService: UsersService,
    private readonly animeService: AnimeService,
    private readonly ratingService: RatingService,
  ) {}

  /**
   * Registers an opaque, spoiler-free audio proxy token in Redis.
   * Shared by both Solo Opening Mode and Online Multiplayer Opening Mode.
   */
  async registerAudioToken(
    audioUrl: string,
    videoUrl: string | null,
    ttlSeconds: number = OpeningGameService.AUDIO_TOKEN_TTL_SECONDS,
  ): Promise<{ token: string; proxyUrl: string }> {
    const token = crypto.randomBytes(16).toString('hex');
    const payload: StoredAudioTokenRecord = { audioUrl, videoUrl };
    await this.redisService
      .getClient()
      .set(
        this.audioTokenKey(token),
        JSON.stringify(payload),
        'EX',
        Math.max(300, ttlSeconds),
      );
    return {
      token,
      proxyUrl: `/api/opening-game/audio/${token}`,
    };
  }

  /**
   * Removes an obsolete audio proxy token from Redis.
   */
  async deleteAudioToken(token: string): Promise<void> {
    if (!token) return;
    await this.redisService.getClient().del(this.audioTokenKey(token));
  }

  /**
   * Selects a random active `AnimeOpening` using popularity-scaled franchise selection
   * while avoiding recently played franchises (`excludeRootAnilistIds` / `excludeAnimeIds`).
   * Used by both Solo Opening Mode and Online Multiplayer Opening Mode.
   */
  async pickRandomOpening(
    excludeRootAnilistIds: number[] = [],
    excludeAnimeIds: number[] = [],
    currentStreak = 0,
  ): Promise<SelectedOpeningRecord> {
    const cleanExcludeRoots = excludeRootAnilistIds.filter(
      (id) => Number.isInteger(id) && id > 0,
    );
    const cleanExcludeAnimeIds = excludeAnimeIds.filter(
      (id) => Number.isInteger(id) && id > 0,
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

    // Group openings by canonical franchise (`rootAnilistId`) so popular franchises
    // with 10+ openings (e.g., Naruto/One Piece) don't dominate random selection
    const franchiseBuckets = new Map<
      number,
      { popularity: number; openings: SelectedOpeningRecord[] }
    >();

    for (const row of allEligible) {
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
      .sort((a, b) => b.popularity - a.popularity);

    const excludeRootSet = new Set<number>(cleanExcludeRoots);
    const excludeAnimeSet = new Set<number>(cleanExcludeAnimeIds);

    const poolLimit = this.animeService.getPopularityPoolLimit(currentStreak);
    const nonExcluded = sortedFranchises.filter(
      (f) =>
        !excludeRootSet.has(f.rootAnilistId) &&
        !f.openings.some((o) => excludeAnimeSet.has(o.animeId)),
    );

    const candidateFranchises =
      nonExcluded.length > 0 ? nonExcluded : sortedFranchises;

    const cappedFranchises =
      poolLimit !== null && candidateFranchises.length > poolLimit
        ? candidateFranchises.slice(0, poolLimit)
        : candidateFranchises;

    const chosenFranchise =
      cappedFranchises[Math.floor(Math.random() * cappedFranchises.length)];
    const chosenOpening =
      chosenFranchise.openings[
        Math.floor(Math.random() * chosenFranchise.openings.length)
      ];

    return chosenOpening;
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

    // Re-ensure audio token exists in Redis in case TTL drifted
    const tokenExists = await this.redisService
      .getClient()
      .exists(this.audioTokenKey(state.audioToken));
    if (!tokenExists) {
      await this.redisService.getClient().set(
        this.audioTokenKey(state.audioToken),
        JSON.stringify({
          audioUrl: state.audioUrl,
          videoUrl: state.videoUrl,
        } satisfies StoredAudioTokenRecord),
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

    const [user, existingState, storedRecentRoots] = await Promise.all([
      this.usersService.findById(userId),
      this.getSessionState(userId),
      this.getRecentRootIds(userId),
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

    const selected = await this.pickRandomOpening(
      prevRecentRoots,
      [],
      currentStreak,
    );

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
    const updatedRecentRoots = [
      ...prevRecentRoots.filter((id) => id !== selected.rootAnilistId),
      selected.rootAnilistId,
    ].slice(-OpeningGameService.RECENT_HISTORY_LIMIT);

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
      currentStep: 1,
      streak: currentStreak,
      guesses: [],
      recentRootAnilistIds: updatedRecentRoots,
      status: 'PLAYING',
      startedAt: new Date().toISOString(),
    };

    await Promise.all([
      this.saveSessionState(userId, newState),
      this.saveRecentRootIds(userId, updatedRecentRoots),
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
      const [outcome, , answer] = await Promise.all([
        this.ratingService.applySoloOutcome(userId, true, ratingDelta),
        this.saveSessionState(userId, state),
        this.buildRevealedAnswer(state.animeId),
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
   * Anti-spoiler streaming audio proxy with full HTTP `Range` support so browser
   * seeking to 0s, 2s, 5s, 10s works cleanly without ever exposing the raw
   * AnimeThemes filename or anime slug in DevTools/Network.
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

    const rawRecord = await this.redisService
      .getClient()
      .get(this.audioTokenKey(token));
    if (!rawRecord) {
      throw new NotFoundException('Audio stream not found or expired');
    }

    let record: StoredAudioTokenRecord;
    try {
      record = JSON.parse(rawRecord) as StoredAudioTokenRecord;
    } catch {
      throw new NotFoundException('Audio stream record corrupted');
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

    const rangeHeader =
      typeof req.headers.range === 'string' ? req.headers.range : undefined;

    let upstream: globalThis.Response | null = null;
    let activeController: AbortController | null = null;

    for (const candidateUrl of candidates) {
      const controller = new AbortController();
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
          method: 'GET',
          redirect: 'follow',
          headers,
          signal: controller.signal,
        });

        clearTimeout(timeout);

        if (response.ok || response.status === 206) {
          upstream = response;
          activeController = controller;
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
      }
    }

    if (!upstream || !upstream.body) {
      throw new ServiceUnavailableException(
        'Unable to stream opening audio from upstream media host',
      );
    }

    const contentType =
      upstream.headers.get('content-type')?.split(';')[0].trim() || 'audio/ogg';
    const contentLength = upstream.headers.get('content-length');
    const contentRange = upstream.headers.get('content-range');
    const acceptRanges = 'bytes';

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

    const nodeStream = Readable.fromWeb(
      upstream.body as unknown as WebReadableStream<Uint8Array>,
    );

    const handleClose = () => {
      nodeStream.destroy();
      activeController?.abort();
    };
    res.once('close', handleClose);

    await new Promise<void>((resolve) => {
      nodeStream.on('error', (err) => {
        if (!res.headersSent) {
          res.status(502).end();
        } else if (!res.writableEnded) {
          res.end();
        }
        this.logger.debug(
          `Audio stream aborted for token=${token.slice(0, 8)}: ${err.message}`,
        );
        resolve();
      });
      res.once('finish', () => {
        res.off('close', handleClose);
        resolve();
      });
      res.once('close', () => {
        resolve();
      });
      nodeStream.pipe(res);
    });
  }

  private buildResponse(
    state: RedisOpeningGameState,
    opts: {
      restored?: boolean;
      earnedPoints?: number;
      ratingDelta?: number;
      newRating?: number;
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

  private recentKey(userId: string): string {
    return `opening_game:recent:${userId}`;
  }

  private audioTokenKey(token: string): string {
    return `opening_game:audio:${token}`;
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

  private async getRecentRootIds(userId: string): Promise<number[]> {
    const raw = await this.redisService.getClient().get(this.recentKey(userId));
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (id): id is number => typeof id === 'number' && Number.isInteger(id),
        );
      }
      return [];
    } catch {
      return [];
    }
  }

  private async saveRecentRootIds(
    userId: string,
    rootIds: number[],
  ): Promise<void> {
    await this.redisService
      .getClient()
      .set(
        this.recentKey(userId),
        JSON.stringify(rootIds),
        'EX',
        OpeningGameService.SESSION_TTL_SECONDS,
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
