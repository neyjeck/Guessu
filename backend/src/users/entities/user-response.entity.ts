import { Card, Prisma, Role, User } from '@prisma/client';
import { Exclude } from 'class-transformer';
import type { RatingTier } from '../../leaderboard/rating.service';

export interface ProfileShowcaseCardItem {
  slot: number;
  userCardId: number;
  count: number;
  obtainedAt: Date;
  card: Card;
}

export class UserResponseEntity implements User {
  id!: string;
  username!: string;
  nickname!: string;
  email!: string;

  @Exclude()
  passwordHash!: string | null;

  @Exclude()
  googleId!: string | null;

  isEmailVerified!: boolean;
  role!: Role;
  avatarUrl!: string | null;
  bio!: string | null;
  favoriteAnime!: Prisma.JsonValue | null;
  favoriteCharacters!: Prisma.JsonValue | null;
  showcaseCards!: ProfileShowcaseCardItem[];
  theme!: string;
  profileTheme!: string;
  badgeTitle!: string;
  isPublicProfile!: boolean;
  showStats!: boolean;
  showFavorites!: boolean;
  gamesPlayed!: number;
  gamesWon!: number;
  rating!: number;
  rank?: number;
  tier?: RatingTier;
  currentStreak!: number;
  maxStreak!: number;

  @Exclude()
  retroPacksGranted!: boolean;

  createdAt!: Date;
  updatedAt!: Date;

  constructor(partial: Partial<UserResponseEntity>) {
    Object.assign(this, partial);
    this.nickname = partial.username ?? this.username;
    this.bio = partial.bio ?? null;
    this.theme = partial.theme || 'midnight';
    this.isPublicProfile = partial.isPublicProfile ?? true;
    this.showStats = partial.showStats ?? true;
    this.showFavorites = partial.showFavorites ?? true;
    this.gamesPlayed = partial.gamesPlayed ?? 0;
    this.gamesWon = partial.gamesWon ?? 0;
    this.favoriteAnime = [];
    this.favoriteCharacters = [];
    this.showcaseCards = Array.isArray(partial.showcaseCards)
      ? partial.showcaseCards
      : [];
  }
}
