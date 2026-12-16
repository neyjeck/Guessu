import { CardRarity, CardType, PackTier } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import {
  DEFAULT_INVENTORY_PAGE_LIMIT,
  MAX_INVENTORY_PAGE_LIMIT,
} from '../cards.constants';

export const INVENTORY_CARD_SORTS = ['rarity', 'count', 'newest'] as const;
export type InventoryCardSort = (typeof INVENTORY_CARD_SORTS)[number];

export class GetInventoryCardsQueryDto {
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return 1;
    const parsed = Number.parseInt(String(value), 10);
    return Number.isNaN(parsed) ? value : Math.max(1, parsed);
  })
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') {
      return DEFAULT_INVENTORY_PAGE_LIMIT;
    }
    const parsed = Number.parseInt(String(value), 10);
    if (Number.isNaN(parsed)) return value;
    return Math.min(MAX_INVENTORY_PAGE_LIMIT, Math.max(1, parsed));
  })
  @IsInt()
  @Min(1)
  limit?: number = DEFAULT_INVENTORY_PAGE_LIMIT;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim().length > 0
      ? value.trim().toUpperCase()
      : undefined,
  )
  @IsEnum(CardType)
  type?: CardType;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim().length > 0
      ? value.trim().toUpperCase()
      : undefined,
  )
  @IsEnum(CardRarity)
  rarity?: CardRarity;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim().length > 0
      ? value.trim().toLowerCase()
      : undefined,
  )
  @IsIn(INVENTORY_CARD_SORTS)
  sort?: InventoryCardSort = 'rarity';

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : undefined,
  )
  @IsString()
  @MaxLength(120)
  q?: string;
}

export class OpenPackDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsEnum(PackTier)
  tier!: PackTier;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsEnum(CardType)
  packType!: CardType;
}
