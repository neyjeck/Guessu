import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

export type RatingTier =
  | 'BRONZE'
  | 'SILVER'
  | 'GOLD'
  | 'PLATINUM'
  | 'DIAMOND'
  | 'MASTER';

export interface SoloRatingUpdateResult {
  ratingDelta: number;
  newRating: number;
  currentStreak: number;
  maxStreak: number;
  gamesPlayed: number;
  gamesWon: number;
}

export interface MultiplayerRatingUpdateResult {
  userId: string;
  ratingDelta: number;
  newRating: number;
}

interface AtomicSoloUpdateRow {
  rating: number;
  currentStreak: number;
  maxStreak: number;
  gamesPlayed: number;
  gamesWon: number;
}

interface AtomicMultiplayerUpdateRow {
  id: string;
  rating: number;
}

export const GLOBAL_LEADERBOARD_CACHE_KEY = 'leaderboard:global:top100';
export const GLOBAL_LEADERBOARD_TTL_SECONDS = 30;

const SOLO_TEXT_WIN_DELTAS: Record<number, number> = {
  1: 25,
  2: 20,
  3: 16,
  4: 12,
  5: 9,
  6: 6,
};

const SOLO_IMAGE_WIN_DELTAS: Record<number, number> = {
  1: 25,
  2: 18,
  3: 12,
  4: 7,
};

const SOLO_OPENING_WIN_DELTAS: Record<number, number> = {
  1: 25,
  2: 18,
  3: 12,
  4: 7,
};

const SOLO_COMMENT_WIN_DELTAS: Record<number, number> = {
  1: 25,
  2: 20,
  3: 15,
  4: 10,
  5: 5,
};

const LOSS_PENALTY = -10;

export function getRatingTier(rating: number): RatingTier {
  if (rating >= 2100) return 'MASTER';
  if (rating >= 1800) return 'DIAMOND';
  if (rating >= 1500) return 'PLATINUM';
  if (rating >= 1300) return 'GOLD';
  if (rating >= 1100) return 'SILVER';
  return 'BRONZE';
}

@Injectable()
export class RatingService {
  private readonly logger = new Logger(RatingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
  ) {}

  /**
   * Computes rating delta for Solo Text Clues mode.
   * Win: Step 1=+25, Step 2=+20, Step 3=+16, Step 4=+12, Step 5=+9, Step 6=+6.
   * Loss / Give up: -10.
   */
  calculateSoloTextDelta(won: boolean, step: number): number {
    if (!won) {
      return LOSS_PENALTY;
    }
    const clampedStep = Math.min(6, Math.max(1, Math.floor(step)));
    return SOLO_TEXT_WIN_DELTAS[clampedStep] ?? 6;
  }

  /**
   * Computes rating delta for Solo Image mode.
   * Win: Step 1 (HARD)=+25, Step 2 (MEDIUM_HARD)=+18, Step 3 (MEDIUM)=+12, Step 4 (EASY)=+7.
   * Loss / Surrender: -10.
   */
  calculateSoloImageDelta(won: boolean, step: number): number {
    if (!won) {
      return LOSS_PENALTY;
    }
    const clampedStep = Math.min(4, Math.max(1, Math.floor(step)));
    return SOLO_IMAGE_WIN_DELTAS[clampedStep] ?? 7;
  }

  /**
   * Computes rating delta for Solo Opening mode.
   * Win: Step 1 (0-2s)=+25, Step 2 (2-5s)=+18, Step 3 (5-10s)=+12, Step 4 (10-15s)=+7.
   * Loss / Surrender: -10.
   */
  calculateSoloOpeningDelta(won: boolean, step: number): number {
    if (!won) {
      return LOSS_PENALTY;
    }
    const clampedStep = Math.min(4, Math.max(1, Math.floor(step)));
    return SOLO_OPENING_WIN_DELTAS[clampedStep] ?? 7;
  }

  /**
   * Computes rating delta for Solo Comment Guessing mode (5 stages).
   * Win: Stage 1 (toxic)=+25, Stage 2=+20, Stage 3=+15, Stage 4=+10, Stage 5 (unredacted final chance)=+5.
   * Loss / Surrender: -10.
   */
  calculateSoloCommentDelta(won: boolean, step: number): number {
    if (!won) {
      return LOSS_PENALTY;
    }
    const clampedStep = Math.min(5, Math.max(1, Math.floor(step)));
    return SOLO_COMMENT_WIN_DELTAS[clampedStep] ?? 5;
  }

  /**
   * Computes rating delta for Online Multiplayer final placement.
   * Requires at least 2 players in the finished match (prevents solo lobby farming).
   * - 1st place: +35 (+5 per extra opponent beyond 1, capped at +55)
   * - 2nd place (3+ player lobbies): +15
   * - 3rd place (4+ player lobbies): +5
   * - Last place: -10
   * - Others: 0
   */
  calculateMultiplayerDelta(placement: number, totalPlayers: number): number {
    if (totalPlayers < 2) {
      return 0;
    }
    if (placement === 1) {
      const extraOpponents = Math.max(0, totalPlayers - 2);
      return Math.min(55, 35 + extraOpponents * 5);
    }
    if (placement === totalPlayers) {
      return LOSS_PENALTY;
    }
    if (placement === 2 && totalPlayers >= 3) {
      return 15;
    }
    if (placement === 3 && totalPlayers >= 4) {
      return 5;
    }
    return 0;
  }

  /**
   * Atomically updates a user's rating (clamped >= 0), streak, and game counters
   * in PostgreSQL for a completed solo round, then invalidates the global leaderboard cache.
   */
  async applySoloOutcome(
    userId: string,
    won: boolean,
    ratingDelta: number,
  ): Promise<SoloRatingUpdateResult> {
    const rows = await this.prisma.$queryRaw<AtomicSoloUpdateRow[]>`
      UPDATE "User"
      SET
        "rating" = GREATEST(0, "rating" + ${ratingDelta}),
        "currentStreak" = CASE WHEN ${won} THEN "currentStreak" + 1 ELSE 0 END,
        "maxStreak" = GREATEST("maxStreak", CASE WHEN ${won} THEN "currentStreak" + 1 ELSE 0 END),
        "gamesPlayed" = "gamesPlayed" + 1,
        "gamesWon" = "gamesWon" + CASE WHEN ${won} THEN 1 ELSE 0 END,
        "updatedAt" = NOW()
      WHERE "id" = ${userId}
      RETURNING "rating", "currentStreak", "maxStreak", "gamesPlayed", "gamesWon"
    `;

    const updated = rows[0];
    if (!updated) {
      throw new NotFoundException(`User with ID "${userId}" not found`);
    }

    // Invalidate cached leaderboard without blocking the game response
    void this.invalidateGlobalLeaderboardCache();

    return {
      ratingDelta,
      newRating: updated.rating,
      currentStreak: updated.currentStreak,
      maxStreak: updated.maxStreak,
      gamesPlayed: updated.gamesPlayed,
      gamesWon: updated.gamesWon,
    };
  }

  /**
   * Atomically applies placement-based rating adjustments for all players in a
   * finished multiplayer match (only when totalPlayers >= 2).
   */
  async applyMultiplayerMatchResults(
    sortedPlayers: Array<{ userId: string }>,
  ): Promise<Map<string, MultiplayerRatingUpdateResult>> {
    const results = new Map<string, MultiplayerRatingUpdateResult>();
    const totalPlayers = sortedPlayers.length;

    if (totalPlayers < 2) {
      return results;
    }

    const updates = await this.prisma.$transaction(async (tx) => {
      const updatedEntries: MultiplayerRatingUpdateResult[] = [];
      for (let i = 0; i < totalPlayers; i++) {
        const player = sortedPlayers[i];
        const placement = i + 1;
        const ratingDelta = this.calculateMultiplayerDelta(
          placement,
          totalPlayers,
        );
        const isWinner = placement === 1;

        const rows = await tx.$queryRaw<AtomicMultiplayerUpdateRow[]>`
          UPDATE "User"
          SET
            "rating" = GREATEST(0, "rating" + ${ratingDelta}),
            "gamesPlayed" = "gamesPlayed" + 1,
            "gamesWon" = "gamesWon" + CASE WHEN ${isWinner} THEN 1 ELSE 0 END,
            "updatedAt" = NOW()
          WHERE "id" = ${player.userId}
          RETURNING "id", "rating"
        `;

        const row = rows[0];
        if (row) {
          updatedEntries.push({
            userId: row.id,
            ratingDelta,
            newRating: row.rating,
          });
        }
      }
      return updatedEntries;
    });

    for (const entry of updates) {
      results.set(entry.userId, entry);
    }

    // Invalidate cached leaderboard without blocking match end broadcast
    void this.invalidateGlobalLeaderboardCache();
    return results;
  }

  /**
   * Calculates exact 1-based global rank for a given rating value.
   */
  async getGlobalRankForRating(rating: number): Promise<number> {
    const higherCount = await this.prisma.user.count({
      where: {
        rating: { gt: rating },
      },
    });
    return higherCount + 1;
  }

  /**
   * Invalidates the cached global Top 100 leaderboard in Redis.
   */
  async invalidateGlobalLeaderboardCache(): Promise<void> {
    try {
      await this.redisService.getClient().del(GLOBAL_LEADERBOARD_CACHE_KEY);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Failed to invalidate global leaderboard cache: ${msg}`);
    }
  }
}
