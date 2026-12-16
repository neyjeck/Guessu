import * as crypto from 'crypto';
import { Injectable, Logger } from '@nestjs/common';
import { CardRarity, CardType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { CARD_RARITY_ORDER, CARD_TYPES } from './cards.constants';

@Injectable()
export class CardsPoolService {
  private readonly logger = new Logger(CardsPoolService.name);

  private static readonly HYDRATED_MARKER_KEY = 'cards:pool:hydrated';
  private static readonly HYDRATED_TTL_SECONDS = 24 * 60 * 60; // 24 hours
  private static readonly DB_BATCH_SIZE = 5_000;
  private static readonly REDIS_SADD_CHUNK_SIZE = 1_000;
  private static readonly REHYDRATE_COOLDOWN_MS = 30_000;

  private refreshPromise: Promise<number> | null = null;
  private lastRefreshAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
  ) {}

  static buildPoolKey(type: CardType, rarity: CardRarity): string {
    return `cards:pool:${type}:${rarity}`;
  }

  private buildTempPoolKey(
    runId: string,
    type: CardType,
    rarity: CardRarity,
  ): string {
    return `cards:pool:tmp:${runId}:${type}:${rarity}`;
  }

  /**
   * Lazily hydrates Redis card ID sets if the hydration sentinel is missing.
   * Safe to call on hot paths: performs a single O(1) Redis EXISTS check when warm.
   */
  async ensureHydrated(): Promise<void> {
    const exists = await this.redisService
      .getClient()
      .exists(CardsPoolService.HYDRATED_MARKER_KEY);
    if (exists === 1) {
      return;
    }
    await this.refreshPool();
  }

  /**
   * Streams only `(id, type, rarity)` from PostgreSQL in fixed-size cursor batches
   * into Redis Sets keyed by `cards:pool:{ANIME|CHARACTER}:{E..SSS}`.
   * Never caches full Card objects in Node.js RAM and never uses ORDER BY RANDOM().
   */
  async refreshPool(): Promise<number> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    const task = this.executeRefreshPool();
    this.refreshPromise = task;
    try {
      return await task;
    } finally {
      if (this.refreshPromise === task) {
        this.refreshPromise = null;
      }
    }
  }

  private async executeRefreshPool(): Promise<number> {
    const redis = this.redisService.getClient();
    const runId = crypto.randomBytes(6).toString('hex');
    const populatedBuckets = new Set<string>();
    const tempKeysCreated = new Set<string>();

    let lastId: number | undefined;
    let totalIndexed = 0;

    try {
      while (true) {
        const rows = await this.prisma.card.findMany({
          select: {
            id: true,
            type: true,
            rarity: true,
          },
          orderBy: { id: 'asc' },
          take: CardsPoolService.DB_BATCH_SIZE,
          ...(lastId !== undefined
            ? { cursor: { id: lastId }, skip: 1 }
            : {}),
        });

        if (rows.length === 0) {
          break;
        }

        const grouped = new Map<string, string[]>();
        for (const row of rows) {
          const bucketId = `${row.type}:${row.rarity}`;
          let ids = grouped.get(bucketId);
          if (!ids) {
            ids = [];
            grouped.set(bucketId, ids);
          }
          ids.push(String(row.id));
        }

        const pipeline = redis.pipeline();
        for (const [bucketId, ids] of grouped.entries()) {
          const [type, rarity] = bucketId.split(':') as [CardType, CardRarity];
          const tmpKey = this.buildTempPoolKey(runId, type, rarity);
          populatedBuckets.add(bucketId);
          tempKeysCreated.add(tmpKey);

          for (
            let i = 0;
            i < ids.length;
            i += CardsPoolService.REDIS_SADD_CHUNK_SIZE
          ) {
            const chunk = ids.slice(
              i,
              i + CardsPoolService.REDIS_SADD_CHUNK_SIZE,
            );
            pipeline.sadd(tmpKey, ...chunk);
          }
        }
        await pipeline.exec();

        totalIndexed += rows.length;
        lastId = rows[rows.length - 1].id;

        if (rows.length < CardsPoolService.DB_BATCH_SIZE) {
          break;
        }
      }

      // Atomically swap each bucket into place so concurrent readers never see partial sets
      const swapPipeline = redis.pipeline();
      for (const type of CARD_TYPES) {
        for (const rarity of CARD_RARITY_ORDER) {
          const bucketId = `${type}:${rarity}`;
          const liveKey = CardsPoolService.buildPoolKey(type, rarity);
          const tmpKey = this.buildTempPoolKey(runId, type, rarity);
          if (populatedBuckets.has(bucketId)) {
            swapPipeline.rename(tmpKey, liveKey);
            tempKeysCreated.delete(tmpKey);
          } else {
            swapPipeline.del(liveKey);
          }
        }
      }
      swapPipeline.set(
        CardsPoolService.HYDRATED_MARKER_KEY,
        String(Date.now()),
        'EX',
        CardsPoolService.HYDRATED_TTL_SECONDS,
      );
      await swapPipeline.exec();

      this.lastRefreshAt = Date.now();
      this.logger.log(
        `Hydrated Redis card ID pool with ${totalIndexed} cards across ${populatedBuckets.size} non-empty buckets`,
      );
      return totalIndexed;
    } catch (err) {
      if (tempKeysCreated.size > 0) {
        await redis
          .del(...Array.from(tempKeysCreated))
          .catch(() => undefined);
      }
      throw err;
    }
  }

  /**
   * Picks a random card ID for `(type, rarity)` using Redis `SRANDMEMBER`.
   * If the target rarity bucket is empty, automatically falls back to the nearest
   * lower non-empty rarity (`rarity -> ... -> E`).
   */
  async pickRandomCardId(
    type: CardType,
    rarity: CardRarity,
  ): Promise<number | null> {
    await this.ensureHydrated();

    const firstTry = await this.pickWithDownwardFallback(type, rarity);
    if (firstTry !== null) {
      return firstTry;
    }

    // If all downward buckets were empty, try one lazy refresh (respecting cooldown)
    // in case Redis sets were evicted or cards were newly imported after startup.
    if (Date.now() - this.lastRefreshAt >= CardsPoolService.REHYDRATE_COOLDOWN_MS) {
      await this.refreshPool();
      const afterRefresh = await this.pickWithDownwardFallback(type, rarity);
      if (afterRefresh !== null) {
        return afterRefresh;
      }
    }

    // Last-resort safety fallback for sparse dev/test catalogs where only higher rarities exist
    const startIdx = CARD_RARITY_ORDER.indexOf(rarity);
    for (let i = startIdx + 1; i < CARD_RARITY_ORDER.length; i += 1) {
      const picked = await this.pickFromSingleBucket(type, CARD_RARITY_ORDER[i]);
      if (picked !== null) {
        return picked;
      }
    }

    return null;
  }

  private async pickWithDownwardFallback(
    type: CardType,
    rarity: CardRarity,
  ): Promise<number | null> {
    const startIdx = CARD_RARITY_ORDER.indexOf(rarity);
    if (startIdx < 0) {
      return null;
    }

    for (let i = startIdx; i >= 0; i -= 1) {
      const picked = await this.pickFromSingleBucket(type, CARD_RARITY_ORDER[i]);
      if (picked !== null) {
        return picked;
      }
    }

    return null;
  }

  private async pickFromSingleBucket(
    type: CardType,
    rarity: CardRarity,
  ): Promise<number | null> {
    const key = CardsPoolService.buildPoolKey(type, rarity);
    const raw = await this.redisService.getClient().srandmember(key);
    if (raw === null || raw === undefined) {
      return null;
    }
    const parsed = Number.parseInt(String(raw), 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  }
}
