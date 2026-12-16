import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { io, Socket } from 'socket.io-client';
import { apiClient, resolveSocketOrigin } from '../api/client';
import { useAuth } from './AuthContext';
import { useInventory } from './InventoryContext';
import type { AppLanguage } from './LanguageContext';
import type { DroppedPack } from '../utils/cards';
import type {
  ImageDifficultyTier,
  ImageGameCategory,
} from '../pages/ImageGameTest';
import type { ClientCommentItem } from '../components/CommentStageFeed';
import type { OpeningMetadata } from '../pages/OpeningGamePage';
import type { GameClueItem, RevealedAnimeAnswer } from '../pages/SoloGameTest';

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
  language: AppLanguage;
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

export interface ClientMultiplayerImageItem {
  step: 1 | 2 | 3 | 4;
  tier: ImageDifficultyTier;
  url: string;
  label?: string;
}

export interface ClientMultiplayerRoundState {
  roundToken: string;
  clueLang?: AppLanguage;
  currentStep: number;
  totalSteps: number;
  stepStartedAt: number;
  stepEndsAt: number;
  nextStepVotes: string[];
  nextStepVotesRequired: number;
  votesCount?: number;
  votesRequired?: number;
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

export interface LobbyInvitePayload {
  code: string;
  from: {
    id: string;
    nickname: string;
    avatarUrl: string | null;
  };
  mode: MultiplayerMode;
  imageCategory: ImageGameCategory;
  roundsCount: number;
  playerCount: number;
  maxPlayers: number;
}

export interface RoundLoadingInfo {
  nextRound: number;
  roundsCount: number;
  mode: MultiplayerMode;
  preloadAudioUrl?: string;
  preloadMs?: number;
}

export interface WrongGuessEntry {
  animeId: string;
  title: string;
}

export interface PartyAttemptEntry {
  id: string;
  userId: string;
  nickname: string;
  guessedTitle: string;
  timestamp: number;
}

export type PartyFeedEvent =
  | {
      id: string;
      kind: 'clue';
      step: number;
      timestamp: number;
    }
  | {
      id: string;
      kind: 'attempt';
      userId: string;
      nickname: string;
      guessedTitle: string;
      timestamp: number;
    }
  | {
      id: string;
      kind: 'vote';
      step: number;
      count: number;
      required: number;
      timestamp: number;
    };

export interface FriendUserSummary {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  isOnline: boolean;
}

export interface FriendListItem extends FriendUserSummary {
  friendshipId: string;
  since: string;
}

export interface FriendRequestListItem {
  id: string;
  createdAt: string;
  user: FriendUserSummary;
}

export interface FriendsOverview {
  friends: FriendListItem[];
  incomingRequests: FriendRequestListItem[];
  outgoingRequests: FriendRequestListItem[];
}

export interface CreateLobbyInput {
  mode: MultiplayerMode;
  imageCategory: ImageGameCategory;
  roundsCount: number;
  stepTimeSec?: number;
  maxPlayers: number;
  language: AppLanguage;
}

export interface UpdateLobbySettingsInput {
  mode?: MultiplayerMode;
  imageCategory?: ImageGameCategory;
  roundsCount?: number;
  stepTimeSec?: number;
  maxPlayers?: number;
  language?: AppLanguage;
}

export interface SocketAckResponse {
  ok: boolean;
  error?: string;
  lobby?: ClientMultiplayerLobby;
  correct?: boolean;
  droppedPack?: DroppedPack | null;
}

interface MultiplayerContextValue {
  isConnected: boolean;
  lobby: ClientMultiplayerLobby | null;
  isRoundLoading: boolean;
  roundLoadingInfo: RoundLoadingInfo | null;
  wrongGuesses: WrongGuessEntry[];
  partyAttempts: PartyAttemptEntry[];
  partyFeed: PartyFeedEvent[];
  pendingInvite: LobbyInvitePayload | null;
  systemNotice: { type: 'info' | 'error'; code: string } | null;
  friendsOverview: FriendsOverview;
  isLoadingFriends: boolean;
  incomingRequestCount: number;
  pendingLobbyCode: string | null;
  clearSystemNotice: () => void;
  refreshFriends: () => Promise<void>;
  createLobby: (input: CreateLobbyInput) => Promise<SocketAckResponse>;
  joinLobby: (code: string) => Promise<SocketAckResponse>;
  updateSettings: (
    input: UpdateLobbySettingsInput,
  ) => Promise<SocketAckResponse>;
  inviteFriend: (targetUserId: string) => Promise<SocketAckResponse>;
  kickPlayer: (targetUserId: string) => Promise<SocketAckResponse>;
  leaveLobby: () => Promise<void>;
  startGame: () => Promise<SocketAckResponse>;
  submitGuess: (animeId: string) => Promise<SocketAckResponse>;
  voteNextStep: () => Promise<SocketAckResponse>;
  nextRound: () => Promise<SocketAckResponse>;
  playAgain: () => Promise<SocketAckResponse>;
  dismissInvite: () => void;
  acceptInvite: () => Promise<SocketAckResponse>;
}

const PENDING_LOBBY_STORAGE_KEY = 'anime_guesser_pending_lobby';

const EMPTY_FRIENDS: FriendsOverview = {
  friends: [],
  incomingRequests: [],
  outgoingRequests: [],
};

function extractInviteCodeFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const queryCode = params.get('lobby')?.trim().toUpperCase();
  if (queryCode && /^[A-Z0-9]{6}$/.test(queryCode)) {
    return queryCode;
  }
  const pathMatch = window.location.pathname.match(/^\/lobby\/([A-Za-z0-9]{6})\/?$/i);
  if (pathMatch?.[1]) {
    return pathMatch[1].toUpperCase();
  }
  return null;
}

function cleanInviteCodeFromUrl(): void {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  const hadQuery = params.has('lobby');
  if (hadQuery) {
    params.delete('lobby');
  }
  const isLobbyPath = /^\/lobby\/[A-Za-z0-9]{6}\/?$/i.test(
    window.location.pathname,
  );
  if (hadQuery || isLobbyPath) {
    const nextPath = isLobbyPath ? '/' : window.location.pathname;
    const remaining = params.toString();
    const nextUrl = `${nextPath}${remaining ? `?${remaining}` : ''}${window.location.hash}`;
    window.history.replaceState({}, document.title, nextUrl);
  }
}

function resolveSocketBaseUrl(): string {
  return resolveSocketOrigin();
}

const MultiplayerContext = createContext<MultiplayerContextValue | undefined>(
  undefined,
);

export function MultiplayerProvider({ children }: { children: ReactNode }) {
  const { user, refreshProfile } = useAuth();
  const { notifyPackDrop } = useInventory();
  const socketRef = useRef<Socket | null>(null);
  const lastRoundTokenRef = useRef<string | null>(null);
  const lastDropNotifiedTokenRef = useRef<string | null>(null);
  const lastStepRef = useRef<number>(0);
  const feedSeqRef = useRef<number>(0);
  const refreshedOnceRef = useRef(false);

  const notifyMultiplayerPackDropOnce = useCallback(
    (pack: DroppedPack | null | undefined, roundToken?: string | null) => {
      if (!pack) return;
      const key = roundToken || lastRoundTokenRef.current || `mp-${Date.now()}`;
      if (lastDropNotifiedTokenRef.current === key) {
        return;
      }
      lastDropNotifiedTokenRef.current = key;
      notifyPackDrop(pack);
    },
    [notifyPackDrop],
  );

  const [isConnected, setIsConnected] = useState(false);
  const [lobby, setLobby] = useState<ClientMultiplayerLobby | null>(null);
  const [isRoundLoading, setIsRoundLoading] = useState(false);
  const [roundLoadingInfo, setRoundLoadingInfo] =
    useState<RoundLoadingInfo | null>(null);
  const [wrongGuesses, setWrongGuesses] = useState<WrongGuessEntry[]>([]);
  const [partyAttempts, setPartyAttempts] = useState<PartyAttemptEntry[]>([]);
  const [partyFeed, setPartyFeed] = useState<PartyFeedEvent[]>([]);
  const [pendingInvite, setPendingInvite] =
    useState<LobbyInvitePayload | null>(null);
  const [systemNotice, setSystemNotice] = useState<{
    type: 'info' | 'error';
    code: string;
  } | null>(null);
  const [friendsOverview, setFriendsOverview] =
    useState<FriendsOverview>(EMPTY_FRIENDS);
  const [isLoadingFriends, setIsLoadingFriends] = useState(false);
  const [pendingLobbyCode, setPendingLobbyCode] = useState<string | null>(() => {
    const urlCode = extractInviteCodeFromUrl();
    if (urlCode) {
      try {
        window.sessionStorage.setItem(PENDING_LOBBY_STORAGE_KEY, urlCode);
      } catch {
        // Ignore storage error
      }
      cleanInviteCodeFromUrl();
      return urlCode;
    }
    try {
      return window.sessionStorage.getItem(PENDING_LOBBY_STORAGE_KEY);
    } catch {
      return null;
    }
  });

  const clearSystemNotice = useCallback(() => setSystemNotice(null), []);

  const refreshFriends = useCallback(async () => {
    if (!user) {
      setFriendsOverview(EMPTY_FRIENDS);
      return;
    }
    setIsLoadingFriends(true);
    try {
      const res = await apiClient.get<FriendsOverview>('/friends');
      setFriendsOverview(res.data);
    } catch {
      // Keep existing state on transient error
    } finally {
      setIsLoadingFriends(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      void refreshFriends();
    } else {
      setFriendsOverview(EMPTY_FRIENDS);
      setLobby(null);
      setPendingInvite(null);
      setWrongGuesses([]);
      setPartyAttempts([]);
      setPartyFeed([]);
      setIsRoundLoading(false);
      setRoundLoadingInfo(null);
    }
  }, [user, refreshFriends]);

  // Connect authenticated Socket.IO client to /multiplayer namespace
  useEffect(() => {
    if (!user) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      setIsConnected(false);
      return;
    }

    refreshedOnceRef.current = false;
    const baseUrl = resolveSocketBaseUrl();
    const socket = io(`${baseUrl}/multiplayer`, {
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionAttempts: 10,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setIsConnected(true);
      refreshedOnceRef.current = false;
    });

    socket.on('disconnect', () => {
      setIsConnected(false);
    });

    socket.on('auth:error', () => {
      if (!refreshedOnceRef.current) {
        refreshedOnceRef.current = true;
        void apiClient
          .post('/auth/refresh')
          .then(() => {
            if (socketRef.current === socket && !socket.connected) {
              socket.connect();
            }
          })
          .catch(() => {
            setIsConnected(false);
          });
      }
    });

    const applyIncomingLobbyState = (nextLobby: ClientMultiplayerLobby) => {
      setLobby(nextLobby);
      if (
        nextLobby.status === 'PLAYING' ||
        nextLobby.status === 'ROUND_RESULT' ||
        nextLobby.status === 'FINISHED'
      ) {
        setIsRoundLoading(false);
        setRoundLoadingInfo(null);
      }
      const nextToken = nextLobby.roundState?.roundToken ?? null;
      const nextStep = nextLobby.roundState?.currentStep ?? 0;

      if (nextToken && nextToken !== lastRoundTokenRef.current) {
        lastRoundTokenRef.current = nextToken;
        lastStepRef.current = nextStep;
        setWrongGuesses([]);
        setPartyAttempts([]);
        const initialClueSteps = (nextLobby.roundState?.clues ?? [])
          .filter((c) => c.step <= nextStep)
          .map((c) => {
            feedSeqRef.current += 1;
            return {
              id: `clue-${nextToken}-${c.step}-${feedSeqRef.current}`,
              kind: 'clue' as const,
              step: c.step,
              timestamp: Date.now(),
            };
          });
        setPartyFeed(initialClueSteps);
      } else if (nextToken && nextStep > lastStepRef.current) {
        const prevStep = lastStepRef.current;
        lastStepRef.current = nextStep;
        if (nextLobby.settings.mode === 'text') {
          setPartyFeed((prev) => {
            const existingSteps = new Set(
              prev.filter((e) => e.kind === 'clue').map((e) => e.step),
            );
            const appended: PartyFeedEvent[] = [];
            for (let s = prevStep + 1; s <= nextStep; s += 1) {
              if (!existingSteps.has(s)) {
                feedSeqRef.current += 1;
                appended.push({
                  id: `clue-${nextToken}-${s}-${feedSeqRef.current}`,
                  kind: 'clue',
                  step: s,
                  timestamp: Date.now(),
                });
              }
            }
            return appended.length > 0 ? [...prev, ...appended] : prev;
          });
        }
      } else if (!nextToken) {
        lastRoundTokenRef.current = null;
        lastStepRef.current = 0;
        setWrongGuesses([]);
        setPartyAttempts([]);
        setPartyFeed([]);
      }
    };

    socket.on('lobby:state', applyIncomingLobbyState);

    socket.on('lobby:round-loading', (info: RoundLoadingInfo) => {
      setIsRoundLoading(true);
      setRoundLoadingInfo((prev) => ({
        ...prev,
        ...info,
      }));
    });

    socket.on('lobby:audio-preload', (info: RoundLoadingInfo) => {
      setIsRoundLoading(true);
      setRoundLoadingInfo((prev) => ({
        ...prev,
        ...info,
      }));
    });

    socket.on(
      'lobby:round-started',
      (payload?: {
        currentRound?: number;
        roundState?: ClientMultiplayerRoundState | null;
      }) => {
        setIsRoundLoading(false);
        setRoundLoadingInfo(null);
        setWrongGuesses([]);
        setPartyAttempts([]);
        if (payload?.roundState) {
          const nextRoundState = payload.roundState;
          if (
            nextRoundState.roundToken &&
            nextRoundState.roundToken !== lastRoundTokenRef.current
          ) {
            lastRoundTokenRef.current = nextRoundState.roundToken;
            lastStepRef.current = nextRoundState.currentStep;
            const initialClueSteps = (nextRoundState.clues ?? [])
              .filter((c) => c.step <= nextRoundState.currentStep)
              .map((c) => {
                feedSeqRef.current += 1;
                return {
                  id: `clue-${nextRoundState.roundToken}-${c.step}-${feedSeqRef.current}`,
                  kind: 'clue' as const,
                  step: c.step,
                  timestamp: Date.now(),
                };
              });
            setPartyFeed(initialClueSteps);
          }
          setLobby((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              status: 'PLAYING',
              currentRound: payload.currentRound ?? prev.currentRound,
              roundState: nextRoundState,
            };
          });
        }
      },
    );

    socket.on(
      'lobby:step-unlocked',
      (payload: {
        roundToken?: string;
        clueLang?: AppLanguage;
        currentStep: number;
        totalSteps: number;
        stepStartedAt: number;
        stepEndsAt: number;
        requiredVotes?: number;
        votesCount?: number;
        votesRequired?: number;
        clues?: GameClueItem[];
        images?: ClientMultiplayerImageItem[];
        openingAudioUrl?: string;
        unlockedEndSec?: number;
        comments?: ClientCommentItem[];
        isUnredacted?: boolean;
      }) => {
        const required = payload.votesRequired ?? payload.requiredVotes;
        const count = payload.votesCount ?? 0;

        setLobby((prev) => {
          if (!prev?.roundState) return prev;
          if (
            payload.roundToken &&
            prev.roundState.roundToken !== payload.roundToken
          ) {
            return prev;
          }
          if (payload.currentStep < prev.roundState.currentStep) {
            return prev;
          }
          const nextRequired =
            required ??
            prev.roundState.votesRequired ??
            prev.roundState.nextStepVotesRequired;
          return {
            ...prev,
            roundState: {
              ...prev.roundState,
              clueLang: payload.clueLang ?? prev.roundState.clueLang,
              currentStep: payload.currentStep,
              totalSteps: payload.totalSteps,
              stepStartedAt: payload.stepStartedAt,
              stepEndsAt: payload.stepEndsAt,
              nextStepVotes: [],
              nextStepVotesRequired: nextRequired,
              votesCount: count,
              votesRequired: nextRequired,
              ...(payload.clues ? { clues: payload.clues } : {}),
              ...(payload.images ? { images: payload.images } : {}),
              ...(payload.openingAudioUrl
                ? { openingAudioUrl: payload.openingAudioUrl }
                : {}),
              ...(payload.unlockedEndSec !== undefined
                ? { unlockedEndSec: payload.unlockedEndSec }
                : {}),
              ...(payload.comments ? { comments: payload.comments } : {}),
              ...(payload.isUnredacted !== undefined
                ? { isUnredacted: payload.isUnredacted }
                : {}),
            },
          };
        });

        if (
          payload.currentStep > lastStepRef.current &&
          payload.clues &&
          payload.clues.length > 0
        ) {
          const prevStep = lastStepRef.current;
          const token = payload.roundToken ?? lastRoundTokenRef.current ?? 'step';
          lastStepRef.current = payload.currentStep;
          setPartyFeed((prev) => {
            const existingSteps = new Set(
              prev.filter((e) => e.kind === 'clue').map((e) => e.step),
            );
            const appended: PartyFeedEvent[] = [];
            for (let s = prevStep + 1; s <= payload.currentStep; s += 1) {
              if (!existingSteps.has(s)) {
                feedSeqRef.current += 1;
                appended.push({
                  id: `clue-${token}-${s}-${feedSeqRef.current}`,
                  kind: 'clue',
                  step: s,
                  timestamp: Date.now(),
                });
              }
            }
            return appended.length > 0 ? [...prev, ...appended] : prev;
          });
        }
      },
    );

    socket.on(
      'lobby:round-ended',
      (payload: {
        roundToken?: string;
        clueLang?: AppLanguage;
        winner: MultiplayerRoundWinner | null;
        targetAnime?: RevealedAnimeAnswer | null;
        answer?: RevealedAnimeAnswer | null;
        clues?: GameClueItem[];
        images?: ClientMultiplayerImageItem[];
        imageLabels?: Array<{
          step: number;
          tier: ImageDifficultyTier;
          label: string;
        }>;
        openingAudioUrl?: string;
        openingMeta?: OpeningMetadata | null;
        comments?: ClientCommentItem[];
        isUnredacted?: boolean;
        leaderboard?: MultiplayerPlayer[];
        roundEndsAt?: number;
      }) => {
        const revealed = payload.targetAnime ?? payload.answer ?? null;
        if (
          payload.winner &&
          payload.winner.userId === user.id &&
          payload.winner.droppedPack
        ) {
          notifyMultiplayerPackDropOnce(
            payload.winner.droppedPack,
            payload.roundToken,
          );
        }
        setLobby((prev) => {
          if (!prev?.roundState) return prev;
          if (
            payload.roundToken &&
            prev.roundState.roundToken !== payload.roundToken
          ) {
            return prev;
          }
          return {
            ...prev,
            status: 'ROUND_RESULT',
            players: payload.leaderboard ?? prev.players,
            roundState: {
              ...prev.roundState,
              clueLang: payload.clueLang ?? prev.roundState.clueLang,
              winnerUserId: payload.winner?.userId ?? null,
              winner: payload.winner,
              nextStepVotes: [],
              votesCount: 0,
              targetAnime: revealed ?? prev.roundState.targetAnime ?? null,
              answer: revealed ?? prev.roundState.answer ?? null,
              roundEndsAt: payload.roundEndsAt ?? prev.roundState.roundEndsAt,
              ...(payload.clues ? { clues: payload.clues } : {}),
              ...(payload.images ? { images: payload.images } : {}),
              ...(payload.imageLabels
                ? { imageLabels: payload.imageLabels }
                : {}),
              ...(payload.openingAudioUrl
                ? { openingAudioUrl: payload.openingAudioUrl }
                : {}),
              ...(payload.openingMeta !== undefined
                ? { openingMeta: payload.openingMeta }
                : {}),
              ...(payload.comments ? { comments: payload.comments } : {}),
              ...(payload.isUnredacted !== undefined
                ? { isUnredacted: payload.isUnredacted }
                : {}),
            },
          };
        });
      },
    );

    socket.on('lobby:game-finished', () => {
      void refreshProfile();
    });

    socket.on(
      'lobby:next-step-votes',
      (payload: {
        count?: number;
        required?: number;
        votesCount?: number;
        votesRequired?: number;
        voterIds: string[];
      }) => {
        const votesCount =
          payload.votesCount ?? payload.count ?? payload.voterIds.length;
        const votesRequired = payload.votesRequired ?? payload.required ?? 1;

        setLobby((prev) => {
          if (!prev?.roundState) return prev;
          return {
            ...prev,
            roundState: {
              ...prev.roundState,
              nextStepVotes: payload.voterIds,
              nextStepVotesRequired: votesRequired,
              votesCount,
              votesRequired,
            },
          };
        });

        if (votesCount > 0) {
          const activeStep = lastStepRef.current;
          setPartyFeed((prev) => {
            const last = prev[prev.length - 1];
            if (
              last &&
              last.kind === 'vote' &&
              last.step === activeStep &&
              last.count === votesCount &&
              last.required === votesRequired
            ) {
              return prev;
            }
            feedSeqRef.current += 1;
            return [
              ...prev,
              {
                id: `vote-${feedSeqRef.current}`,
                kind: 'vote',
                step: activeStep,
                count: votesCount,
                required: votesRequired,
                timestamp: Date.now(),
              },
            ];
          });
        }
      },
    );

    socket.on(
      'lobby:player-attempted',
      (payload: {
        userId: string;
        nickname: string;
        guessedTitle: string;
        timestamp: number;
      }) => {
        feedSeqRef.current += 1;
        const entryId = `attempt-${payload.timestamp}-${feedSeqRef.current}`;
        setPartyAttempts((prev) => [
          ...prev,
          {
            id: entryId,
            userId: payload.userId,
            nickname: payload.nickname,
            guessedTitle: payload.guessedTitle,
            timestamp: payload.timestamp,
          },
        ]);
        setPartyFeed((prev) => [
          ...prev,
          {
            id: entryId,
            kind: 'attempt',
            userId: payload.userId,
            nickname: payload.nickname,
            guessedTitle: payload.guessedTitle,
            timestamp: payload.timestamp,
          },
        ]);
      },
    );

    socket.on(
      'lobby:guess-result',
      (payload: {
        correct: boolean;
        animeId: string;
        title: string;
        droppedPack?: DroppedPack | null;
        winner?: MultiplayerRoundWinner | null;
        targetAnime?: RevealedAnimeAnswer | null;
        answer?: RevealedAnimeAnswer | null;
      }) => {
        if (!payload.correct) {
          setWrongGuesses((prev) => [
            ...prev,
            { animeId: payload.animeId, title: payload.title },
          ]);
          return;
        }
        const packToNotify =
          payload.droppedPack ??
          (payload.winner?.userId === user.id
            ? payload.winner.droppedPack
            : null);
        if (packToNotify) {
          notifyMultiplayerPackDropOnce(packToNotify, lastRoundTokenRef.current);
        }
        const revealed = payload.targetAnime ?? payload.answer ?? null;
        if (revealed) {
          setLobby((prev) => {
            if (!prev?.roundState) return prev;
            return {
              ...prev,
              status: 'ROUND_RESULT',
              roundState: {
                ...prev.roundState,
                winner: payload.winner ?? prev.roundState.winner,
                winnerUserId:
                  payload.winner?.userId ?? prev.roundState.winnerUserId,
                targetAnime: revealed,
                answer: revealed,
              },
            };
          });
        }
      },
    );

    socket.on('lobby:kicked', () => {
      setLobby(null);
      setWrongGuesses([]);
      setPartyAttempts([]);
      setPartyFeed([]);
      setIsRoundLoading(false);
      setSystemNotice({ type: 'error', code: 'KICKED_FROM_LOBBY' });
    });

    socket.on('lobby:error', (payload: { code?: string }) => {
      setIsRoundLoading(false);
      setSystemNotice({
        type: 'error',
        code: payload?.code || 'UNKNOWN_ERROR',
      });
    });

    socket.on('lobby:invite-received', (invite: LobbyInvitePayload) => {
      setPendingInvite(invite);
    });

    socket.on('friend:request-received', () => {
      void refreshFriends();
    });

    socket.on('friend:request-accepted', () => {
      void refreshFriends();
    });

    socket.on('friend:updated', () => {
      void refreshFriends();
    });

    socket.on(
      'friend:presence',
      (payload: { userId: string; isOnline: boolean }) => {
        setFriendsOverview((prev) => ({
          ...prev,
          friends: prev.friends
            .map((f) =>
              f.id === payload.userId ? { ...f, isOnline: payload.isOnline } : f,
            )
            .sort((a, b) => {
              if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
              return a.nickname.localeCompare(b.nickname);
            }),
        }));
      },
    );

    return () => {
      socket.disconnect();
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
      setIsConnected(false);
    };
  }, [user, refreshFriends, refreshProfile, notifyMultiplayerPackDropOnce]);

  const emitWithAck = useCallback(
    (event: string, payload?: unknown): Promise<SocketAckResponse> => {
      return new Promise((resolve) => {
        const socket = socketRef.current;
        if (!socket || !socket.connected) {
          resolve({ ok: false, error: 'SOCKET_DISCONNECTED' });
          return;
        }
        socket.emit(event, payload, (response: SocketAckResponse) => {
          resolve(response ?? { ok: false, error: 'UNKNOWN_ERROR' });
        });
      });
    },
    [],
  );

  const createLobby = useCallback(
    async (input: CreateLobbyInput): Promise<SocketAckResponse> => {
      const res = await emitWithAck('lobby:create', input);
      if (res.ok && res.lobby) {
        setLobby(res.lobby);
        setWrongGuesses([]);
        setPartyAttempts([]);
        setPartyFeed([]);
      }
      return res;
    },
    [emitWithAck],
  );

  const joinLobby = useCallback(
    async (rawCode: string): Promise<SocketAckResponse> => {
      const code = rawCode.trim().toUpperCase();
      const res = await emitWithAck('lobby:join', { code });
      if (res.ok && res.lobby) {
        setLobby(res.lobby);
        setPendingInvite(null);
      }
      return res;
    },
    [emitWithAck],
  );

  // Auto-join pending invite link code once authenticated & connected
  useEffect(() => {
    if (!user || !isConnected || !pendingLobbyCode) return;
    const codeToJoin = pendingLobbyCode;
    setPendingLobbyCode(null);
    try {
      window.sessionStorage.removeItem(PENDING_LOBBY_STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
    void joinLobby(codeToJoin).then((res) => {
      if (!res.ok) {
        setSystemNotice({
          type: 'error',
          code: res.error || 'LOBBY_NOT_FOUND',
        });
      }
    });
  }, [user, isConnected, pendingLobbyCode, joinLobby]);

  const updateSettings = useCallback(
    async (input: UpdateLobbySettingsInput): Promise<SocketAckResponse> => {
      return emitWithAck('lobby:update-settings', {
        ...input,
        code: lobby?.code,
      });
    },
    [emitWithAck, lobby?.code],
  );

  const inviteFriend = useCallback(
    async (targetUserId: string): Promise<SocketAckResponse> => {
      return emitWithAck('lobby:invite-friend', {
        code: lobby?.code,
        targetUserId,
      });
    },
    [emitWithAck, lobby?.code],
  );

  const kickPlayer = useCallback(
    async (targetUserId: string): Promise<SocketAckResponse> => {
      return emitWithAck('lobby:kick', {
        code: lobby?.code,
        targetUserId,
      });
    },
    [emitWithAck, lobby?.code],
  );

  const leaveLobby = useCallback(async (): Promise<void> => {
    if (lobby?.code) {
      await emitWithAck('lobby:leave', { code: lobby.code });
    }
    setLobby(null);
    setWrongGuesses([]);
    setPartyAttempts([]);
    setPartyFeed([]);
    setIsRoundLoading(false);
    setRoundLoadingInfo(null);
  }, [emitWithAck, lobby?.code]);

  const startGame = useCallback(async (): Promise<SocketAckResponse> => {
    return emitWithAck('lobby:start', { code: lobby?.code });
  }, [emitWithAck, lobby?.code]);

  const submitGuess = useCallback(
    async (animeId: string): Promise<SocketAckResponse> => {
      const res = await emitWithAck('lobby:guess', {
        code: lobby?.code,
        animeId,
      });
      if (res.ok && res.correct && res.droppedPack) {
        notifyMultiplayerPackDropOnce(
          res.droppedPack,
          lastRoundTokenRef.current,
        );
      }
      return res;
    },
    [emitWithAck, lobby?.code, notifyMultiplayerPackDropOnce],
  );

  const voteNextStep = useCallback(async (): Promise<SocketAckResponse> => {
    return emitWithAck('lobby:vote-next-step', { code: lobby?.code });
  }, [emitWithAck, lobby?.code]);

  const nextRound = useCallback(async (): Promise<SocketAckResponse> => {
    return emitWithAck('lobby:next-round', { code: lobby?.code });
  }, [emitWithAck, lobby?.code]);

  const playAgain = useCallback(async (): Promise<SocketAckResponse> => {
    return emitWithAck('lobby:play-again', { code: lobby?.code });
  }, [emitWithAck, lobby?.code]);

  const dismissInvite = useCallback(() => setPendingInvite(null), []);

  const acceptInvite = useCallback(async (): Promise<SocketAckResponse> => {
    if (!pendingInvite) {
      return { ok: false, error: 'LOBBY_NOT_FOUND' };
    }
    const code = pendingInvite.code;
    setPendingInvite(null);
    return joinLobby(code);
  }, [pendingInvite, joinLobby]);

  const incomingRequestCount = friendsOverview.incomingRequests.length;

  const value = useMemo<MultiplayerContextValue>(
    () => ({
      isConnected,
      lobby,
      isRoundLoading,
      roundLoadingInfo,
      wrongGuesses,
      partyAttempts,
      partyFeed,
      pendingInvite,
      systemNotice,
      friendsOverview,
      isLoadingFriends,
      incomingRequestCount,
      pendingLobbyCode,
      clearSystemNotice,
      refreshFriends,
      createLobby,
      joinLobby,
      updateSettings,
      inviteFriend,
      kickPlayer,
      leaveLobby,
      startGame,
      submitGuess,
      voteNextStep,
      nextRound,
      playAgain,
      dismissInvite,
      acceptInvite,
    }),
    [
      isConnected,
      lobby,
      isRoundLoading,
      roundLoadingInfo,
      wrongGuesses,
      partyAttempts,
      partyFeed,
      pendingInvite,
      systemNotice,
      friendsOverview,
      isLoadingFriends,
      incomingRequestCount,
      pendingLobbyCode,
      clearSystemNotice,
      refreshFriends,
      createLobby,
      joinLobby,
      updateSettings,
      inviteFriend,
      kickPlayer,
      leaveLobby,
      startGame,
      submitGuess,
      voteNextStep,
      nextRound,
      playAgain,
      dismissInvite,
      acceptInvite,
    ],
  );

  return (
    <MultiplayerContext.Provider value={value}>
      {children}
    </MultiplayerContext.Provider>
  );
}

export function useMultiplayer(): MultiplayerContextValue {
  const ctx = useContext(MultiplayerContext);
  if (!ctx) {
    throw new Error('useMultiplayer must be used within a MultiplayerProvider');
  }
  return ctx;
}
