import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  Flag,
  Flame,
  Loader2,
  MessageSquareQuote,
  Play,
  RotateCcw,
  SendHorizontal,
  Unlock,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import {
  AnimeAutocompleteInput,
  AnimeSearchResultItem,
} from '../components/AnimeAutocompleteInput';
import {
  AnimeVerdictCard,
  resolveLocalizedAnimeTitle,
} from '../components/AnimeVerdictCard';
import {
  ClientCommentItem,
  CommentStageFeed,
} from '../components/CommentStageFeed';
import { useAuth } from '../context/AuthContext';
import { useInventory } from '../context/InventoryContext';
import { useLanguage } from '../context/LanguageContext';
import { useGlobalTypeToSearch } from '../hooks/useGlobalTypeToSearch';
import type { DroppedPack } from '../utils/cards';
import type {
  ForfeitedRoundPenalty,
  RevealedAnimeAnswer,
  UserGameStats,
} from './SoloGameTest';

export type CommentRoundStatus = 'PLAYING' | 'WON' | 'LOST';

export interface CommentGameGuessEntry {
  animeId: string;
  title: string;
  isCorrect: boolean;
}

export interface CommentGameResponse {
  sessionId?: string;
  roundToken: string;
  status: CommentRoundStatus;
  restored?: boolean;
  currentStep: number;
  totalSteps: number;
  isUnredacted: boolean;
  comments: ClientCommentItem[];
  streak: number;
  guesses: CommentGameGuessEntry[];
  earnedPoints?: number;
  ratingDelta?: number;
  newRating?: number;
  forfeitedPrevious?: ForfeitedRoundPenalty;
  droppedPack?: DroppedPack | null;
  userStats: UserGameStats;
  answer: RevealedAnimeAnswer | null;
}

interface ActiveCommentGameResponse {
  active: boolean;
  session: CommentGameResponse | null;
}

type CommentErrorCode =
  | 'start'
  | 'next'
  | 'guess'
  | 'surrender'
  | 'already_guessed'
  | 'no_active_session'
  | 'round_ended'
  | 'all_stages_unlocked'
  | 'no_comments_available';

function classifyCommentError(
  err: unknown,
  fallback: 'start' | 'next' | 'guess' | 'surrender',
): CommentErrorCode {
  const raw = (
    err as { response?: { data?: { message?: string | string[] } } }
  )?.response?.data?.message;
  const msg = (Array.isArray(raw) ? raw.join(' ') : raw || '').toLowerCase();
  if (msg.includes('already guessed')) return 'already_guessed';
  if (msg.includes('no active comment')) return 'no_active_session';
  if (msg.includes('already ended') || msg.includes('already concluded')) {
    return 'round_ended';
  }
  if (msg.includes('already unlocked')) return 'all_stages_unlocked';
  if (msg.includes('no active anime comment')) return 'no_comments_available';
  return fallback;
}

interface CommentGamePageProps {
  isViewActive?: boolean;
  onStatsUpdate?: (stats: UserGameStats) => void;
}

export function CommentGamePage({
  isViewActive = true,
  onStatsUpdate,
}: CommentGamePageProps) {
  const { refreshProfile } = useAuth();
  const { notifyPackDrop } = useInventory();
  const { lang, t } = useLanguage();

  const [gameState, setGameState] = useState<CommentGameResponse | null>(null);
  const [selectedAnime, setSelectedAnime] =
    useState<AnimeSearchResultItem | null>(null);
  const [pendingGuess, setPendingGuess] = useState<{
    animeId: string;
    title: string;
  } | null>(null);
  const [autocompleteKey, setAutocompleteKey] = useState(0);
  const [isStarting, setIsStarting] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmingForfeit, setConfirmingForfeit] = useState(false);
  const [showForfeitNotice, setShowForfeitNotice] = useState(false);
  const [errorCode, setErrorCode] = useState<CommentErrorCode | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const submittingRef = useRef(false);
  const verdictRef = useRef<HTMLDivElement | null>(null);

  const syncUserStats = useCallback(
    (data: CommentGameResponse) => {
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

  const resolveCommentError = (code: CommentErrorCode | null): string | null => {
    switch (code) {
      case 'already_guessed':
        return t.cmErrAlreadyGuessed;
      case 'no_active_session':
        return t.cmErrNoActiveSession;
      case 'round_ended':
        return t.cmErrRoundEnded;
      case 'all_stages_unlocked':
        return t.cmErrAllStagesUnlocked;
      case 'no_comments_available':
        return t.cmErrNoCommentsAvailable;
      case 'start':
        return t.cmErrStart;
      case 'next':
        return t.cmErrNext;
      case 'guess':
        return t.cmErrGuess;
      case 'surrender':
        return t.cmErrSurrender;
      default:
        return null;
    }
  };
  const errorMessage = resolveCommentError(errorCode);

  // Restore active unsolved comment round on mount (F5 reload protection)
  useEffect(() => {
    let cancelled = false;
    const restoreActiveRound = async () => {
      setIsStarting(true);
      try {
        const res = await apiClient.get<ActiveCommentGameResponse>(
          '/comment-game/active',
        );
        if (cancelled) return;
        if (res.data.active && res.data.session) {
          setGameState(res.data.session);
          syncUserStats(res.data.session);
        }
      } catch {
        // Leave start screen idle if no active session
      } finally {
        if (!cancelled) {
          setIsStarting(false);
        }
      }
    };
    void restoreActiveRound();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const isPlaying = gameState?.status === 'PLAYING';
  const isFinished = gameState?.status === 'WON' || gameState?.status === 'LOST';

  useEffect(() => {
    if (isFinished && verdictRef.current) {
      window.requestAnimationFrame(() => {
        verdictRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      });
    }
  }, [isFinished, gameState?.roundToken]);

  const handleStartRound = useCallback(
    async (forceNew = false) => {
      setIsStarting(true);
      setConfirmingForfeit(false);
      setShowForfeitNotice(false);
      setErrorCode(null);
      setSelectedAnime(null);
      setPendingGuess(null);
      setAutocompleteKey((prev) => prev + 1);

      try {
        const response = await apiClient.post<CommentGameResponse>(
          '/comment-game/start',
          { forceNew },
          { timeout: 15_000 },
        );
        setGameState(response.data);
        if (response.data.forfeitedPrevious) {
          setShowForfeitNotice(true);
        }
        syncUserStats(response.data);
      } catch (err: unknown) {
        setErrorCode(classifyCommentError(err, 'start'));
      } finally {
        setIsStarting(false);
      }
    },
    [syncUserStats],
  );

  const handleUnlockNext = async () => {
    if (!gameState || gameState.status !== 'PLAYING' || isSubmitting) return;
    if (gameState.currentStep >= gameState.totalSteps) return;
    setIsSubmitting(true);
    setConfirmingForfeit(false);
    setErrorCode(null);

    try {
      const response = await apiClient.post<CommentGameResponse>(
        '/comment-game/next',
      );
      setGameState(response.data);
      syncUserStats(response.data);
    } catch (err: unknown) {
      setErrorCode(classifyCommentError(err, 'next'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGuessSubmit = async () => {
    if (
      !selectedAnime ||
      !gameState ||
      gameState.status !== 'PLAYING' ||
      isSubmitting ||
      submittingRef.current
    ) {
      return;
    }

    const submittedAnime = selectedAnime;
    const submittedTitle =
      (lang === 'uk' && submittedAnime.titleUk) ||
      (lang === 'ru' && submittedAnime.titleRu) ||
      submittedAnime.titleEn ||
      submittedAnime.titleRomaji ||
      `${t.opAnimeFallbackPrefix} #${submittedAnime.id}`;

    submittingRef.current = true;
    setIsSubmitting(true);
    setConfirmingForfeit(false);
    setErrorCode(null);
    setSelectedAnime(null);
    setAutocompleteKey((prev) => prev + 1);
    setPendingGuess({
      animeId: String(submittedAnime.id),
      title: submittedTitle,
    });

    try {
      const response = await apiClient.post<CommentGameResponse>(
        '/comment-game/guess',
        { animeId: String(submittedAnime.id) },
      );
      setGameState(response.data);
      syncUserStats(response.data);
      if (response.data.droppedPack) {
        notifyPackDrop(response.data.droppedPack);
      }
    } catch (err: unknown) {
      setErrorCode(classifyCommentError(err, 'guess'));
    } finally {
      setPendingGuess(null);
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSurrender = async () => {
    if (!gameState || gameState.status !== 'PLAYING' || isSubmitting) return;
    setIsSubmitting(true);
    setConfirmingForfeit(false);
    setErrorCode(null);

    try {
      const response = await apiClient.post<CommentGameResponse>(
        '/comment-game/surrender',
      );
      setGameState(response.data);
      syncUserStats(response.data);
    } catch (err: unknown) {
      setErrorCode(classifyCommentError(err, 'surrender'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleNewRoundClick = () => {
    if (isStarting || isSubmitting) return;
    if (isPlaying) {
      setConfirmingForfeit((prev) => !prev);
      return;
    }
    void handleStartRound(false);
  };

  // Global Type-Anywhere keyboard input while round is active
  useGlobalTypeToSearch(searchInputRef, {
    enabled:
      isViewActive &&
      Boolean(isPlaying) &&
      !isStarting &&
      !isSubmitting &&
      !confirmingForfeit,
  });

  const streakCount = gameState?.userStats?.currentStreak ?? gameState?.streak ?? 0;
  const wrongGuesses = (gameState?.guesses ?? []).filter((g) => !g.isCorrect);
  const nextIsUnredact = (gameState?.currentStep ?? 1) === 4;

  const forfeitedPrevTitle = gameState?.forfeitedPrevious?.previousAnswer
    ? resolveLocalizedAnimeTitle(
        gameState.forfeitedPrevious.previousAnswer,
        lang,
        t.opUnknownTitle,
      )
    : null;

  return (
    <section
      className="cm-game-shell kinetic-comments-shell"
      data-hue-mode="comments"
      aria-label={t.cmModeTitle}
    >
      {/* Unified Kinetic Game Header Banner */}
      <header className="game-header-banner">
        <div className="game-header-banner-main compact">
          <div className="game-header-banner-left">
            <span className="game-header-banner-icon compact" aria-hidden="true">
              <MessageSquareQuote size={19} strokeWidth={2} />
            </span>
            <div className="game-header-banner-copy cm-header-title-row">
              <h1 className="game-header-banner-title compact">
                {t.cmModeTitle}
              </h1>
              <span
                className="cm-lang-pill font-mono"
                title={t.cmLangTooltip}
              >
                {t.cmLangPill}
              </span>
            </div>
          </div>

          <div className="game-header-banner-stats">
            <span className="stat-pill">
              <span className="stat-pill-label dossier-chip-prefix">
                {t.chatStepCounterPrefix}
              </span>
              <span className="stat-pill-value">
                {gameState?.currentStep ?? 0}/{gameState?.totalSteps ?? 5}
              </span>
            </span>

            <span
              className={`stat-pill ${streakCount > 0 ? 'warning' : ''}`}
              title={t.streakLabel}
            >
              <Flame size={13} strokeWidth={2} className={streakCount > 0 ? 'stat-pill-flame-active' : ''} />
              <span className="stat-pill-value">{streakCount}</span>
            </span>

            <button
              type="button"
              className="btn-tactile btn-tactile-secondary sm kinetic-new-round-btn"
              disabled={isStarting || isSubmitting}
              title={isPlaying ? t.newRoundForfeitTooltip : undefined}
              onClick={handleNewRoundClick}
            >
              {isStarting ? (
                <Loader2 size={13} strokeWidth={2} className="spin-icon" />
              ) : gameState ? (
                <RotateCcw size={13} strokeWidth={2} />
              ) : (
                <Play size={13} strokeWidth={2} />
              )}
              <span>{gameState ? t.cmNewRoundBtn : t.cmStartBtn}</span>
              {isPlaying && (
                <span className="new-round-penalty-pill font-mono">
                  {t.newRoundPenaltyBadge}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Forfeit Confirmation Bar */}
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
              onClick={() => void handleStartRound(true)}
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

      {/* Forfeit Notice with previous anime title */}
      {showForfeitNotice && !confirmingForfeit && (
        <div className="forfeit-notice-strip" role="status">
          <span className="font-mono">
            {t.newRoundForfeitedNotice}
            {forfeitedPrevTitle ? ` — ${forfeitedPrevTitle}` : ''}
          </span>
          <button
            type="button"
            className="archivist-error-close"
            onClick={() => setShowForfeitNotice(false)}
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
            onClick={() => setErrorCode(null)}
            aria-label={t.modalCloseBtn}
          >
            <X size={14} strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Main Scrollable Thread Stage */}
      <div className="cm-main-stage">
        {isStarting && !gameState ? (
          <div className="cm-empty-card">
            <Loader2 size={26} strokeWidth={1.75} className="spin-icon" />
            <p className="focal-empty-copy">{t.loading}</p>
          </div>
        ) : !gameState ? (
          <div className="cm-empty-card">
            <span className="focal-ready-tag font-mono">
              <MessageSquareQuote size={13} strokeWidth={1.75} />
              <span>{t.cmReadyTag}</span>
            </span>
            <p className="focal-empty-copy">{t.cmEmptyPrompt}</p>
            <button
              type="button"
              className="btn-tactile btn-tactile-primary"
              disabled={isStarting}
              onClick={() => void handleStartRound(false)}
            >
              <Play size={15} strokeWidth={2} />
              <span>{t.cmStartBtn}</span>
            </button>
          </div>
        ) : (
          <div className="cm-thread-container">
            <CommentStageFeed
              roundToken={gameState.roundToken}
              comments={gameState.comments}
              currentStep={gameState.currentStep}
              totalSteps={gameState.totalSteps}
              isUnredacted={gameState.isUnredacted}
              isFinished={Boolean(isFinished)}
            />

            {/* Always Render Complete Verdict Card on WIN or LOSS/SURRENDER */}
            {isFinished && (
              <div ref={verdictRef} className="cm-verdict-anchor">
                <AnimeVerdictCard
                  won={gameState.status === 'WON'}
                  stampLabel={
                    gameState.status === 'WON'
                      ? t.chatVerdictWonStamp
                      : t.chatVerdictLostStamp
                  }
                  answer={gameState.answer}
                  stepReached={gameState.currentStep}
                  totalSteps={gameState.totalSteps}
                  ratingDelta={gameState.ratingDelta}
                  newRating={gameState.newRating}
                  earnedPoints={gameState.earnedPoints}
                  actionLabel={t.cmNextRoundBtn}
                  actionDisabled={isStarting}
                  onAction={() => void handleStartRound(false)}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Sticky Bottom Deduction Dock (100dvh-aware on mobile) */}
      {gameState && (
        <div className="dossier-bottom-dock cm-bottom-dock">
          {(wrongGuesses.length > 0 || pendingGuess) && (
            <div className="dossier-attempts-strip">
              <span className="dossier-attempts-label font-mono">
                {t.imgAttemptsLabel} //
              </span>
              <div className="dossier-attempts-chips">
                {wrongGuesses.map((entry, idx) => (
                  <span
                    key={`${entry.animeId}-${idx}`}
                    className="dossier-attempt-chip"
                  >
                    <X size={11} strokeWidth={2} />
                    <span>{entry.title}</span>
                  </span>
                ))}
                {pendingGuess && (
                  <span className="dossier-attempt-chip pending">
                    <Loader2 size={11} strokeWidth={2} className="spin-icon" />
                    <span>{pendingGuess.title}</span>
                  </span>
                )}
              </div>
            </div>
          )}

          {isPlaying && (
            <div className="dossier-dock-controls">
              <div className="dossier-dock-primary">
                <div className="dossier-dock-search">
                  <AnimeAutocompleteInput
                    key={autocompleteKey}
                    inputRef={searchInputRef}
                    dropdownDirection="up"
                    placeholder={t.chatInputPlaceholder}
                    disabled={!isPlaying || isSubmitting}
                    onSelect={(anime) => setSelectedAnime(anime)}
                    onClear={() => setSelectedAnime(null)}
                    onSubmitSelection={() => void handleGuessSubmit()}
                  />
                </div>

                <button
                  type="button"
                  className="btn-tactile btn-tactile-primary dossier-guess-btn"
                  disabled={!selectedAnime || isSubmitting}
                  aria-label={t.chatSendGuessAria}
                  title={t.guessBtn}
                  onClick={() => void handleGuessSubmit()}
                >
                  {isSubmitting ? (
                    <Loader2 size={15} strokeWidth={2} className="spin-icon" />
                  ) : (
                    <SendHorizontal size={15} strokeWidth={2} />
                  )}
                  <span className="dossier-guess-label">{t.guessBtn}</span>
                </button>
              </div>

              <div className="dossier-dock-actions dossier-dock-secondary">
                <button
                  type="button"
                  className="btn-tactile btn-tactile-secondary dossier-secondary-btn"
                  disabled={
                    isSubmitting || gameState.currentStep >= gameState.totalSteps
                  }
                  onClick={() => void handleUnlockNext()}
                >
                  {nextIsUnredact ? (
                    <Eye size={14} strokeWidth={2} />
                  ) : (
                    <Unlock size={14} strokeWidth={2} />
                  )}
                  <span>
                    {nextIsUnredact ? t.cmUnlockFinalBtn : t.cmUnlockNextBtn}
                  </span>
                </button>

                <button
                  type="button"
                  className="btn-tactile btn-tactile-ghost dossier-secondary-btn danger"
                  disabled={isSubmitting}
                  onClick={() => void handleSurrender()}
                >
                  <Flag size={14} strokeWidth={2} />
                  <span>{t.cmSurrenderBtn}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
