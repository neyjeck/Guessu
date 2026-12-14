import {
  BadRequestException,
  ForbiddenException,
  ValidationPipe,
} from '@nestjs/common';
import { CardRarity, CardType } from '@prisma/client';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UsersService } from './users.service';

describe('UsersService (Profile Showcase Ownership & Legacy Pinning Removal)', () => {
  const sampleCard1 = {
    id: 1,
    type: CardType.ANIME,
    rarity: CardRarity.SSS,
    externalId: 16498,
    animeId: 101,
    nameEn: 'Attack on Titan',
    nameRu: 'Атака титанов',
    nameUk: 'Атака титанів',
    animeNameEn: 'Attack on Titan',
    animeNameRu: 'Атака титанов',
    animeNameUk: 'Атака титанів',
    imageUrl: 'https://example.com/aot.jpg',
    popularity: 500000,
  };

  it('rejects legacy favoriteAnime and favoriteCharacters payloads via ValidationPipe', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    });

    await expect(
      pipe.transform(
        {
          bio: 'Hello',
          favoriteAnime: [{ id: '1', title: 'Naruto', coverUrl: 'x' }],
        },
        { type: 'body', metatype: UpdateProfileDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          favoriteCharacters: [{ id: 1, name: 'Levi', imageUrl: 'x' }],
        },
        { type: 'body', metatype: UpdateProfileDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects unowned userCardId in updateProfileShowcase with ForbiddenException without altering existing slots', async () => {
    const tx = {
      userCard: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      userProfileCard: {
        deleteMany: jest.fn(),
        createMany: jest.fn(),
        findMany: jest.fn(),
      },
    };
    const prisma = {
      $transaction: jest.fn(async <T>(cb: (client: typeof tx) => Promise<T>) =>
        cb(tx),
      ),
    };

    const service = new UsersService(
      prisma as never,
      { isOnline: jest.fn(() => false) } as never,
      { getGlobalRankForRating: jest.fn(async () => 1) } as never,
    );

    await expect(
      service.updateProfileShowcase('user-1', {
        slots: [{ slot: 1, userCardId: 999 }],
      }),
    ).rejects.toThrow(ForbiddenException);

    expect(tx.userProfileCard.deleteMany).not.toHaveBeenCalled();
    expect(tx.userProfileCard.createMany).not.toHaveBeenCalled();
  });

  it('validates duplicate slots, duplicate cards, and replaces owned showcase slots atomically', async () => {
    const tx = {
      userCard: {
        findMany: jest.fn().mockResolvedValue([{ id: 42 }]),
      },
      userProfileCard: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn().mockResolvedValue([
          {
            slot: 2,
            userCardId: 42,
            userCard: {
              count: 3,
              obtainedAt: new Date('2026-12-14T18:00:00Z'),
              card: sampleCard1,
            },
          },
        ]),
      },
    };
    const prisma = {
      $transaction: jest.fn(async <T>(cb: (client: typeof tx) => Promise<T>) =>
        cb(tx),
      ),
    };

    const service = new UsersService(
      prisma as never,
      { isOnline: jest.fn(() => false) } as never,
      { getGlobalRankForRating: jest.fn(async () => 1) } as never,
    );

    await expect(
      service.updateProfileShowcase('user-1', {
        slots: [
          { slot: 1, userCardId: 42 },
          { slot: 1, userCardId: 43 },
        ],
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateProfileShowcase('user-1', {
        slots: [
          { slot: 1, userCardId: 42 },
          { slot: 2, userCardId: 42 },
        ],
      }),
    ).rejects.toThrow(BadRequestException);

    const updated = await service.updateProfileShowcase('user-1', {
      slots: [{ slot: 2, userCardId: 42 }],
    });

    expect(tx.userProfileCard.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(tx.userProfileCard.createMany).toHaveBeenCalledWith({
      data: [{ userId: 'user-1', slot: 2, userCardId: 42 }],
    });
    expect(updated).toEqual([
      {
        slot: 2,
        userCardId: 42,
        count: 3,
        obtainedAt: new Date('2026-12-14T18:00:00Z'),
        card: sampleCard1,
      },
    ]);
  });

  it('includes showcaseCards ordered by slot ASC on own-profile and public profile responses', async () => {
    const showcaseRow = {
      slot: 1,
      userCardId: 42,
      userCard: {
        count: 2,
        obtainedAt: new Date('2026-12-14T18:00:00Z'),
        card: sampleCard1,
      },
    };

    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user-1',
          username: 'kaory',
          email: 'kaory@example.com',
          isEmailVerified: true,
          role: 'USER',
          avatarUrl: null,
          bio: 'Bio',
          favoriteAnime: [{ id: '1', title: 'Legacy', coverUrl: 'x' }],
          favoriteCharacters: [{ id: 1, name: 'LegacyChar', imageUrl: 'x' }],
          theme: 'midnight',
          profileTheme: 'default',
          badgeTitle: 'Rookie Guesser',
          isPublicProfile: true,
          showStats: true,
          showFavorites: true,
          gamesPlayed: 10,
          gamesWon: 8,
          rating: 1200,
          currentStreak: 3,
          maxStreak: 5,
          createdAt: new Date('2026-01-01T00:00:00Z'),
          updatedAt: new Date('2026-12-14T00:00:00Z'),
        }),
      },
      friendship: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      userProfileCard: {
        findMany: jest.fn().mockResolvedValue([showcaseRow]),
      },
    };

    const service = new UsersService(
      prisma as never,
      { isOnline: jest.fn(() => true) } as never,
      { getGlobalRankForRating: jest.fn(async () => 4) } as never,
    );

    const me = await service.findMeWithRank('user-1');
    expect(me.showcaseCards).toHaveLength(1);
    expect(me.showcaseCards[0].card.nameEn).toBe('Attack on Titan');
    expect(me.showcaseCards[0].count).toBe(2);
    expect(me.favoriteAnime).toEqual([]);
    expect(me.favoriteCharacters).toEqual([]);

    const pub = await service.getPublicOrFriendProfile('user-1', 'viewer-2');
    expect(pub.showcaseCards).toHaveLength(1);
    expect(pub.showcaseCards[0].slot).toBe(1);
    expect(pub.showcaseCards[0].card.rarity).toBe(CardRarity.SSS);
    expect(pub.favoriteAnime).toEqual([]);
    expect(pub.favoriteCharacters).toEqual([]);
  });
});
