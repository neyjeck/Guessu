import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Crown,
  HelpCircle,
  Loader2,
  Lock,
  LogOut,
  RotateCcw,
  SkipForward,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Trophy,
  User as UserIcon,
  XCircle,
} from 'lucide-react';
import {
  AnimeAutocompleteInput,
  AnimeSearchResultItem,
} from './AnimeAutocompleteInput';
import { GameLanguageSwitcher } from './GameLanguageSwitcher';
import { mapMultiplayerError } from './PlayTogetherModal';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  ClientMultiplayerImageItem,
  useMultiplayer,
} from '../context/MultiplayerContext';
import type { ImageDifficultyTier } from '../pages/ImageGameTest';
import { formatRatingDelta } from '../utils/rating';

interface MultiplayerGameProps {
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
  const base = import.meta.env.VITE_API_BASE_URL as string | undefined;
  if (base && /^https?:\/\//i.test(base)) {
    const origin = base.replace(/\/api\/?$/, '').replace(/\/+$/, '');
    return `${origin}${relativeUrl}`;
  }
  return relativeUrl;
}

export function MultiplayerGame({
  onViewProfile,
  onLeftLobby,
}: MultiplayerGameProps) {
  const { user } = useAuth();
  const { lang, t } = useLanguage();
  const {
    lobby,
    isRoundLoading,
    roundLoadingInfo,
    wrongGuesses,
    submitGuess,
    voteNextStep,
    nextRound,
    playAgain,
    leaveLobby,
  } = useMultiplayer();

  const [selectedAnime, setSelectedAnime] =
    useState<AnimeSearchResultItem | null>(null);
  const [autocompleteKey, setAutocompleteKey] = useState(0);
  const [isGuessing, setIsGuessing] = useState(false);
  const [isVoting, setIsVoting] = useState(false);
  const [guessError, setGuessError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Tick smoothly every 100ms for countdown bars & timers
  useEffect(() => {
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 100);
    return () => window.clearInterval(interval);
  }, []);

  // Reset selected guess input on new round
  const roundToken = lobby?.roundState?.roundToken ?? '';
  useEffect(() => {
    setSelectedAnime(null);
    setGuessError(null);
    setAutocompleteKey((prev) => prev + 1);
  }, [roundToken]);

  const sortedPlayers = useMemo(() => {
    if (!lobby) return [];
    return [...lobby.players].sort(
      (a, b) =>
        b.score - a.score ||
        b.roundsWon - a.roundsWon ||
        a.nickname.localeCompare(b.nickname),
    );
  }, [lobby]);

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
    if (!selectedAnime || isGuessing || lobby.status !== 'PLAYING') return;
    setIsGuessing(true);
    setGuessError(null);
    try {
      const res = await submitGuess(String(selectedAnime.id));
      if (!res.ok) {
        setGuessError(mapMultiplayerError(res.error, t));
      } else {
        setSelectedAnime(null);
        setAutocompleteKey((prev) => prev + 1);
      }
    } finally {
      setIsGuessing(false);
    }
  };

  const handleVoteNext = async () => {
    if (isVoting || lobby.status !== 'PLAYING') return;
    setIsVoting(true);
    try {
      await voteNextStep();
    } finally {
      setIsVoting(false);
    }
  };

  // FINISHED — Final Podium / Scoreboard
  if (lobby.status === 'FINISHED') {
    return (
      <div className="mp-game-shell">
        <div className="mp-game-topbar">
          <div className="mp-topbar-left">
            <span className="pill">
              <Trophy size={15} /> {t.mpFinalPodiumTitle}
            </span>
            <span className="pill">
              {t.mpLobbyRoomCode}: <strong>{lobby.code}</strong>
            </span>
          </div>
          <div className="mp-topbar-right">
            <GameLanguageSwitcher />
            <button
              type="button"
              className="game-btn danger compact"
              onClick={() => void handleLeave()}
            >
              <LogOut size={15} />
              <span>{t.mpLeaveLobbyBtn}</span>
            </button>
          </div>
        </div>

        <section className="mp-podium-card">
          <div className="mp-podium-header">
            <Trophy size={34} className="mp-podium-trophy" />
            <h2>{t.mpFinalPodiumTitle}</h2>
            <p>{t.mpFinalSubtitle}</p>
          </div>

          <div className="mp-final-standings">
            {sortedPlayers.map((player, index) => (
              <div
                key={player.userId}
                className={`mp-standing-row rank-${index + 1}`}
              >
                <div className="mp-standing-rank">#{index + 1}</div>
                <button
                  type="button"
                  className="friend-identity-btn"
                  onClick={() => onViewProfile(player.userId)}
                >
                  <div className="friend-avatar-wrap">
                    {player.avatarUrl ? (
                      <img
                        src={player.avatarUrl}
                        alt={player.nickname}
                        className="friend-avatar-img"
                      />
                    ) : (
                      <div className="friend-avatar-fallback">
                        <UserIcon size={16} />
                      </div>
                    )}
                  </div>
                  <div className="friend-meta">
                    <div className="mp-player-name-line">
                      <strong>{player.nickname}</strong>
                      {index === 0 && <Crown size={15} className="mp-crown" />}
                    </div>
                    <span className="friend-status-text">
                      {player.roundsWon} {t.mpWinsShort}
                    </span>
                  </div>
                </button>
                <div className="mp-standing-right">
                  {typeof player.ratingDelta === 'number' &&
                    sortedPlayers.length >= 2 && (
                      <span
                        className={`rating-delta-badge compact ${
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
                          <TrendingUp size={13} />
                        ) : player.ratingDelta < 0 ? (
                          <TrendingDown size={13} />
                        ) : null}
                        <span>{formatRatingDelta(player.ratingDelta)}</span>
                      </span>
                    )}
                  <div className="mp-standing-score">
                    <strong>{player.score}</strong>
                    <span>{t.mpPtsShort}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {sortedPlayers.length < 2 && (
            <p className="mp-solo-rating-note">{t.ratingUnchangedSoloLobby}</p>
          )}

          <div className="mp-podium-actions">
            {isHost ? (
              <button
                type="button"
                className="game-btn primary"
                onClick={() => void playAgain()}
              >
                <RotateCcw size={16} />
                <span>{t.mpPlayAgainBtn}</span>
              </button>
            ) : (
              <div className="mp-waiting-host-pill">
                <Loader2 size={15} className="spin-icon" />
                <span>{t.mpWaitingHostRestart}</span>
              </div>
            )}
            <button
              type="button"
              className="game-btn secondary"
              onClick={() => void handleLeave()}
            >
              <LogOut size={16} />
              <span>{t.mpLeaveLobbyBtn}</span>
            </button>
          </div>
        </section>
      </div>
    );
  }

  // Step timer calculations
  const stepDurationMs = Math.max(1000, lobby.settings.stepTimeSec * 1000);
  const stepRemainingMs = rs ? Math.max(0, rs.stepEndsAt - nowMs) : 0;
  const stepRemainingSec = Math.ceil(stepRemainingMs / 1000);
  const stepProgressPct = Math.min(
    100,
    Math.max(0, (stepRemainingMs / stepDurationMs) * 100),
  );

  // Round result auto-advance countdown
  const roundResultRemainingSec =
    rs?.roundEndsAt != null
      ? Math.max(0, Math.ceil((rs.roundEndsAt - nowMs) / 1000))
      : 0;

  const isFinalStep = rs ? rs.currentStep >= rs.totalSteps : false;
  const voteCount = rs?.nextStepVotes.length ?? 0;
  const voteRequired = rs?.nextStepVotesRequired ?? 2;
  const hasUserVoted = rs ? rs.nextStepVotes.includes(user.id) : false;

  const imagesByStep = new Map<number, ClientMultiplayerImageItem>(
    (rs?.images ?? []).map((img) => [img.step, img]),
  );

  const isFinalRound = lobby.currentRound >= lobby.settings.roundsCount;

  return (
    <div className="mp-game-shell">
      {/* Top HUD */}
      <div className="mp-game-topbar">
        <div className="mp-topbar-left">
          <span className="pill mp-round-pill">
            <Sparkles size={15} />
            {t.mpRoundLabel}{' '}
            <strong>
              {lobby.currentRound} / {lobby.settings.roundsCount}
            </strong>
          </span>

          {lobby.status === 'PLAYING' && rs && (
            <span
              className={`pill mp-timer-pill ${stepRemainingSec <= 3 ? 'urgent' : ''}`}
            >
              <Clock size={15} />
              <span>
                {isFinalStep ? t.mpFinalStepTimerLabel : t.mpStepTimerLabel}:
              </span>
              <strong>
                {stepRemainingSec}
                {t.mpSecondsShort}
              </strong>
            </span>
          )}
        </div>

        <div className="mp-topbar-right">
          <GameLanguageSwitcher />
          <button
            type="button"
            className="game-btn danger compact"
            onClick={() => void handleLeave()}
          >
            <LogOut size={15} />
            <span>{t.mpLeaveLobbyBtn}</span>
          </button>
        </div>
      </div>

      {/* Live Timer Progress Bar */}
      {lobby.status === 'PLAYING' && rs && (
        <div className="mp-timer-track" aria-hidden="true">
          <div
            className={`mp-timer-fill ${stepRemainingSec <= 3 ? 'urgent' : ''}`}
            style={{ width: `${stepProgressPct}%` }}
          />
        </div>
      )}

      {/* Compact Live Player Scoreboard Strip */}
      <div className="mp-scoreboard-strip" aria-label={t.mpScoreboardTitle}>
        {sortedPlayers.map((player, idx) => (
          <button
            key={player.userId}
            type="button"
            className={`mp-score-chip ${player.userId === user.id ? 'me' : ''} ${
              !player.connected ? 'disconnected' : ''
            }`}
            onClick={() => onViewProfile(player.userId)}
          >
            <span className="mp-score-rank">#{idx + 1}</span>
            {player.avatarUrl ? (
              <img
                src={player.avatarUrl}
                alt={player.nickname}
                className="nav-user-avatar"
              />
            ) : (
              <UserIcon size={15} />
            )}
            <span className="mp-score-nick">{player.nickname}</span>
            <strong className="mp-score-pts">
              {player.score} {t.mpPtsShort}
            </strong>
            <span className="mp-score-wins">
              ({player.roundsWon} {t.mpWinsShort})
            </span>
          </button>
        ))}
      </div>

      {/* Loading Next Round */}
      {isRoundLoading && (
        <div className="clue-loading-card">
          <Loader2 size={28} className="spin-icon" />
          <p>
            {t.mpPreparingRound}{' '}
            {roundLoadingInfo
              ? `${roundLoadingInfo.nextRound}/${roundLoadingInfo.roundsCount}`
              : ''}
            ...
          </p>
        </div>
      )}

      {/* Center Stage: Text Clues OR 4-Card Image Grid */}
      {!isRoundLoading && rs && (
        <div className="mp-stage">
          {lobby.settings.mode === 'image' ? (
            <div className="img-game-grid">
              {[1, 2, 3, 4].map((step) => {
                const item = imagesByStep.get(step);
                const tier = item?.tier ?? IMAGE_TIER_BY_STEP[step];
                const isUnlocked = Boolean(item);
                return (
                  <div
                    key={`${rs.roundToken}-${step}`}
                    className={`img-game-card ${isUnlocked ? 'unlocked' : 'locked'}`}
                  >
                    <div className="img-game-card-header">
                      <span className="clue-step-tag">
                        {step}/{rs.totalSteps}
                      </span>
                      <span className="img-tier-badge">
                        {tierLabelMap[tier]}
                      </span>
                    </div>

                    <div className="img-game-frame">
                      {item ? (
                        <img
                          src={resolveMediaUrl(item.url)}
                          alt={`${t.imgStepLabel} ${step}`}
                          className="img-game-img"
                        />
                      ) : (
                        <div className="img-game-locked-placeholder">
                          <Lock size={22} />
                          <span>{t.imgLockedLabel}</span>
                        </div>
                      )}
                    </div>

                    {item?.label && (
                      <div className="img-game-label" title={item.label}>
                        {item.label}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <section className="clue-card">
              <div className="clue-card-header">
                <h2>{t.progressiveCluesTitle}</h2>
                <span className="pill">
                  {t.imgStepLabel} {rs.currentStep}/{rs.totalSteps}
                </span>
              </div>

              <div className="clues-stack">
                {(rs.clues ?? []).map((clue) => (
                  <div
                    key={clue.step}
                    className={`clue-item difficulty-${clue.difficulty.toLowerCase()}`}
                  >
                    <div className="clue-item-meta">
                      <span className="clue-step-tag">
                        {t.clueStepLabel} {clue.step}/{rs.totalSteps}
                      </span>
                      <span className="clue-difficulty-badge">
                        {clueDifficultyLabelMap[clue.difficulty]}
                      </span>
                    </div>
                    <p className="clue-text">{clue.text}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Action Bar while PLAYING OR Round Result Card */}
          <div className="search-panel">
            {lobby.status === 'PLAYING' ? (
              <div className="guess-controls-stack">
                <div className="mp-race-hint">
                  <Sparkles size={15} />
                  <span>{t.mpRaceHint}</span>
                </div>

                <div>
                  <label htmlFor="anime-search" className="search-label">
                    {t.searchLabel}
                  </label>
                  <AnimeAutocompleteInput
                    key={autocompleteKey}
                    disabled={isGuessing}
                    onSelect={(anime) => setSelectedAnime(anime)}
                    onClear={() => setSelectedAnime(null)}
                  />
                </div>

                {selectedAnime && (
                  <div className="selected-anime-preview">
                    {selectedAnime.coverUrl && (
                      <img
                        src={selectedAnime.coverUrl}
                        alt={
                          selectedAnime.titleEn ??
                          selectedAnime.titleRomaji ??
                          'Anime cover'
                        }
                        className="selected-anime-cover"
                      />
                    )}
                    <div className="selected-anime-info">
                      <span className="selected-anime-caption">
                        {t.selectedAnimeLabel}
                      </span>
                      <strong>
                        {(lang === 'uk' && selectedAnime.titleUk) ||
                          (lang === 'ru' && selectedAnime.titleRu) ||
                          selectedAnime.titleEn ||
                          selectedAnime.titleRomaji ||
                          'Unknown'}
                      </strong>
                    </div>
                  </div>
                )}

                {guessError && (
                  <div className="auth-error-banner" role="alert">
                    <span>{guessError}</span>
                  </div>
                )}

                <div className="game-action-buttons">
                  <button
                    type="button"
                    className="game-btn primary"
                    disabled={!selectedAnime || isGuessing}
                    onClick={() => void handleSubmitGuess()}
                  >
                    <HelpCircle size={16} />
                    <span>{t.guessBtn}</span>
                  </button>

                  <button
                    type="button"
                    className={`game-btn secondary mp-vote-btn ${hasUserVoted ? 'voted' : ''}`}
                    disabled={hasUserVoted || isVoting}
                    onClick={() => void handleVoteNext()}
                  >
                    <SkipForward size={16} />
                    <span>
                      {isFinalStep
                        ? t.mpSkipRoundVoteBtn
                        : t.mpNextClueVoteBtn}{' '}
                      ({voteCount}/{voteRequired})
                    </span>
                    {hasUserVoted && (
                      <span className="mp-voted-chip">{t.mpVotedState}</span>
                    )}
                  </button>
                </div>

                {wrongGuesses.length > 0 && (
                  <div className="wrong-guesses-box">
                    <h4>{t.imgWrongGuessesTitle}</h4>
                    <ul className="wrong-guesses-list">
                      {wrongGuesses.map((g, idx) => (
                        <li key={`${g.animeId}-${idx}`}>
                          <XCircle size={14} className="wrong-guess-icon" />
                          <span>{g.title}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div
                className={`round-result-card ${
                  rs.winner ? 'result-won' : 'result-lost'
                }`}
              >
                <div className="result-header">
                  {rs.winner ? (
                    <CheckCircle2 size={26} className="result-icon-won" />
                  ) : (
                    <XCircle size={26} className="result-icon-lost" />
                  )}
                  <div className="mp-winner-banner-text">
                    <h3>
                      {rs.winner ? t.mpRoundWinnerTitle : t.mpNoOneGuessed}
                    </h3>
                    {rs.winner && (
                      <div className="mp-winner-chip-row">
                        <button
                          type="button"
                          className="mp-winner-identity"
                          onClick={() => onViewProfile(rs.winner!.userId)}
                        >
                          {rs.winner.avatarUrl ? (
                            <img
                              src={rs.winner.avatarUrl}
                              alt={rs.winner.nickname}
                              className="nav-user-avatar"
                            />
                          ) : (
                            <UserIcon size={16} />
                          )}
                          <strong>{rs.winner.nickname}</strong>
                        </button>
                        <span className="earned-points-pill">
                          <Award size={14} /> +{rs.winner.pointsAwarded}{' '}
                          {t.mpPtsShort}
                        </span>
                        <span className="mp-winner-step-meta">
                          {t.mpGuessedAtStepPrefix} {rs.winner.guessedAtStep}/
                          {rs.totalSteps}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {rs.targetAnime && (
                  <div className="revealed-anime-card">
                    {rs.targetAnime.coverUrl && (
                      <img
                        src={rs.targetAnime.coverUrl}
                        alt={
                          rs.targetAnime.titleEn ??
                          rs.targetAnime.titleRomaji ??
                          'Anime cover'
                        }
                        className="revealed-anime-cover"
                      />
                    )}
                    <div className="revealed-anime-details">
                      <h4 className="revealed-primary-title">
                        {(lang === 'uk' && rs.targetAnime.titleUk) ||
                          (lang === 'ru' && rs.targetAnime.titleRu) ||
                          rs.targetAnime.titleEn ||
                          rs.targetAnime.titleRomaji ||
                          'Unknown'}
                      </h4>
                      <div className="revealed-localized-list">
                        {rs.targetAnime.titleRomaji && (
                          <span>
                            <strong>Romaji:</strong> {rs.targetAnime.titleRomaji}
                          </span>
                        )}
                        {rs.targetAnime.titleEn && (
                          <span>
                            <strong>EN:</strong> {rs.targetAnime.titleEn}
                          </span>
                        )}
                        {rs.targetAnime.titleUk && (
                          <span>
                            <strong>UA:</strong> {rs.targetAnime.titleUk}
                          </span>
                        )}
                        {rs.targetAnime.titleRu && (
                          <span>
                            <strong>RU:</strong> {rs.targetAnime.titleRu}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div className="mp-round-result-footer">
                  <span className="mp-countdown-note">
                    <Clock size={15} />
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
                      className="game-btn primary"
                      onClick={() => void nextRound()}
                    >
                      <span>
                        {isFinalRound
                          ? t.mpHostFinishNowBtn
                          : t.mpHostNextRoundBtn}
                      </span>
                      <ArrowRight size={16} />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
