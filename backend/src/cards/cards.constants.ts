import { CardRarity, CardType, PackTier } from '@prisma/client';

export const CARD_TYPES: readonly CardType[] = [
  CardType.ANIME,
  CardType.CHARACTER,
];

/** Ordered from lowest to highest rarity (matches PostgreSQL enum order). */
export const CARD_RARITY_ORDER: readonly CardRarity[] = [
  CardRarity.E,
  CardRarity.D,
  CardRarity.C,
  CardRarity.B,
  CardRarity.A,
  CardRarity.S,
  CardRarity.SS,
  CardRarity.SSS,
];

export const PACK_TIER_ORDER: readonly PackTier[] = [
  PackTier.COMMON,
  PackTier.SILVER,
  PackTier.GOLD,
  PackTier.DIAMOND,
  PackTier.JADE,
];

export interface DroppedPack {
  tier: PackTier;
  packType: CardType;
}

export interface RarityWeightEntry {
  rarity: CardRarity;
  /** Weight in basis points out of 10,000 (1 bp = 0.01%). */
  weightBp: number;
}

export const PACK_PROBABILITY_TOTAL_BP = 10_000;

export const PACK_SLOT_PROBABILITIES: Record<PackTier, readonly RarityWeightEntry[]> = {
  [PackTier.COMMON]: [
    { rarity: CardRarity.E, weightBp: 3800 }, // 38.00%
    { rarity: CardRarity.D, weightBp: 3000 }, // 30.00%
    { rarity: CardRarity.C, weightBp: 1800 }, // 18.00%
    { rarity: CardRarity.B, weightBp: 900 }, // 9.00%
    { rarity: CardRarity.A, weightBp: 380 }, // 3.80%
    { rarity: CardRarity.S, weightBp: 100 }, // 1.00%
    { rarity: CardRarity.SS, weightBp: 19 }, // 0.19%
    { rarity: CardRarity.SSS, weightBp: 1 }, // 0.01%
  ],
  [PackTier.SILVER]: [
    { rarity: CardRarity.E, weightBp: 1200 }, // 12.00%
    { rarity: CardRarity.D, weightBp: 2400 }, // 24.00%
    { rarity: CardRarity.C, weightBp: 2800 }, // 28.00%
    { rarity: CardRarity.B, weightBp: 2000 }, // 20.00%
    { rarity: CardRarity.A, weightBp: 1100 }, // 11.00%
    { rarity: CardRarity.S, weightBp: 400 }, // 4.00%
    { rarity: CardRarity.SS, weightBp: 90 }, // 0.90%
    { rarity: CardRarity.SSS, weightBp: 10 }, // 0.10%
  ],
  [PackTier.GOLD]: [
    { rarity: CardRarity.D, weightBp: 800 }, // 8.00%
    { rarity: CardRarity.C, weightBp: 1800 }, // 18.00%
    { rarity: CardRarity.B, weightBp: 2600 }, // 26.00%
    { rarity: CardRarity.A, weightBp: 2500 }, // 25.00%
    { rarity: CardRarity.S, weightBp: 1600 }, // 16.00%
    { rarity: CardRarity.SS, weightBp: 600 }, // 6.00%
    { rarity: CardRarity.SSS, weightBp: 100 }, // 1.00%
  ],
  [PackTier.DIAMOND]: [
    { rarity: CardRarity.C, weightBp: 500 }, // 5.00%
    { rarity: CardRarity.B, weightBp: 1500 }, // 15.00%
    { rarity: CardRarity.A, weightBp: 2500 }, // 25.00%
    { rarity: CardRarity.S, weightBp: 3000 }, // 30.00%
    { rarity: CardRarity.SS, weightBp: 2000 }, // 20.00%
    { rarity: CardRarity.SSS, weightBp: 500 }, // 5.00%
  ],
  [PackTier.JADE]: [
    // Slots 1-2 (slot 3 is hardcoded 100% SSS)
    { rarity: CardRarity.A, weightBp: 2000 }, // 20.00%
    { rarity: CardRarity.S, weightBp: 4500 }, // 45.00%
    { rarity: CardRarity.SS, weightBp: 3000 }, // 30.00%
    { rarity: CardRarity.SSS, weightBp: 500 }, // 5.00%
  ],
};

export const CARDS_PER_PACK = 3;
export const MAX_INVENTORY_PAGE_LIMIT = 36;
export const DEFAULT_INVENTORY_PAGE_LIMIT = 24;
export const MAX_SHOWCASE_SLOTS = 6;

/** Upper bound (exclusive) for the uniform integer pack drop roll `[0, 999]`. */
export const PACK_DROP_ROLL_RANGE = 1000;

/**
 * Maps a single uniform integer roll in `[0, 999]` to a mutually-exclusive PackTier:
 * - `0..3`     (0.4%)  -> JADE
 * - `4..13`    (1.0%)  -> DIAMOND
 * - `14..53`   (4.0%)  -> GOLD
 * - `54..153`  (10.0%) -> SILVER
 * - `154..353` (20.0%) -> COMMON
 * - `354..999` (64.6%) -> null (no drop)
 */
export function resolvePackTierFromRoll(roll: number): PackTier | null {
  if (roll < 0 || roll >= PACK_DROP_ROLL_RANGE) {
    return null;
  }
  if (roll <= 3) return PackTier.JADE;
  if (roll <= 13) return PackTier.DIAMOND;
  if (roll <= 53) return PackTier.GOLD;
  if (roll <= 153) return PackTier.SILVER;
  if (roll <= 353) return PackTier.COMMON;
  return null;
}

/** Maps a 50/50 coin-flip roll (`0` or `1`) to `ANIME` or `CHARACTER`. */
export function resolvePackTypeFromRoll(roll: number): CardType {
  return roll === 0 ? CardType.ANIME : CardType.CHARACTER;
}
