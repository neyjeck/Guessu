import * as crypto from 'crypto';
import { BadRequestException } from '@nestjs/common';
import { Card, CardRarity, CardType, PackTier } from '@prisma/client';
import { CardsPoolService } from './cards-pool.service';
import {
  CARD_RARITY_ORDER,
  PACK_PROBABILITY_TOTAL_BP,
  PACK_SLOT_PROBABILITIES,
} from './cards.constants';
import { InventoryService } from './inventory.service';
import { PackDropService } from './pack-drop.service';

function makeMockCard(overrides: Partial<Card> & { id: number }): Card {
  return {
    type: CardType.ANIME,
    rarity: CardRarity.A,
    externalId: overrides.id * 100,
    animeId: overrides.id,
    nameEn: `Card ${overrides.id}`,
    nameRu: `Карта ${overrides.id}`,
    nameUk: `Картка ${overrides.id}`,
    animeNameEn: `Anime ${overrides.id}`,
    animeNameRu: `Аниме ${overrides.id}`,
    animeNameUk: `Аніме ${overrides.id}`,
    imageUrl: `https://example.com/card-${overrides.id}.jpg`,
    popularity: 10000 - overrides.id,
    ...overrides,
  };
}

function createInMemoryRedisMock() {
  const kv = new Map<string, string>();
  const sets = new Map<string, Set<string>>();

  const execOp = (op: () => unknown) => op;

  const client = {
    exists: jest.fn(async (key: string) =>
      kv.has(key) || sets.has(key) ? 1 : 0,
    ),
    get: jest.fn(async (key: string) => kv.get(key) ?? null),
    set: jest.fn(
      async (
        key: string,
        val: string,
        ...args: Array<string | number>
      ): Promise<'OK' | null> => {
        const hasNx = args.includes('NX');
        if (hasNx && kv.has(key)) {
          return null;
        }
        kv.set(key, val);
        return 'OK';
      },
    ),
    del: jest.fn(async (...keys: string[]) => {
      let deleted = 0;
      for (const k of keys) {
        if (kv.delete(k) || sets.delete(k)) deleted += 1;
      }
      return deleted;
    }),
    srandmember: jest.fn(async (key: string) => {
      const s = sets.get(key);
      if (!s || s.size === 0) return null;
      return Array.from(s)[0];
    }),
    pipeline: jest.fn(() => {
      const ops: Array<() => unknown> = [];
      const pipe = {
        sadd: (key: string, ...members: string[]) => {
          ops.push(
            execOp(() => {
              let s = sets.get(key);
              if (!s) {
                s = new Set<string>();
                sets.set(key, s);
              }
              for (const m of members) s.add(m);
            }),
          );
          return pipe;
        },
        rename: (from: string, to: string) => {
          ops.push(
            execOp(() => {
              const s = sets.get(from);
              if (s) {
                sets.set(to, new Set(s));
                sets.delete(from);
              }
            }),
          );
          return pipe;
        },
        del: (key: string) => {
          ops.push(
            execOp(() => {
              kv.delete(key);
              sets.delete(key);
            }),
          );
          return pipe;
        },
        set: (key: string, val: string) => {
          ops.push(
            execOp(() => {
              kv.set(key, val);
            }),
          );
          return pipe;
        },
        exec: async () => ops.map((fn) => [null, fn()]),
      };
      return pipe;
    }),
  };

  return {
    kv,
    sets,
    client,
    service: { getClient: () => client },
  };
}

describe('CardsPoolService', () => {
  it('lazily hydrates Redis sets with only numeric card IDs and falls back to nearest lower non-empty rarity', async () => {
    const redis = createInMemoryRedisMock();
    const prisma = {
      card: {
        findMany: jest.fn().mockResolvedValue([
          { id: 10, type: CardType.ANIME, rarity: CardRarity.E },
          { id: 20, type: CardType.ANIME, rarity: CardRarity.S },
          { id: 30, type: CardType.CHARACTER, rarity: CardRarity.SSS },
        ]),
      },
    };

    const poolService = new CardsPoolService(
      prisma as never,
      redis.service as never,
    );

    // ANIME:SSS and ANIME:SS are empty -> must fall back to nearest lower non-empty rarity (ANIME:S -> 20)
    const picked = await poolService.pickRandomCardId(
      CardType.ANIME,
      CardRarity.SSS,
    );
    expect(picked).toBe(20);
    expect(prisma.card.findMany).toHaveBeenCalledTimes(1);
    expect(
      redis.sets.get(CardsPoolService.buildPoolKey(CardType.ANIME, CardRarity.S)),
    ).toEqual(new Set(['20']));
    expect(
      redis.sets.get(
        CardsPoolService.buildPoolKey(CardType.CHARACTER, CardRarity.SSS),
      ),
    ).toEqual(new Set(['30']));

    // Subsequent call uses hydrated Redis set without hitting PostgreSQL
    const pickedChar = await poolService.pickRandomCardId(
      CardType.CHARACTER,
      CardRarity.SSS,
    );
    expect(pickedChar).toBe(30);
    expect(prisma.card.findMany).toHaveBeenCalledTimes(1);
  });
});

describe('PackDropService', () => {
  it('enforces exact mutually-exclusive roll boundaries across 0..999', () => {
    const redis = createInMemoryRedisMock();
    const service = new PackDropService({} as never, redis.service as never);

    expect(service.resolveTierFromRoll(0)).toBe(PackTier.JADE);
    expect(service.resolveTierFromRoll(3)).toBe(PackTier.JADE);
    expect(service.resolveTierFromRoll(4)).toBe(PackTier.DIAMOND);
    expect(service.resolveTierFromRoll(13)).toBe(PackTier.DIAMOND);
    expect(service.resolveTierFromRoll(14)).toBe(PackTier.GOLD);
    expect(service.resolveTierFromRoll(53)).toBe(PackTier.GOLD);
    expect(service.resolveTierFromRoll(54)).toBe(PackTier.SILVER);
    expect(service.resolveTierFromRoll(153)).toBe(PackTier.SILVER);
    expect(service.resolveTierFromRoll(154)).toBe(PackTier.COMMON);
    expect(service.resolveTierFromRoll(353)).toBe(PackTier.COMMON);
    expect(service.resolveTierFromRoll(354)).toBeNull();
    expect(service.resolveTierFromRoll(999)).toBeNull();
  });

  it('prevents duplicate drops per round via Redis NX lock and safely skips guests', async () => {
    const redis = createInMemoryRedisMock();
    const prisma = {
      userPack: {
        upsert: jest.fn().mockResolvedValue({}),
      },
    };
    const service = new PackDropService(prisma as never, redis.service as never);

    // Guests / unauthenticated players are safely skipped with zero Redis/DB calls
    expect(await service.rollAndAward(null, 'mp:ROOM1:tok1')).toBeNull();
    expect(await service.rollAndAward(undefined, 'mp:ROOM1:tok1')).toBeNull();
    expect(await service.rollAndAward('', 'mp:ROOM1:tok1')).toBeNull();
    expect(await service.rollAndAward('guest:abc', 'mp:ROOM1:tok1')).toBeNull();
    expect(redis.client.set).not.toHaveBeenCalled();
    expect(prisma.userPack.upsert).not.toHaveBeenCalled();

    // Force JADE (roll=1) and CHARACTER (roll=1)
    const randomSpy = jest
      .spyOn(crypto, 'randomInt')
      .mockReturnValueOnce(1 as never)
      .mockReturnValueOnce(1 as never);

    try {
      const first = await service.rollAndAward('user-1', 'solo:clues:sess-1');
      expect(first).toEqual({
        tier: PackTier.JADE,
        packType: CardType.CHARACTER,
      });
      expect(redis.client.set).toHaveBeenCalledWith(
        'pack_drop:solo:clues:sess-1:user-1',
        '1',
        'EX',
        3600,
        'NX',
      );
      expect(prisma.userPack.upsert).toHaveBeenCalledTimes(1);

      // Duplicate call for the exact same round returns null without re-rolling or upserting
      const duplicate = await service.rollAndAward(
        'user-1',
        'solo:clues:sess-1',
      );
      expect(duplicate).toBeNull();
      expect(prisma.userPack.upsert).toHaveBeenCalledTimes(1);
    } finally {
      randomSpy.mockRestore();
    }
  });
});

describe('InventoryService', () => {
  it('verifies all pack tier probability tables sum to 10,000 bp and JADE slot 3 is 100% SSS', () => {
    for (const tier of Object.values(PackTier)) {
      const sum = PACK_SLOT_PROBABILITIES[tier].reduce(
        (acc, e) => acc + e.weightBp,
        0,
      );
      expect(sum).toBe(PACK_PROBABILITY_TOTAL_BP);
    }

    const service = new InventoryService({} as never, {} as never);

    // COMMON: E 38%, D 30%, C 18%, B 9%, A 3.8%, S 1%, SS 0.19%, SSS 0.01%
    expect(service.resolveRarityForRoll(PackTier.COMMON, 0, 0)).toBe(
      CardRarity.E,
    );
    expect(service.resolveRarityForRoll(PackTier.COMMON, 0, 3799)).toBe(
      CardRarity.E,
    );
    expect(service.resolveRarityForRoll(PackTier.COMMON, 0, 3800)).toBe(
      CardRarity.D,
    );
    expect(service.resolveRarityForRoll(PackTier.COMMON, 0, 9998)).toBe(
      CardRarity.SS,
    );
    expect(service.resolveRarityForRoll(PackTier.COMMON, 0, 9999)).toBe(
      CardRarity.SSS,
    );

    // JADE slot 3 (index 2) is ALWAYS 100% SSS regardless of roll value
    for (const roll of [0, 1, 1999, 5000, 9999]) {
      expect(service.resolveRarityForRoll(PackTier.JADE, 2, roll)).toBe(
        CardRarity.SSS,
      );
    }
    // JADE slots 1-2: A 20%, S 45%, SS 30%, SSS 5%
    expect(service.resolveRarityForRoll(PackTier.JADE, 0, 0)).toBe(
      CardRarity.A,
    );
    expect(service.resolveRarityForRoll(PackTier.JADE, 0, 1999)).toBe(
      CardRarity.A,
    );
    expect(service.resolveRarityForRoll(PackTier.JADE, 0, 2000)).toBe(
      CardRarity.S,
    );
    expect(service.resolveRarityForRoll(PackTier.JADE, 1, 6500)).toBe(
      CardRarity.SS,
    );
    expect(service.resolveRarityForRoll(PackTier.JADE, 1, 9500)).toBe(
      CardRarity.SSS,
    );
    expect(CARD_RARITY_ORDER[CARD_RARITY_ORDER.length - 1]).toBe(
      CardRarity.SSS,
    );
  });

  it('rejects concurrent over-deduction when opening the last pack and stacks duplicate pulls accurately', async () => {
    let packQuantity = 1;
    const ownedCards = new Map<number, { id: number; count: number }>();
    const cardCatalog = new Map<number, Card>([
      [101, makeMockCard({ id: 101, rarity: CardRarity.A })],
      [102, makeMockCard({ id: 102, rarity: CardRarity.SSS })],
    ]);

    const txMock = {
      userPack: {
        updateMany: jest.fn(async () => {
          if (packQuantity > 0) {
            packQuantity -= 1;
            return { count: 1 };
          }
          return { count: 0 };
        }),
        findUnique: jest.fn(async () => ({ quantity: packQuantity })),
      },
      card: {
        findMany: jest.fn(
          async ({ where }: { where: { id: { in: number[] } } }) =>
            where.id.in
              .map((id) => cardCatalog.get(id))
              .filter((c): c is Card => Boolean(c)),
        ),
      },
      userCard: {
        findMany: jest.fn(
          async ({ where }: { where: { cardId: { in: number[] } } }) =>
            where.cardId.in
              .filter((cid) => ownedCards.has(cid))
              .map((cid) => ({
                cardId: cid,
                count: ownedCards.get(cid)!.count,
              })),
        ),
        upsert: jest.fn(
          async ({
            where,
            create,
            update,
          }: {
            where: { userId_cardId: { cardId: number } };
            create: { count: number };
            update: { count: { increment: number } };
          }) => {
            const cid = where.userId_cardId.cardId;
            const existing = ownedCards.get(cid);
            if (existing) {
              existing.count += update.count.increment;
              return { id: existing.id };
            }
            const created = { id: cid + 1000, count: create.count };
            ownedCards.set(cid, created);
            return { id: created.id };
          },
        ),
      },
    };

    const prisma = {
      $transaction: jest.fn(async <T>(cb: (tx: typeof txMock) => Promise<T>) =>
        cb(txMock),
      ),
    };

    // Simulate pulling card 101 twice and card 102 on slot 3 (JADE guaranteed SSS)
    const cardsPoolService = {
      ensureHydrated: jest.fn(async () => undefined),
      pickRandomCardId: jest
        .fn()
        .mockResolvedValueOnce(101)
        .mockResolvedValueOnce(101)
        .mockResolvedValueOnce(102),
      refreshPool: jest.fn(async () => 2),
    };

    const service = new InventoryService(
      prisma as never,
      cardsPoolService as never,
    );

    const results = await Promise.allSettled([
      service.openPack('user-1', {
        tier: PackTier.JADE,
        packType: CardType.ANIME,
      }),
      service.openPack('user-1', {
        tier: PackTier.JADE,
        packType: CardType.ANIME,
      }),
      service.openPack('user-1', {
        tier: PackTier.JADE,
        packType: CardType.ANIME,
      }),
      service.openPack('user-1', {
        tier: PackTier.JADE,
        packType: CardType.ANIME,
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(3);
    for (const r of rejected) {
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(
        BadRequestException,
      );
    }

    const opened = (fulfilled[0] as PromiseFulfilledResult<Awaited<ReturnType<InventoryService['openPack']>>>).value;
    expect(opened.remainingQuantity).toBe(0);
    expect(opened.cards).toHaveLength(3);
    // Card 101 pulled twice in one pack: first occurrence isNew=true count=1, second isNew=false count=2
    expect(opened.cards[0]).toMatchObject({
      isNew: true,
      count: 1,
      card: { id: 101 },
    });
    expect(opened.cards[1]).toMatchObject({
      isNew: false,
      count: 2,
      card: { id: 101 },
    });
    expect(opened.cards[2]).toMatchObject({
      isNew: true,
      count: 1,
      card: { id: 102, rarity: CardRarity.SSS },
    });
    expect(ownedCards.get(101)?.count).toBe(2);
    expect(ownedCards.get(102)?.count).toBe(1);
  });

  it('clamps inventory cards limit to <= 36 and filters strictly across owned cards', async () => {
    const prisma = {
      userCard: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
    };
    const service = new InventoryService(prisma as never, {} as never);

    const res = await service.getOwnedCards('user-1', {
      page: 2,
      limit: 999,
      type: CardType.CHARACTER,
      rarity: CardRarity.SS,
      sort: 'rarity',
      q: 'Gojo',
    });

    expect(res.limit).toBe(36);
    expect(res.page).toBe(2);
    expect(prisma.userCard.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 36,
        take: 36,
        where: expect.objectContaining({
          userId: 'user-1',
          count: { gt: 0 },
          card: expect.objectContaining({
            type: CardType.CHARACTER,
            rarity: CardRarity.SS,
            OR: expect.arrayContaining([
              { nameEn: { contains: 'Gojo', mode: 'insensitive' } },
              { animeNameUk: { contains: 'Gojo', mode: 'insensitive' } },
            ]),
          }),
        }),
      }),
    );
  });
});
