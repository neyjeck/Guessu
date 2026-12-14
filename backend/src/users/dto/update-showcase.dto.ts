import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { MAX_SHOWCASE_SLOTS } from '../../cards/cards.constants';

export class ShowcaseSlotDto {
  @Transform(({ value }) => {
    const parsed = Number.parseInt(String(value), 10);
    return Number.isNaN(parsed) ? value : parsed;
  })
  @IsInt()
  @Min(1)
  @Max(MAX_SHOWCASE_SLOTS)
  slot!: number;

  @Transform(({ value }) => {
    const parsed = Number.parseInt(String(value), 10);
    return Number.isNaN(parsed) ? value : parsed;
  })
  @IsInt()
  @Min(1)
  userCardId!: number;
}

export class UpdateShowcaseDto {
  @IsArray()
  @ArrayMaxSize(MAX_SHOWCASE_SLOTS, {
    message: `You can showcase at most ${MAX_SHOWCASE_SLOTS} cards.`,
  })
  @ValidateNested({ each: true })
  @Type(() => ShowcaseSlotDto)
  slots!: ShowcaseSlotDto[];
}
