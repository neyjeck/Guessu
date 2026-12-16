import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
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
import { apiClient, resolveBackendUrl } from '../api/client';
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
import {
  ForfeitedRoundPenalty,
  RevealedAnimeAnswer,
  UserGameStats,
} from './SoloGameTest';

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
  sessionId?: string;
  roundToken: string;
  category: ImageGameCategory;
  status: ImageRoundStatus;
  restored?: boolean;
  currentStep: number;
  totalSteps: number;
  streak: number;
  images: ClientImageItem[];
  newImage?: ClientImageItem;
  guesses: ImageGameGuessEntry[];
  earnedPoints?: number;
  ratingDelta?: number;
  newRating?: number;
  forfeitedPrevious?: ForfeitedRoundPenalty;
  droppedPack?: DroppedPack | null;
  userStats: UserGameStats;
  answer: RevealedAnimeAnswer | null;
}

interface ActiveImageGameResponse {
  active: boolean;
  session: ImageGameResponse | null;
}

const TIER_BY_STEP: Record<number, ImageDifficultyTier> = {
  1: 'HARD',
  2: 'MEDIUM_HARD',
  3: 'MEDIUM',
  4: 'EASY',
};

function resolveMediaUrl(relativeUrl: string): string {
  return resolveBackendUrl(relativeUrl);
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
  isViewActive?: boolean;
  onStatsUpdate?: (stats: UserGameStats) => void;
}

export function ImageGameTest({
  isViewActive = true,
  onStatsUpdate,
}: ImageGameTestProps) {
  const { refreshProfile } = useAuth();
  const { notifyPackDrop } = useInventory();
  const { lang, t } = useLanguage();

  const [category, setCategory] = useState<ImageGameCategory>('characters');
  const [gameState, setGameState] = useState<ImageGameResponse | null>(null);
  const [activeFrameStep, setActiveFrameStep] = useState<number>(1);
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

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const submittingRef = useRef(false);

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

  // On mount, restore any active unsolved image round from server (F5 protection)
  useEffect(() => {
    let cancelled = false;
    const restoreActiveRound = async () => {
      setIsStarting(true);
      try {
        const res = await apiClient.get<ActiveImageGameResponse>(
          '/image-game/active',
        );
        if (cancelled) return;
        if (res.data.active && res.data.session) {
          const restored = res.data.session;
          setCategory(restored.category);
          setGameState(restored);
          setActiveFrameStep(restored.currentStep || 1);
          syncUserStats(restored);
        }
      } catch {
        // Leave idle start view if no active session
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

  // Dismiss forfeit confirmation on Escape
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

  const handleSelectCategory = async (nextCategory: ImageGameCategory) => {
    if (nextCategory === category || isStarting) return;
    setCategory(nextCategory);
    setConfirmingForfeit(false);
    setForfeitNotice(null);
    setErrorMessage(null);
    setSelectedAnime(null);
    setPendingGuess(null);
    setAutocompleteKey((prev) => prev + 1);

    try {
      const res = await apiClient.get<ActiveImageGameResponse>(
        '/image-game/active',
        { params: { category: nextCategory } },
      );
      if (res.data.active && res.data.session) {
        setGameState(res.data.session);
        setActiveFrameStep(res.data.session.currentStep || 1);
        syncUserStats(res.data.session);
      } else {
        setGameState(null);
        setActiveFrameStep(1);
      }
    } catch {
      setGameState(null);
      setActiveFrameStep(1);
    }
  };

  const handleStartRound = useCallback(
    async (
      targetCategory: ImageGameCategory = category,
      forceNew = false,
    ) => {
      setIsStarting(true);
      setConfirmingForfeit(false);
      setForfeitNotice(null);
      setErrorMessage(null);
      setSelectedAnime(null);
      setPendingGuess(null);
      setAutocompleteKey((prev) => prev + 1);

      try {
        const response = await apiClient.post<ImageGameResponse>(
          '/image-game/start',
          { category: targetCategory, forceNew },
          { timeout: 45_000 },
        );
        setGameState(response.data);
        setActiveFrameStep(response.data.currentStep || 1);
        if (response.data.forfeitedPrevious) {
          setForfeitNotice(t.newRoundForfeitedNotice);
        }
        syncUserStats(response.data);
      } catch (err: unknown) {
        setErrorMessage(extractErrorMessage(err, t.imgErrStart));
      } finally {
        setIsStarting(false);
      }
    },
    [category, syncUserStats, t.imgErrStart, t.newRoundForfeitedNotice],
  );

  const handleNextImage = async () => {
    if (!gameState || gameState.status !== 'PLAYING' || isSubmitting) return;
    setIsSubmitting(true);
    setConfirmingForfeit(false);
    setErrorMessage(null);

    try {
      const response = await apiClient.post<ImageGameResponse>(
        '/image-game/next',
        { category: gameState.category },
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
      const response = await apiClient.post<ImageGameResponse>(
        '/image-game/guess',
        {
          animeId: String(submittedAnime.id),
          category: gameState.category,
        },
      );
      const data = response.data;
      setGameState(data);
      // Focus the newly revealed frame if a wrong guess unlocked the next step
      if (data.status === 'PLAYING' && data.currentStep !== gameState.currentStep) {
        setActiveFrameStep(data.currentStep);
      }
      syncUserStats(data);
      if (data.droppedPack) {
        notifyPackDrop(data.droppedPack);
      }
    } catch (err: unknown) {
      setErrorMessage(extractErrorMessage(err, t.imgErrGuess));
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
      const response = await apiClient.post<ImageGameResponse>(
        '/image-game/surrender',
        { category: gameState.category },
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
    void handleStartRound(category, false);
  };

  return (
    <section
      className="dossier-game-shell kinetic-image-shell"
      data-hue-mode="images"
      aria-label={t.navImageMode}
    >
      {/* Unified Kinetic Game Header Banner with Docked Category Tabs */}
      <header className="game-header-banner">
        <div className="game-header-banner-main compact">
          <div className="game-header-banner-left">
            <span className="game-header-banner-icon compact" aria-hidden="true">
              <Film size={19} strokeWidth={2} />
            </span>
            <div className="game-header-banner-copy">
              <h1 className="game-header-banner-title compact">
                {t.navImageMode}
              </h1>
            </div>
          </div>

          <div className="game-header-banner-stats">
            <span className="stat-pill">
              <span className="stat-pill-label dossier-chip-prefix">
                {t.imgFrameCounterPrefix}
              </span>
              <span className="stat-pill-value">
                {currentStepDisplay}/{totalSteps}
              </span>
            </span>

            <span
              className={`stat-pill ${streakCount > 0 ? 'warning' : ''}`}
              title={t.imgStreakLabel}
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
              <span>{gameState ? t.imgNewRoundBtn : t.startRoundBtn}</span>
              {isPlaying && (
                <span className="new-round-penalty-pill font-mono">
                  {t.newRoundPenaltyBadge}
                </span>
              )}
            </button>
          </div>
        </div>

        <div
          className="game-header-tabs"
          role="tablist"
          aria-label={t.mpImageCategoryLabel}
        >
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={category === cat.id}
              className={`game-header-tab ${category === cat.id ? 'active' : ''}`}
              disabled={isStarting}
              onClick={() => void handleSelectCategory(cat.id)}
            >
              {cat.label}
            </button>
          ))}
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
              onClick={() => void handleStartRound(category, true)}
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

      {/* Kinetic Beatmap-Style Media Stage + 4-Frame Progression Strip */}
      <div className="dossier-visual-stage kinetic-image-stage">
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
                className="btn-tactile btn-tactile-primary"
                disabled={isStarting}
                onClick={() => void handleStartRound(category)}
              >
                <Play size={15} strokeWidth={2} />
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
        {(wrongGuesses.length > 0 || pendingGuess) && (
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
              {pendingGuess && (
                <span className="dossier-attempt-chip pending">
                  <Loader2 size={11} strokeWidth={2} className="spin-icon" />
                  <span className="dossier-attempt-text">
                    {pendingGuess.title}
                  </span>
                </span>
              )}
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
                  referrerPolicy="no-referrer"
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
              className="btn-tactile btn-tactile-primary verdict-next-btn"
              disabled={isStarting}
              onClick={() => void handleStartRound(category)}
            >
              <span>{t.imgNextRoundBtn}</span>
              <ArrowRight size={16} strokeWidth={2} />
            </button>
          </div>
        ) : (
          <div className="dossier-dock-controls">
            <div className="dossier-dock-primary">
              <div className="dossier-dock-search">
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
                className="btn-tactile btn-tactile-primary dossier-guess-btn"
                disabled={!isPlaying || !selectedAnime || isSubmitting}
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
                  !isPlaying ||
                  isSubmitting ||
                  (gameState?.currentStep ?? 0) >= totalSteps
                }
                onClick={() => void handleNextImage()}
              >
                <SkipForward size={15} strokeWidth={2} />
                <span>{t.imgNextFrameBtn}</span>
              </button>

              <button
                type="button"
                className="btn-tactile btn-tactile-ghost dossier-secondary-btn danger"
                disabled={!isPlaying || isSubmitting}
                onClick={() => void handleSurrender()}
              >
                <Flag size={14} strokeWidth={2} />
                <span>{t.imgSurrenderBtn}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
