import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsString } from 'class-validator';

export const IMAGE_GAME_CATEGORIES = [
  'characters',
  'female',
  'male',
  'locations',
  'powers',
] as const;

export type ImageGameCategory = (typeof IMAGE_GAME_CATEGORIES)[number];

export type ImageDifficultyTier = 'HARD' | 'MEDIUM_HARD' | 'MEDIUM' | 'EASY';

export interface ImagePackItem {
  step: 1 | 2 | 3 | 4;
  tier: ImageDifficultyTier;
  url: string;
  label: string;
}

export class StartImageGameDto {
  @IsString()
  @IsIn(IMAGE_GAME_CATEGORIES, {
    message:
      'category must be one of: characters, female, male, locations, powers',
  })
  category!: ImageGameCategory;
}

export class ImageGuessDto {
  @Transform(({ value }) =>
    value === undefined || value === null ? '' : String(value).trim(),
  )
  @IsString()
  @IsNotEmpty({ message: 'animeId is required' })
  animeId!: string;
}
