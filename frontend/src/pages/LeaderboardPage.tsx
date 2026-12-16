import { useCallback, useEffect, useState } from 'react';
import {
  Flame,
  Globe,
  Loader2,
  LogIn,
  RefreshCw,
  TrendingUp,
  Trophy,
  User as UserIcon,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type { AuthTab } from '../components/AuthModal';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { getTierLabel, RatingTier } from '../utils/rating';

export type LeaderboardScope = 'global' | 'friends';

export interface LeaderboardEntry {
  rank: number;
  id: string;
  username: string;
  nickname: string;
  avatarUrl: string | null;
  profileTheme: string;
  rating: number;
  tier: RatingTier;
  currentStreak: number;
  maxStreak: number;
  gamesPlayed: number;
  gamesWon: number;
  winRate: number;
  isOnline: boolean;
}

export interface CurrentUserRankSummary {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  rating: number;
  rank: number;
  tier: RatingTier;
  maxStreak: number;
  gamesPlayed: number;
  gamesWon: number;
  winRate: number;
  isInTop100: boolean;
  pointsToTop100: number | null;
}

interface LeaderboardResponse {
  scope: LeaderboardScope;
  entries: LeaderboardEntry[];
  totalEntries: number;
  currentUser: CurrentUserRankSummary | null;
}

interface LeaderboardPageProps {
  onViewProfile: (userId: string) => void;
  onOpenAuth: (tab: AuthTab) => void;
}

export function LeaderboardPage({
  onViewProfile,
  onOpenAuth,
}: LeaderboardPageProps) {
  const { user } = useAuth();
  const { t } = useLanguage();

  const [scope, setScope] = useState<LeaderboardScope>('global');
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<boolean>(false);

  const fetchLeaderboard = useCallback(
    async (targetScope: LeaderboardScope, silent = false) => {
      if (targetScope === 'friends' && !user) {
        setData(null);
        setError(false);
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      if (silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setError(false);

      try {
        const res = await apiClient.get<LeaderboardResponse>('/leaderboard', {
          params: { scope: targetScope },
        });
        setData(res.data);
      } catch {
        setError(true);
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [user],
  );

  useEffect(() => {
    void fetchLeaderboard(scope, false);
  }, [scope, user?.id, fetchLeaderboard]);

  const entries = data?.entries ?? [];
  const topThree = entries.slice(0, 3);
  const rankedList = entries.slice(3);
  const currentUser = data?.currentUser ?? null;

  return (
    <section
      className="lb-editorial-page kinetic-lb-page"
      data-hue-mode="leaderboard"
      aria-label={t.leaderboardTitle}
    >
      {/* Full-Width Kinetic Game Header Banner with Global | Friends Tabs */}
      <header className="game-header-banner">
        <div className="game-header-banner-main">
          <div className="game-header-banner-left">
            <span className="game-header-banner-icon" aria-hidden="true">
              <Trophy size={20} strokeWidth={2} />
            </span>
            <div className="game-header-banner-copy">
              <h1 className="game-header-banner-title">{t.leaderboardTitle}</h1>
              <p className="game-header-banner-sub">{t.leaderboardSubtitle}</p>
            </div>
          </div>

          <div className="game-header-banner-stats">
            {data && (
              <span className="stat-pill">
                <span className="stat-pill-label">
                  {scope === 'friends' ? t.leaderboardTabFriends : t.lbTabGlobalShort}
                </span>
                <span className="stat-pill-value">{entries.length}</span>
              </span>
            )}

            {user && currentUser && (
              <span className="stat-pill">
                <span className="stat-pill-label">
                  {t.leaderboardMyRankLabel}
                </span>
                <span className="stat-pill-value">#{currentUser.rank}</span>
              </span>
            )}

            <button
              type="button"
              className="btn-tactile btn-tactile-secondary sm"
              disabled={
                isLoading || isRefreshing || (scope === 'friends' && !user)
              }
              onClick={() => void fetchLeaderboard(scope, true)}
            >
              <RefreshCw
                size={14}
                strokeWidth={2}
                className={isRefreshing ? 'spin-icon' : undefined}
              />
              <span>{t.leaderboardRefreshBtn}</span>
            </button>
          </div>
        </div>

        <div
          className="game-header-tabs"
          role="tablist"
          aria-label={t.leaderboardTitle}
        >
          <button
            type="button"
            role="tab"
            aria-selected={scope === 'global'}
            className={`game-header-tab ${scope === 'global' ? 'active' : ''}`}
            onClick={() => setScope('global')}
          >
            <Globe size={15} strokeWidth={2} />
            <span>{t.lbTabGlobalShort}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scope === 'friends'}
            className={`game-header-tab ${scope === 'friends' ? 'active' : ''}`}
            onClick={() => setScope('friends')}
          >
            <Users size={15} strokeWidth={2} />
            <span>{t.leaderboardTabFriends}</span>
          </button>
        </div>
      </header>

      {/* Friends Scope Guest Prompt */}
      {scope === 'friends' && !user ? (
        <div className="editorial-empty-panel">
          <Users size={28} strokeWidth={1.75} />
          <h2>{t.leaderboardFriendsAuthTitle}</h2>
          <p>{t.leaderboardFriendsAuthDesc}</p>
          <div className="editorial-empty-actions">
            <button
              type="button"
              className="btn-tactile btn-tactile-primary"
              onClick={() => onOpenAuth('login')}
            >
              <LogIn size={15} strokeWidth={2} />
              <span>{t.signIn}</span>
            </button>
            <button
              type="button"
              className="btn-tactile btn-tactile-secondary"
              onClick={() => onOpenAuth('register')}
            >
              <UserPlus size={15} strokeWidth={2} />
              <span>{t.register}</span>
            </button>
          </div>
        </div>
      ) : isLoading ? (
        <div className="editorial-empty-panel">
          <Loader2 size={24} strokeWidth={1.75} className="spin-icon" />
          <p className="font-mono">{t.loading}</p>
        </div>
      ) : error ? (
        <div className="editorial-empty-panel">
          <p>{t.leaderboardLoadError}</p>
          <button
            type="button"
            className="btn-tactile btn-tactile-primary sm"
            onClick={() => void fetchLeaderboard(scope, false)}
          >
            <RefreshCw size={14} strokeWidth={2} />
            <span>{t.leaderboardRetryBtn}</span>
          </button>
        </div>
      ) : entries.length === 0 ? (
        <div className="editorial-empty-panel">
          <Trophy size={26} strokeWidth={1.75} />
          <p>
            {scope === 'friends'
              ? t.leaderboardEmptyFriends
              : t.leaderboardEmptyGlobal}
          </p>
        </div>
      ) : (
        <>
          {/* Editorial Top 3 Showcase Strip */}
          <section className="lb-top3-section" aria-label={t.lbTop3Label}>
            <div className="lb-section-bar font-mono">
              <span>01 // {t.lbTop3Label}</span>
              {user && currentUser?.isInTop100 && (
                <span className="lb-user-inline-rank">
                  {t.leaderboardMyRankLabel}: <strong>#{currentUser.rank}</strong>{' '}
                  · {currentUser.rating}
                </span>
              )}
            </div>

            <div className="lb-top3-strip">
              {topThree.map((entry) => {
                const isMe = Boolean(user && entry.id === user.id);
                const rankAccent =
                  entry.rank === 1
                    ? 'rank-gold'
                    : entry.rank === 2
                      ? 'rank-silver'
                      : 'rank-bronze';
                const paddedRank = String(entry.rank).padStart(2, '0');
                return (
                  <article
                    key={entry.id}
                    className={`lb-showcase-block ${rankAccent} ${isMe ? 'is-me' : ''}`}
                  >
                    <div className="lb-showcase-head">
                      <span
                        className={`lb-showcase-num font-display ${rankAccent}`}
                      >
                        {paddedRank}
                      </span>
                      <span
                        className={`editorial-tier-tag font-mono tier-${entry.tier.toLowerCase()}`}
                      >
                        {getTierLabel(entry.tier, t)}
                      </span>
                    </div>

                    <button
                      type="button"
                      className="lb-showcase-identity"
                      onClick={() => onViewProfile(entry.id)}
                    >
                      <span className="editorial-avatar-wrap">
                        <span className="editorial-avatar-box md">
                          {entry.avatarUrl ? (
                            <img
                              src={entry.avatarUrl}
                              alt={entry.nickname}
                              className="editorial-avatar-img"
                            />
                          ) : (
                            <UserIcon size={18} strokeWidth={1.75} />
                          )}
                        </span>
                        <span
                          className={`editorial-status-dot ${
                            entry.isOnline ? 'online' : 'offline'
                          }`}
                          title={
                            entry.isOnline ? t.mpOnlineLabel : t.mpOfflineLabel
                          }
                        />
                      </span>

                      <span className="lb-showcase-name-group">
                        <span className="lb-showcase-name-line">
                          <strong>{entry.nickname}</strong>
                          {isMe && (
                            <span className="editorial-you-stamp font-mono">
                              {t.mpYouBadge}
                            </span>
                          )}
                        </span>
                      </span>
                    </button>

                    <div className="lb-showcase-metrics font-mono">
                      <div className="lb-showcase-metric-cell">
                        <span className="lb-metric-key">
                          {t.profileRatingShort}
                        </span>
                        <strong className="lb-metric-rating">
                          {entry.rating}
                        </strong>
                      </div>
                      <div className="lb-showcase-metric-cell">
                        <span className="lb-metric-key">
                          {t.leaderboardColWinRate}
                        </span>
                        <strong>{entry.winRate}%</strong>
                      </div>
                      <div className="lb-showcase-metric-cell">
                        <span className="lb-metric-key">
                          {t.leaderboardColStreak}
                        </span>
                        <strong>{entry.maxStreak}</strong>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {scope === 'friends' && entries.length === 1 && (
            <div className="editorial-notice-row">
              <Users size={15} strokeWidth={1.75} />
              <span>{t.leaderboardEmptyFriends}</span>
            </div>
          )}

          {/* High-Density Top 100 Standings Table (#4..#100) */}
          {rankedList.length > 0 && (
            <section className="lb-table-section" aria-label={t.lbTableLabel}>
              <div className="lb-section-bar font-mono">
                <span>02 // {t.lbTableLabel}</span>
                <span>{entries.length}</span>
              </div>

              <div className="lb-editorial-table">
                <div className="lb-editorial-table-head font-mono">
                  <span className="lb-th-rank">{t.leaderboardColRank}</span>
                  <span className="lb-th-player">{t.leaderboardColPlayer}</span>
                  <span className="lb-th-rating">{t.leaderboardColRating}</span>
                  <span className="lb-th-streak">{t.leaderboardColStreak}</span>
                  <span className="lb-th-winrate">
                    {t.leaderboardColWinRate}
                  </span>
                </div>

                <div className="lb-editorial-table-body">
                  {rankedList.map((entry) => {
                    const isMe = Boolean(user && entry.id === user.id);
                    const tierClass = `tier-${entry.tier.toLowerCase()}`;
                    return (
                      <div
                        key={entry.id}
                        className={`lb-editorial-row ${isMe ? 'is-me' : ''}`}
                      >
                        <div className="lb-td-rank font-mono">
                          #{String(entry.rank).padStart(2, '0')}
                        </div>

                        <div className="lb-td-player">
                          <button
                            type="button"
                            className="lb-row-player-btn"
                            onClick={() => onViewProfile(entry.id)}
                          >
                            <span className="editorial-avatar-wrap">
                              <span className="editorial-avatar-box xs">
                                {entry.avatarUrl ? (
                                  <img
                                    src={entry.avatarUrl}
                                    alt={entry.nickname}
                                    className="editorial-avatar-img"
                                  />
                                ) : (
                                  <UserIcon size={13} strokeWidth={1.75} />
                                )}
                              </span>
                              <span
                                className={`editorial-status-dot sm ${
                                  entry.isOnline ? 'online' : 'offline'
                                }`}
                                title={
                                  entry.isOnline
                                    ? t.mpOnlineLabel
                                    : t.mpOfflineLabel
                                }
                              />
                            </span>
                            <span className="lb-row-player-text">
                              <span className="lb-row-nick-line">
                                <span className="lb-row-nick">
                                  {entry.nickname}
                                </span>
                                {isMe && (
                                  <span className="editorial-you-stamp font-mono">
                                    {t.mpYouBadge}
                                  </span>
                                )}
                              </span>
                              <span
                                className={`editorial-tier-tag sm lb-mobile-tier-tag font-mono ${tierClass}`}
                              >
                                {getTierLabel(entry.tier, t)}
                              </span>
                            </span>
                          </button>
                        </div>

                        <div className="lb-td-rating font-mono">
                          <strong className="lb-td-rating-num">
                            {entry.rating}
                          </strong>
                          <span
                            className={`editorial-tier-tag sm lb-desktop-tier-tag ${tierClass}`}
                          >
                            {getTierLabel(entry.tier, t)}
                          </span>
                          <span className="lb-mobile-meta-sub">
                            <span>{entry.winRate}%</span>
                            <span aria-hidden="true">·</span>
                            <span className="lb-mobile-streak-inline">
                              <Flame size={11} strokeWidth={1.75} />
                              {entry.maxStreak}
                            </span>
                          </span>
                        </div>

                        <div className="lb-td-streak font-mono">
                          <Flame size={13} strokeWidth={1.75} />
                          <span>{entry.maxStreak}</span>
                        </div>

                        <div className="lb-td-winrate font-mono">
                          <strong>{entry.winRate}%</strong>
                          <span className="lb-td-wins-sub">
                            ({entry.gamesWon})
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          )}
        </>
      )}

      {/* Sticky Bottom "My Rank" Bar when outside Top 100 */}
      {user && currentUser && !currentUser.isInTop100 && (
        <aside
          className="lb-sticky-my-rank"
          aria-label={t.leaderboardMyRankLabel}
        >
          <div className="lb-sticky-left">
            <span className="lb-sticky-kicker font-mono">
              {t.leaderboardMyRankLabel}
            </span>
            <strong className="lb-sticky-rank font-mono">
              #{currentUser.rank}
            </strong>
            <button
              type="button"
              className="lb-row-player-btn"
              onClick={() => onViewProfile(currentUser.id)}
            >
              <span className="editorial-avatar-box xs">
                {currentUser.avatarUrl ? (
                  <img
                    src={currentUser.avatarUrl}
                    alt={currentUser.nickname}
                    className="editorial-avatar-img"
                  />
                ) : (
                  <UserIcon size={13} strokeWidth={1.75} />
                )}
              </span>
              <span className="lb-row-nick">{currentUser.nickname}</span>
            </button>
          </div>

          <div className="lb-sticky-right font-mono">
            <span className="lb-sticky-rating">
              <strong>{currentUser.rating}</strong>
              <span
                className={`editorial-tier-tag sm tier-${currentUser.tier.toLowerCase()}`}
              >
                {getTierLabel(currentUser.tier, t)}
              </span>
            </span>

            {currentUser.pointsToTop100 !== null && (
              <span className="lb-sticky-chase">
                <TrendingUp size={13} strokeWidth={1.75} />
                <span>{t.leaderboardPointsToTop100Prefix}</span>
                <strong>
                  +{currentUser.pointsToTop100} {t.leaderboardPointsShort}
                </strong>
              </span>
            )}
          </div>
        </aside>
      )}
    </section>
  );
}
