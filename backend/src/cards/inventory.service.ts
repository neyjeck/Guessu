import * as crypto from 'crypto';
import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Card, CardRarity, CardType, PackTier, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CardsPoolService } from './cards-pool.service';
import {
  CARDS_PER_PACK,
  DEFAULT_INVENTORY_PAGE_LIMIT,
  MAX_INVENTORY_PAGE_LIMIT,
  PACK_PROBABILITY_TOTAL_BP,
  PACK_SLOT_PROBABILITIES,
  PACK_TIER_ORDER,
} from './cards.constants';
import {
  GetInventoryCardsQueryDto,
  InventoryCardSort,
  OpenPackDto,
} from './dto/inventory.dto';

export interface InventoryPackItem {
  tier: PackTier;
  packType: CardType;
  quantity: number;
  updatedAt: Date;
}

export interface InventoryPacksResponse {
  packs: InventoryPackItem[];
  totalPacks: number;
}

export interface InventoryCardItem {
  userCardId: number;
  cardId: number;
  count: number;
  obtainedAt: Date;
  card: Card;
}

export interface InventoryCardsResponse {
  items: InventoryCardItem[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface OpenedPackCardItem {
  userCardId: number;
  card: Card;
  isNew: boolean;
  count: number;
}

export interface OpenPackResponse {
  remainingQuantity: number;
  cards: OpenedPackCardItem[];
}

const CARD_SELECT = {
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
} as const;

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cardsPoolService: CardsPoolService,
  ) {}

  /**
   * Returns owned packs (`quantity > 0`) grouped by `(tier, packType)` plus `totalPacks`.
   */
  async getOwnedPacks(userId: string): Promise<InventoryPacksResponse> {
    const rows = await this.prisma.userPack.findMany({
      where: {
        userId,
        quantity: { gt: 0 },
      },
      select: {
        tier: true,
        packType: true,
        quantity: true,
        updatedAt: true,
      },
    });

    const tierRank = new Map<PackTier, number>(
      PACK_TIER_ORDER.map((tier, idx) => [tier, idx]),
    );

    const packs = rows.sort((a, b) => {
      const tierDiff =
        (tierRank.get(a.tier) ?? 0) - (tierRank.get(b.tier) ?? 0);
      if (tierDiff !== 0) return tierDiff;
      return a.packType.localeCompare(b.packType);
    });

    const totalPacks = packs.reduce((sum, p) => sum + p.quantity, 0);

    return {
      packs,
      totalPacks,
    };
  }

  /**
   * Returns a paginated list of strictly owned cards (`count > 0`, no duplicate rows)
   * with optional type, rarity, sort, and case-insensitive multilingual search `q`.
   */
  async getOwnedCards(
    userId: string,
    query: GetInventoryCardsQueryDto,
  ): Promise<InventoryCardsResponse> {
    const page = Math.max(1, Math.floor(query.page ?? 1));
    const limit = Math.min(
      MAX_INVENTORY_PAGE_LIMIT,
      Math.max(1, Math.floor(query.limit ?? DEFAULT_INVENTORY_PAGE_LIMIT)),
    );
    const sort: InventoryCardSort = query.sort ?? 'rarity';
    const search = query.q?.trim() ?? '';

    const cardFilter: Prisma.CardWhereInput = {};
    if (query.type) {
      cardFilter.type = query.type;
    }
    if (query.rarity) {
      cardFilter.rarity = query.rarity;
    }
    if (search.length > 0) {
      cardFilter.OR = [
        { nameEn: { contains: search, mode: 'insensitive' } },
        { nameRu: { contains: search, mode: 'insensitive' } },
        { nameUk: { contains: search, mode: 'insensitive' } },
        { animeNameEn: { contains: search, mode: 'insensitive' } },
        { animeNameRu: { contains: search, mode: 'insensitive' } },
        { animeNameUk: { contains: search, mode: 'insensitive' } },
      ];
    }

    const where: Prisma.UserCardWhereInput = {
      userId,
      count: { gt: 0 },
      ...(Object.keys(cardFilter).length > 0 ? { card: cardFilter } : {}),
    };

    const orderBy = this.buildCardOrderBy(sort);
    const skip = (page - 1) * limit;

    const [rows, total] = await Promise.all([
      this.prisma.userCard.findMany({
        where,
        orderBy,
        skip,
        take: limit,
        select: {
          id: true,
          cardId: true,
          count: true,
          obtainedAt: true,
          card: {
            select: CARD_SELECT,
          },
        },
      }),
      this.prisma.userCard.count({ where }),
    ]);

    return {
      items: rows.map((row) => ({
        userCardId: row.id,
        cardId: row.cardId,
        count: row.count,
        obtainedAt: row.obtainedAt,
        card: row.card,
      })),
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    };
  }

  /**
   * Resolves a single card slot's rarity from an integer roll in `[0, 9999]`.
   * For `JADE` slot 3 (`slotIndex === 2`), always returns `CardRarity.SSS` (100%).
   */
  resolveRarityForRoll(
    tier: PackTier,
    slotIndex: number,
    rollBp: number,
  ): CardRarity {
    if (tier === PackTier.JADE && slotIndex === 2) {
      return CardRarity.SSS;
    }

    const table = PACK_SLOT_PROBABILITIES[tier];
    let cumulative = 0;
    for (const entry of table) {
      cumulative += entry.weightBp;
      if (rollBp < cumulative) {
        return entry.rarity;
      }
    }
    return table[table.length - 1].rarity;
  }

  private rollSlotRarity(tier: PackTier, slotIndex: number): CardRarity {
    if (tier === PackTier.JADE && slotIndex === 2) {
      return CardRarity.SSS;
    }
    const rollBp = crypto.randomInt(0, PACK_PROBABILITY_TOTAL_BP);
    return this.resolveRarityForRoll(tier, slotIndex, rollBp);
  }

  /**
   * Atomically deducts 1 pack (`quantity > 0`), rolls 3 cards server-side using exact
   * probability tables + Redis `SRANDMEMBER`, fetches full `Card` rows by primary key,
   * and immediately upserts all 3 into `UserCard` inside a single `prisma.$transaction`.
   */
  async openPack(userId: string, dto: OpenPackDto): Promise<OpenPackResponse> {
    const { tier, packType } = dto;

    // Ensure Redis ID sets are hydrated outside the DB transaction so we never hold
    // a row lock during a catalog scan.
    await this.cardsPoolService.ensureHydrated();

    return this.prisma.$transaction(async (tx) => {
      // 1. Atomic anti-abuse deduction (guards against double-click / concurrent race conditions)
      const updated = await tx.userPack.updateMany({
        where: {
          userId,
          tier,
          packType,
          quantity: { gt: 0 },
        },
        data: {
          quantity: { decrement: 1 },
        },
      });

      if (updated.count !== 1) {
        throw new BadRequestException(
          'You do not have an available pack of this tier and type.',
        );
      }

      const packRecord = await tx.userPack.findUnique({
        where: {
          userId_tier_packType: { userId, tier, packType },
        },
        select: { quantity: true },
      });
      const remainingQuantity = packRecord?.quantity ?? 0;

      // 2. Roll 3 cards server-side using exact probability tables & Redis SRANDMEMBER
      const pickedCardIds: number[] = [];
      for (let slotIndex = 0; slotIndex < CARDS_PER_PACK; slotIndex += 1) {
        const rarity = this.rollSlotRarity(tier, slotIndex);
        const cardId = await this.cardsPoolService.pickRandomCardId(
          packType,
          rarity,
        );
        if (cardId === null) {
          throw new ServiceUnavailableException(
            `No ${packType} cards are currently available in the card pool.`,
          );
        }
        pickedCardIds.push(cardId);
      }

      // 3. Fetch the 3 Card rows by primary key (`WHERE id IN (...)`)
      const uniqueCardIds = Array.from(new Set(pickedCardIds));
      const cardRows = await tx.card.findMany({
        where: { id: { in: uniqueCardIds } },
        select: CARD_SELECT,
      });
      const cardById = new Map<number, Card>(cardRows.map((c) => [c.id, c]));

      if (cardById.size !== uniqueCardIds.length) {
        // Stale Redis pool detected; schedule refresh and roll back so the user keeps their pack
        void this.cardsPoolService.refreshPool().catch(() => undefined);
        throw new ServiceUnavailableException(
          'Card pool is refreshing. Please try opening your pack again.',
        );
      }

      // Snapshot existing ownership counts before upserting so duplicates within the same
      // pack accurately report `isNew` on the first occurrence and progressive stacked `count`.
      const existingRows = await tx.userCard.findMany({
        where: {
          userId,
          cardId: { in: uniqueCardIds },
        },
        select: { cardId: true, count: true },
      });
      const priorCountByCardId = new Map<number, number>(
        existingRows.map((row) => [row.cardId, row.count]),
      );

      const incrementsByCardId = new Map<number, number>();
      for (const cardId of pickedCardIds) {
        incrementsByCardId.set(
          cardId,
          (incrementsByCardId.get(cardId) ?? 0) + 1,
        );
      }

      // Upsert in ascending cardId order to prevent deadlocks under concurrent pack opens
      const sortedUniqueIds = [...uniqueCardIds].sort((a, b) => a - b);
      const upsertedIdByCardId = new Map<number, number>();
      for (const cardId of sortedUniqueIds) {
        const incrementBy = incrementsByCardId.get(cardId) ?? 1;
        const upserted = await tx.userCard.upsert({
          where: {
            userId_cardId: { userId, cardId },
          },
          create: {
            userId,
            cardId,
            count: incrementBy,
          },
          update: {
            count: { increment: incrementBy },
          },
          select: { id: true },
        });
        upsertedIdByCardId.set(cardId, upserted.id);
      }

      // 4. Preserve exact slot order (critical for JADE slot 3 guaranteed SSS)
      const seenInPack = new Map<number, number>();
      const cards: OpenedPackCardItem[] = pickedCardIds.map((cardId) => {
        const card = cardById.get(cardId)!;
        const priorCount = priorCountByCardId.get(cardId) ?? 0;
        const seenBefore = seenInPack.get(cardId) ?? 0;
        const nextSeen = seenBefore + 1;
        seenInPack.set(cardId, nextSeen);

        return {
          userCardId: upsertedIdByCardId.get(cardId)!,
          card,
          isNew: priorCount === 0 && seenBefore === 0,
          count: priorCount + nextSeen,
        };
      });

      return {
        remainingQuantity,
        cards,
      };
    });
  }

  private buildCardOrderBy(
    sort: InventoryCardSort,
  ): Prisma.UserCardOrderByWithRelationInput[] {
    switch (sort) {
      case 'count':
        return [
          { count: 'desc' },
          { card: { rarity: 'desc' } },
          { obtainedAt: 'desc' },
          { id: 'desc' },
        ];
      case 'newest':
        return [{ obtainedAt: 'desc' }, { id: 'desc' }];
      case 'rarity':
      default:
        return [
          { card: { rarity: 'desc' } },
          { card: { popularity: 'desc' } },
          { obtainedAt: 'desc' },
          { id: 'desc' },
        ];
    }
  }
}
