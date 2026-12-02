import type { TranslationDictionary } from '../context/LanguageContext';

export type RatingTier =
  | 'BRONZE'
  | 'SILVER'
  | 'GOLD'
  | 'PLATINUM'
  | 'DIAMOND'
  | 'MASTER';

export function getRatingTier(rating: number): RatingTier {
  if (rating >= 2100) return 'MASTER';
  if (rating >= 1800) return 'DIAMOND';
  if (rating >= 1500) return 'PLATINUM';
  if (rating >= 1300) return 'GOLD';
  if (rating >= 1100) return 'SILVER';
  return 'BRONZE';
}

export function getTierLabel(
  tier: RatingTier,
  t: TranslationDictionary,
): string {
  switch (tier) {
    case 'MASTER':
      return t.ratingTierMaster;
    case 'DIAMOND':
      return t.ratingTierDiamond;
    case 'PLATINUM':
      return t.ratingTierPlatinum;
    case 'GOLD':
      return t.ratingTierGold;
    case 'SILVER':
      return t.ratingTierSilver;
    case 'BRONZE':
    default:
      return t.ratingTierBronze;
  }
}

export function formatRatingDelta(delta: number): string {
  if (delta > 0) return `+${delta}`;
  if (delta < 0) return `${delta}`;
  return '±0';
}
