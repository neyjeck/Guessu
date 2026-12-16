import type { SupportedLanguage } from '../ai/ai-clue.service';
import type { DroppedPack } from '../cards/cards.constants';
import type { GameClueItem, RevealedAnimeAnswer } from '../game/game.service';
import type {
  ImageDifficultyTier,
  ImageGameCategory,
  ImagePackItem,
} from '../image-game/dto/image-game.dto';
import type {
  ClientCommentItem,
  StoredRoundComment,
} from '../comment-game/dto/comment-game.dto';
import type { OpeningMetadata } from '../opening-game/dto/opening-game.dto';

export type MultiplayerMode = 'text' | 'image' | 'opening' | 'comments';
export type MultiplayerLobbyStatus =
  | 'WAITING'
  | 'PLAYING'
  | 'ROUND_RESULT'
  | 'FINISHED';

export interface MultiplayerLobbySettings {
  mode: MultiplayerMode;
  imageCategory: ImageGameCategory;
  roundsCount: number;
  stepTimeSec: number;
  maxPlayers: number;
  language: SupportedLanguage;
}

export interface MultiplayerPlayer {
  userId: string;
  nickname: string;
  avatarUrl: string | null;
  score: number;
  roundsWon: number;
  connected: boolean;
  ratingDelta?: number;
  newRating?: number;
}

export interface MultiplayerRoundWinner {
  userId: string;
  nickname: string;
  avatarUrl: string | null;
  guessedAtStep: number;
  pointsAwarded: number;
  droppedPack?: DroppedPack | null;
}

export interface MultiplayerOpeningRoundData {
  openingId?: string;
  audioToken: string;
  audioUrl: string;
  slug: string;
  songTitle: string;
  artistName: string | null;
  sourceAnilistId: number;
}

export interface MultiplayerRoundState {
  roundToken: string;
  targetAnimeId: string;
  targetAnilistId: number | null;
  targetRootAnilistId?: number | null;
  clueLang?: SupportedLanguage;
  currentStep: number;
  totalSteps: number;
  stepStartedAt: number;
  stepEndsAt: number;
  nextStepVotes: string[];
  solvedUserIds?: string[];
  winnerUserId: string | null;
  winner: MultiplayerRoundWinner | null;
  targetAnime?: RevealedAnimeAnswer | null;
  clues?: GameClueItem[];
  images?: ImagePackItem[];
  imageCategory?: ImageGameCategory;
  opening?: MultiplayerOpeningRoundData;
  comments?: StoredRoundComment[];
  roundEndsAt?: number;
}

export interface MultiplayerLobby {
  code: string;
  hostId: string;
  status: MultiplayerLobbyStatus;
  settings: MultiplayerLobbySettings;
  players: MultiplayerPlayer[];
  currentRound: number;
  usedAnimeIds: string[];
  /** Distinct rootAnilistIds played in the active match (never repeats within a match). */
  usedFranchiseIds?: number[];
  /** Rolling history of the last 30 rootAnilistIds retained across rematches in the same room. */
  recentFranchiseIds?: number[];
  /** Rolling history of recently played AnimeOpening IDs to prefer unplayed openings per franchise. */
  usedOpeningIds?: string[];
  /** Rolling history of seen AnimeComment IDs in this room for non-repeating comments across rematches. */
  usedCommentIds?: string[];
  roundState: MultiplayerRoundState | null;
  createdAt: number;
}

export interface ClientMultiplayerImageItem {
  step: 1 | 2 | 3 | 4;
  tier: ImageDifficultyTier;
  url: string;
  label?: string;
}

export interface ClientMultiplayerRoundState {
  roundToken: string;
  clueLang: SupportedLanguage;
  currentStep: number;
  totalSteps: number;
  stepStartedAt: number;
  stepEndsAt: number;
  nextStepVotes: string[];
  nextStepVotesRequired: number;
  votesCount: number;
  votesRequired: number;
  winnerUserId: string | null;
  winner: MultiplayerRoundWinner | null;
  clues?: GameClueItem[];
  images?: ClientMultiplayerImageItem[];
  imageLabels?: Array<{ step: number; tier: ImageDifficultyTier; label: string }>;
  openingAudioUrl?: string;
  unlockedEndSec?: number;
  openingMeta?: OpeningMetadata | null;
  comments?: ClientCommentItem[];
  isUnredacted?: boolean;
  targetAnime?: RevealedAnimeAnswer | null;
  answer?: RevealedAnimeAnswer | null;
  roundEndsAt?: number;
}

export interface ClientMultiplayerLobby {
  code: string;
  hostId: string;
  status: MultiplayerLobbyStatus;
  settings: MultiplayerLobbySettings;
  players: MultiplayerPlayer[];
  currentRound: number;
  roundState: ClientMultiplayerRoundState | null;
}

export interface CreateLobbyPayload {
  mode?: MultiplayerMode;
  imageCategory?: ImageGameCategory;
  roundsCount?: number;
  stepTimeSec?: number;
  maxPlayers?: number;
  language?: SupportedLanguage;
}

export interface UpdateLobbySettingsPayload {
  code?: string;
  mode?: MultiplayerMode;
  imageCategory?: ImageGameCategory;
  roundsCount?: number;
  stepTimeSec?: number;
  maxPlayers?: number;
  language?: SupportedLanguage;
}

export interface MultiplayerPlayerAttemptedPayload {
  userId: string;
  nickname: string;
  guessedTitle: string;
  timestamp: number;
}
