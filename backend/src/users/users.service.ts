import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FriendshipStatus, Prisma, User } from '@prisma/client';
import {
  getRatingTier,
  RatingService,
  RatingTier,
} from '../leaderboard/rating.service';
import { PresenceService } from '../presence/presence.service';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateProfileDto } from './dto/update-profile.dto';
import {
  FavoriteAnimeItem,
  FavoriteCharacterItem,
} from './entities/user-response.entity';

export type ProfileFriendshipStatus =
  | 'SELF'
  | 'NONE'
  | 'PENDING_OUTGOING'
  | 'PENDING_INCOMING'
  | 'ACCEPTED';

export interface EnrichedFavoriteAnimeItem {
  id: string;
  title: string;
  titleUk: string | null;
  titleEn: string | null;
  titleRu: string | null;
  titleRomaji: string | null;
  coverUrl: string | null;
}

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
  favoriteAnime: EnrichedFavoriteAnimeItem[];
  favoriteCharacters: FavoriteCharacterItem[];
}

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
    const rank = await this.ratingService.getGlobalRankForRating(user.rating);
    const tier = getRatingTier(user.rating);
    return {
      ...user,
      rank,
      tier,
    };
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
      return user;
    }

    if (!user.isPublicProfile) {
      throw new ForbiddenException('This user profile is private.');
    }

    return {
      ...user,
      rating: user.showStats ? user.rating : 0,
      currentStreak: user.showStats ? user.currentStreak : 0,
      maxStreak: user.showStats ? user.maxStreak : 0,
      gamesPlayed: user.showStats ? user.gamesPlayed : 0,
      gamesWon: user.showStats ? user.gamesWon : 0,
      favoriteAnime: user.showFavorites ? user.favoriteAnime : [],
      favoriteCharacters: user.showFavorites ? user.favoriteCharacters : [],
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
      };
    }

    const canViewStats = isSelf || isFriend || user.showStats;
    const canViewFavorites = isSelf || isFriend || user.showFavorites;

    const rawFavAnime = Array.isArray(user.favoriteAnime)
      ? (user.favoriteAnime as unknown as FavoriteAnimeItem[])
      : [];
    const rawFavChars = Array.isArray(user.favoriteCharacters)
      ? (user.favoriteCharacters as unknown as FavoriteCharacterItem[])
      : [];

    let enrichedFavoriteAnime: EnrichedFavoriteAnimeItem[] = [];
    if (canViewFavorites && rawFavAnime.length > 0) {
      const numericIds = rawFavAnime
        .map((item) => Number.parseInt(String(item.id), 10))
        .filter((n) => Number.isInteger(n) && n > 0);

      const animeRows =
        numericIds.length > 0
          ? await this.prisma.anime.findMany({
              where: { id: { in: numericIds } },
              select: {
                id: true,
                titleUk: true,
                titleEn: true,
                titleRu: true,
                titleRomaji: true,
                coverUrl: true,
              },
            })
          : [];

      const animeMap = new Map(animeRows.map((row) => [String(row.id), row]));

      enrichedFavoriteAnime = rawFavAnime.map((item) => {
        const dbRow = animeMap.get(String(item.id));
        return {
          id: String(item.id),
          title: item.title,
          titleUk: dbRow?.titleUk ?? null,
          titleEn: dbRow?.titleEn ?? null,
          titleRu: dbRow?.titleRu ?? null,
          titleRomaji: dbRow?.titleRomaji ?? null,
          coverUrl: dbRow?.coverUrl ?? item.coverUrl ?? null,
        };
      });
    }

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
      favoriteAnime: canViewFavorites ? enrichedFavoriteAnime : [],
      favoriteCharacters: canViewFavorites ? rawFavChars : [],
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

    if (dto.favoriteAnime !== undefined) {
      if (dto.favoriteAnime.length > 5) {
        throw new BadRequestException(
          'You can select at most 5 favorite anime.',
        );
      }
      const dedupedAnime = dto.favoriteAnime
        .filter(
          (item, index, arr) =>
            arr.findIndex((other) => other.id === item.id) === index,
        )
        .slice(0, 5)
        .map((item) => ({
          id: String(item.id),
          title: item.title.trim(),
          coverUrl: item.coverUrl.trim(),
        }));
      data.favoriteAnime = dedupedAnime as unknown as Prisma.InputJsonValue;
    }

    if (dto.favoriteCharacters !== undefined) {
      if (dto.favoriteCharacters.length > 5) {
        throw new BadRequestException(
          'You can select at most 5 favorite characters.',
        );
      }
      const dedupedChars = dto.favoriteCharacters
        .filter(
          (item, index, arr) =>
            arr.findIndex((other) => other.id === item.id) === index,
        )
        .slice(0, 5)
        .map((item) => ({
          id: Number(item.id),
          name: item.name.trim(),
          imageUrl: item.imageUrl.trim(),
          ...(item.animeTitle ? { animeTitle: item.animeTitle.trim() } : {}),
        }));
      data.favoriteCharacters =
        dedupedChars as unknown as Prisma.InputJsonValue;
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
