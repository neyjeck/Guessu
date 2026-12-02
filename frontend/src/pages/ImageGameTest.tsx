import { useCallback, useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Flag,
  Flame,
  HelpCircle,
  Image as ImageIcon,
  Loader2,
  Lock,
  Play,
  SkipForward,
  TrendingDown,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { apiClient } from '../api/client';
import {
  AnimeAutocompleteInput,
  AnimeSearchResultItem,
} from '../components/AnimeAutocompleteInput';
import { GameLanguageSwitcher } from '../components/GameLanguageSwitcher';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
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

interface ImageGameTestProps {
  onStatsUpdate?: (stats: UserGameStats) => void;
}

export function ImageGameTest({ onStatsUpdate }: ImageGameTestProps) {
  const { refreshProfile } = useAuth();
  const { lang, t } = useLanguage();

  const [category, setCategory] = useState<ImageGameCategory>('characters');
  const [gameState, setGameState] = useState<ImageGameResponse | null>(null);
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
    const msg = (err as { response?: { data?: { message?: string | string[] } } })
      ?.response?.data?.message;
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
        syncUserStats(response.data);
      } catch (err: unknown) {
        setErrorMessage(
          extractErrorMessage(
            err,
            'Failed to start image round. Please try again.',
          ),
        );
      } finally {
        setIsStarting(false);
      }
    },
    [category, syncUserStats],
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
      syncUserStats(response.data);
    } catch (err: unknown) {
      setErrorMessage(
        extractErrorMessage(err, 'Failed to reveal next image.'),
      );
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
      setGameState(response.data);
      setSelectedAnime(null);
      setAutocompleteKey((prev) => prev + 1);
      syncUserStats(response.data);
    } catch (err: unknown) {
      setErrorMessage(extractErrorMessage(err, 'Failed to submit guess.'));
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
      syncUserStats(response.data);
    } catch (err: unknown) {
      setErrorMessage(extractErrorMessage(err, 'Failed to surrender round.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const wrongGuesses = (gameState?.guesses ?? []).filter((g) => !g.isCorrect);
  const imagesByStep = new Map<number, ClientImageItem>(
    (gameState?.images ?? []).map((img) => [img.step, img]),
  );

  return (
    <div className="solo-test-bench img-game-bench">
      {/* Top Bar: Categories + Language Switcher + Streak + Start/Next */}
      <div className="img-game-toolbar">
        <div
          className="img-game-categories"
          role="group"
          aria-label="Image categories"
        >
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className={`nav-tab-btn ${category === cat.id ? 'active' : ''}`}
              disabled={isStarting}
              onClick={() => setCategory(cat.id)}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="img-game-toolbar-right">
          <GameLanguageSwitcher disabled={isStarting} />
          <span className="pill">
            <Flame size={15} /> {t.imgStreakLabel}:{' '}
            <strong>{gameState?.streak ?? 0}</strong>
          </span>
          <button
            type="button"
            className="game-btn primary"
            disabled={isStarting || isSubmitting}
            onClick={() => void handleStartRound(category)}
          >
            {isStarting ? (
              <Loader2 size={15} className="spin-icon" />
            ) : (
              <Play size={15} />
            )}
            {gameState ? t.imgStartNextBtn : t.startRoundBtn}
          </button>
        </div>
      </div>

      {errorMessage && (
        <div className="auth-error-banner" role="alert">
          <span>{errorMessage}</span>
        </div>
      )}

      {isStarting ? (
        <div className="clue-loading-card">
          <Loader2 size={28} className="spin-icon" />
          <p>
            {t.imgLoadingPrefix} ({categoryLabelMap[category]})...
          </p>
        </div>
      ) : !gameState ? (
        <div className="clue-loading-card">
          <ImageIcon size={30} />
          <p>{t.imgEmptyPrompt}</p>
        </div>
      ) : (
        <div className="img-game-body">
          {/* 4-Card Progressive Image Grid */}
          <div className="img-game-grid">
            {[1, 2, 3, 4].map((step) => {
              const item = imagesByStep.get(step);
              const tier = item?.tier ?? TIER_BY_STEP[step];
              const isUnlocked = Boolean(item);

              return (
                <div
                  key={`${gameState.roundToken}-${step}`}
                  className={`img-game-card ${isUnlocked ? 'unlocked' : 'locked'}`}
                >
                  <div className="img-game-card-header">
                    <span className="clue-step-tag">
                      {step}/{gameState.totalSteps}
                    </span>
                    <span className="img-tier-badge">
                      {tierLabelMap[tier]}
                    </span>
                  </div>

                  <div className="img-game-frame">
                    {item ? (
                      <img
                        src={resolveMediaUrl(item.url)}
                        alt={`Clue image ${step}`}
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

          {/* Guess Controls OR Result Panel */}
          <div className="search-panel">
            {gameState.status === 'PLAYING' ? (
              <div className="guess-controls-stack">
                <div>
                  <label htmlFor="anime-search" className="search-label">
                    {t.imgSearchLabelPrefix} (
                    {categoryLabelMap[gameState.category]}) — {t.imgStepLabel}{' '}
                    {gameState.currentStep}/{gameState.totalSteps}
                  </label>
                  <AnimeAutocompleteInput
                    key={autocompleteKey}
                    disabled={isSubmitting}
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

                <div className="game-action-buttons">
                  <button
                    type="button"
                    className="game-btn primary"
                    disabled={!selectedAnime || isSubmitting}
                    onClick={() => void handleGuessSubmit()}
                  >
                    <HelpCircle size={16} />
                    {t.guessBtn}
                  </button>

                  <button
                    type="button"
                    className="game-btn secondary"
                    disabled={
                      isSubmitting ||
                      gameState.currentStep >= gameState.totalSteps
                    }
                    onClick={() => void handleNextImage()}
                  >
                    <SkipForward size={16} />
                    {t.imgNextBtn}
                  </button>

                  <button
                    type="button"
                    className="game-btn danger"
                    disabled={isSubmitting}
                    onClick={() => void handleSurrender()}
                  >
                    <Flag size={15} />
                    {t.imgSurrenderBtn}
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
                  gameState.status === 'WON' ? 'result-won' : 'result-lost'
                }`}
              >
                <div className="result-header">
                  {gameState.status === 'WON' ? (
                    <CheckCircle2 size={24} className="result-icon-won" />
                  ) : (
                    <XCircle size={24} className="result-icon-lost" />
                  )}
                  <div>
                    <h3>
                      {gameState.status === 'WON'
                        ? `${t.imgWonPrefix} ${gameState.streak}`
                        : t.lostTitle}
                    </h3>
                    {typeof gameState.ratingDelta === 'number' && (
                      <div className="rating-delta-row">
                        <span
                          className={`rating-delta-badge ${
                            gameState.ratingDelta > 0
                              ? 'positive'
                              : gameState.ratingDelta < 0
                                ? 'negative'
                                : 'neutral'
                          }`}
                        >
                          {gameState.ratingDelta >= 0 ? (
                            <TrendingUp size={14} />
                          ) : (
                            <TrendingDown size={14} />
                          )}
                          <span>
                            {t.ratingDeltaLabel}:{' '}
                            {formatRatingDelta(gameState.ratingDelta)}
                          </span>
                        </span>
                        {typeof gameState.newRating === 'number' && (
                          <span className="rating-new-total-pill">
                            <Award size={13} /> {gameState.newRating}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {gameState.answer && (
                  <div className="revealed-anime-card">
                    {gameState.answer.coverUrl && (
                      <img
                        src={gameState.answer.coverUrl}
                        alt={
                          gameState.answer.titleEn ??
                          gameState.answer.titleRomaji ??
                          'Anime cover'
                        }
                        className="revealed-anime-cover"
                      />
                    )}
                    <div className="revealed-anime-details">
                      <h4 className="revealed-primary-title">
                        {(lang === 'uk' && gameState.answer.titleUk) ||
                          (lang === 'ru' && gameState.answer.titleRu) ||
                          gameState.answer.titleEn ||
                          gameState.answer.titleRomaji ||
                          'Unknown'}
                      </h4>
                      <div className="revealed-localized-list">
                        {gameState.answer.titleRomaji && (
                          <span>
                            <strong>Romaji:</strong>{' '}
                            {gameState.answer.titleRomaji}
                          </span>
                        )}
                        {gameState.answer.titleEn && (
                          <span>
                            <strong>EN:</strong> {gameState.answer.titleEn}
                          </span>
                        )}
                        {gameState.answer.titleUk && (
                          <span>
                            <strong>UA:</strong> {gameState.answer.titleUk}
                          </span>
                        )}
                        {gameState.answer.titleRu && (
                          <span>
                            <strong>RU:</strong> {gameState.answer.titleRu}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  className="next-anime-btn"
                  onClick={() => void handleStartRound(category)}
                >
                  <span>{t.imgNextRoundBtn}</span>
                  <ArrowRight size={18} />
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
