import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowRight,
  Award,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crown,
  Disc3,
  Eye,
  FileText,
  Film,
  Loader2,
  Lock,
  LogOut,
  MessageSquareQuote,
  Radio,
  RotateCcw,
  SendHorizontal,
  SkipForward,
  TrendingDown,
  TrendingUp,
  Trophy,
  User as UserIcon,
  X,
} from 'lucide-react';
import { resolveBackendUrl } from '../api/client';
import {
  AnimeAutocompleteInput,
  AnimeSearchResultItem,
} from './AnimeAutocompleteInput';
import { AnimeVerdictCard } from './AnimeVerdictCard';
import { CommentStageFeed } from './CommentStageFeed';
import { OpeningAudioDeck } from './OpeningAudioDeck';
import { mapMultiplayerError } from './PlayTogetherModal';
import { useAuth } from '../context/AuthContext';
import { AppLanguage, useLanguage } from '../context/LanguageContext';
import {
  ClientMultiplayerImageItem,
  useMultiplayer,
} from '../context/MultiplayerContext';
import { useGlobalTypeToSearch } from '../hooks/useGlobalTypeToSearch';
import type { ImageDifficultyTier } from '../pages/ImageGameTest';
import type { GameClueItem, RevealedAnimeAnswer } from '../pages/SoloGameTest';
import { formatRatingDelta } from '../utils/rating';

interface MultiplayerGameProps {
  isViewActive?: boolean;
  onViewProfile: (userId: string) => void;
  onLeftLobby: () => void;
}

const IMAGE_TIER_BY_STEP: Record<number, ImageDifficultyTier> = {
  1: 'HARD',
  2: 'MEDIUM_HARD',
  3: 'MEDIUM',
  4: 'EASY',
};

function resolveMediaUrl(relativeUrl: string): string {
  return resolveBackendUrl(relativeUrl);
}

function getLocalizedTitle(
  answer: RevealedAnimeAnswer,
  lang: AppLanguage,
  unknownFallback: string,
): string {
  if (lang === 'uk' && answer.titleUk) return answer.titleUk;
  if (lang === 'ru' && answer.titleRu) return answer.titleRu;
  return (
    answer.titleEn ||
    answer.titleRomaji ||
    answer.titleUk ||
    answer.titleRu ||
    answer.titleJa ||
    unknownFallback
  );
}

export function MultiplayerGame({
  isViewActive = true,
  onViewProfile,
  onLeftLobby,
}: MultiplayerGameProps) {
  const { user } = useAuth();
  const { lang, t } = useLanguage();
  const {
    lobby,
    isRoundLoading,
    roundLoadingInfo,
    partyAttempts,
    partyFeed,
    submitGuess,
    voteNextStep,
    nextRound,
    playAgain,
    leaveLobby,
  } = useMultiplayer();

  const [selectedAnime, setSelectedAnime] =
    useState<AnimeSearchResultItem | null>(null);
  const [pendingGuessTitle, setPendingGuessTitle] = useState<string | null>(
    null,
  );
  const [autocompleteKey, setAutocompleteKey] = useState(0);
  const [isGuessing, setIsGuessing] = useState(false);
  const [isVoting, setIsVoting] = useState(false);
  const [guessErrorCode, setGuessErrorCode] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [activeFrameStep, setActiveFrameStep] = useState<number>(1);
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);

  const streamRef = useRef<HTMLDivElement | null>(null);
  const streamEndRef = useRef<HTMLDivElement | null>(null);
  const prevImageStepRef = useRef<number>(1);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const submittingRef = useRef(false);

  useGlobalTypeToSearch(searchInputRef, {
    enabled:
      isViewActive &&
      lobby?.status === 'PLAYING' &&
      !isGuessing &&
      !isRoundLoading,
  });

  // Tick smoothly every 100ms for countdown bars & timers
  useEffect(() => {
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 100);
    return () => window.clearInterval(interval);
  }, []);

  // Reset selected guess input and focal frame on new round
  const roundToken = lobby?.roundState?.roundToken ?? '';
  useEffect(() => {
    setSelectedAnime(null);
    setGuessErrorCode(null);
    setFailedCoverUrl(null);
    setAutocompleteKey((prev) => prev + 1);
    setActiveFrameStep(1);
    prevImageStepRef.current = 1;
  }, [roundToken]);

  const scrollTextStreamToBottom = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      stream.scrollTo({ top: stream.scrollHeight, behavior: 'smooth' });
    }
    streamEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, []);

  // Auto-focus newly unlocked image frame in Image Mode
  const currentStep = lobby?.roundState?.currentStep ?? 1;
  useEffect(() => {
    if (lobby?.settings.mode === 'image' && currentStep > prevImageStepRef.current) {
      setActiveFrameStep(currentStep);
    }
    prevImageStepRef.current = currentStep;
  }, [currentStep, lobby?.settings.mode]);

  const revealedAnswerId =
    lobby?.roundState?.targetAnime?.id ?? lobby?.roundState?.answer?.id ?? '';

  // Auto-scroll party text chat stream whenever messages, step, pending guess, or verdict update
  useEffect(() => {
    if (lobby?.settings.mode !== 'text') return;
    const rafId = window.requestAnimationFrame(() => {
      scrollTextStreamToBottom();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [
    partyFeed.length,
    currentStep,
    pendingGuessTitle,
    lobby?.status,
    lobby?.settings.mode,
    revealedAnswerId,
    isRoundLoading,
    scrollTextStreamToBottom,
  ]);

  const sortedPlayers = useMemo(() => {
    if (!lobby) return [];
    return [...lobby.players].sort(
      (a, b) =>
        b.score - a.score ||
        b.roundsWon - a.roundsWon ||
        a.nickname.localeCompare(b.nickname),
    );
  }, [lobby]);

  const cluesByStep = useMemo(() => {
    const map = new Map<number, GameClueItem>();
    for (const clue of lobby?.roundState?.clues ?? []) {
      map.set(clue.step, clue);
    }
    return map;
  }, [lobby?.roundState?.clues]);

  const imagesByStep = useMemo(() => {
    const map = new Map<number, ClientMultiplayerImageItem>();
    for (const img of lobby?.roundState?.images ?? []) {
      map.set(img.step, img);
    }
    return map;
  }, [lobby?.roundState?.images]);

  const unlockedSteps = useMemo<number[]>(
    () =>
      (lobby?.roundState?.images ?? [])
        .map((img) => img.step)
        .sort((a, b) => a - b),
    [lobby?.roundState?.images],
  );

  useEffect(() => {
    if (unlockedSteps.length > 0 && !imagesByStep.has(activeFrameStep)) {
      setActiveFrameStep(unlockedSteps[unlockedSteps.length - 1]);
    }
  }, [unlockedSteps, imagesByStep, activeFrameStep]);

  if (!lobby || !user) return null;

  const isHost = lobby.hostId === user.id;
  const rs = lobby.roundState;

  const tierLabelMap: Record<ImageDifficultyTier, string> = {
    HARD: t.imgTierHard,
    MEDIUM_HARD: t.imgTierMediumHard,
    MEDIUM: t.imgTierMedium,
    EASY: t.imgTierEasy,
  };

  const clueDifficultyLabelMap = {
    HARD: t.mpClueHard,
    MEDIUM: t.mpClueMedium,
    EASY: t.mpClueEasy,
  };

  const handleLeave = async () => {
    await leaveLobby();
    onLeftLobby();
  };

  const handleSubmitGuess = async () => {
    if (
      !selectedAnime ||
      isGuessing ||
      submittingRef.current ||
      lobby.status !== 'PLAYING'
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
    setIsGuessing(true);
    setGuessErrorCode(null);
    setSelectedAnime(null);
    setAutocompleteKey((prev) => prev + 1);
    setPendingGuessTitle(submittedTitle);

    try {
      const res = await submitGuess(String(submittedAnime.id));
      if (!res.ok) {
        setGuessErrorCode(res.error ?? 'GENERIC');
      }
    } finally {
      setPendingGuessTitle(null);
      submittingRef.current = false;
      setIsGuessing(false);
    }
  };

  const guessError = guessErrorCode
    ? mapMultiplayerError(guessErrorCode, t)
    : null;

  const handleVoteNext = async () => {
    if (isVoting || lobby.status !== 'PLAYING') return;
    setIsVoting(true);
    try {
      await voteNextStep();
    } finally {
      setIsVoting(false);
    }
  };

  // =========================================================================
  // FINISHED — Kinetic Final Match Podium & Scoreboard
  // =========================================================================
  if (lobby.status === 'FINISHED') {
    return (
      <section
        className="mp-finished-shell"
        data-hue-mode="multiplayer"
        aria-label={t.mpFinalPodiumTitle}
      >
        <header className="game-header-banner mp-finished-banner">
          <div className="game-header-banner-main">
            <div className="game-header-banner-left">
              <span className="game-header-banner-icon" aria-hidden="true">
                <Trophy size={20} strokeWidth={2} />
              </span>
              <div className="mp-finished-header-left">
                <span className="editorial-kicker font-mono">
                  {t.mpLobbyTicketKicker} // {lobby.code}
                </span>
                <h2 className="mp-finished-title">{t.mpFinalPodiumTitle}</h2>
                <p className="mp-finished-sub">{t.mpFinalSubtitle}</p>
              </div>
            </div>
            <div className="mp-finished-header-actions">
              {isHost ? (
                <button
                  type="button"
                  className="btn-tactile btn-tactile-primary"
                  onClick={() => void playAgain()}
                >
                  <RotateCcw size={15} strokeWidth={2} />
                  <span>{t.mpPlayAgainBtn}</span>
                </button>
              ) : (
                <span className="mp-waiting-pill font-mono">
                  <Loader2 size={14} strokeWidth={1.75} className="spin-icon" />
                  <span>{t.mpWaitingHostRestart}</span>
                </span>
              )}
              <button
                type="button"
                className="btn-tactile btn-tactile-secondary"
                onClick={() => void handleLeave()}
              >
                <LogOut size={15} strokeWidth={2} />
                <span>{t.mpLeaveLobbyBtn}</span>
              </button>
            </div>
          </div>
        </header>

        <div className="mp-results-table-card">
          <div className="mp-results-table-head font-mono">
            <span>{t.mpFinalTablePlace}</span>
            <span>{t.leaderboardColPlayer}</span>
            <span>{t.mpFinalTableWins}</span>
            <span>{t.mpFinalTableRating}</span>
            <span className="align-right">{t.mpFinalTableScore}</span>
          </div>

          <div className="mp-results-table-body">
            {sortedPlayers.map((player, index) => {
              const rankNum = index + 1;
              const paddedRank = String(rankNum).padStart(2, '0');
              const isMe = player.userId === user.id;
              const topClass =
                rankNum === 1
                  ? 'rank-gold'
                  : rankNum === 2
                    ? 'rank-silver'
                    : rankNum === 3
                      ? 'rank-bronze'
                      : '';
              return (
                <div
                  key={player.userId}
                  className={`mp-results-row ${topClass} ${isMe ? 'is-me' : ''}`}
                >
                  <div className={`mp-results-rank font-display ${topClass}`}>
                    {paddedRank}
                  </div>

                  <button
                    type="button"
                    className="mp-results-player-btn"
                    onClick={() => onViewProfile(player.userId)}
                  >
                    <span className="editorial-avatar-box sm">
                      {player.avatarUrl ? (
                        <img
                          src={player.avatarUrl}
                          alt={player.nickname}
                          className="editorial-avatar-img"
                        />
                      ) : (
                        <UserIcon size={15} strokeWidth={1.75} />
                      )}
                    </span>
                    <span className="mp-results-player-name">
                      <strong>{player.nickname}</strong>
                      {rankNum === 1 && (
                        <Crown
                          size={13}
                          strokeWidth={1.75}
                          className="mp-rank-crown"
                        />
                      )}
                      {isMe && (
                        <span className="editorial-you-stamp font-mono">
                          {t.mpYouBadge}
                        </span>
                      )}
                    </span>
                  </button>

                  <div className="mp-results-wins font-mono">
                    {player.roundsWon} / {lobby.settings.roundsCount}
                  </div>

                  <div className="mp-results-rating font-mono">
                    {typeof player.ratingDelta === 'number' &&
                    sortedPlayers.length >= 2 ? (
                      <span
                        className={`verdict-delta-badge ${
                          player.ratingDelta > 0
                            ? 'positive'
                            : player.ratingDelta < 0
                              ? 'negative'
                              : 'neutral'
                        }`}
                        title={
                          typeof player.newRating === 'number'
                            ? `${t.ratingDeltaLabel}: ${player.newRating}`
                            : undefined
                        }
                      >
                        {player.ratingDelta > 0 ? (
                          <TrendingUp size={12} strokeWidth={1.75} />
                        ) : player.ratingDelta < 0 ? (
                          <TrendingDown size={12} strokeWidth={1.75} />
                        ) : null}
                        <span>{formatRatingDelta(player.ratingDelta)}</span>
                      </span>
                    ) : (
                      <span className="mp-results-muted">—</span>
                    )}
                  </div>

                  <div className="mp-results-score font-mono">
                    <strong>{player.score}</strong>
                    <span>{t.mpPtsShort}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {sortedPlayers.length < 2 && (
          <p className="mp-solo-rating-note font-mono">
            {t.ratingUnchangedSoloLobby}
          </p>
        )}
      </section>
    );
  }

  // =========================================================================
  // PLAYING / ROUND_RESULT — Shared Timer & HUD Calculations
  // =========================================================================
  const stepDurationMs = Math.max(1000, lobby.settings.stepTimeSec * 1000);
  const stepRemainingMs = rs ? Math.max(0, rs.stepEndsAt - nowMs) : 0;
  const stepRemainingSec = Math.ceil(stepRemainingMs / 1000);
  const stepProgressPct = Math.min(
    100,
    Math.max(0, (stepRemainingMs / stepDurationMs) * 100),
  );
  const isUrgent = lobby.status === 'PLAYING' && stepRemainingSec <= 5;

  const roundResultRemainingSec =
    rs?.roundEndsAt != null
      ? Math.max(0, Math.ceil((rs.roundEndsAt - nowMs) / 1000))
      : 0;

  const isFinalStep = rs ? rs.currentStep >= rs.totalSteps : false;
  const connectedPlayerCount = Math.max(
    1,
    lobby.players.filter((p) => p.connected).length || lobby.players.length,
  );
  const voteCount = rs?.votesCount ?? rs?.nextStepVotes.length ?? 0;
  const voteRequired =
    rs?.votesRequired ?? rs?.nextStepVotesRequired ?? connectedPlayerCount;
  const hasUserVoted = rs ? rs.nextStepVotes.includes(user.id) : false;
  const isFinalRound = lobby.currentRound >= lobby.settings.roundsCount;
  const isPlaying = lobby.status === 'PLAYING';
  const isRoundResult = lobby.status === 'ROUND_RESULT';
  const revealedAnswer = rs?.targetAnime ?? rs?.answer ?? null;
  const roomClueLang = rs?.clueLang ?? lobby.settings.language;
  const roomClueLangBadge =
    roomClueLang === 'uk' ? 'UA' : roomClueLang === 'ru' ? 'RU' : 'EN';

  // Ensure text mode always renders all unlocked clues even if client reconnected mid-round
  const effectiveTextFeed = (() => {
    if (lobby.settings.mode !== 'text') return partyFeed;
    const seenSteps = new Set(
      partyFeed.filter((e) => e.kind === 'clue').map((e) => e.step),
    );
    const missingClues = (rs?.clues ?? [])
      .filter((c) => c.step <= (rs?.currentStep ?? 0) && !seenSteps.has(c.step))
      .map((c) => ({
        id: `fallback-clue-${rs?.roundToken}-${c.step}`,
        kind: 'clue' as const,
        step: c.step,
        timestamp: 0,
      }));
    return missingClues.length > 0
      ? [...missingClues, ...partyFeed]
      : partyFeed;
  })();

  // Image Mode focal inspection helpers
  const activeImage = imagesByStep.get(activeFrameStep) ?? null;
  const activeIndexInUnlocked = unlockedSteps.indexOf(activeFrameStep);
  const canNavigatePrev = activeIndexInUnlocked > 0;
  const canNavigateNext =
    activeIndexInUnlocked >= 0 &&
    activeIndexInUnlocked < unlockedSteps.length - 1;

  const navigateUnlocked = (delta: -1 | 1) => {
    if (activeIndexInUnlocked < 0) return;
    const targetStep = unlockedSteps[activeIndexInUnlocked + delta];
    if (typeof targetStep === 'number') {
      setActiveFrameStep(targetStep);
    }
  };

  // Shared Compact Horizontal Player Ticker
  const renderPlayerTicker = () => (
    <div className="mp-player-ticker" aria-label={t.mpScoreboardTitle}>
      {sortedPlayers.map((player, idx) => (
        <button
          key={player.userId}
          type="button"
          className={`mp-ticker-chip ${player.userId === user.id ? 'is-me' : ''} ${
            !player.connected ? 'is-offline' : ''
          }`}
          onClick={() => onViewProfile(player.userId)}
        >
          <span className="mp-ticker-rank font-mono">
            {String(idx + 1).padStart(2, '0')}
          </span>
          <span className="mp-ticker-avatar">
            {player.avatarUrl ? (
              <img src={player.avatarUrl} alt={player.nickname} />
            ) : (
              <UserIcon size={12} strokeWidth={1.75} />
            )}
          </span>
          <span className="mp-ticker-nick">{player.nickname}</span>
          <span className="mp-ticker-score font-mono">{player.score}</span>
        </button>
      ))}
    </div>
  );

  // =========================================================================
  // TEXT MODE — Kinetic Multiplayer Clue Feed
  // =========================================================================
  if (lobby.settings.mode === 'text') {
    return (
      <section
        className="archivist-chat-shell mp-chat-shell kinetic-clue-shell"
        data-hue-mode="multiplayer"
        aria-label={t.mpModeText}
      >
        {/* Compact Top Match HUD Bar */}
        <header className="game-header-banner in-shell mp-live-hud">
          <div className="game-header-banner-main compact">
            <div className="game-header-banner-left mp-hud-left-cluster">
              <span className="game-header-banner-icon compact" aria-hidden="true">
                <FileText size={17} strokeWidth={2} />
              </span>
              <span className="stat-pill mp-round-stat-pill">
                <span className="stat-pill-label mp-round-mobile-hide">
                  {t.mpRoundLabel}
                </span>
                <span className="stat-pill-value">
                  {lobby.currentRound}/{lobby.settings.roundsCount}
                </span>
              </span>
              <span
                className="cm-lang-pill font-mono"
                title={t.mpClueLangHint}
              >
                {roomClueLangBadge}
              </span>
            </div>

            <div className="game-header-banner-stats">
              {rs && (
                <span className="stat-pill">
                  <span className="stat-pill-label archivist-chip-prefix">
                    {t.chatStepCounterPrefix}
                  </span>
                  <span className="stat-pill-value">
                    {rs.currentStep}/{rs.totalSteps}
                  </span>
                </span>
              )}

              {isPlaying && rs && (
                <span
                  className={`mp-hud-timer font-mono ${isUrgent ? 'urgent' : ''}`}
                  title={isFinalStep ? t.mpFinalStepTimerLabel : t.mpStepTimerLabel}
                >
                  <Clock size={13} strokeWidth={2} />
                  <strong>
                    {stepRemainingSec}
                    {t.mpSecondsShort}
                  </strong>
                </span>
              )}

              <button
                type="button"
                className="btn-tactile btn-tactile-ghost sm danger mp-leave-icon-btn"
                onClick={() => void handleLeave()}
                title={t.mpLeaveLobbyBtn}
                aria-label={t.mpLeaveLobbyBtn}
              >
                <LogOut size={13} strokeWidth={2} />
                <span className="mp-leave-label">{t.mpLeaveLobbyBtn}</span>
              </button>
            </div>
          </div>
        </header>

        {/* Crisp Flat GPU-Composited Countdown Progress Bar */}
        {isPlaying && rs && (
          <div className="mp-flat-timer-track" aria-hidden="true">
            <div
              className={`mp-flat-timer-fill ${isUrgent ? 'urgent' : ''}`}
              style={{ transform: `scaleX(${stepProgressPct / 100})` }}
            />
          </div>
        )}

        {/* Compact Horizontal Player Ticker */}
        {renderPlayerTicker()}

        {/* Inline Error Strip */}
        {guessError && (
          <div className="archivist-error-strip" role="alert">
            <span>{guessError}</span>
            <button
              type="button"
              className="archivist-error-close"
              onClick={() => setGuessErrorCode(null)}
              aria-label={t.modalCloseBtn}
            >
              <X size={14} strokeWidth={1.75} />
            </button>
          </div>
        )}

        {/* Scrollable Party Chat Stream */}
        <div
          ref={streamRef}
          className="archivist-chat-stream"
          role="log"
          aria-live="polite"
        >
          {isRoundLoading ? (
            <div className="chat-msg-row incoming">
              <div className="chat-typing-bubble" role="status">
                <span className="chat-typing-dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
                <span className="chat-typing-label">
                  {t.mpPreparingRound}{' '}
                  {roundLoadingInfo
                    ? `${roundLoadingInfo.nextRound}/${roundLoadingInfo.roundsCount}`
                    : ''}
                  ...
                </span>
              </div>
            </div>
          ) : (
            <>
              {effectiveTextFeed.map((event) => {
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
                            {clueDifficultyLabelMap[clue.difficulty]}
                          </span>
                        </div>
                        <p className="chat-clue-body">{clue.text}</p>
                      </div>
                    </article>
                  );
                }

                if (event.kind === 'vote') {
                  const isFinalVote = rs ? event.step >= rs.totalSteps : false;
                  return (
                    <div key={event.id} className="chat-system-divider font-mono">
                      <span className="mp-vote-divider-pill">
                        {isFinalVote
                          ? t.mpVoteSkipDividerPrefix
                          : t.mpVoteNextDividerPrefix}{' '}
                        <strong>
                          {event.count}/{event.required}
                        </strong>
                      </span>
                    </div>
                  );
                }

                // Live wrong guess from any player in the room
                const isMine = event.userId === user.id;
                return (
                  <div
                    key={event.id}
                    className={`chat-msg-row ${isMine ? 'outgoing' : 'incoming'}`}
                  >
                    <div
                      className={`mp-party-attempt-bubble ${isMine ? 'mine' : 'peer'}`}
                    >
                      <button
                        type="button"
                        className="mp-attempt-author"
                        onClick={() => onViewProfile(event.userId)}
                      >
                        {event.nickname}
                      </button>
                      <span className="mp-attempt-sep">:</span>
                      <span className="mp-attempt-title">
                        {event.guessedTitle}
                      </span>
                      <span className="mp-attempt-dash">—</span>
                      <span className="mp-attempt-miss font-mono">
                        {t.mpPartyAttemptMiss}
                      </span>
                    </div>
                  </div>
                );
              })}

              {/* Optimistic pending guess bubble while server validates */}
              {pendingGuessTitle && isPlaying && (
                <div className="chat-msg-row outgoing">
                  <div className="mp-party-attempt-bubble mine pending">
                    <span className="mp-attempt-author">{user.username}</span>
                    <span className="mp-attempt-sep">:</span>
                    <span className="mp-attempt-title">
                      {pendingGuessTitle}
                    </span>
                    <Loader2 size={12} strokeWidth={2} className="spin-icon" />
                    <span className="mp-attempt-miss font-mono">
                      {t.guessSendingStatus}
                    </span>
                  </div>
                </div>
              )}

              {/* Stamped Winner / Round Verdict Card dropped directly into the feed */}
              {isRoundResult && rs && (
                <article
                  className={`archival-verdict-card mp-winner-feed-card ${
                    rs.winner ? 'verdict-won' : 'verdict-lost'
                  }`}
                >
                  <div className="verdict-top-bar">
                    <span
                      className={`verdict-stamp font-mono ${
                        rs.winner ? 'won' : 'lost'
                      }`}
                    >
                      {rs.winner ? t.mpWinnerStamp : t.mpTimeoutStamp}
                    </span>

                    <div className="verdict-metrics font-mono">
                      {rs.winner && (
                        <>
                          <span className="verdict-step-badge">
                            {t.chatStepCounterPrefix} {rs.winner.guessedAtStep}/
                            {rs.totalSteps}
                          </span>
                          <span className="verdict-delta-badge positive">
                            <Award size={12} strokeWidth={1.75} />
                            <span>
                              +{rs.winner.pointsAwarded} {t.mpPtsShort}
                            </span>
                          </span>
                        </>
                      )}
                      <span className="verdict-total-badge">
                        <Clock size={12} strokeWidth={1.75} />
                        <span>
                          {roundResultRemainingSec}
                          {t.mpSecondsShort}
                        </span>
                      </span>
                    </div>
                  </div>

                  {rs.winner && (
                    <div className="mp-winner-strip">
                      <button
                        type="button"
                        className="mp-winner-profile-btn"
                        onClick={() => onViewProfile(rs.winner!.userId)}
                      >
                        <span className="editorial-avatar-box xs">
                          {rs.winner.avatarUrl ? (
                            <img
                              src={rs.winner.avatarUrl}
                              alt={rs.winner.nickname}
                              className="editorial-avatar-img"
                            />
                          ) : (
                            <UserIcon size={13} strokeWidth={1.75} />
                          )}
                        </span>
                        <strong>{rs.winner.nickname}</strong>
                      </button>
                      <span className="mp-winner-sub font-mono">
                        {t.mpGuessedAtStepPrefix} {rs.winner.guessedAtStep}/
                        {rs.totalSteps}
                      </span>
                    </div>
                  )}

                  {revealedAnswer && (
                    <div className="verdict-dossier-body">
                      {revealedAnswer.coverUrl &&
                      failedCoverUrl !== revealedAnswer.coverUrl ? (
                        <img
                          src={revealedAnswer.coverUrl}
                          alt={getLocalizedTitle(revealedAnswer, lang, t.opUnknownTitle)}
                          referrerPolicy="no-referrer"
                          onLoad={scrollTextStreamToBottom}
                          onError={() =>
                            setFailedCoverUrl(revealedAnswer.coverUrl ?? null)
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
                          {getLocalizedTitle(revealedAnswer, lang, t.opUnknownTitle)}
                        </h3>
                        <div className="verdict-alt-list">
                          {revealedAnswer.titleRomaji && (
                            <span>
                              <strong className="font-mono">ROMAJI</strong>{' '}
                              {revealedAnswer.titleRomaji}
                            </span>
                          )}
                          {revealedAnswer.titleEn &&
                            revealedAnswer.titleEn !==
                              getLocalizedTitle(revealedAnswer, lang, t.opUnknownTitle) && (
                              <span>
                                <strong className="font-mono">EN</strong>{' '}
                                {revealedAnswer.titleEn}
                              </span>
                            )}
                          {revealedAnswer.titleUk &&
                            revealedAnswer.titleUk !==
                              getLocalizedTitle(revealedAnswer, lang, t.opUnknownTitle) && (
                              <span>
                                <strong className="font-mono">UA</strong>{' '}
                                {revealedAnswer.titleUk}
                              </span>
                            )}
                          {revealedAnswer.titleRu &&
                            revealedAnswer.titleRu !==
                              getLocalizedTitle(revealedAnswer, lang, t.opUnknownTitle) && (
                              <span>
                                <strong className="font-mono">RU</strong>{' '}
                                {revealedAnswer.titleRu}
                              </span>
                            )}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="verdict-actions mp-verdict-footer">
                    <span className="mp-countdown-inline font-mono">
                      {isFinalRound
                        ? t.mpFinalResultsCountdownPrefix
                        : t.mpNextRoundCountdownPrefix}{' '}
                      <strong>
                        {roundResultRemainingSec}
                        {t.mpSecondsShort}
                      </strong>
                    </span>
                    {isHost && (
                      <button
                        type="button"
                        className="btn-tactile btn-tactile-primary verdict-next-btn"
                        onClick={() => void nextRound()}
                      >
                        <span>
                          {isFinalRound
                            ? t.mpHostFinishNowBtn
                            : t.mpHostNextRoundBtn}
                        </span>
                        <ArrowRight size={15} strokeWidth={2} />
                      </button>
                    )}
                  </div>
                </article>
              )}
            </>
          )}

          <div ref={streamEndRef} className="chat-stream-end-sentinel" />
        </div>

        {/* Fixed Bottom Composer */}
        <footer className="archivist-chat-composer">
          <div className="composer-input-row">
            <div className="composer-autocomplete-wrap">
              <AnimeAutocompleteInput
                key={autocompleteKey}
                inputRef={searchInputRef}
                dropdownDirection="up"
                placeholder={t.chatInputPlaceholder}
                disabled={!isPlaying || isGuessing || isRoundLoading}
                onSelect={(anime) => setSelectedAnime(anime)}
                onClear={() => setSelectedAnime(null)}
                onSubmitSelection={() => void handleSubmitGuess()}
              />
            </div>

            <button
              type="button"
              className="btn-tactile btn-tactile-primary composer-send-btn"
              disabled={!isPlaying || !selectedAnime || isGuessing}
              aria-label={t.chatSendGuessAria}
              onClick={() => void handleSubmitGuess()}
            >
              {isGuessing ? (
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
              className={`btn-tactile btn-tactile-secondary sm composer-secondary-btn ${hasUserVoted ? 'voted' : ''}`}
              disabled={!isPlaying || hasUserVoted || isVoting || isRoundLoading}
              onClick={() => void handleVoteNext()}
            >
              <SkipForward size={14} strokeWidth={2} />
              <span>
                {isFinalStep ? t.mpSkipRoundVoteBtn : t.mpNextClueVoteBtn}
              </span>
              <span className="composer-step-rem font-mono">
                ({voteCount}/{voteRequired})
              </span>
              {hasUserVoted && (
                <span className="mp-voted-tag font-mono">{t.mpVotedState}</span>
              )}
            </button>

            <span className="mp-race-caption font-mono">
              <Radio size={12} strokeWidth={1.75} />
              <span>{t.mpRaceHint}</span>
            </span>
          </div>
        </footer>
      </section>
    );
  }

  // =========================================================================
  // COMMENTS MODE — 5-Stage Shikimori Thread + Live Party Strip + Verdict
  // =========================================================================
  if (lobby.settings.mode === 'comments') {
    const recentCommentAttempts = partyAttempts.slice(-6).reverse();
    const isUnredactedStage = Boolean(
      rs && (rs.isUnredacted || rs.currentStep >= 5 || isRoundResult),
    );
    const nextIsUnredact = Boolean(rs && rs.currentStep === 4);

    return (
      <section
        className="cm-game-shell mp-comments-shell kinetic-comments-shell"
        data-hue-mode="multiplayer"
        aria-label={t.mpModeComments}
      >
        {/* Compact Top Match HUD Bar */}
        <header className="game-header-banner mp-live-hud">
          <div className="game-header-banner-main compact">
            <div className="game-header-banner-left mp-hud-left-cluster">
              <span className="game-header-banner-icon compact" aria-hidden="true">
                <MessageSquareQuote size={17} strokeWidth={2} />
              </span>
              <span className="stat-pill mp-round-stat-pill">
                <span className="stat-pill-label mp-round-mobile-hide">
                  {t.mpRoundLabel}
                </span>
                <span className="stat-pill-value">
                  {lobby.currentRound}/{lobby.settings.roundsCount}
                </span>
              </span>
              <span
                className="cm-lang-pill font-mono"
                title={t.cmLangTooltip}
              >
                {t.cmLangPill}
              </span>
            </div>

            <div className="game-header-banner-stats">
              {rs && (
                <span className="stat-pill">
                  <span className="stat-pill-label dossier-chip-prefix">
                    {t.chatStepCounterPrefix}
                  </span>
                  <span className="stat-pill-value">
                    {rs.currentStep}/{rs.totalSteps}
                  </span>
                </span>
              )}
              {isPlaying && rs && (
                <span
                  className={`mp-hud-timer font-mono ${isUrgent ? 'urgent' : ''}`}
                  title={isFinalStep ? t.mpFinalStepTimerLabel : t.mpStepTimerLabel}
                >
                  <Clock size={13} strokeWidth={2} />
                  <strong>
                    {stepRemainingSec}
                    {t.mpSecondsShort}
                  </strong>
                </span>
              )}
              <button
                type="button"
                className="btn-tactile btn-tactile-ghost sm danger mp-leave-icon-btn"
                title={t.mpLeaveLobbyBtn}
                aria-label={t.mpLeaveLobbyBtn}
                onClick={() => void handleLeave()}
              >
                <LogOut size={13} strokeWidth={2} />
                <span className="mp-leave-label">{t.mpLeaveLobbyBtn}</span>
              </button>
            </div>
          </div>

          {isPlaying && rs && (
            <div className="mp-flat-timer-track" aria-hidden="true">
              <div
                className={`mp-flat-timer-fill ${isUrgent ? 'urgent' : ''}`}
                style={{ transform: `scaleX(${stepProgressPct / 100})` }}
              />
            </div>
          )}
        </header>

        {/* Compact Horizontal Player Ticker */}
        <div className="mp-ticker-panel">{renderPlayerTicker()}</div>

        {guessError && (
          <div className="archivist-error-strip" role="alert">
            <span>{guessError}</span>
            <button
              type="button"
              className="archivist-error-close"
              onClick={() => setGuessErrorCode(null)}
              aria-label={t.modalCloseBtn}
            >
              <X size={14} strokeWidth={1.75} />
            </button>
          </div>
        )}

        {/* Main Synchronized Comment Thread + Verdict */}
        <div className="cm-main-stage">
          {isRoundLoading ? (
            <div className="cm-empty-card">
              <Loader2 size={26} strokeWidth={1.75} className="spin-icon" />
              <span className="focal-ready-tag font-mono">
                {t.mpPreparingRound}{' '}
                {roundLoadingInfo
                  ? `${roundLoadingInfo.nextRound}/${roundLoadingInfo.roundsCount}`
                  : ''}
              </span>
            </div>
          ) : !rs || !rs.comments ? (
            <div className="cm-empty-card">
              <Loader2 size={24} strokeWidth={1.75} className="spin-icon" />
              <p className="focal-empty-copy">{t.loading}</p>
            </div>
          ) : (
            <div className="cm-thread-container">
              <CommentStageFeed
                roundToken={rs.roundToken}
                comments={rs.comments}
                currentStep={rs.currentStep}
                totalSteps={rs.totalSteps}
                isUnredacted={isUnredactedStage}
                isFinished={isRoundResult}
              />

              {/* Verdict Card ALWAYS displays localized + original title, cover, year, and winner/timeout status */}
              {isRoundResult && (
                <div className="cm-verdict-anchor">
                  <AnimeVerdictCard
                    won={Boolean(rs.winner)}
                    stampLabel={rs.winner ? t.mpWinnerStamp : t.mpTimeoutStamp}
                    answer={revealedAnswer}
                    stepReached={rs.winner?.guessedAtStep ?? rs.currentStep}
                    totalSteps={rs.totalSteps}
                    winner={rs.winner}
                    countdownSec={roundResultRemainingSec}
                    countdownLabel={
                      isFinalRound
                        ? t.mpFinalResultsCountdownPrefix
                        : t.mpNextRoundCountdownPrefix
                    }
                    onViewProfile={onViewProfile}
                    actionLabel={
                      isHost
                        ? isFinalRound
                          ? t.mpHostFinishNowBtn
                          : t.mpHostNextRoundBtn
                        : undefined
                    }
                    onAction={isHost ? () => void nextRound() : undefined}
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Live Party Activity Strip + Sticky Bottom Composer Dock */}
        <div className="dossier-bottom-dock cm-bottom-dock">
          <div className="mp-party-strip">
            <div className="mp-party-strip-head font-mono">
              <span className="mp-party-strip-label">
                {t.mpPartyActivityLabel}
              </span>
              {isPlaying && (
                <span className="mp-party-strip-vote">
                  {isFinalStep
                    ? t.mpVoteSkipDividerPrefix
                    : t.mpVoteNextCommentDividerPrefix}{' '}
                  <strong>
                    {voteCount}/{voteRequired}
                  </strong>
                </span>
              )}
            </div>

            {recentCommentAttempts.length === 0 && !pendingGuessTitle ? (
              <p className="mp-party-strip-empty">{t.mpPartyNoAttempts}</p>
            ) : (
              <div className="mp-party-strip-items">
                {pendingGuessTitle && isPlaying && (
                  <span className="mp-strip-chip mine pending">
                    <Loader2 size={11} strokeWidth={2} className="spin-icon" />{' '}
                    <strong>{user.username}:</strong>{' '}
                    <span>{pendingGuessTitle}</span>
                  </span>
                )}
                {recentCommentAttempts.map((attempt) => (
                  <span
                    key={attempt.id}
                    className={`mp-strip-chip ${
                      attempt.userId === user.id ? 'mine' : ''
                    }`}
                  >
                    <strong>{attempt.nickname}:</strong>{' '}
                    <span>{attempt.guessedTitle}</span>{' '}
                    <em className="font-mono">— {t.mpPartyAttemptMiss}</em>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="dossier-dock-controls mp-image-dock-controls">
            <div className="dossier-dock-primary">
              <div className="dossier-dock-search">
                <AnimeAutocompleteInput
                  key={autocompleteKey}
                  inputRef={searchInputRef}
                  dropdownDirection="up"
                  placeholder={t.chatInputPlaceholder}
                  disabled={!isPlaying || isGuessing || isRoundLoading}
                  onSelect={(anime) => setSelectedAnime(anime)}
                  onClear={() => setSelectedAnime(null)}
                  onSubmitSelection={() => void handleSubmitGuess()}
                />
              </div>

              <button
                type="button"
                className="btn-tactile btn-tactile-primary dossier-guess-btn"
                disabled={!isPlaying || !selectedAnime || isGuessing}
                aria-label={t.chatSendGuessAria}
                title={t.guessBtn}
                onClick={() => void handleSubmitGuess()}
              >
                {isGuessing ? (
                  <Loader2 size={15} strokeWidth={2} className="spin-icon" />
                ) : (
                  <SendHorizontal size={15} strokeWidth={2} />
                )}
                <span className="dossier-guess-label">{t.guessBtn}</span>
              </button>
            </div>

            <div className="dossier-dock-actions dossier-dock-secondary single-action">
              <button
                type="button"
                className={`btn-tactile btn-tactile-secondary dossier-secondary-btn ${hasUserVoted ? 'voted' : ''}`}
                disabled={!isPlaying || hasUserVoted || isVoting || isRoundLoading}
                onClick={() => void handleVoteNext()}
              >
                {nextIsUnredact ? (
                  <Eye size={15} strokeWidth={2} />
                ) : (
                  <SkipForward size={15} strokeWidth={2} />
                )}
                <span>
                  {isFinalStep
                    ? t.mpSkipRoundVoteBtn
                    : nextIsUnredact
                      ? t.mpVoteUnredactBtn
                      : t.mpVoteNextCommentBtn}{' '}
                  ({voteCount}/{voteRequired})
                </span>
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // =========================================================================
  // OPENING MODE — Synchronized Archival Tape Deck + Live Party Strip + Verdict
  // =========================================================================
  if (lobby.settings.mode === 'opening') {
    const recentOpeningAttempts = partyAttempts.slice(-6).reverse();
    const preloadUrl = roundLoadingInfo?.preloadAudioUrl
      ? resolveMediaUrl(roundLoadingInfo.preloadAudioUrl)
      : null;

    return (
      <section
        className="op-game-shell mp-opening-shell kinetic-opening-shell"
        data-hue-mode="multiplayer"
        aria-label={t.mpModeOpening}
      >
        {/* Background audio preloader during 3s intermission before round timer starts */}
        {preloadUrl && (
          <audio
            key={preloadUrl}
            preload="auto"
            src={preloadUrl}
            style={{ display: 'none' }}
            aria-hidden="true"
          />
        )}

        {/* Compact Top Match HUD Bar */}
        <header className="game-header-banner mp-live-hud">
          <div className="game-header-banner-main compact">
            <div className="game-header-banner-left mp-hud-left-cluster">
              <span className="game-header-banner-icon compact" aria-hidden="true">
                <Disc3 size={17} strokeWidth={2} />
              </span>
              <span className="stat-pill mp-round-stat-pill">
                <span className="stat-pill-label mp-round-mobile-hide">
                  {t.mpRoundLabel}
                </span>
                <span className="stat-pill-value">
                  {lobby.currentRound}/{lobby.settings.roundsCount}
                </span>
              </span>
            </div>

            <div className="game-header-banner-stats">
              {rs && (
                <span className="stat-pill">
                  <span className="stat-pill-label dossier-chip-prefix">
                    {t.chatStepCounterPrefix}
                  </span>
                  <span className="stat-pill-value">
                    {rs.currentStep}/{rs.totalSteps}
                  </span>
                </span>
              )}
              {isPlaying && rs && (
                <span
                  className={`mp-hud-timer font-mono ${isUrgent ? 'urgent' : ''}`}
                >
                  <Clock size={13} strokeWidth={2} />
                  <strong>
                    {stepRemainingSec}
                    {t.mpSecondsShort}
                  </strong>
                </span>
              )}
              <button
                type="button"
                className="btn-tactile btn-tactile-ghost sm danger mp-leave-icon-btn"
                title={t.mpLeaveLobbyBtn}
                aria-label={t.mpLeaveLobbyBtn}
                onClick={() => void handleLeave()}
              >
                <LogOut size={13} strokeWidth={2} />
                <span className="mp-leave-label">{t.mpLeaveLobbyBtn}</span>
              </button>
            </div>
          </div>

          {isPlaying && rs && (
            <div className="mp-flat-timer-track" aria-hidden="true">
              <div
                className={`mp-flat-timer-fill ${isUrgent ? 'urgent' : ''}`}
                style={{ transform: `scaleX(${stepProgressPct / 100})` }}
              />
            </div>
          )}
        </header>

        {/* Compact Horizontal Player Ticker */}
        <div className="mp-ticker-panel">{renderPlayerTicker()}</div>

        {guessError && (
          <div className="archivist-error-strip" role="alert">
            <span>{guessError}</span>
            <button
              type="button"
              className="archivist-error-close"
              onClick={() => setGuessErrorCode(null)}
              aria-label={t.modalCloseBtn}
            >
              <X size={14} strokeWidth={1.75} />
            </button>
          </div>
        )}

        {/* Main Synchronized Audio Deck + Verdict */}
        <div className="op-main-stage">
          {isRoundLoading ? (
            <div className="op-empty-card">
              <Loader2 size={26} strokeWidth={1.75} className="spin-icon" />
              <span className="focal-ready-tag font-mono">
                {t.mpOpeningPreloadTitle}{' '}
                {roundLoadingInfo
                  ? `// ${roundLoadingInfo.nextRound}/${roundLoadingInfo.roundsCount}`
                  : ''}
              </span>
              <p className="focal-empty-copy">{t.mpOpeningPreloadSub}</p>
            </div>
          ) : !rs || !rs.openingAudioUrl ? (
            <div className="op-empty-card">
              <Loader2 size={24} strokeWidth={1.75} className="spin-icon" />
              <p className="focal-empty-copy">{t.loading}</p>
            </div>
          ) : (
            <>
              <OpeningAudioDeck
                roundToken={rs.roundToken}
                audioUrl={rs.openingAudioUrl}
                currentStep={rs.currentStep}
                isLocked={isPlaying}
                mode="multiplayer"
                autoPlayOnChange={true}
                isViewActive={isViewActive}
              />

              {/* Inline Archival Verdict Card when round ends (full track unlocked above!) */}
              {isRoundResult && (
                <div
                  className={`archival-verdict-card op-verdict-card ${
                    rs.winner ? 'verdict-won' : 'verdict-lost'
                  }`}
                >
                  <div className="verdict-card-top">
                    <span
                      className={`verdict-stamp font-mono ${
                        rs.winner ? 'won' : 'lost'
                      }`}
                    >
                      {rs.winner ? t.mpWinnerStamp : t.mpTimeoutStamp}
                    </span>

                    <div className="verdict-top-badges">
                      {rs.openingMeta?.slug && (
                        <span className="op-slug-stamp font-mono">
                          {rs.openingMeta.slug}
                        </span>
                      )}
                      {rs.winner && (
                        <>
                          <button
                            type="button"
                            className="mp-winner-profile-btn"
                            onClick={() => onViewProfile(rs.winner!.userId)}
                          >
                            <span className="editorial-avatar-box xs">
                              {rs.winner.avatarUrl ? (
                                <img
                                  src={rs.winner.avatarUrl}
                                  alt={rs.winner.nickname}
                                  className="editorial-avatar-img"
                                />
                              ) : (
                                <UserIcon size={13} strokeWidth={1.75} />
                              )}
                            </span>
                            <strong>{rs.winner.nickname}</strong>
                          </button>
                          <span className="verdict-delta-badge positive font-mono">
                            +{rs.winner.pointsAwarded} {t.mpPtsShort}
                          </span>
                        </>
                      )}
                      <span className="verdict-total-badge font-mono">
                        <Clock size={12} strokeWidth={1.75} />
                        <span>
                          {roundResultRemainingSec}
                          {t.mpSecondsShort}
                        </span>
                      </span>
                    </div>
                  </div>

                  {revealedAnswer && (
                    <div className="verdict-card-body">
                      {revealedAnswer.coverUrl &&
                      failedCoverUrl !== revealedAnswer.coverUrl ? (
                        <img
                          src={revealedAnswer.coverUrl}
                          alt={getLocalizedTitle(revealedAnswer, lang, t.opUnknownTitle)}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedCoverUrl(revealedAnswer.coverUrl ?? null)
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

                      <div className="verdict-meta">
                        <h3 className="verdict-title">
                          {getLocalizedTitle(revealedAnswer, lang, t.opUnknownTitle)}
                        </h3>
                        {revealedAnswer.titleRomaji &&
                          revealedAnswer.titleRomaji !==
                            getLocalizedTitle(revealedAnswer, lang, t.opUnknownTitle) && (
                            <p className="verdict-subtitle">
                              {revealedAnswer.titleRomaji}
                            </p>
                          )}

                        {rs.openingMeta && (
                          <div className="op-verdict-track-meta">
                            <div className="op-track-row">
                              <span className="op-track-key font-mono">
                                {t.opSongLabel} //
                              </span>
                              <strong className="op-track-val">
                                {rs.openingMeta.songTitle}
                              </strong>
                            </div>
                            <div className="op-track-row">
                              <span className="op-track-key font-mono">
                                {t.opArtistLabel} //
                              </span>
                              <span className="op-track-val secondary">
                                {rs.openingMeta.artistName || t.opUnknownArtist}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>

                      {isHost && (
                        <button
                          type="button"
                          className="btn-tactile btn-tactile-primary verdict-next-btn"
                          onClick={() => void nextRound()}
                        >
                          <span>
                            {isFinalRound
                              ? t.mpHostFinishNowBtn
                              : t.mpHostNextRoundBtn}
                          </span>
                          <ArrowRight size={14} strokeWidth={2} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Live Party Activity Strip + Bottom Composer Dock */}
        <div className="dossier-bottom-dock">
          <div className="mp-party-strip">
            <div className="mp-party-strip-head font-mono">
              <span className="mp-party-strip-label">
                {t.mpPartyActivityLabel}
              </span>
              {isPlaying && (
                <span className="mp-party-strip-vote">
                  {isFinalStep
                    ? t.mpVoteSkipDividerPrefix
                    : t.mpVoteNextTierDividerPrefix}{' '}
                  <strong>
                    {voteCount}/{voteRequired}
                  </strong>
                </span>
              )}
            </div>

            {recentOpeningAttempts.length === 0 && !pendingGuessTitle ? (
              <p className="mp-party-strip-empty">{t.mpPartyNoAttempts}</p>
            ) : (
              <div className="mp-party-strip-items">
                {pendingGuessTitle && isPlaying && (
                  <span className="mp-strip-chip mine pending">
                    <Loader2 size={11} strokeWidth={2} className="spin-icon" />{' '}
                    <strong>{user.username}:</strong>{' '}
                    <span>{pendingGuessTitle}</span>
                  </span>
                )}
                {recentOpeningAttempts.map((attempt) => (
                  <span
                    key={attempt.id}
                    className={`mp-strip-chip ${
                      attempt.userId === user.id ? 'mine' : ''
                    }`}
                  >
                    <strong>{attempt.nickname}:</strong>{' '}
                    <span>{attempt.guessedTitle}</span>{' '}
                    <em className="font-mono">— {t.mpPartyAttemptMiss}</em>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="dossier-dock-controls mp-image-dock-controls">
            <div className="dossier-dock-primary">
              <div className="dossier-dock-search">
                <AnimeAutocompleteInput
                  key={autocompleteKey}
                  inputRef={searchInputRef}
                  dropdownDirection="up"
                  placeholder={t.chatInputPlaceholder}
                  disabled={!isPlaying || isGuessing || isRoundLoading}
                  onSelect={(anime) => setSelectedAnime(anime)}
                  onClear={() => setSelectedAnime(null)}
                  onSubmitSelection={() => void handleSubmitGuess()}
                />
              </div>

              <button
                type="button"
                className="btn-tactile btn-tactile-primary dossier-guess-btn"
                disabled={!isPlaying || !selectedAnime || isGuessing}
                aria-label={t.chatSendGuessAria}
                title={t.guessBtn}
                onClick={() => void handleSubmitGuess()}
              >
                {isGuessing ? (
                  <Loader2 size={15} strokeWidth={2} className="spin-icon" />
                ) : (
                  <SendHorizontal size={15} strokeWidth={2} />
                )}
                <span className="dossier-guess-label">{t.guessBtn}</span>
              </button>
            </div>

            <div className="dossier-dock-actions dossier-dock-secondary single-action">
              <button
                type="button"
                className={`btn-tactile btn-tactile-secondary dossier-secondary-btn ${hasUserVoted ? 'voted' : ''}`}
                disabled={!isPlaying || hasUserVoted || isVoting || isRoundLoading}
                onClick={() => void handleVoteNext()}
              >
                <SkipForward size={15} strokeWidth={2} />
                <span>
                  {isFinalStep ? t.mpSkipRoundVoteBtn : t.mpVoteNextTierBtn} (
                  {voteCount}/{voteRequired})
                </span>
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // =========================================================================
  // IMAGE MODE — Synchronized 35mm Contact Sheet + Live Party Strip + Overlay
  // =========================================================================
  const recentAttempts = partyAttempts.slice(-6).reverse();

  return (
    <section
      className="dossier-game-shell mp-dossier-shell kinetic-image-shell"
      data-hue-mode="multiplayer"
      aria-label={t.mpModeImage}
    >
      {/* Compact Top Match HUD Bar */}
      <header className="game-header-banner mp-live-hud">
        <div className="game-header-banner-main compact">
          <div className="game-header-banner-left mp-hud-left-cluster">
            <span className="game-header-banner-icon compact" aria-hidden="true">
              <Film size={17} strokeWidth={2} />
            </span>
            <span className="stat-pill mp-round-stat-pill">
              <span className="stat-pill-label mp-round-mobile-hide">
                {t.mpRoundLabel}
              </span>
              <span className="stat-pill-value">
                {lobby.currentRound}/{lobby.settings.roundsCount}
              </span>
            </span>
          </div>

          <div className="game-header-banner-stats">
            {rs && (
              <span className="stat-pill">
                <span className="stat-pill-label dossier-chip-prefix">
                  {t.imgFrameCounterPrefix}
                </span>
                <span className="stat-pill-value">
                  {rs.currentStep}/{rs.totalSteps}
                </span>
              </span>
            )}
            {isPlaying && rs && (
              <span
                className={`mp-hud-timer font-mono ${isUrgent ? 'urgent' : ''}`}
              >
                <Clock size={13} strokeWidth={2} />
                <strong>
                  {stepRemainingSec}
                  {t.mpSecondsShort}
                </strong>
              </span>
            )}
            <button
              type="button"
              className="btn-tactile btn-tactile-ghost sm danger mp-leave-icon-btn"
              title={t.mpLeaveLobbyBtn}
              aria-label={t.mpLeaveLobbyBtn}
              onClick={() => void handleLeave()}
            >
              <LogOut size={13} strokeWidth={2} />
              <span className="mp-leave-label">{t.mpLeaveLobbyBtn}</span>
            </button>
          </div>
        </div>

        {isPlaying && rs && (
          <div className="mp-flat-timer-track" aria-hidden="true">
            <div
              className={`mp-flat-timer-fill ${isUrgent ? 'urgent' : ''}`}
              style={{ transform: `scaleX(${stepProgressPct / 100})` }}
            />
          </div>
        )}
      </header>

      {/* Compact Horizontal Player Ticker */}
      <div className="mp-ticker-panel">{renderPlayerTicker()}</div>

      {/* Inline Error */}
      {guessError && (
        <div className="archivist-error-strip" role="alert">
          <span>{guessError}</span>
          <button
            type="button"
            className="archivist-error-close"
            onClick={() => setGuessErrorCode(null)}
            aria-label={t.modalCloseBtn}
          >
            <X size={14} strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Kinetic Beatmap-Style Visual Stage + 4-Frame Strip */}
      <div className="dossier-visual-stage kinetic-image-stage">
        {/* Left: Focal Inspection Canvas + Stamped Winner Overlay */}
        <div className="focal-viewer-panel">
          {isRoundLoading ? (
            <div className="focal-empty-state">
              <Loader2 size={26} strokeWidth={1.75} className="spin-icon" />
              <p className="focal-empty-copy">
                {t.mpPreparingRound}{' '}
                {roundLoadingInfo
                  ? `${roundLoadingInfo.nextRound}/${roundLoadingInfo.roundsCount}`
                  : ''}
                ...
              </p>
            </div>
          ) : !rs || !activeImage ? (
            <div className="focal-empty-state">
              <Loader2 size={24} strokeWidth={1.75} className="spin-icon" />
              <p className="focal-empty-copy">{t.loading}</p>
            </div>
          ) : (
            <div className="focal-canvas-wrap">
              <div className="focal-frame-tag font-mono">
                <span>
                  {t.imgFrameCounterPrefix}{' '}
                  {String(activeImage.step).padStart(2, '0')}
                </span>
                <span className="focal-tag-sep">//</span>
                <span>{tierLabelMap[activeImage.tier]}</span>
              </div>

              {unlockedSteps.length > 1 && (
                <>
                  <button
                    type="button"
                    className="focal-nav-arrow prev"
                    disabled={!canNavigatePrev}
                    aria-label={t.imgPrevFrameAria}
                    onClick={() => navigateUnlocked(-1)}
                  >
                    <ChevronLeft size={18} strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    className="focal-nav-arrow next"
                    disabled={!canNavigateNext}
                    aria-label={t.imgNextFrameAria}
                    onClick={() => navigateUnlocked(1)}
                  >
                    <ChevronRight size={18} strokeWidth={1.75} />
                  </button>
                </>
              )}

              <div className="focal-image-matte">
                <img
                  key={`${rs.roundToken}-${activeImage.step}`}
                  src={resolveMediaUrl(activeImage.url)}
                  alt={`${t.imgFrameCounterPrefix} ${activeImage.step}`}
                  className="focal-main-img"
                />
              </div>

              {isRoundResult && activeImage.label && (
                <div className="focal-character-caption">
                  <span className="focal-caption-index font-mono">
                    {String(activeImage.step).padStart(2, '0')} //
                  </span>
                  <span className="focal-caption-name">{activeImage.label}</span>
                </div>
              )}

              {/* Stamped Winner Overlay when round finishes */}
              {isRoundResult && (
                <div className="mp-image-winner-overlay">
                  <div
                    className={`mp-overlay-card ${
                      rs.winner ? 'verdict-won' : 'verdict-lost'
                    }`}
                  >
                    <div className="mp-overlay-top">
                      <span
                        className={`verdict-stamp font-mono ${
                          rs.winner ? 'won' : 'lost'
                        }`}
                      >
                        {rs.winner ? t.mpWinnerStamp : t.mpTimeoutStamp}
                      </span>
                      <span className="verdict-total-badge font-mono">
                        <Clock size={12} strokeWidth={1.75} />
                        <span>
                          {roundResultRemainingSec}
                          {t.mpSecondsShort}
                        </span>
                      </span>
                    </div>

                    {rs.winner && (
                      <div className="mp-overlay-winner-row">
                        <button
                          type="button"
                          className="mp-winner-profile-btn"
                          onClick={() => onViewProfile(rs.winner!.userId)}
                        >
                          <span className="editorial-avatar-box xs">
                            {rs.winner.avatarUrl ? (
                              <img
                                src={rs.winner.avatarUrl}
                                alt={rs.winner.nickname}
                                className="editorial-avatar-img"
                              />
                            ) : (
                              <UserIcon size={13} strokeWidth={1.75} />
                            )}
                          </span>
                          <strong>{rs.winner.nickname}</strong>
                        </button>
                        <span className="verdict-delta-badge positive font-mono">
                          +{rs.winner.pointsAwarded} {t.mpPtsShort}
                        </span>
                        <span className="verdict-step-badge font-mono">
                          {rs.winner.guessedAtStep}/{rs.totalSteps}
                        </span>
                      </div>
                    )}

                    {revealedAnswer && (
                      <div className="mp-overlay-answer">
                        {revealedAnswer.coverUrl &&
                        failedCoverUrl !== revealedAnswer.coverUrl ? (
                          <img
                            src={revealedAnswer.coverUrl}
                            alt={getLocalizedTitle(revealedAnswer, lang, t.opUnknownTitle)}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedCoverUrl(revealedAnswer.coverUrl ?? null)
                            }
                            className="mp-overlay-poster"
                          />
                        ) : (
                          <div
                            className="mp-overlay-poster-fallback"
                            aria-hidden="true"
                          >
                            <Archive size={18} strokeWidth={1.6} />
                          </div>
                        )}
                        <div className="mp-overlay-answer-text">
                          <h3>{getLocalizedTitle(revealedAnswer, lang, t.opUnknownTitle)}</h3>
                          {revealedAnswer.titleRomaji &&
                            revealedAnswer.titleRomaji !==
                              getLocalizedTitle(revealedAnswer, lang, t.opUnknownTitle) && (
                              <span>{revealedAnswer.titleRomaji}</span>
                            )}
                        </div>
                      </div>
                    )}

                    <div className="mp-overlay-footer">
                      <span className="mp-countdown-inline font-mono">
                        {isFinalRound
                          ? t.mpFinalResultsCountdownPrefix
                          : t.mpNextRoundCountdownPrefix}{' '}
                        <strong>
                          {roundResultRemainingSec}
                          {t.mpSecondsShort}
                        </strong>
                      </span>
                      {isHost && (
                        <button
                          type="button"
                          className="btn-tactile btn-tactile-primary sm verdict-next-btn compact"
                          onClick={() => void nextRound()}
                        >
                          <span>
                            {isFinalRound
                              ? t.mpHostFinishNowBtn
                              : t.mpHostNextRoundBtn}
                          </span>
                          <ArrowRight size={14} strokeWidth={2} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Synchronized 4-Frame Contact Sheet */}
        <aside className="contact-sheet-panel" aria-label={t.imgContactSheetLabel}>
          <div className="contact-sheet-bar">
            <span className="contact-sheet-bar-title font-mono">
              {t.imgContactSheetLabel}
            </span>
            <span className="contact-sheet-bar-code font-mono">01—04</span>
          </div>

          <div className="contact-sheet-grid">
            {[1, 2, 3, 4].map((step) => {
              const item = imagesByStep.get(step);
              const tier = item?.tier ?? IMAGE_TIER_BY_STEP[step];
              const isUnlocked = Boolean(item);
              const isSelected = isUnlocked && activeFrameStep === step;
              const padded = String(step).padStart(2, '0');

              return (
                <button
                  key={`${rs?.roundToken ?? 'idle'}-${step}`}
                  type="button"
                  disabled={!isUnlocked}
                  onClick={() => {
                    if (isUnlocked) setActiveFrameStep(step);
                  }}
                  className={`cs-frame-card ${
                    isUnlocked ? 'unlocked' : 'locked'
                  } ${isSelected ? 'selected' : ''}`}
                >
                  <div className="cs-frame-head font-mono">
                    <span className="cs-frame-num">{padded}</span>
                    <span className="cs-frame-tier">{tierLabelMap[tier]}</span>
                  </div>

                  <div className="cs-frame-media">
                    {item ? (
                      <img
                        src={resolveMediaUrl(item.url)}
                        alt={`${t.imgFrameCounterPrefix} ${step}`}
                        className="cs-frame-thumb"
                      />
                    ) : (
                      <div className="cs-frame-locked-hatch">
                        <Lock
                          size={15}
                          strokeWidth={1.75}
                          className="cs-lock-icon"
                        />
                        <span className="cs-lock-caption font-mono">
                          {t.imgLockedLabel}
                        </span>
                      </div>
                    )}
                  </div>

                  {isRoundResult && item?.label && (
                    <div className="cs-frame-caption" title={item.label}>
                      {item.label}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </aside>
      </div>

      {/* Compact Live Party Activity Strip + Bottom Composer Dock */}
      <div className="dossier-bottom-dock">
        <div className="mp-party-strip">
          <div className="mp-party-strip-head font-mono">
            <span className="mp-party-strip-label">
              {t.mpPartyActivityLabel}
            </span>
            {isPlaying && (
              <span className="mp-party-strip-vote">
                {isFinalStep
                  ? t.mpVoteSkipDividerPrefix
                  : t.mpVoteNextDividerPrefix}{' '}
                <strong>
                  {voteCount}/{voteRequired}
                </strong>
              </span>
            )}
          </div>

          {recentAttempts.length === 0 && !pendingGuessTitle ? (
            <p className="mp-party-strip-empty">{t.mpPartyNoAttempts}</p>
          ) : (
            <div className="mp-party-strip-items">
              {pendingGuessTitle && isPlaying && (
                <span className="mp-strip-chip mine pending">
                  <Loader2 size={11} strokeWidth={2} className="spin-icon" />{' '}
                  <strong>{user.username}:</strong>{' '}
                  <span>{pendingGuessTitle}</span>
                </span>
              )}
              {recentAttempts.map((attempt) => (
                <span
                  key={attempt.id}
                  className={`mp-strip-chip ${
                    attempt.userId === user.id ? 'mine' : ''
                  }`}
                >
                  <strong>{attempt.nickname}:</strong>{' '}
                  <span>{attempt.guessedTitle}</span>{' '}
                  <em className="font-mono">— {t.mpPartyAttemptMiss}</em>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="dossier-dock-controls mp-image-dock-controls">
          <div className="dossier-dock-primary">
            <div className="dossier-dock-search">
              <AnimeAutocompleteInput
                key={autocompleteKey}
                inputRef={searchInputRef}
                dropdownDirection="up"
                placeholder={t.chatInputPlaceholder}
                disabled={!isPlaying || isGuessing || isRoundLoading}
                onSelect={(anime) => setSelectedAnime(anime)}
                onClear={() => setSelectedAnime(null)}
                onSubmitSelection={() => void handleSubmitGuess()}
              />
            </div>

            <button
              type="button"
              className="btn-tactile btn-tactile-primary dossier-guess-btn"
              disabled={!isPlaying || !selectedAnime || isGuessing}
              aria-label={t.chatSendGuessAria}
              title={t.guessBtn}
              onClick={() => void handleSubmitGuess()}
            >
              {isGuessing ? (
                <Loader2 size={15} strokeWidth={2} className="spin-icon" />
              ) : (
                <SendHorizontal size={15} strokeWidth={2} />
              )}
              <span className="dossier-guess-label">{t.guessBtn}</span>
            </button>
          </div>

          <div className="dossier-dock-actions dossier-dock-secondary single-action">
            <button
              type="button"
              className={`btn-tactile btn-tactile-secondary dossier-secondary-btn ${hasUserVoted ? 'voted' : ''}`}
              disabled={!isPlaying || hasUserVoted || isVoting || isRoundLoading}
              onClick={() => void handleVoteNext()}
            >
              <SkipForward size={15} strokeWidth={2} />
              <span>
                {isFinalStep ? t.mpSkipRoundVoteBtn : t.mpNextClueVoteBtn} (
                {voteCount}/{voteRequired})
              </span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
