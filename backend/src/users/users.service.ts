import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FriendshipStatus, Prisma, User } from '@prisma/client';
import { MAX_SHOWCASE_SLOTS } from '../cards/cards.constants';
import {
  getRatingTier,
  RatingService,
  RatingTier,
} from '../leaderboard/rating.service';
import { PresenceService } from '../presence/presence.service';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UpdateShowcaseDto } from './dto/update-showcase.dto';
import { ProfileShowcaseCardItem } from './entities/user-response.entity';

export type ProfileFriendshipStatus =
  | 'SELF'
  | 'NONE'
  | 'PENDING_OUTGOING'
  | 'PENDING_INCOMING'
  | 'ACCEPTED';

export interface UserPublicProfileView {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  bio: string | null;
  badgeTitle: string;
  rating: number;
  rank: number;
  tier: RatingTier;
  createdAt: Date;
  isOnline: boolean;
  friendshipStatus: ProfileFriendshipStatus;
  friendRequestId: string | null;
  isPrivate: boolean;
  showStats: boolean;
  showFavorites: boolean;
  stats: {
    rating: number;
    rank: number;
    tier: RatingTier;
    currentStreak: number;
    maxStreak: number;
    gamesPlayed: number;
    gamesWon: number;
  } | null;
  favoriteAnime: never[];
  favoriteCharacters: never[];
  showcaseCards: ProfileShowcaseCardItem[];
}

const SHOWCASE_CARD_SELECT = {
  slot: true,
  userCardId: true,
  userCard: {
    select: {
      count: true,
      obtainedAt: true,
      card: {
        select: {
          id: true,
          type: true,
          rarity: true,
          externalId: true,
          animeId: true,
          nameEn: true,
          nameRu: true,
          nameUk: true,
          animeNameEn: true,
          animeNameRu: true,
          animeNameUk: true,
          imageUrl: true,
          popularity: true,
        },
      },
    },
  },
} as const;

const SAFE_ME_SELECT = {
  id: true,
  username: true,
  email: true,
  isEmailVerified: true,
  role: true,
  avatarUrl: true,
  bio: true,
  favoriteAnime: true,
  favoriteCharacters: true,
  theme: true,
  profileTheme: true,
  badgeTitle: true,
  isPublicProfile: true,
  showStats: true,
  showFavorites: true,
  gamesPlayed: true,
  gamesWon: true,
  rating: true,
  currentStreak: true,
  maxStreak: true,
  createdAt: true,
  updatedAt: true,
} as const;

const SAFE_PUBLIC_PROFILE_SELECT = {
  id: true,
  username: true,
  avatarUrl: true,
  bio: true,
  favoriteAnime: true,
  favoriteCharacters: true,
  badgeTitle: true,
  isPublicProfile: true,
  showStats: true,
  showFavorites: true,
  gamesPlayed: true,
  gamesWon: true,
  rating: true,
  currentStreak: true,
  maxStreak: true,
  createdAt: true,
} as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly presenceService: PresenceService,
    private readonly ratingService: RatingService,
  ) {}

  async findById(id: string): Promise<User> {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) {
      throw new NotFoundException(`User with ID "${id}" not found`);
    }
    return user;
  }

  async findMeWithRank(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: SAFE_ME_SELECT,
    });
    if (!user) {
      throw new NotFoundException(`User with ID "${id}" not found`);
    }
    const [rank, showcaseCards] = await Promise.all([
      this.ratingService.getGlobalRankForRating(user.rating),
      this.getProfileShowcaseCards(id),
    ]);
    const tier = getRatingTier(user.rating);
    return {
      ...user,
      favoriteAnime: [],
      favoriteCharacters: [],
      showcaseCards,
      rank,
      tier,
    };
  }

  async getProfileShowcaseCards(
    userId: string,
  ): Promise<ProfileShowcaseCardItem[]> {
    const rows = await this.prisma.userProfileCard.findMany({
      where: {
        userId,
        userCard: {
          userId,
          count: { gt: 0 },
        },
      },
      orderBy: { slot: 'asc' },
      select: SHOWCASE_CARD_SELECT,
    });

    return rows.map((row) => ({
      slot: row.slot,
      userCardId: row.userCardId,
      count: row.userCard.count,
      obtainedAt: row.userCard.obtainedAt,
      card: row.userCard.card,
    }));
  }

  /**
   * Atomically replaces the authenticated user's profile showcase slots (max 6, slots 1..6).
   * Strictly verifies that every `userCardId` belongs to `userId` and has `count > 0`.
   */
  async updateProfileShowcase(
    userId: string,
    dto: UpdateShowcaseDto,
  ): Promise<ProfileShowcaseCardItem[]> {
    const slots = dto.slots ?? [];
    if (slots.length > MAX_SHOWCASE_SLOTS) {
      throw new BadRequestException(
        `You can showcase at most ${MAX_SHOWCASE_SLOTS} cards.`,
      );
    }

    const seenSlots = new Set<number>();
    const seenUserCardIds = new Set<number>();

    for (const entry of slots) {
      if (
        !Number.isInteger(entry.slot) ||
        entry.slot < 1 ||
        entry.slot > MAX_SHOWCASE_SLOTS
      ) {
        throw new BadRequestException(
          `Showcase slot must be an integer between 1 and ${MAX_SHOWCASE_SLOTS}.`,
        );
      }
      if (!Number.isInteger(entry.userCardId) || entry.userCardId < 1) {
        throw new BadRequestException('Invalid userCardId in showcase slots.');
      }
      if (seenSlots.has(entry.slot)) {
        throw new BadRequestException(
          `Duplicate showcase slot ${entry.slot} is not allowed.`,
        );
      }
      if (seenUserCardIds.has(entry.userCardId)) {
        throw new BadRequestException(
          'The same owned card cannot be assigned to multiple showcase slots.',
        );
      }
      seenSlots.add(entry.slot);
      seenUserCardIds.add(entry.userCardId);
    }

    const requestedUserCardIds = Array.from(seenUserCardIds);

    return this.prisma.$transaction(async (tx) => {
      if (requestedUserCardIds.length > 0) {
        const ownedCards = await tx.userCard.findMany({
          where: {
            id: { in: requestedUserCardIds },
            userId,
            count: { gt: 0 },
          },
          select: { id: true },
        });

        if (ownedCards.length !== requestedUserCardIds.length) {
          throw new ForbiddenException(
            'You can only showcase cards that you currently own.',
          );
        }
      }

      await tx.userProfileCard.deleteMany({
        where: { userId },
      });

      if (slots.length > 0) {
        await tx.userProfileCard.createMany({
          data: slots.map((entry) => ({
            userId,
            slot: entry.slot,
            userCardId: entry.userCardId,
          })),
        });
      }

      const updatedRows = await tx.userProfileCard.findMany({
        where: {
          userId,
          userCard: {
            userId,
            count: { gt: 0 },
          },
        },
        orderBy: { slot: 'asc' },
        select: SHOWCASE_CARD_SELECT,
      });

      return updatedRows.map((row) => ({
        slot: row.slot,
        userCardId: row.userCardId,
        count: row.userCard.count,
        obtainedAt: row.userCard.obtainedAt,
        card: row.userCard.card,
      }));
    });
  }

  async findPublicProfileById(id: string, requesterId?: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: SAFE_PUBLIC_PROFILE_SELECT,
    });
    if (!user) {
      throw new NotFoundException(`User with ID "${id}" not found`);
    }
    if (requesterId && requesterId === user.id) {
      const showcaseCards = await this.getProfileShowcaseCards(user.id);
      return {
        ...user,
        favoriteAnime: [],
        favoriteCharacters: [],
        showcaseCards,
      };
    }

    if (!user.isPublicProfile) {
      throw new ForbiddenException('This user profile is private.');
    }

    const showcaseCards = user.showFavorites
      ? await this.getProfileShowcaseCards(user.id)
      : [];

    return {
      ...user,
      rating: user.showStats ? user.rating : 0,
      currentStreak: user.showStats ? user.currentStreak : 0,
      maxStreak: user.showStats ? user.maxStreak : 0,
      gamesPlayed: user.showStats ? user.gamesPlayed : 0,
      gamesWon: user.showStats ? user.gamesWon : 0,
      favoriteAnime: [],
      favoriteCharacters: [],
      showcaseCards,
    };
  }

  async getPublicOrFriendProfile(
    targetUserId: string,
    requesterId?: string,
  ): Promise<UserPublicProfileView> {
    const user = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: SAFE_PUBLIC_PROFILE_SELECT,
    });
    if (!user) {
      throw new NotFoundException(`User with ID "${targetUserId}" not found`);
    }

    const isSelf = Boolean(requesterId && requesterId === user.id);
    const [rank, rel] = await Promise.all([
      this.ratingService.getGlobalRankForRating(user.rating),
      requesterId && !isSelf
        ? this.prisma.friendship.findFirst({
            where: {
              OR: [
                { requesterId, addresseeId: user.id },
                { requesterId: user.id, addresseeId: requesterId },
              ],
            },
          })
        : Promise.resolve(null),
    ]);
    const tier = getRatingTier(user.rating);

    let friendshipStatus: ProfileFriendshipStatus = isSelf ? 'SELF' : 'NONE';
    let friendRequestId: string | null = null;

    if (rel) {
      friendRequestId = rel.id;
      if (rel.status === FriendshipStatus.ACCEPTED) {
        friendshipStatus = 'ACCEPTED';
      } else if (rel.requesterId === requesterId) {
        friendshipStatus = 'PENDING_OUTGOING';
      } else {
        friendshipStatus = 'PENDING_INCOMING';
      }
    }

    const isFriend = friendshipStatus === 'ACCEPTED';
    const isOnline = this.presenceService.isOnline(user.id);

    if (!user.isPublicProfile && !isSelf && !isFriend) {
      return {
        id: user.id,
        nickname: user.username,
        avatarUrl: user.avatarUrl,
        bio: null,
        badgeTitle: user.badgeTitle,
        rating: user.rating,
        rank,
        tier,
        createdAt: user.createdAt,
        isOnline,
        friendshipStatus,
        friendRequestId,
        isPrivate: true,
        showStats: false,
        showFavorites: false,
        stats: null,
        favoriteAnime: [],
        favoriteCharacters: [],
        showcaseCards: [],
      };
    }

    const canViewStats = isSelf || isFriend || user.showStats;
    const canViewFavorites = isSelf || isFriend || user.showFavorites;

    const showcaseCards = canViewFavorites
      ? await this.getProfileShowcaseCards(user.id)
      : [];

    return {
      id: user.id,
      nickname: user.username,
      avatarUrl: user.avatarUrl,
      bio: user.bio ?? null,
      badgeTitle: user.badgeTitle,
      rating: user.rating,
      rank,
      tier,
      createdAt: user.createdAt,
      isOnline,
      friendshipStatus,
      friendRequestId,
      isPrivate: false,
      showStats: canViewStats,
      showFavorites: canViewFavorites,
      stats: canViewStats
        ? {
            rating: user.rating,
            rank,
            tier,
            currentStreak: user.currentStreak,
            maxStreak: user.maxStreak,
            gamesPlayed: user.gamesPlayed,
            gamesWon: user.gamesWon,
          }
        : null,
      favoriteAnime: [],
      favoriteCharacters: [],
      showcaseCards,
    };
  }

  async findByUsername(username: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { username } });
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });
  }

  async findByLogin(login: string): Promise<User | null> {
    const trimmed = login.trim();
    const lowered = trimmed.toLowerCase();
    return this.prisma.user.findFirst({
      where: {
        OR: [{ username: trimmed }, { email: lowered }],
      },
    });
  }

  async updateMyProfile(id: string, dto: UpdateProfileDto): Promise<User> {
    const currentUser = await this.findById(id);
    const data: Prisma.UserUpdateInput = {};

    const nextNickname = (dto.nickname ?? dto.username)?.trim();
    if (nextNickname !== undefined) {
      if (nextNickname.length < 3 || nextNickname.length > 24) {
        throw new BadRequestException(
          'Nickname must be between 3 and 24 characters.',
        );
      }

      if (nextNickname !== currentUser.username) {
        const existing = await this.prisma.user.findFirst({
          where: {
            username: { equals: nextNickname, mode: 'insensitive' },
            NOT: { id },
          },
        });
        if (existing) {
          throw new ConflictException('This nickname is already taken.');
        }
        data.username = nextNickname;
      }
    }

    if (dto.bio !== undefined) {
      const cleanedBio = dto.bio === null ? null : dto.bio.trim();
      if (cleanedBio && cleanedBio.length > 250) {
        throw new BadRequestException('Bio cannot exceed 250 characters.');
      }
      data.bio = cleanedBio || null;
    }

    if (dto.avatarUrl !== undefined) {
      const cleanedAvatar =
        dto.avatarUrl === null ? null : dto.avatarUrl.trim();
      if (cleanedAvatar) {
        const isLocalUpload = cleanedAvatar.startsWith('/uploads/avatars/');
        const isHttpUrl = /^https?:\/\/.+/i.test(cleanedAvatar);
        if (!isLocalUpload && !isHttpUrl) {
          throw new BadRequestException(
            'Avatar URL must be a valid HTTP/HTTPS URL or an uploaded image path.',
          );
        }
        data.avatarUrl = cleanedAvatar;
      } else {
        data.avatarUrl = null;
      }
    }

    if (dto.theme !== undefined) {
      data.theme = dto.theme;
    }

    if (dto.isPublicProfile !== undefined) {
      data.isPublicProfile = dto.isPublicProfile;
    }

    if (dto.showStats !== undefined) {
      data.showStats = dto.showStats;
    }

    if (dto.showFavorites !== undefined) {
      data.showFavorites = dto.showFavorites;
    }

    if (dto.profileTheme !== undefined) {
      data.profileTheme = dto.profileTheme;
    }

    if (dto.badgeTitle !== undefined) {
      data.badgeTitle = dto.badgeTitle;
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data,
    });

    if (
      data.username !== undefined ||
      data.avatarUrl !== undefined ||
      data.badgeTitle !== undefined
    ) {
      await this.ratingService.invalidateGlobalLeaderboardCache();
    }

    return updated;
  }

  async updateAvatarUrl(id: string, avatarUrl: string): Promise<User> {
    await this.findById(id);
    const updated = await this.prisma.user.update({
      where: { id },
      data: { avatarUrl },
    });
    await this.ratingService.invalidateGlobalLeaderboardCache();
    return updated;
  }

  async updateCustomization(
    id: string,
    dto: UpdateProfileDto,
  ): Promise<User> {
    return this.updateMyProfile(id, dto);
  }

  async recordGameOutcome(
    id: string,
    won: boolean,
    ratingDelta: number,
  ): Promise<User> {
    await this.ratingService.applySoloOutcome(id, won, ratingDelta);
    return this.findById(id);
  }
}
