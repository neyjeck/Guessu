import * as crypto from 'crypto';
import { Injectable, Logger } from '@nestjs/common';
import { CardType, PackTier } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import type { DroppedPack } from './cards.constants';

@Injectable()
export class PackDropService {
  private readonly logger = new Logger(PackDropService.name);
  private static readonly ROUND_LOCK_TTL_SECONDS = 3600; // 1 hour

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
  ) {}

  /**
   * Maps a single uniform integer roll in `[0, 999]` to a mutually-exclusive PackTier:
   * - `0..3`    (0.4%)  -> JADE
   * - `4..13`   (1.0%)  -> DIAMOND
   * - `14..53`  (4.0%)  -> GOLD
   * - `54..153` (10.0%) -> SILVER
   * - `154..353`(20.0%) -> COMMON
   * - `354..999`(64.6%) -> null (no drop)
   */
  resolveTierFromRoll(roll: number): PackTier | null {
    if (roll < 0 || roll >= 1000) {
      return null;
    }
    if (roll <= 3) return PackTier.JADE;
    if (roll <= 13) return PackTier.DIAMOND;
    if (roll <= 53) return PackTier.GOLD;
    if (roll <= 153) return PackTier.SILVER;
    if (roll <= 353) return PackTier.COMMON;
    return null;
  }

  /**
   * Atomically locks `(roundKey, userId)` in Redis, performs ONE mutually-exclusive
   * drop roll, and awards at most 1 pack via atomic Prisma `upsert`.
   * Safely returns `null` for guest/unauthenticated users or duplicate round calls
   * without throwing 401/500.
   */
  async rollAndAward(
    userId: string | null | undefined,
    roundKey: string,
  ): Promise<DroppedPack | null> {
    const cleanUserId = typeof userId === 'string' ? userId.trim() : '';
    const cleanRoundKey = typeof roundKey === 'string' ? roundKey.trim() : '';

    // Safely skip unauthenticated / guest players
    if (
      !cleanUserId ||
      !cleanRoundKey ||
      /^guest(?:[:_-]|$)/i.test(cleanUserId)
    ) {
      return null;
    }

    const lockKey = `pack_drop:${cleanRoundKey}:${cleanUserId}`;

    try {
      const lockAcquired = await this.redisService
        .getClient()
        .set(
          lockKey,
          '1',
          'EX',
          PackDropService.ROUND_LOCK_TTL_SECONDS,
          'NX',
        );

      if (lockAcquired !== 'OK') {
        return null;
      }

      const roll = crypto.randomInt(0, 1000);
      const tier = this.resolveTierFromRoll(roll);
      if (!tier) {
        return null;
      }

      const packType =
        crypto.randomInt(0, 2) === 0 ? CardType.ANIME : CardType.CHARACTER;

      await this.prisma.userPack.upsert({
        where: {
          userId_tier_packType: {
            userId: cleanUserId,
            tier,
            packType,
          },
        },
        create: {
          userId: cleanUserId,
          tier,
          packType,
          quantity: 1,
        },
        update: {
          quantity: { increment: 1 },
        },
      });

      return { tier, packType };
    } catch (err) {
      this.logger.warn(
        `Pack drop skipped for user=${cleanUserId} round=${cleanRoundKey}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return null;
    }
  }
}
