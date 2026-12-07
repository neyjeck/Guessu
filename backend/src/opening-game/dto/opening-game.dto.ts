import { IsBoolean, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export interface OpeningAudioTier {
  step: 1 | 2 | 3 | 4;
  startSec: number;
  endSec: number;
  soloPoints: number;
  mpBasePoints: number;
}

export const OPENING_AUDIO_TIERS: readonly OpeningAudioTier[] = [
  { step: 1, startSec: 0, endSec: 2, soloPoints: 25, mpBasePoints: 1000 },
  { step: 2, startSec: 2, endSec: 5, soloPoints: 18, mpBasePoints: 750 },
  { step: 3, startSec: 5, endSec: 10, soloPoints: 12, mpBasePoints: 500 },
  { step: 4, startSec: 10, endSec: 15, soloPoints: 7, mpBasePoints: 300 },
] as const;

export function getOpeningTierForStep(step: number): OpeningAudioTier {
  const clamped = Math.min(4, Math.max(1, Math.floor(step)));
  return OPENING_AUDIO_TIERS[clamped - 1] ?? OPENING_AUDIO_TIERS[0];
}

export interface OpeningMetadata {
  slug: string;
  songTitle: string;
  artistName: string | null;
  sourceAnilistId: number;
}

export class StartOpeningGameDto {
  @IsOptional()
  @IsBoolean()
  forceNew?: boolean;

  @IsOptional()
  @IsString()
  category?: string;
}

export class OpeningGuessDto {
  @IsString()
  @IsNotEmpty()
  animeId!: string;
}
