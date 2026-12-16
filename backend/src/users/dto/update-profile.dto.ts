import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

export const ALLOWED_THEMES = [
  'midnight',
  'obsidian',
  'sakura-dusk',
  'warm-parchment',
] as const;

export type AppTheme = (typeof ALLOWED_THEMES)[number];

export class UpdateProfileDto {
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(3, { message: 'Nickname must be between 3 and 24 characters.' })
  @MaxLength(24, { message: 'Nickname must be between 3 and 24 characters.' })
  nickname?: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(3, { message: 'Nickname must be between 3 and 24 characters.' })
  @MaxLength(24, { message: 'Nickname must be between 3 and 24 characters.' })
  username?: string;

  @IsOptional()
  @ValidateIf((_obj, value) => value !== null)
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(250, { message: 'Bio cannot exceed 250 characters.' })
  bio?: string | null;

  @IsOptional()
  @ValidateIf((_obj, value) => value !== null)
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(1000)
  avatarUrl?: string | null;

  @IsOptional()
  @IsString()
  @IsIn(ALLOWED_THEMES, {
    message:
      'Theme must be one of: midnight, obsidian, sakura-dusk, warm-parchment.',
  })
  theme?: AppTheme;

  @IsOptional()
  @IsString()
  @IsIn(['uk', 'en', 'ru'])
  lang?: 'uk' | 'en' | 'ru';

  @IsOptional()
  @IsBoolean()
  isPublicProfile?: boolean;

  @IsOptional()
  @IsBoolean()
  showStats?: boolean;

  @IsOptional()
  @IsBoolean()
  showFavorites?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  profileTheme?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  badgeTitle?: string;
}
