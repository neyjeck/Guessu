import type { AppLanguage, TranslationDictionary } from '../context/LanguageContext';

export type CardType = 'ANIME' | 'CHARACTER';
export type CardRarity = 'E' | 'D' | 'C' | 'B' | 'A' | 'S' | 'SS' | 'SSS';
export type PackTier = 'COMMON' | 'SILVER' | 'GOLD' | 'DIAMOND' | 'JADE';
export type InventoryCardSort = 'rarity' | 'count' | 'newest';

export const CARD_RARITIES_DESC: readonly CardRarity[] = [
  'SSS',
  'SS',
  'S',
  'A',
  'B',
  'C',
  'D',
  'E',
];

export const PACK_TIER_ORDER: readonly PackTier[] = [
  'COMMON',
  'SILVER',
  'GOLD',
  'DIAMOND',
  'JADE',
];

export const MAX_SHOWCASE_SLOTS = 6;

export interface DroppedPack {
  tier: PackTier;
  packType: CardType;
}

export interface CardData {
  id: number;
  type: CardType;
  rarity: CardRarity;
  externalId: string;
  animeId: string | null;
  nameEn: string;
  nameRu: string | null;
  nameUk: string | null;
  animeNameEn: string | null;
  animeNameRu: string | null;
  animeNameUk: string | null;
  imageUrl: string | null;
  popularity: number;
}

export interface InventoryPackItem {
  tier: PackTier;
  packType: CardType;
  quantity: number;
  updatedAt: string;
}

export interface InventoryPacksResponse {
  packs: InventoryPackItem[];
  totalPacks: number;
}

export interface InventoryCardItem {
  userCardId: number;
  cardId: number;
  count: number;
  obtainedAt: string;
  card: CardData;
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
  card: CardData;
  isNew: boolean;
  count: number;
}

export interface OpenPackResponse {
  remainingQuantity: number;
  cards: OpenedPackCardItem[];
}

export interface ProfileShowcaseCardItem {
  slot: number;
  userCardId: number;
  count: number;
  obtainedAt: string;
  card: CardData;
}

/**
 * Resolves a card's display name for the active UI language without reload.
 * Fallback chain: selected language -> uk/ru -> en.
 */
export function resolveLocalizedCardName(
  card: Pick<CardData, 'nameEn' | 'nameRu' | 'nameUk'>,
  lang: AppLanguage,
): string {
  if (lang === 'uk') {
    return card.nameUk?.trim() || card.nameRu?.trim() || card.nameEn?.trim() || '—';
  }
  if (lang === 'ru') {
    return card.nameRu?.trim() || card.nameUk?.trim() || card.nameEn?.trim() || '—';
  }
  return card.nameEn?.trim() || card.nameUk?.trim() || card.nameRu?.trim() || '—';
}

/**
 * Resolves the anime subtitle for a CHARACTER card (returns null for ANIME cards or empty values).
 * Fallback chain: selected language -> uk/ru -> en.
 */
export function resolveLocalizedCardAnimeTitle(
  card: Pick<CardData, 'type' | 'animeNameEn' | 'animeNameRu' | 'animeNameUk'>,
  lang: AppLanguage,
): string | null {
  if (card.type !== 'CHARACTER') {
    return null;
  }
  if (lang === 'uk') {
    return (
      card.animeNameUk?.trim() ||
      card.animeNameRu?.trim() ||
      card.animeNameEn?.trim() ||
      null
    );
  }
  if (lang === 'ru') {
    return (
      card.animeNameRu?.trim() ||
      card.animeNameUk?.trim() ||
      card.animeNameEn?.trim() ||
      null
    );
  }
  return (
    card.animeNameEn?.trim() ||
    card.animeNameUk?.trim() ||
    card.animeNameRu?.trim() ||
    null
  );
}

export function getPackTierLabel(
  tier: PackTier,
  t: TranslationDictionary,
): string {
  switch (tier) {
    case 'JADE':
      return t.packTierJade;
    case 'DIAMOND':
      return t.packTierDiamond;
    case 'GOLD':
      return t.packTierGold;
    case 'SILVER':
      return t.packTierSilver;
    case 'COMMON':
    default:
      return t.packTierCommon;
  }
}

export function getPackTypeLabel(
  packType: CardType,
  t: TranslationDictionary,
): string {
  return packType === 'ANIME' ? t.packTypeAnime : t.packTypeCharacter;
}

export function getCardTypeLabel(
  cardType: CardType,
  t: TranslationDictionary,
): string {
  return cardType === 'ANIME' ? t.cardTypeAnime : t.cardTypeCharacter;
}

export function getRarityLabel(
  rarity: CardRarity,
  t: TranslationDictionary,
): string {
  switch (rarity) {
    case 'SSS':
      return t.rarityLabelSSS;
    case 'SS':
      return t.rarityLabelSS;
    case 'S':
      return t.rarityLabelS;
    case 'A':
      return t.rarityLabelA;
    case 'B':
      return t.rarityLabelB;
    case 'C':
      return t.rarityLabelC;
    case 'D':
      return t.rarityLabelD;
    case 'E':
    default:
      return t.rarityLabelE;
  }
}
