import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  ChevronLeft,
  ChevronRight,
  Film,
  Flag,
  Flame,
  Loader2,
  Lock,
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
import { useAuth } from '../context/AuthContext';
import { AppLanguage, useLanguage } from '../context/LanguageContext';
import { formatRatingDelta } from '../utils/rating';
import { RevealedAnimeAnswer, UserGameStats } from './SoloGameTest';

export type ImageGameCategory = 'characters' | 'female' | 'male';

export type ImageDifficultyTier = 'HARD' | 'MEDIUM_HARD' | 'MEDIUM' | 'EASY';
export type ImageRoundStatus = 'PLAYING' | 'WON' | 'LOST';

export interface ClientImageItem {
  step: 1 | 2 | 3 | 4;
  tier: ImageDifficultyTier;
  url: string;
  label?: string;
}

export interface ImageGameGuessEntry {
  animeId: string;
  title: string;
  isCorrect: boolean;
}

export interface ImageGameResponse {
  roundToken: string;
  category: ImageGameCategory;
  status: ImageRoundStatus;
  currentStep: number;
  totalSteps: number;
  streak: number;
  images: ClientImageItem[];
  newImage?: ClientImageItem;
  guesses: ImageGameGuessEntry[];
  earnedPoints?: number;
  ratingDelta?: number;
  newRating?: number;
  userStats: UserGameStats;
  answer: RevealedAnimeAnswer | null;
}

const TIER_BY_STEP: Record<number, ImageDifficultyTier> = {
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

interface ImageGameTestProps {
  onStatsUpdate?: (stats: UserGameStats) => void;
}

export function ImageGameTest({ onStatsUpdate }: ImageGameTestProps) {
  const { refreshProfile } = useAuth();
  const { lang, t } = useLanguage();

  const [category, setCategory] = useState<ImageGameCategory>('characters');
  const [gameState, setGameState] = useState<ImageGameResponse | null>(null);
  const [activeFrameStep, setActiveFrameStep] = useState<number>(1);
  const [selectedAnime, setSelectedAnime] =
    useState<AnimeSearchResultItem | null>(null);
  const [autocompleteKey, setAutocompleteKey] = useState(0);
  const [isStarting, setIsStarting] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const categories: Array<{ id: ImageGameCategory; label: string }> = [
    { id: 'characters', label: t.imgCategoryCharacters },
    { id: 'female', label: t.imgCategoryFemale },
    { id: 'male', label: t.imgCategoryMale },
  ];

  const categoryLabelMap: Record<ImageGameCategory, string> = {
    characters: t.imgCategoryCharacters,
    female: t.imgCategoryFemale,
    male: t.imgCategoryMale,
  };

  const tierLabelMap: Record<ImageDifficultyTier, string> = {
    HARD: t.imgTierHard,
    MEDIUM_HARD: t.imgTierMediumHard,
    MEDIUM: t.imgTierMedium,
    EASY: t.imgTierEasy,
  };

  const syncUserStats = useCallback(
    (data: ImageGameResponse) => {
      onStatsUpdate?.(data.userStats);
      if (data.status === 'WON' || data.status === 'LOST') {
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

  const handleStartRound = useCallback(
    async (targetCategory: ImageGameCategory = category) => {
      setIsStarting(true);
      setErrorMessage(null);
      setSelectedAnime(null);
      setAutocompleteKey((prev) => prev + 1);

      try {
        const response = await apiClient.post<ImageGameResponse>(
          '/image-game/start',
          { category: targetCategory },
          { timeout: 45_000 },
        );
        setGameState(response.data);
        setActiveFrameStep(response.data.currentStep || 1);
        syncUserStats(response.data);
      } catch (err: unknown) {
        setErrorMessage(extractErrorMessage(err, t.imgErrStart));
      } finally {
        setIsStarting(false);
      }
    },
    [category, syncUserStats, t.imgErrStart],
  );

  const handleNextImage = async () => {
    if (!gameState || gameState.status !== 'PLAYING' || isSubmitting) return;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await apiClient.post<ImageGameResponse>(
        '/image-game/next',
      );
      setGameState(response.data);
      setActiveFrameStep(response.data.currentStep);
      syncUserStats(response.data);
    } catch (err: unknown) {
      setErrorMessage(extractErrorMessage(err, t.imgErrNext));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGuessSubmit = async () => {
    if (
      !selectedAnime ||
      !gameState ||
      gameState.status !== 'PLAYING' ||
      isSubmitting
    ) {
      return;
    }
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await apiClient.post<ImageGameResponse>(
        '/image-game/guess',
        { animeId: String(selectedAnime.id) },
      );
      const data = response.data;
      setGameState(data);
      // Focus the newly revealed frame if a wrong guess unlocked the next step
      if (data.status === 'PLAYING' && data.currentStep !== gameState.currentStep) {
        setActiveFrameStep(data.currentStep);
      }
      setSelectedAnime(null);
      setAutocompleteKey((prev) => prev + 1);
      syncUserStats(data);
    } catch (err: unknown) {
      setErrorMessage(extractErrorMessage(err, t.imgErrGuess));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSurrender = async () => {
    if (!gameState || gameState.status !== 'PLAYING' || isSubmitting) return;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await apiClient.post<ImageGameResponse>(
        '/image-game/surrender',
      );
      setGameState(response.data);
      setSelectedAnime(null);
      setAutocompleteKey((prev) => prev + 1);
      syncUserStats(response.data);
    } catch (err: unknown) {
      setErrorMessage(extractErrorMessage(err, t.imgErrSurrender));
    } finally {
      setIsSubmitting(false);
    }
  };

  const imagesByStep = useMemo(() => {
    const map = new Map<number, ClientImageItem>();
    for (const img of gameState?.images ?? []) {
      map.set(img.step, img);
    }
    return map;
  }, [gameState?.images]);

  const unlockedSteps = useMemo<number[]>(
    () => (gameState?.images ?? []).map((img) => img.step).sort((a, b) => a - b),
    [gameState?.images],
  );

  // Keep activeFrameStep pointing to a valid unlocked frame
  useEffect(() => {
    if (unlockedSteps.length > 0 && !imagesByStep.has(activeFrameStep)) {
      setActiveFrameStep(unlockedSteps[unlockedSteps.length - 1]);
    }
  }, [unlockedSteps, imagesByStep, activeFrameStep]);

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

  const wrongGuesses = (gameState?.guesses ?? []).filter((g) => !g.isCorrect);
  const isPlaying = gameState?.status === 'PLAYING';
  const isFinished =
    gameState?.status === 'WON' || gameState?.status === 'LOST';
  const totalSteps = gameState?.totalSteps ?? 4;
  const currentStepDisplay = gameState?.currentStep ?? 0;
  const streakCount = gameState?.streak ?? 0;

  return (
    <section className="dossier-game-shell" aria-label={t.navImageMode}>
      {/* Top Control Strip */}
      <header className="dossier-control-strip">
        <div
          className="dossier-category-tabs"
          role="tablist"
          aria-label={t.mpImageCategoryLabel}
        >
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={category === cat.id}
              className={`dossier-cat-tab ${category === cat.id ? 'active' : ''}`}
              disabled={isStarting}
              onClick={() => setCategory(cat.id)}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="dossier-strip-right">
          <span className="dossier-meta-chip font-mono">
            <span className="dossier-chip-prefix">
              {t.imgFrameCounterPrefix}{' '}
            </span>
            <strong>
              {currentStepDisplay}/{totalSteps}
            </strong>
          </span>

          <span
            className={`dossier-meta-chip font-mono ${streakCount > 0 ? 'streak-active' : ''}`}
            title={t.imgStreakLabel}
          >
            <Flame size={13} strokeWidth={1.75} />
            <strong>{streakCount}</strong>
          </span>

          <button
            type="button"
            className="dossier-new-round-btn"
            disabled={isStarting || isSubmitting}
            onClick={() => void handleStartRound(category)}
          >
            {isStarting ? (
              <Loader2 size={13} strokeWidth={1.75} className="spin-icon" />
            ) : gameState ? (
              <RotateCcw size={13} strokeWidth={1.75} />
            ) : (
              <Play size={13} strokeWidth={1.75} />
            )}
            <span>{gameState ? t.imgNewRoundBtn : t.startRoundBtn}</span>
          </button>
        </div>
      </header>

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

      {/* Two-Part Visual Stage: Focal Inspection Canvas + 4-Frame 35mm Contact Sheet */}
      <div className="dossier-visual-stage">
        {/* Left / Top Main Canvas: Focal Inspection Stage */}
        <div className="focal-viewer-panel">
          {isStarting ? (
            <div className="focal-empty-state">
              <Loader2 size={26} strokeWidth={1.75} className="spin-icon" />
              <p className="focal-empty-copy">
                {t.imgLoadingPrefix} ({categoryLabelMap[category]})...
              </p>
            </div>
          ) : !gameState || !activeImage ? (
            <div className="focal-empty-state">
              <span className="focal-ready-tag font-mono">
                <Film size={13} strokeWidth={1.75} />
                <span>{t.imgDossierReadyTag}</span>
              </span>
              <p className="focal-empty-copy">{t.imgEmptyPrompt}</p>
              <button
                type="button"
                className="editorial-btn-primary"
                disabled={isStarting}
                onClick={() => void handleStartRound(category)}
              >
                <Play size={15} strokeWidth={1.75} />
                <span>{t.startRoundBtn}</span>
              </button>
            </div>
          ) : (
            <div className="focal-canvas-wrap">
              {/* Top-left archival frame tag */}
              <div className="focal-frame-tag font-mono">
                <span>
                  {t.imgFrameCounterPrefix}{' '}
                  {String(activeImage.step).padStart(2, '0')}
                </span>
                <span className="focal-tag-sep">//</span>
                <span>{tierLabelMap[activeImage.tier]}</span>
              </div>

              {/* Navigation arrows between unlocked frames */}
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
                  key={`${gameState.roundToken}-${activeImage.step}`}
                  src={resolveMediaUrl(activeImage.url)}
                  alt={`${t.imgFrameCounterPrefix} ${activeImage.step}`}
                  className="focal-main-img"
                />
              </div>

              {isFinished && activeImage.label && (
                <div className="focal-character-caption">
                  <span className="focal-caption-index font-mono">
                    {String(activeImage.step).padStart(2, '0')} //
                  </span>
                  <span className="focal-caption-name">
                    {activeImage.label}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right / Bottom 4-Frame 35mm Contact Sheet Strip */}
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
              const tier = item?.tier ?? TIER_BY_STEP[step];
              const isUnlocked = Boolean(item);
              const isSelected = isUnlocked && activeFrameStep === step;
              const isNextRevealable =
                !isUnlocked &&
                isPlaying &&
                gameState !== null &&
                step === gameState.currentStep + 1;
              const isInitialStartShortcut = !gameState && step === 1;
              const padded = String(step).padStart(2, '0');

              const handleCellClick = () => {
                if (isUnlocked) {
                  setActiveFrameStep(step);
                } else if (isNextRevealable && !isSubmitting) {
                  void handleNextImage();
                } else if (isInitialStartShortcut && !isStarting) {
                  void handleStartRound(category);
                }
              };

              const isClickable =
                isUnlocked || isNextRevealable || isInitialStartShortcut;

              return (
                <button
                  key={`${gameState?.roundToken ?? 'idle'}-${step}`}
                  type="button"
                  disabled={!isClickable || isStarting || isSubmitting}
                  onClick={handleCellClick}
                  className={`cs-frame-card ${
                    isUnlocked ? 'unlocked' : 'locked'
                  } ${isSelected ? 'selected' : ''} ${
                    isNextRevealable ? 'revealable' : ''
                  }`}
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
                        {isNextRevealable ? (
                          <Unlock
                            size={16}
                            strokeWidth={1.75}
                            className="cs-lock-icon reveal"
                          />
                        ) : (
                          <Lock
                            size={15}
                            strokeWidth={1.75}
                            className="cs-lock-icon"
                          />
                        )}
                        <span className="cs-lock-caption font-mono">
                          {isNextRevealable
                            ? t.imgClickToRevealHint
                            : t.imgLockedLabel}
                        </span>
                      </div>
                    )}
                  </div>

                  {isFinished && item?.label && (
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

      {/* Bottom Guess Dock & Attempt Chips OR Inline Verdict Banner */}
      <div className="dossier-bottom-dock">
        {wrongGuesses.length > 0 && (
          <div className="dossier-attempts-strip">
            <span className="dossier-attempts-label font-mono">
              {t.imgAttemptsLabel}:
            </span>
            <div className="dossier-attempt-chips">
              {wrongGuesses.map((g, idx) => (
                <span
                  key={`${g.animeId}-${idx}`}
                  className="dossier-attempt-chip"
                >
                  <X size={11} strokeWidth={2} />
                  <span className="dossier-attempt-text">{g.title}</span>
                </span>
              ))}
            </div>
          </div>
        )}

        {isFinished && gameState ? (
          <div
            className={`dossier-verdict-banner ${
              gameState.status === 'WON' ? 'verdict-won' : 'verdict-lost'
            }`}
          >
            <div className="dossier-verdict-left">
              {gameState.answer?.coverUrl && (
                <img
                  src={gameState.answer.coverUrl}
                  alt={getLocalizedAnswerTitle(gameState.answer, lang)}
                  className="dossier-verdict-poster"
                />
              )}

              <div className="dossier-verdict-info">
                <div className="dossier-verdict-badges">
                  <span
                    className={`verdict-stamp font-mono ${
                      gameState.status === 'WON' ? 'won' : 'lost'
                    }`}
                  >
                    {gameState.status === 'WON'
                      ? t.chatVerdictWonStamp
                      : t.chatVerdictLostStamp}
                  </span>

                  <span className="verdict-step-badge font-mono">
                    {t.imgFrameCounterPrefix} {gameState.currentStep}/
                    {gameState.totalSteps}
                  </span>

                  {typeof gameState.ratingDelta === 'number' && (
                    <span
                      className={`verdict-delta-badge font-mono ${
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
                    <span className="verdict-total-badge font-mono">
                      <Award size={12} strokeWidth={1.75} />
                      <span>{gameState.newRating}</span>
                    </span>
                  )}
                </div>

                {gameState.answer && (
                  <div className="dossier-verdict-title-block">
                    <h3 className="dossier-verdict-title">
                      {getLocalizedAnswerTitle(gameState.answer, lang)}
                    </h3>
                    {gameState.answer.titleRomaji &&
                      gameState.answer.titleRomaji !==
                        getLocalizedAnswerTitle(gameState.answer, lang) && (
                        <span className="dossier-verdict-sub">
                          {gameState.answer.titleRomaji}
                        </span>
                      )}
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              className="verdict-next-btn"
              disabled={isStarting}
              onClick={() => void handleStartRound(category)}
            >
              <span>{t.imgNextRoundBtn}</span>
              <ArrowRight size={16} strokeWidth={1.75} />
            </button>
          </div>
        ) : (
          <div className="dossier-dock-controls">
            <div className="dossier-dock-primary">
              <div className="dossier-dock-search">
                <AnimeAutocompleteInput
                  key={autocompleteKey}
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
                className="dossier-guess-btn"
                disabled={!isPlaying || !selectedAnime || isSubmitting}
                aria-label={t.chatSendGuessAria}
                title={t.guessBtn}
                onClick={() => void handleGuessSubmit()}
              >
                <SendHorizontal size={15} strokeWidth={1.75} />
                <span className="dossier-guess-label">{t.guessBtn}</span>
              </button>
            </div>

            <div className="dossier-dock-actions dossier-dock-secondary">
              <button
                type="button"
                className="dossier-secondary-btn"
                disabled={
                  !isPlaying ||
                  isSubmitting ||
                  (gameState?.currentStep ?? 0) >= totalSteps
                }
                onClick={() => void handleNextImage()}
              >
                <SkipForward size={15} strokeWidth={1.75} />
                <span>{t.imgNextFrameBtn}</span>
              </button>

              <button
                type="button"
                className="dossier-secondary-btn danger"
                disabled={!isPlaying || isSubmitting}
                onClick={() => void handleSurrender()}
              >
                <Flag size={14} strokeWidth={1.75} />
                <span>{t.imgSurrenderBtn}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
