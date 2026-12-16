import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Award,
  Check,
  ChevronDown,
  ChevronUp,
  FileText,
  Flag,
  Flame,
  Loader2,
  RotateCcw,
  SendHorizontal,
  SkipForward,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import {
  AnimeAutocompleteInput,
  AnimeSearchResultItem,
} from '../components/AnimeAutocompleteInput';
import { useAuth } from '../context/AuthContext';
import { useInventory } from '../context/InventoryContext';
import { AppLanguage, useLanguage } from '../context/LanguageContext';
import { useGlobalTypeToSearch } from '../hooks/useGlobalTypeToSearch';
import type { DroppedPack } from '../utils/cards';
import { formatRatingDelta } from '../utils/rating';

export type ClueDifficulty = 'HARD' | 'MEDIUM' | 'EASY';
export type RoundStatus = 'IN_PROGRESS' | 'WON' | 'LOST';

export interface GameClueItem {
  step: number;
  difficulty: ClueDifficulty;
  text: string;
}

export interface GameGuessEntry {
  animeId: string;
  title: string;
  isCorrect: boolean;
  step?: number;
}

export interface UserGameStats {
  currentStreak: number;
  maxStreak: number;
  rating: number;
}

export interface RevealedAnimeAnswer {
  id: string;
  anilistId: number | null;
  titleEn: string | null;
  titleRomaji: string | null;
  titleJa: string | null;
  titleUk: string | null;
  titleRu: string | null;
  synonyms: string[];
  coverUrl: string | null;
  year?: number | null;
}

export interface ForfeitedRoundPenalty {
  ratingDelta: number;
  newRating: number;
  previousAnswer?: RevealedAnimeAnswer | null;
}

export interface SoloGameResponse {
  sessionId?: string;
  status: RoundStatus;
  lang?: AppLanguage;
  restored?: boolean;
  unlockedStep: number;
  maxSteps: number;
  unlockedClues: GameClueItem[];
  allClues?: GameClueItem[];
  guesses: GameGuessEntry[];
  earnedPoints?: number;
  ratingDelta?: number;
  newRating?: number;
  forfeitedPrevious?: ForfeitedRoundPenalty;
  droppedPack?: DroppedPack | null;
  userStats: UserGameStats;
  answer: RevealedAnimeAnswer | null;
}

interface ActiveSoloGameResponse {
  active: boolean;
  session: SoloGameResponse | null;
}

type ChatStreamEvent =
  | { id: string; kind: 'clue'; step: number }
  | {
      id: string;
      kind: 'guess';
      animeId: string;
      title: string;
      coverUrl: string | null;
      status: 'pending' | 'correct' | 'wrong' | 'wrong-final';
    }
  | { id: string; kind: 'skip'; step: number };

interface SoloGameTestProps {
  isViewActive?: boolean;
  onStatsUpdate?: (stats: UserGameStats) => void;
}

function getLocalizedAnimeTitle(
  item: {
    titleUk?: string | null;
    titleRu?: string | null;
    titleEn?: string | null;
    titleRomaji?: string | null;
    titleJa?: string | null;
  },
  lang: AppLanguage,
): string {
  if (lang === 'uk' && item.titleUk) return item.titleUk;
  if (lang === 'ru' && item.titleRu) return item.titleRu;
  return item.titleEn || item.titleRomaji || item.titleUk || item.titleRu || item.titleJa || 'Unknown';
}

export function SoloGameTest({
  isViewActive = true,
  onStatsUpdate,
}: SoloGameTestProps) {
  const { refreshProfile } = useAuth();
  const { notifyPackDrop } = useInventory();
  const { lang, t } = useLanguage();

  const [gameState, setGameState] = useState<SoloGameResponse | null>(null);
  const [chatEvents, setChatEvents] = useState<ChatStreamEvent[]>([]);
  const [selectedAnime, setSelectedAnime] =
    useState<AnimeSearchResultItem | null>(null);
  const [autocompleteKey, setAutocompleteKey] = useState(0);
  const [isStarting, setIsStarting] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSwitchingLang, setIsSwitchingLang] = useState(false);
  const [showUnrevealed, setShowUnrevealed] = useState(false);
  const [confirmingForfeit, setConfirmingForfeit] = useState(false);
  const [forfeitNotice, setForfeitNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);

  const lastSyncedLangRef = useRef<AppLanguage | null>(null);
  const langRequestSeqRef = useRef(0);
  const streamRef = useRef<HTMLDivElement | null>(null);
  const streamEndRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const submittingRef = useRef(false);
  const eventSeqRef = useRef(0);

  const nextEventId = (prefix: string) => {
    eventSeqRef.current += 1;
    return `${prefix}-${eventSeqRef.current}`;
  };

  const buildChatEventsFromSession = useCallback(
    (data: SoloGameResponse): ChatStreamEvent[] => {
      const events: ChatStreamEvent[] = [];
      const guessesByStep = new Map<number, GameGuessEntry[]>();
      const fallbackGuesses: GameGuessEntry[] = [];

      data.guesses.forEach((guess, idx) => {
        const assignedStep =
          typeof guess.step === 'number' && guess.step >= 1
            ? guess.step
            : idx + 1;
        if (assignedStep <= data.unlockedStep) {
          const list = guessesByStep.get(assignedStep) ?? [];
          list.push(guess);
          guessesByStep.set(assignedStep, list);
        } else {
          fallbackGuesses.push(guess);
        }
      });

      for (const clue of data.unlockedClues) {
        events.push({
          id: nextEventId(`clue-${clue.step}`),
          kind: 'clue',
          step: clue.step,
        });
        const stepGuesses = guessesByStep.get(clue.step) ?? [];
        for (const g of stepGuesses) {
          events.push({
            id: nextEventId('guess'),
            kind: 'guess',
            animeId: g.animeId,
            title: g.title,
            coverUrl: null,
            status: g.isCorrect
              ? 'correct'
              : data.status === 'LOST'
                ? 'wrong-final'
                : 'wrong',
          });
        }
      }

      for (const g of fallbackGuesses) {
        events.push({
          id: nextEventId('guess'),
          kind: 'guess',
          animeId: g.animeId,
          title: g.title,
          coverUrl: null,
          status: g.isCorrect
            ? 'correct'
            : data.status === 'LOST'
              ? 'wrong-final'
              : 'wrong',
        });
      }

      return events;
    },
    [],
  );

  const difficultyLabelMap: Record<ClueDifficulty, string> = {
    HARD: t.mpClueHard,
    MEDIUM: t.mpClueMedium,
    EASY: t.mpClueEasy,
  };

  const syncUserStats = useCallback(
    (data: SoloGameResponse) => {
      onStatsUpdate?.(data.userStats);
      if (
        data.status === 'WON' ||
        data.status === 'LOST' ||
        data.forfeitedPrevious
      ) {
        void refreshProfile();
      }
    },
    [onStatsUpdate, refreshProfile],
  );

  const scrollStreamToBottom = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      stream.scrollTo({ top: stream.scrollHeight, behavior: 'smooth' });
    }
    streamEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, []);

  // Smoothly auto-scroll the chat stream whenever messages, typing state, or verdict change
  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      scrollStreamToBottom();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [
    chatEvents.length,
    isStarting,
    isSubmitting,
    gameState?.status,
    gameState?.answer?.id,
    showUnrevealed,
    scrollStreamToBottom,
  ]);

  useEffect(() => {
    setFailedCoverUrl(null);
  }, [gameState?.sessionId, gameState?.answer?.coverUrl]);

  const handleStartRound = useCallback(
    async (explicitLang?: AppLanguage, forceNew = false) => {
      const activeLang: AppLanguage = explicitLang ?? lang;
      lastSyncedLangRef.current = activeLang;
      setIsStarting(true);
      setConfirmingForfeit(false);
      setErrorMessage(null);
      setForfeitNotice(null);
      setSelectedAnime(null);
      setShowUnrevealed(false);
      setChatEvents([]);
      setAutocompleteKey((prev) => prev + 1);

      try {
        const response = await apiClient.post<SoloGameResponse>('/game/start', {
          lang: activeLang,
          forceNew,
        });
        const data = response.data;
        setGameState(data);
        setChatEvents(buildChatEventsFromSession(data));
        lastSyncedLangRef.current = data.lang ?? activeLang;
        if (data.forfeitedPrevious) {
          setForfeitNotice(t.newRoundForfeitedNotice);
        }
        syncUserStats(data);
      } catch (err: unknown) {
        const msg =
          (err as { response?: { data?: { message?: string | string[] } } })
            ?.response?.data?.message ?? t.chatErrStart;
        setErrorMessage(Array.isArray(msg) ? msg.join(', ') : String(msg));
      } finally {
        setIsStarting(false);
      }
    },
    [
      buildChatEventsFromSession,
      lang,
      syncUserStats,
      t.chatErrStart,
      t.newRoundForfeitedNotice,
    ],
  );

  // On mount, restore any active unsolved round from server (F5 protection); otherwise start fresh
  useEffect(() => {
    let cancelled = false;
    const bootstrapRound = async () => {
      setIsStarting(true);
      setErrorMessage(null);
      try {
        const activeRes = await apiClient.get<ActiveSoloGameResponse>(
          '/game/active',
          { params: { lang } },
        );
        if (cancelled) return;
        if (activeRes.data.active && activeRes.data.session) {
          const restored = activeRes.data.session;
          setGameState(restored);
          setChatEvents(buildChatEventsFromSession(restored));
          lastSyncedLangRef.current = restored.lang ?? lang;
          syncUserStats(restored);
          setIsStarting(false);
          return;
        }
      } catch {
        // Fall through to POST /game/start (which also restores active state server-side)
      }
      if (!cancelled) {
        await handleStartRound(lang, false);
      }
    };
    void bootstrapRound();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dismiss forfeit confirmation bar on Escape
  useEffect(() => {
    if (!confirmingForfeit) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setConfirmingForfeit(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmingForfeit]);

  // Refresh the current round's clues in the newly selected language without resetting chat or streak
  useEffect(() => {
    if (
      !gameState ||
      isStarting ||
      lastSyncedLangRef.current === null ||
      lastSyncedLangRef.current === lang
    ) {
      return;
    }

    const requestId = ++langRequestSeqRef.current;
    lastSyncedLangRef.current = lang;
    setIsSwitchingLang(true);
    setErrorMessage(null);

    void apiClient
      .post<SoloGameResponse>('/game/language', { lang })
      .then((response) => {
        if (langRequestSeqRef.current !== requestId) return;
        setGameState(response.data);
        lastSyncedLangRef.current = response.data.lang ?? lang;
      })
      .catch((err: unknown) => {
        if (langRequestSeqRef.current !== requestId) return;
        const msg =
          (err as { response?: { data?: { message?: string | string[] } } })
            ?.response?.data?.message ?? t.chatErrLangSync;
        setErrorMessage(Array.isArray(msg) ? msg.join(', ') : String(msg));
      })
      .finally(() => {
        if (langRequestSeqRef.current === requestId) {
          setIsSwitchingLang(false);
        }
      });
  }, [lang, gameState, isStarting, t.chatErrLangSync]);

  const handleGuessSubmit = async () => {
    if (
      !selectedAnime ||
      !gameState ||
      gameState.status !== 'IN_PROGRESS' ||
      isSubmitting ||
      submittingRef.current
    ) {
      return;
    }

    const submittedAnime = selectedAnime;
    const submittedTitle = getLocalizedAnimeTitle(submittedAnime, lang);
    const prevUnlockedStep = gameState.unlockedStep;
    const pendingEventId = nextEventId('guess');

    submittingRef.current = true;
    setIsSubmitting(true);
    setConfirmingForfeit(false);
    setForfeitNotice(null);
    setErrorMessage(null);
    setSelectedAnime(null);
    setAutocompleteKey((prev) => prev + 1);

    setChatEvents((prev) => [
      ...prev,
      {
        id: pendingEventId,
        kind: 'guess',
        animeId: String(submittedAnime.id),
        title: submittedTitle,
        coverUrl: submittedAnime.coverUrl ?? null,
        status: 'pending',
      },
    ]);

    try {
      const response = await apiClient.post<SoloGameResponse>('/game/guess', {
        animeId: String(submittedAnime.id),
      });
      const data = response.data;
      setGameState(data);
      syncUserStats(data);
      if (data.droppedPack) {
        notifyPackDrop(data.droppedPack);
      }

      const latestGuess = data.guesses[data.guesses.length - 1];
      const wasCorrect = latestGuess?.isCorrect === true || data.status === 'WON';
      const newlyUnlocked = data.unlockedClues.filter(
        (c) => c.step > prevUnlockedStep,
      );

      setChatEvents((prev) => {
        const updated = prev.map((ev) =>
          ev.id === pendingEventId && ev.kind === 'guess'
            ? {
                ...ev,
                status: wasCorrect
                  ? ('correct' as const)
                  : data.status === 'LOST'
                    ? ('wrong-final' as const)
                    : ('wrong' as const),
              }
            : ev,
        );

        const appendedClues: ChatStreamEvent[] = newlyUnlocked.map((c) => ({
          id: nextEventId(`clue-${c.step}`),
          kind: 'clue',
          step: c.step,
        }));

        return [...updated, ...appendedClues];
      });
    } catch (err: unknown) {
      // Roll back optimistic bubble on server rejection (e.g. duplicate guess)
      setChatEvents((prev) => prev.filter((ev) => ev.id !== pendingEventId));
      const msg =
        (err as { response?: { data?: { message?: string | string[] } } })
          ?.response?.data?.message ?? t.chatErrGuess;
      setErrorMessage(Array.isArray(msg) ? msg.join(', ') : String(msg));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSkipClue = async () => {
    if (!gameState || gameState.status !== 'IN_PROGRESS' || isSubmitting) return;

    const prevUnlockedStep = gameState.unlockedStep;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await apiClient.post<SoloGameResponse>('/game/guess', {
        skip: true,
      });
      const data = response.data;
      setGameState(data);
      syncUserStats(data);
      if (data.droppedPack) {
        notifyPackDrop(data.droppedPack);
      }

      const newlyUnlocked = data.unlockedClues.filter(
        (c) => c.step > prevUnlockedStep,
      );

      if (newlyUnlocked.length > 0) {
        setChatEvents((prev) => [
          ...prev,
          {
            id: nextEventId('skip'),
            kind: 'skip',
            step: newlyUnlocked[0].step,
          },
          ...newlyUnlocked.map((c) => ({
            id: nextEventId(`clue-${c.step}`),
            kind: 'clue' as const,
            step: c.step,
          })),
        ]);
      }
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string | string[] } } })
          ?.response?.data?.message ?? t.chatErrSkip;
      setErrorMessage(Array.isArray(msg) ? msg.join(', ') : String(msg));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleGiveUp = async () => {
    if (!gameState || gameState.status !== 'IN_PROGRESS' || isSubmitting) return;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await apiClient.post<SoloGameResponse>('/game/give-up');
      setGameState(response.data);
      setSelectedAnime(null);
      setAutocompleteKey((prev) => prev + 1);
      syncUserStats(response.data);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string | string[] } } })
          ?.response?.data?.message ?? t.chatErrGiveUp;
      setErrorMessage(Array.isArray(msg) ? msg.join(', ') : String(msg));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const cluesByStep = useMemo(() => {
    const map = new Map<number, GameClueItem>();
    for (const clue of gameState?.unlockedClues ?? []) {
      map.set(clue.step, clue);
    }
    return map;
  }, [gameState?.unlockedClues]);

  const remainingUnrevealedClues = useMemo(() => {
    if (!gameState?.allClues) return [];
    return gameState.allClues.filter((c) => c.step > gameState.unlockedStep);
  }, [gameState?.allClues, gameState?.unlockedStep]);

  const isPlaying = gameState?.status === 'IN_PROGRESS';
  const maxSteps = gameState?.maxSteps ?? 6;
  const unlockedStep = gameState?.unlockedStep ?? 0;
  const remainingSteps = Math.max(0, maxSteps - unlockedStep);
  const currentStreak = gameState?.userStats?.currentStreak ?? 0;
  const showTypingIndicator = isStarting || isSubmitting || isSwitchingLang;

  useGlobalTypeToSearch(searchInputRef, {
    enabled:
      isViewActive &&
      isPlaying &&
      !isStarting &&
      !isSubmitting &&
      !confirmingForfeit,
  });

  const handleNewRoundClick = () => {
    if (isStarting || isSubmitting) return;
    if (isPlaying) {
      setConfirmingForfeit((prev) => !prev);
      return;
    }
    void handleStartRound(lang, false);
  };

  return (
    <section
      className="archivist-chat-shell kinetic-clue-shell"
      data-hue-mode="text"
      aria-label={t.modeAiClues}
    >
      {/* Unified Kinetic Game Header Banner */}
      <header className="game-header-banner in-shell">
        <div className="game-header-banner-main compact">
          <div className="game-header-banner-left">
            <span className="game-header-banner-icon compact" aria-hidden="true">
              <FileText size={19} strokeWidth={2} />
            </span>
            <div className="game-header-banner-copy">
              <h1 className="game-header-banner-title compact">
                {t.modeAiClues}
              </h1>
              {isSwitchingLang && (
                <span className="archivist-sync-note" role="status">
                  <Loader2 size={11} strokeWidth={1.75} className="spin-icon" />
                  <span>{t.switchingClueLang}</span>
                </span>
              )}
            </div>
          </div>

          <div className="game-header-banner-stats">
            <span className="stat-pill">
              <span className="stat-pill-label archivist-chip-prefix">
                {t.chatStepCounterPrefix}
              </span>
              <span className="stat-pill-value">
                {unlockedStep}/{maxSteps}
              </span>
            </span>

            <span
              className={`stat-pill ${currentStreak > 0 ? 'warning' : ''}`}
              title={t.streakLabel}
            >
              <Flame size={13} strokeWidth={2} className={currentStreak > 0 ? 'stat-pill-flame-active' : ''} />
              <span className="stat-pill-value">{currentStreak}</span>
            </span>

            <button
              type="button"
              className="btn-tactile btn-tactile-secondary sm kinetic-new-round-btn"
              disabled={isStarting || isSubmitting}
              title={isPlaying ? t.newRoundForfeitTooltip : undefined}
              onClick={handleNewRoundClick}
            >
              <RotateCcw size={13} strokeWidth={2} />
              <span>{t.chatNewRoundBtn}</span>
              {isPlaying && (
                <span className="new-round-penalty-pill font-mono">
                  {t.newRoundPenaltyBadge}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Compact Forfeit Confirmation Bar when abandoning an unsolved round */}
      {confirmingForfeit && isPlaying && (
        <div className="forfeit-confirm-strip" role="alert">
          <span className="forfeit-confirm-copy">
            <AlertTriangle size={14} strokeWidth={1.75} />
            <span>{t.newRoundForfeitConfirmPrompt}</span>
          </span>
          <div className="forfeit-confirm-actions">
            <button
              type="button"
              className="forfeit-confirm-btn font-mono"
              disabled={isStarting || isSubmitting}
              onClick={() => void handleStartRound(lang, true)}
            >
              {t.newRoundForfeitConfirmBtn}
            </button>
            <button
              type="button"
              className="forfeit-cancel-btn"
              onClick={() => setConfirmingForfeit(false)}
            >
              {t.newRoundForfeitCancelBtn}
            </button>
          </div>
        </div>
      )}

      {/* Brief Notice after forfeiting previous unsolved round */}
      {forfeitNotice && !confirmingForfeit && (
        <div className="forfeit-notice-strip" role="status">
          <span className="font-mono">{forfeitNotice}</span>
          <button
            type="button"
            className="archivist-error-close"
            onClick={() => setForfeitNotice(null)}
            aria-label={t.modalCloseBtn}
          >
            <X size={13} strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Inline Error Banner */}
      {errorMessage && (
        <div className="archivist-error-strip" role="alert">
          <span>{errorMessage}</span>
          <button
            type="button"
            className="archivist-error-close"
            onClick={() => setErrorMessage(null)}
            aria-label={t.modalCloseBtn}
          >
            <X size={14} strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Scrollable Chat Message Stream */}
      <div
        ref={streamRef}
        className="archivist-chat-stream"
        role="log"
        aria-live="polite"
      >
        {chatEvents.map((event) => {
          if (event.kind === 'clue') {
            const clue = cluesByStep.get(event.step);
            if (!clue) return null;
            const paddedStep = String(clue.step).padStart(2, '0');

            return (
              <article key={event.id} className="chat-msg-row incoming">
                <div className="chat-clue-bubble kinetic-clue-card">
                  <div className="chat-clue-header">
                    <div className="clue-card-index-group">
                      <span className="clue-index-badge font-mono">
                        {paddedStep}
                      </span>
                      <span className="chat-clue-tag font-mono">
                        {t.chatClueTagPrefix}
                      </span>
                    </div>
                    <span
                      className={`chat-diff-tag font-mono diff-${clue.difficulty.toLowerCase()}`}
                    >
                      {difficultyLabelMap[clue.difficulty]}
                    </span>
                  </div>
                  <p className="chat-clue-body">{clue.text}</p>
                </div>
              </article>
            );
          }

          if (event.kind === 'skip') {
            return (
              <div key={event.id} className="chat-system-divider font-mono">
                <span>{t.chatSkippedNotice}</span>
              </div>
            );
          }

          return (
            <div key={event.id} className="chat-msg-row outgoing">
              <div className="chat-outgoing-group">
                <div
                  className={`chat-guess-bubble kinetic-guess-pill status-${event.status}`}
                >
                  {event.coverUrl && (
                    <img
                      src={event.coverUrl}
                      alt={event.title}
                      referrerPolicy="no-referrer"
                      className="chat-guess-thumb"
                    />
                  )}
                  <div className="chat-guess-content">
                    <span className="chat-guess-kicker font-mono">
                      {t.chatYourGuessTag}
                    </span>
                    <strong className="chat-guess-title">{event.title}</strong>
                  </div>
                  {(event.status === 'wrong' ||
                    event.status === 'wrong-final') && (
                    <span
                      className="guess-pill-status-icon wrong"
                      aria-hidden="true"
                    >
                      <X size={13} strokeWidth={2.25} />
                    </span>
                  )}
                  {event.status === 'correct' && (
                    <span
                      className="guess-pill-status-icon correct"
                      aria-hidden="true"
                    >
                      <Check size={13} strokeWidth={2.25} />
                    </span>
                  )}
                </div>

                {(event.status === 'wrong' ||
                  event.status === 'wrong-final') && (
                  <div className="chat-guess-feedback wrong">
                    <X size={12} strokeWidth={2} />
                    <span>
                      {event.status === 'wrong-final'
                        ? t.chatWrongGuessFinalStatus
                        : t.chatWrongGuessStatus}
                    </span>
                  </div>
                )}

                {event.status === 'correct' && (
                  <div className="chat-guess-feedback correct">
                    <Check size={12} strokeWidth={2} />
                    <span>{t.chatCorrectGuessStatus}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Typing Indicator while starting round, unlocking clue, or syncing language */}
        {showTypingIndicator && (
          <div className="chat-msg-row incoming">
            <div className="chat-typing-bubble" role="status">
              <span className="chat-typing-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              <span className="chat-typing-label">
                {isSwitchingLang ? t.switchingClueLang : t.chatTypingStatus}
              </span>
            </div>
          </div>
        )}

        {/* Inline Round End "Archival Verdict" Card */}
        {gameState &&
          (gameState.status === 'WON' || gameState.status === 'LOST') && (
            <article
              className={`archival-verdict-card ${
                gameState.status === 'WON' ? 'verdict-won' : 'verdict-lost'
              }`}
            >
              <div className="verdict-top-bar">
                <span
                  className={`verdict-stamp font-mono ${
                    gameState.status === 'WON' ? 'won' : 'lost'
                  }`}
                >
                  {gameState.status === 'WON'
                    ? t.chatVerdictWonStamp
                    : t.chatVerdictLostStamp}
                </span>

                <div className="verdict-metrics font-mono">
                  <span className="verdict-step-badge">
                    {t.chatVerdictStepsLabel}: {gameState.unlockedStep}/
                    {gameState.maxSteps}
                  </span>

                  {typeof gameState.ratingDelta === 'number' && (
                    <span
                      className={`verdict-delta-badge ${
                        gameState.ratingDelta > 0
                          ? 'positive'
                          : gameState.ratingDelta < 0
                            ? 'negative'
                            : 'neutral'
                      }`}
                    >
                      {gameState.ratingDelta >= 0 ? (
                        <TrendingUp size={13} strokeWidth={1.75} />
                      ) : (
                        <TrendingDown size={13} strokeWidth={1.75} />
                      )}
                      <span>{formatRatingDelta(gameState.ratingDelta)}</span>
                    </span>
                  )}

                  {typeof gameState.newRating === 'number' && (
                    <span className="verdict-total-badge">
                      <Award size={12} strokeWidth={1.75} />
                      <span>{gameState.newRating}</span>
                    </span>
                  )}
                </div>
              </div>

              {gameState.answer && (
                <div className="verdict-dossier-body">
                  {gameState.answer.coverUrl &&
                  failedCoverUrl !== gameState.answer.coverUrl ? (
                    <img
                      src={gameState.answer.coverUrl}
                      alt={getLocalizedAnimeTitle(gameState.answer, lang)}
                      referrerPolicy="no-referrer"
                      onLoad={scrollStreamToBottom}
                      onError={() =>
                        setFailedCoverUrl(gameState.answer?.coverUrl ?? null)
                      }
                      className="verdict-poster"
                    />
                  ) : (
                    <div
                      className="verdict-poster-fallback"
                      aria-hidden="true"
                    >
                      <Archive size={22} strokeWidth={1.6} />
                    </div>
                  )}
                  <div className="verdict-titles">
                    <h3 className="verdict-primary-title">
                      {getLocalizedAnimeTitle(gameState.answer, lang)}
                    </h3>
                    <div className="verdict-alt-list">
                      {gameState.answer.titleRomaji && (
                        <span>
                          <strong className="font-mono">ROMAJI</strong>{' '}
                          {gameState.answer.titleRomaji}
                        </span>
                      )}
                      {gameState.answer.titleEn &&
                        gameState.answer.titleEn !==
                          getLocalizedAnimeTitle(gameState.answer, lang) && (
                          <span>
                            <strong className="font-mono">EN</strong>{' '}
                            {gameState.answer.titleEn}
                          </span>
                        )}
                      {gameState.answer.titleUk &&
                        gameState.answer.titleUk !==
                          getLocalizedAnimeTitle(gameState.answer, lang) && (
                          <span>
                            <strong className="font-mono">UA</strong>{' '}
                            {gameState.answer.titleUk}
                          </span>
                        )}
                      {gameState.answer.titleRu &&
                        gameState.answer.titleRu !==
                          getLocalizedAnimeTitle(gameState.answer, lang) && (
                          <span>
                            <strong className="font-mono">RU</strong>{' '}
                            {gameState.answer.titleRu}
                          </span>
                        )}
                      {gameState.answer.titleJa && (
                        <span>
                          <strong className="font-mono">JA</strong>{' '}
                          {gameState.answer.titleJa}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {remainingUnrevealedClues.length > 0 && (
                <div className="verdict-unrevealed-wrap">
                  <button
                    type="button"
                    className="verdict-unrevealed-toggle"
                    onClick={() => setShowUnrevealed((prev) => !prev)}
                  >
                    <span className="font-mono">
                      {t.chatUnrevealedCluesToggle} (
                      {remainingUnrevealedClues.length})
                    </span>
                    {showUnrevealed ? (
                      <ChevronUp size={14} strokeWidth={1.75} />
                    ) : (
                      <ChevronDown size={14} strokeWidth={1.75} />
                    )}
                  </button>

                  {showUnrevealed && (
                    <div className="verdict-unrevealed-list">
                      {remainingUnrevealedClues.map((clue) => (
                        <div
                          key={clue.step}
                          className="verdict-unrevealed-item"
                        >
                          <span className="verdict-unrevealed-num font-mono">
                            {String(clue.step).padStart(2, '0')}
                          </span>
                          <p>{clue.text}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="verdict-actions">
                <button
                  type="button"
                  className="btn-tactile btn-tactile-primary verdict-next-btn"
                  disabled={isStarting}
                  onClick={() => void handleStartRound(lang, false)}
                >
                  <span>{t.imgNextRoundBtn}</span>
                  <ArrowRight size={16} strokeWidth={2} />
                </button>
              </div>
            </article>
          )}

        <div ref={streamEndRef} className="chat-stream-end-sentinel" />
      </div>

      {/* Fixed Bottom Chat Composer Bar */}
      <footer className="archivist-chat-composer">
        <div className="composer-input-row">
          <div className="composer-autocomplete-wrap">
            <AnimeAutocompleteInput
              key={autocompleteKey}
              inputRef={searchInputRef}
              dropdownDirection="up"
              placeholder={t.chatInputPlaceholder}
              disabled={!isPlaying || isStarting || isSubmitting}
              onSelect={(anime) => setSelectedAnime(anime)}
              onClear={() => setSelectedAnime(null)}
              onSubmitSelection={() => void handleGuessSubmit()}
            />
          </div>

          <button
            type="button"
            className="btn-tactile btn-tactile-primary composer-send-btn"
            disabled={!isPlaying || !selectedAnime || isSubmitting}
            aria-label={t.chatSendGuessAria}
            title={t.guessBtn}
            onClick={() => void handleGuessSubmit()}
          >
            {isSubmitting ? (
              <Loader2 size={16} strokeWidth={2} className="spin-icon" />
            ) : (
              <SendHorizontal size={16} strokeWidth={2} />
            )}
            <span className="composer-send-label">{t.guessBtn}</span>
          </button>
        </div>

        <div className="composer-secondary-row">
          <button
            type="button"
            className="btn-tactile btn-tactile-secondary sm composer-secondary-btn"
            disabled={!isPlaying || isSubmitting || isStarting}
            onClick={() => void handleSkipClue()}
          >
            <SkipForward size={14} strokeWidth={2} />
            <span>{t.chatNextClueShortBtn}</span>
            <span className="composer-step-rem font-mono">
              {remainingSteps > 0 ? `+${remainingSteps}` : '0'}
            </span>
          </button>

          <button
            type="button"
            className="btn-tactile btn-tactile-ghost sm composer-secondary-btn danger"
            disabled={!isPlaying || isSubmitting || isStarting}
            onClick={() => void handleGiveUp()}
          >
            <Flag size={14} strokeWidth={2} />
            <span>{t.giveUpBtn}</span>
          </button>
        </div>
      </footer>
    </section>
  );
}
