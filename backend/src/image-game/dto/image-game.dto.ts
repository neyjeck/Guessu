import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export const IMAGE_GAME_CATEGORIES = [
  'characters',
  'female',
  'male',
] as const;

export type ImageGameCategory = (typeof IMAGE_GAME_CATEGORIES)[number];

export type ImageDifficultyTier = 'HARD' | 'MEDIUM_HARD' | 'MEDIUM' | 'EASY';

export interface ImagePoolEntry {
  url: string;
  label: string;
}

export interface TieredImagePoolBuckets {
  HARD: ImagePoolEntry[];
  MEDIUM_HARD: ImagePoolEntry[];
  MEDIUM: ImagePoolEntry[];
  EASY: ImagePoolEntry[];
}

export interface TieredImagePool {
  version: 2;
  buckets: TieredImagePoolBuckets;
}

export interface ImagePackItem {
  step: 1 | 2 | 3 | 4;
  tier: ImageDifficultyTier;
  url: string;
  label: string;
}

export class StartImageGameDto {
  @IsString()
  @IsIn(IMAGE_GAME_CATEGORIES, {
    message: 'category must be one of: characters, female, male',
  })
  category!: ImageGameCategory;

  @IsOptional()
  @IsBoolean()
  forceNew?: boolean = false;
}

export class ImageGameActionDto {
  @IsOptional()
  @IsString()
  @IsIn(IMAGE_GAME_CATEGORIES, {
    message: 'category must be one of: characters, female, male',
  })
  category?: ImageGameCategory;
}

export class ImageGuessDto {
  @Transform(({ value }) =>
    value === undefined || value === null ? '' : String(value).trim(),
  )
  @IsString()
  @IsNotEmpty({ message: 'animeId is required' })
  animeId!: string;

  @IsOptional()
  @IsString()
  @IsIn(IMAGE_GAME_CATEGORIES, {
    message: 'category must be one of: characters, female, male',
  })
  category?: ImageGameCategory;
}
