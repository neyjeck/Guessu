import { IsBoolean, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export interface CommentStageSpec {
  stage: 1 | 2 | 3 | 4 | 5;
  soloPoints: number;
  mpBasePoints: number;
  unredacted: boolean;
}

export const COMMENT_GAME_STAGES: readonly CommentStageSpec[] = [
  { stage: 1, soloPoints: 25, mpBasePoints: 1000, unredacted: false },
  { stage: 2, soloPoints: 20, mpBasePoints: 750, unredacted: false },
  { stage: 3, soloPoints: 15, mpBasePoints: 550, unredacted: false },
  { stage: 4, soloPoints: 10, mpBasePoints: 350, unredacted: false },
  { stage: 5, soloPoints: 5, mpBasePoints: 150, unredacted: true },
] as const;

export function getCommentStageSpec(stage: number): CommentStageSpec {
  const clamped = Math.min(5, Math.max(1, Math.floor(stage)));
  return COMMENT_GAME_STAGES[clamped - 1] ?? COMMENT_GAME_STAGES[0];
}

export interface RedactedSpan {
  start: number;
  end: number;
}

export interface CommentTextSegment {
  type: 'text' | 'redacted' | 'revealed';
  /** Omitted when `type === 'redacted'` so unmasked leaks NEVER cross the wire before Stage 5 / round end. */
  text?: string;
  length: number;
}

export interface ClientCommentItem {
  id: string;
  stage: 1 | 2 | 3 | 4;
  authorNickname: string;
  authorAvatarUrl: string | null;
  segments: CommentTextSegment[];
  isUnredacted: boolean;
}

export interface StoredRoundComment {
  id: string;
  stage: 1 | 2 | 3 | 4;
  authorNickname: string;
  authorAvatarUrl: string | null;
  rawText: string;
  redactedSpans: RedactedSpan[];
  sourceUrl: string | null;
}

export class StartCommentGameDto {
  @IsOptional()
  @IsBoolean()
  forceNew?: boolean;

  @IsOptional()
  @IsString()
  category?: string;
}

export class CommentGuessDto {
  @IsString()
  @IsNotEmpty()
  animeId!: string;
}
