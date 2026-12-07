import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Award,
  Disc3,
  Flag,
  Flame,
  Loader2,
  Play,
  RotateCcw,
  SendHorizontal,
  SkipForward,
  TrendingDown,
  TrendingUp,
  Unlock,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import {
  AnimeAutocompleteInput,
  AnimeSearchResultItem,
} from '../components/AnimeAutocompleteInput';
import {
  OpeningAudioDeck,
  OpeningAudioTierSpec,
} from '../components/OpeningAudioDeck';
import { useAuth } from '../context/AuthContext';
import { AppLanguage, useLanguage } from '../context/LanguageContext';
import { useGlobalTypeToSearch } from '../hooks/useGlobalTypeToSearch';
import { formatRatingDelta } from '../utils/rating';
import {
  ForfeitedRoundPenalty,
  RevealedAnimeAnswer,
  UserGameStats,
} from './SoloGameTest';

export type OpeningRoundStatus = 'PLAYING' | 'WON' | 'LOST';

export interface OpeningMetadata {
  slug: string;
  songTitle: string;
  artistName: string | null;
  sourceAnilistId: number;
}

export interface OpeningGameGuessEntry {
  animeId: string;
  title: string;
  isCorrect: boolean;
}

export interface OpeningGameResponse {
  sessionId?: string;
  roundToken: string;
  audioUrl: string;
  status: OpeningRoundStatus;
  restored?: boolean;
  currentStep: number;
  totalSteps: number;
  unlockedEndSec: number;
  tiers: OpeningAudioTierSpec[];
  streak: number;
  guesses: OpeningGameGuessEntry[];
  earnedPoints?: number;
  ratingDelta?: number;
  newRating?: number;
  forfeitedPrevious?: ForfeitedRoundPenalty;
  userStats: UserGameStats;
  answer: RevealedAnimeAnswer | null;
  openingMeta: OpeningMetadata | null;
}

interface ActiveOpeningGameResponse {
  active: boolean;
  session: OpeningGameResponse | null;
}

function getLocalizedAnswerTitle(
  answer: RevealedAnimeAnswer,
  lang: AppLanguage,
): string {
  if (lang === 'uk' && answer.titleUk) return answer.titleUk;
  if (lang === 'ru' && answer.titleRu) return answer.titleRu;
  return (
    answer.titleEn ||
    answer.titleRomaji ||
    answer.titleUk ||
    answer.titleRu ||
    answer.titleJa ||
    'Unknown'
  );
}

interface OpeningGamePageProps {
  isViewActive?: boolean;
  onStatsUpdate?: (stats: UserGameStats) => void;
}

export function OpeningGamePage({
  isViewActive = true,
  onStatsUpdate,
}: OpeningGamePageProps) {
  const { refreshProfile } = useAuth();
  const { lang, t } = useLanguage();

  const [gameState, setGameState] = useState<OpeningGameResponse | null>(null);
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
  const [forfeitNotice, setForfeitNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const submittingRef = useRef(false);

  const syncUserStats = useCallback(
    (data: OpeningGameResponse) => {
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

  const extractErrorMessage = (err: unknown, fallback: string): string => {
    const msg = (
      err as { response?: { data?: { message?: string | string[] } } }
    )?.response?.data?.message;
    if (Array.isArray(msg)) return msg.join(', ');
    if (typeof msg === 'string' && msg.trim()) return msg;
    return fallback;
  };

  // Restore active unsolved opening round on mount (F5 protection)
  useEffect(() => {
    let cancelled = false;
    const restoreActiveRound = async () => {
      setIsStarting(true);
      try {
        const res = await apiClient.get<ActiveOpeningGameResponse>(
          '/opening-game/active',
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

  const handleStartRound = useCallback(
    async (forceNew = false) => {
      setIsStarting(true);
      setConfirmingForfeit(false);
      setForfeitNotice(null);
      setErrorMessage(null);
      setSelectedAnime(null);
      setPendingGuess(null);
      setFailedCoverUrl(null);
      setAutocompleteKey((prev) => prev + 1);

      try {
        const response = await apiClient.post<OpeningGameResponse>(
          '/opening-game/start',
          { forceNew },
          { timeout: 30_000 },
        );
        setGameState(response.data);
        if (response.data.forfeitedPrevious) {
          setForfeitNotice(t.newRoundForfeitedNotice);
        }
        syncUserStats(response.data);
      } catch (err: unknown) {
        setErrorMessage(extractErrorMessage(err, t.opErrStart));
      } finally {
        setIsStarting(false);
      }
    },
    [syncUserStats, t.opErrStart, t.newRoundForfeitedNotice],
  );

  const handleUnlockNext = async () => {
    if (!gameState || gameState.status !== 'PLAYING' || isSubmitting) return;
    if (gameState.currentStep >= gameState.totalSteps) return;
    setIsSubmitting(true);
    setConfirmingForfeit(false);
    setErrorMessage(null);

    try {
      const response = await apiClient.post<OpeningGameResponse>(
        '/opening-game/next',
      );
      setGameState(response.data);
      syncUserStats(response.data);
    } catch (err: unknown) {
      setErrorMessage(extractErrorMessage(err, t.opErrNext));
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
      `Anime #${submittedAnime.id}`;

    submittingRef.current = true;
    setIsSubmitting(true);
    setConfirmingForfeit(false);
    setForfeitNotice(null);
    setErrorMessage(null);
    setSelectedAnime(null);
    setAutocompleteKey((prev) => prev + 1);
    setPendingGuess({
      animeId: String(submittedAnime.id),
      title: submittedTitle,
    });

    try {
      const response = await apiClient.post<OpeningGameResponse>(
        '/opening-game/guess',
        { animeId: String(submittedAnime.id) },
      );
      setGameState(response.data);
      syncUserStats(response.data);
    } catch (err: unknown) {
      setErrorMessage(extractErrorMessage(err, t.opErrGuess));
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
    setErrorMessage(null);

    try {
      const response = await apiClient.post<OpeningGameResponse>(
        '/opening-game/surrender',
      );
      setGameState(response.data);
      setSelectedAnime(null);
      setAutocompleteKey((prev) => prev + 1);
      syncUserStats(response.data);
    } catch (err: unknown) {
      setErrorMessage(extractErrorMessage(err, t.opErrSurrender));
    } finally {
      setIsSubmitting(false);
    }
  };

  const wrongGuesses = (gameState?.guesses ?? []).filter((g) => !g.isCorrect);
  const isPlaying = gameState?.status === 'PLAYING';
  const isFinished =
    gameState?.status === 'WON' || gameState?.status === 'LOST';
  const totalSteps = gameState?.totalSteps ?? 4;
  const currentStepDisplay = gameState?.currentStep ?? 0;
  const streakCount = gameState?.streak ?? 0;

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
    void handleStartRound(false);
  };

  return (
    <section className="op-game-shell" aria-label={t.navOpenings}>
      {/* Top Control Strip */}
      <header className="dossier-control-strip">
        <div className="dossier-strip-left">
          <span className="dossier-strip-kicker font-mono">
            <Disc3 size={14} strokeWidth={1.75} />
            <span>{t.opKicker}</span>
          </span>
          {gameState && (
            <span className="dossier-meta-chip font-mono">
              {String(currentStepDisplay).padStart(2, '0')} /{' '}
              {String(totalSteps).padStart(2, '0')}
            </span>
          )}
        </div>

        <div className="dossier-strip-right">
          <span className="dossier-meta-chip streak font-mono">
            <Flame size={13} strokeWidth={1.75} />
            <span>{streakCount}</span>
          </span>

          <button
            type="button"
            className="dossier-new-round-btn"
            disabled={isStarting || isSubmitting}
            title={isPlaying ? t.newRoundForfeitTooltip : undefined}
            onClick={handleNewRoundClick}
          >
            <RotateCcw size={13} strokeWidth={1.75} />
            <span>{gameState ? t.opNewRoundBtn : t.opStartBtn}</span>
            {isPlaying && (
              <span className="new-round-penalty-pill font-mono">
                {t.newRoundPenaltyBadge}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Inline Forfeit Confirmation Strip */}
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

      {forfeitNotice && !confirmingForfeit && (
        <div className="forfeit-notice-strip font-mono" role="status">
          <span>{forfeitNotice}</span>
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

      {/* Main Opening Stage */}
      <div className="op-main-stage">
        {isStarting ? (
          <div className="op-empty-card">
            <Loader2 size={26} strokeWidth={1.75} className="spin-icon" />
            <p className="focal-empty-copy font-mono">{t.opPreloadingLabel}</p>
          </div>
        ) : !gameState ? (
          <div className="op-empty-card">
            <span className="focal-ready-tag font-mono">{t.opReadyTag}</span>
            <p className="focal-empty-copy">{t.opEmptyPrompt}</p>
            <button
              type="button"
              className="editorial-btn-primary"
              onClick={() => void handleStartRound(false)}
            >
              <Play size={15} strokeWidth={1.75} />
              <span>{t.opStartBtn}</span>
            </button>
          </div>
        ) : (
          <>
            <OpeningAudioDeck
              roundToken={gameState.roundToken}
              audioUrl={gameState.audioUrl}
              currentStep={gameState.currentStep}
              isLocked={isPlaying}
              mode="solo"
              autoPlayOnChange={true}
              isViewActive={isViewActive}
              canUnlockNext={
                isPlaying &&
                gameState.currentStep < gameState.totalSteps &&
                !isSubmitting
              }
              onUnlockNextSegment={() => void handleUnlockNext()}
            />

            {/* Archival Verdict Card on Round End (Full playback unlocked above!) */}
            {isFinished && gameState.answer && (
              <div
                className={`archival-verdict-card op-verdict-card ${
                  gameState.status === 'WON' ? 'verdict-won' : 'verdict-lost'
                }`}
              >
                <div className="verdict-card-top">
                  <span
                    className={`verdict-stamp font-mono ${
                      gameState.status === 'WON' ? 'won' : 'lost'
                    }`}
                  >
                    {gameState.status === 'WON'
                      ? t.chatVerdictWonStamp
                      : t.chatVerdictLostStamp}
                  </span>

                  <div className="verdict-top-badges">
                    {gameState.openingMeta?.slug && (
                      <span className="op-slug-stamp font-mono">
                        {gameState.openingMeta.slug}
                      </span>
                    )}
                    {typeof gameState.ratingDelta === 'number' && (
                      <span
                        className={`verdict-delta-badge font-mono ${
                          gameState.ratingDelta >= 0 ? 'positive' : 'negative'
                        }`}
                      >
                        {gameState.ratingDelta >= 0 ? (
                          <TrendingUp size={13} strokeWidth={1.75} />
                        ) : (
                          <TrendingDown size={13} strokeWidth={1.75} />
                        )}
                        <span>{formatRatingDelta(gameState.ratingDelta)} MMR</span>
                      </span>
                    )}
                    {typeof gameState.newRating === 'number' && (
                      <span className="verdict-total-badge font-mono">
                        <Award size={13} strokeWidth={1.75} />
                        <span>{gameState.newRating}</span>
                      </span>
                    )}
                  </div>
                </div>

                <div className="verdict-card-body">
                  {gameState.answer.coverUrl &&
                  failedCoverUrl !== gameState.answer.coverUrl ? (
                    <img
                      src={gameState.answer.coverUrl}
                      alt={getLocalizedAnswerTitle(gameState.answer, lang)}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedCoverUrl(gameState.answer?.coverUrl ?? null)
                      }
                      className="verdict-poster"
                    />
                  ) : (
                    <div className="verdict-poster-fallback" aria-hidden="true">
                      <Archive size={22} strokeWidth={1.6} />
                    </div>
                  )}

                  <div className="verdict-meta">
                    <h3 className="verdict-title">
                      {getLocalizedAnswerTitle(gameState.answer, lang)}
                    </h3>
                    {gameState.answer.titleRomaji &&
                      gameState.answer.titleRomaji !==
                        getLocalizedAnswerTitle(gameState.answer, lang) && (
                        <p className="verdict-subtitle">
                          {gameState.answer.titleRomaji}
                        </p>
                      )}

                    {gameState.openingMeta && (
                      <div className="op-verdict-track-meta">
                        <div className="op-track-row">
                          <span className="op-track-key font-mono">
                            {t.opSongLabel} //
                          </span>
                          <strong className="op-track-val">
                            {gameState.openingMeta.songTitle}
                          </strong>
                        </div>
                        <div className="op-track-row">
                          <span className="op-track-key font-mono">
                            {t.opArtistLabel} //
                          </span>
                          <span className="op-track-val secondary">
                            {gameState.openingMeta.artistName ||
                              t.opUnknownArtist}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className="verdict-next-btn"
                    disabled={isStarting}
                    onClick={() => void handleStartRound(false)}
                  >
                    <span>{t.opNextRoundBtn}</span>
                    <ArrowRight size={15} strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Deduction Dock */}
      {gameState && (
        <div className="dossier-bottom-dock">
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
                  className="dossier-guess-btn"
                  disabled={!selectedAnime || isSubmitting}
                  aria-label={t.chatSendGuessAria}
                  title={t.guessBtn}
                  onClick={() => void handleGuessSubmit()}
                >
                  {isSubmitting ? (
                    <Loader2 size={15} strokeWidth={1.75} className="spin-icon" />
                  ) : (
                    <SendHorizontal size={15} strokeWidth={1.75} />
                  )}
                  <span className="dossier-guess-label">{t.guessBtn}</span>
                </button>
              </div>

              <div className="dossier-dock-actions dossier-dock-secondary">
                <button
                  type="button"
                  className="dossier-secondary-btn"
                  disabled={
                    isSubmitting || gameState.currentStep >= gameState.totalSteps
                  }
                  onClick={() => void handleUnlockNext()}
                >
                  {gameState.currentStep < gameState.totalSteps ? (
                    <Unlock size={14} strokeWidth={1.75} />
                  ) : (
                    <SkipForward size={14} strokeWidth={1.75} />
                  )}
                  <span>{t.opUnlockNextBtn}</span>
                </button>

                <button
                  type="button"
                  className="dossier-danger-btn"
                  disabled={isSubmitting}
                  onClick={() => void handleSurrender()}
                >
                  <Flag size={14} strokeWidth={1.75} />
                  <span>{t.opSurrenderBtn}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
