import { Injectable, Logger } from '@nestjs/common';
import { FriendshipStatus } from '@prisma/client';
import { PresenceService } from '../presence/presence.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  getRatingTier,
  GLOBAL_LEADERBOARD_CACHE_KEY,
  GLOBAL_LEADERBOARD_TTL_SECONDS,
  RatingService,
  RatingTier,
} from './rating.service';

export type LeaderboardScope = 'global' | 'friends';

export interface LeaderboardEntry {
  rank: number;
  id: string;
  username: string;
  nickname: string;
  avatarUrl: string | null;
  profileTheme: string;
  badgeTitle: string;
  rating: number;
  tier: RatingTier;
  currentStreak: number;
  maxStreak: number;
  gamesPlayed: number;
  gamesWon: number;
  winRate: number;
  isOnline: boolean;
}

export interface CurrentUserRankSummary {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  rating: number;
  rank: number;
  tier: RatingTier;
  maxStreak: number;
  gamesPlayed: number;
  gamesWon: number;
  winRate: number;
  isInTop100: boolean;
  pointsToTop100: number | null;
}

export interface LeaderboardResponse {
  scope: LeaderboardScope;
  entries: LeaderboardEntry[];
  totalEntries: number;
  currentUser: CurrentUserRankSummary | null;
}

type CachedLeaderboardEntry = Omit<LeaderboardEntry, 'isOnline'>;

const SAFE_LEADERBOARD_USER_SELECT = {
  id: true,
  username: true,
  avatarUrl: true,
  profileTheme: true,
  badgeTitle: true,
  rating: true,
  currentStreak: true,
  maxStreak: true,
  gamesPlayed: true,
  gamesWon: true,
} as const;

const TOP_100_LIMIT = 100;

@Injectable()
export class LeaderboardService {
  private readonly logger = new Logger(LeaderboardService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    private readonly presenceService: PresenceService,
    private readonly ratingService: RatingService,
  ) {}

  async getLeaderboard(
    scope: LeaderboardScope,
    currentUserId?: string,
  ): Promise<LeaderboardResponse> {
    const globalTop100 = await this.getCachedGlobalTop100();

    let baseEntries: CachedLeaderboardEntry[];
    if (scope === 'friends' && currentUserId) {
      baseEntries = await this.getFriendsLeaderboardRows(currentUserId);
    } else {
      baseEntries = globalTop100;
    }

    const entries: LeaderboardEntry[] = baseEntries.map((entry) => ({
      ...entry,
      isOnline: this.presenceService.isOnline(entry.id),
    }));

    const currentUser = currentUserId
      ? await this.buildCurrentUserSummary(currentUserId, globalTop100)
      : null;

    return {
      scope,
      entries,
      totalEntries: entries.length,
      currentUser,
    };
  }

  async getTopByRating(limit = 50): Promise<LeaderboardEntry[]> {
    const capped = Math.min(TOP_100_LIMIT, Math.max(1, limit));
    const globalTop100 = await this.getCachedGlobalTop100();
    return globalTop100.slice(0, capped).map((entry) => ({
      ...entry,
      isOnline: this.presenceService.isOnline(entry.id),
    }));
  }

  async getTopByStreak(limit = 50): Promise<LeaderboardEntry[]> {
    const capped = Math.min(TOP_100_LIMIT, Math.max(1, limit));
    const rows = await this.prisma.user.findMany({
      orderBy: [
        { maxStreak: 'desc' },
        { rating: 'desc' },
        { gamesWon: 'desc' },
        { createdAt: 'asc' },
      ],
      take: capped,
      select: SAFE_LEADERBOARD_USER_SELECT,
    });

    return rows.map((row, idx) => ({
      ...this.mapRowToCachedEntry(row, idx + 1),
      isOnline: this.presenceService.isOnline(row.id),
    }));
  }

  private async getCachedGlobalTop100(): Promise<CachedLeaderboardEntry[]> {
    try {
      const cached = await this.redisService
        .getClient()
        .get(GLOBAL_LEADERBOARD_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as CachedLeaderboardEntry[];
        if (Array.isArray(parsed)) {
          return parsed;
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Failed to read leaderboard Redis cache: ${msg}`);
    }

    const rows = await this.prisma.user.findMany({
      orderBy: [
        { rating: 'desc' },
        { maxStreak: 'desc' },
        { gamesWon: 'desc' },
        { createdAt: 'asc' },
      ],
      take: TOP_100_LIMIT,
      select: SAFE_LEADERBOARD_USER_SELECT,
    });

    const entries = rows.map((row, idx) =>
      this.mapRowToCachedEntry(row, idx + 1),
    );

    try {
      await this.redisService
        .getClient()
        .set(
          GLOBAL_LEADERBOARD_CACHE_KEY,
          JSON.stringify(entries),
          'EX',
          GLOBAL_LEADERBOARD_TTL_SECONDS,
        );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Failed to write leaderboard Redis cache: ${msg}`);
    }

    return entries;
  }

  private async getFriendsLeaderboardRows(
    userId: string,
  ): Promise<CachedLeaderboardEntry[]> {
    const friendships = await this.prisma.friendship.findMany({
      where: {
        status: FriendshipStatus.ACCEPTED,
        OR: [{ requesterId: userId }, { addresseeId: userId }],
      },
      select: {
        requesterId: true,
        addresseeId: true,
      },
    });

    const participantIds = new Set<string>([userId]);
    for (const rel of friendships) {
      participantIds.add(
        rel.requesterId === userId ? rel.addresseeId : rel.requesterId,
      );
    }

    const rows = await this.prisma.user.findMany({
      where: {
        id: { in: Array.from(participantIds) },
      },
      orderBy: [
        { rating: 'desc' },
        { maxStreak: 'desc' },
        { gamesWon: 'desc' },
        { createdAt: 'asc' },
      ],
      take: TOP_100_LIMIT,
      select: SAFE_LEADERBOARD_USER_SELECT,
    });

    return rows.map((row, idx) => this.mapRowToCachedEntry(row, idx + 1));
  }

  private async buildCurrentUserSummary(
    userId: string,
    globalTop100: CachedLeaderboardEntry[],
  ): Promise<CurrentUserRankSummary | null> {
    const me = await this.prisma.user.findUnique({
      where: { id: userId },
      select: SAFE_LEADERBOARD_USER_SELECT,
    });

    if (!me) {
      return null;
    }

    const rank = await this.ratingService.getGlobalRankForRating(me.rating);
    const tier = getRatingTier(me.rating);
    const isInTop100 = rank <= TOP_100_LIMIT;

    let pointsToTop100: number | null = null;
    if (!isInTop100 && globalTop100.length >= TOP_100_LIMIT) {
      const hundredthRating = globalTop100[TOP_100_LIMIT - 1].rating;
      pointsToTop100 = Math.max(1, hundredthRating - me.rating + 1);
    }

    const winRate =
      me.gamesPlayed > 0 ? Math.round((me.gamesWon / me.gamesPlayed) * 100) : 0;

    return {
      id: me.id,
      nickname: me.username,
      avatarUrl: me.avatarUrl,
      rating: me.rating,
      rank,
      tier,
      maxStreak: me.maxStreak,
      gamesPlayed: me.gamesPlayed,
      gamesWon: me.gamesWon,
      winRate,
      isInTop100,
      pointsToTop100,
    };
  }

  private mapRowToCachedEntry(
    row: {
      id: string;
      username: string;
      avatarUrl: string | null;
      profileTheme: string;
      badgeTitle: string;
      rating: number;
      currentStreak: number;
      maxStreak: number;
      gamesPlayed: number;
      gamesWon: number;
    },
    rank: number,
  ): CachedLeaderboardEntry {
    const winRate =
      row.gamesPlayed > 0
        ? Math.round((row.gamesWon / row.gamesPlayed) * 100)
        : 0;

    return {
      rank,
      id: row.id,
      username: row.username,
      nickname: row.username,
      avatarUrl: row.avatarUrl,
      profileTheme: row.profileTheme,
      badgeTitle: row.badgeTitle,
      rating: row.rating,
      tier: getRatingTier(row.rating),
      currentStreak: row.currentStreak,
      maxStreak: row.maxStreak,
      gamesPlayed: row.gamesPlayed,
      gamesWon: row.gamesWon,
      winRate,
    };
  }
}
