import { useEffect, useState } from 'react';
import {
  Archive,
  ArrowRight,
  Award,
  Calendar,
  Clock,
  TrendingDown,
  TrendingUp,
  User as UserIcon,
} from 'lucide-react';
import { AppLanguage, useLanguage } from '../context/LanguageContext';
import type { RevealedAnimeAnswer } from '../pages/SoloGameTest';
import { formatRatingDelta } from '../utils/rating';

export function resolveLocalizedAnimeTitle(
  answer: RevealedAnimeAnswer | null | undefined,
  lang: AppLanguage,
  unknownFallback: string,
): string {
  if (!answer) return unknownFallback;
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

export function resolveOriginalAnimeTitle(
  answer: RevealedAnimeAnswer | null | undefined,
  primaryTitle: string,
): string | null {
  if (!answer) return null;
  const candidates = [
    answer.titleRomaji,
    answer.titleEn,
    answer.titleJa,
    answer.titleRu,
  ];
  for (const cand of candidates) {
    const cleaned = cand?.trim();
    if (cleaned && cleaned.toLowerCase() !== primaryTitle.trim().toLowerCase()) {
      return cleaned;
    }
  }
  return null;
}

interface WinnerInfo {
  userId: string;
  nickname: string;
  avatarUrl: string | null;
  guessedAtStep: number;
  pointsAwarded: number;
}

interface AnimeVerdictCardProps {
  won: boolean;
  stampLabel: string;
  answer: RevealedAnimeAnswer | null;
  stepReached: number;
  totalSteps: number;
  ratingDelta?: number;
  newRating?: number;
  earnedPoints?: number;
  winner?: WinnerInfo | null;
  countdownSec?: number;
  countdownLabel?: string;
  onViewProfile?: (userId: string) => void;
  actionLabel?: string;
  actionDisabled?: boolean;
  onAction?: () => void;
  className?: string;
}

/**
 * Unified Verdict Card that ALWAYS displays the exact localized + original anime
 * title, cover image (with fallback), release year, and verdict status + points
 * on BOTH win and loss/timeout/surrender outcomes — never collapsing to a bare bar.
 */
export function AnimeVerdictCard({
  won,
  stampLabel,
  answer,
  stepReached,
  totalSteps,
  ratingDelta,
  newRating,
  earnedPoints,
  winner,
  countdownSec,
  countdownLabel,
  onViewProfile,
  actionLabel,
  actionDisabled = false,
  onAction,
  className = '',
}: AnimeVerdictCardProps) {
  const { lang, t } = useLanguage();
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);

  useEffect(() => {
    setFailedCoverUrl(null);
  }, [answer?.id, answer?.coverUrl]);

  const primaryTitle = resolveLocalizedAnimeTitle(
    answer,
    lang,
    t.opUnknownTitle,
  );
  const originalTitle = resolveOriginalAnimeTitle(answer, primaryTitle);
  const year = answer?.year ?? null;

  return (
    <article
      className={`archival-verdict-card cm-verdict-card ${
        won ? 'verdict-won' : 'verdict-lost'
      } ${className}`}
      aria-live="polite"
    >
      <div className="verdict-card-top">
        <span className={`verdict-stamp font-mono ${won ? 'won' : 'lost'}`}>
          {stampLabel}
        </span>

        <div className="verdict-top-badges">
          <span className="verdict-step-badge font-mono">
            {t.chatStepCounterPrefix} {stepReached}/{totalSteps}
          </span>

          {winner && (
            <>
              <button
                type="button"
                className="mp-winner-profile-btn"
                onClick={() => onViewProfile?.(winner.userId)}
              >
                <span className="editorial-avatar-box xs">
                  {winner.avatarUrl ? (
                    <img
                      src={winner.avatarUrl}
                      alt={winner.nickname}
                      className="editorial-avatar-img"
                    />
                  ) : (
                    <UserIcon size={13} strokeWidth={1.75} />
                  )}
                </span>
                <strong>{winner.nickname}</strong>
              </button>
              <span className="verdict-delta-badge positive font-mono">
                <Award size={12} strokeWidth={1.75} />
                <span>
                  +{winner.pointsAwarded} {t.mpPtsShort}
                </span>
              </span>
            </>
          )}

          {typeof ratingDelta === 'number' && (
            <span
              className={`verdict-delta-badge font-mono ${
                ratingDelta >= 0 ? 'positive' : 'negative'
              }`}
            >
              {ratingDelta >= 0 ? (
                <TrendingUp size={13} strokeWidth={1.75} />
              ) : (
                <TrendingDown size={13} strokeWidth={1.75} />
              )}
              <span>{formatRatingDelta(ratingDelta)} MMR</span>
            </span>
          )}

          {typeof ratingDelta !== 'number' &&
            typeof earnedPoints === 'number' &&
            earnedPoints > 0 && (
              <span className="verdict-delta-badge positive font-mono">
                <Award size={12} strokeWidth={1.75} />
                <span>
                  +{earnedPoints} {t.mpPtsShort}
                </span>
              </span>
            )}

          {typeof newRating === 'number' && (
            <span className="verdict-total-badge font-mono">
              <Award size={13} strokeWidth={1.75} />
              <span>{newRating}</span>
            </span>
          )}

          {typeof countdownSec === 'number' && (
            <span className="verdict-total-badge font-mono">
              <Clock size={12} strokeWidth={1.75} />
              <span>
                {countdownSec}
                {t.mpSecondsShort}
              </span>
            </span>
          )}
        </div>
      </div>

      <div className="verdict-card-body cm-verdict-body">
        {answer?.coverUrl && failedCoverUrl !== answer.coverUrl ? (
          <img
            src={answer.coverUrl}
            alt={primaryTitle}
            referrerPolicy="no-referrer"
            onError={() => setFailedCoverUrl(answer.coverUrl ?? null)}
            className="verdict-poster"
          />
        ) : (
          <div className="verdict-poster-fallback" aria-hidden="true">
            <Archive size={22} strokeWidth={1.6} />
          </div>
        )}

        <div className="verdict-meta">
          <div className="cm-verdict-title-row">
            <h3 className="verdict-title">{primaryTitle}</h3>
            {year != null && (
              <span className="cm-verdict-year-badge font-mono">
                <Calendar size={12} strokeWidth={1.75} />
                <span>{year}</span>
              </span>
            )}
          </div>

          {originalTitle && (
            <p className="verdict-subtitle">
              <span className="cm-verdict-orig-key font-mono">
                {t.cmOriginalTitlePrefix} //
              </span>{' '}
              {originalTitle}
            </p>
          )}

          {answer?.titleJa &&
            answer.titleJa !== originalTitle &&
            answer.titleJa !== primaryTitle && (
              <p className="cm-verdict-ja">{answer.titleJa}</p>
            )}

          {countdownLabel && typeof countdownSec === 'number' && (
            <span className="mp-countdown-inline font-mono">
              {countdownLabel}{' '}
              <strong>
                {countdownSec}
                {t.mpSecondsShort}
              </strong>
            </span>
          )}
        </div>

        {actionLabel && onAction && (
          <button
            type="button"
            className="btn-tactile btn-tactile-primary verdict-next-btn"
            disabled={actionDisabled}
            onClick={onAction}
          >
            <span>{actionLabel}</span>
            <ArrowRight size={15} strokeWidth={2} />
          </button>
        )}
      </div>
    </article>
  );
}
