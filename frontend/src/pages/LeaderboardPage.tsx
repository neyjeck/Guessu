import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Crown,
  Flame,
  Globe,
  Loader2,
  LogIn,
  RefreshCw,
  Shield,
  TrendingUp,
  Trophy,
  User as UserIcon,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type { AuthTab } from '../components/AuthModal';
import { GameLanguageSwitcher } from '../components/GameLanguageSwitcher';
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
  badgeTitle: string;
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

  // Visual podium ordering on desktop: #2 (left), #1 (center), #3 (right) when 3 players exist
  const podiumOrder: LeaderboardEntry[] =
    topThree.length === 3
      ? [topThree[1], topThree[0], topThree[2]]
      : topThree;

  return (
    <div className="leaderboard-page">
      {/* Header & Controls */}
      <section className="leaderboard-header-card">
        <div className="leaderboard-title-block">
          <div className="leaderboard-title-icon">
            <Trophy size={24} />
          </div>
          <div>
            <h2>{t.leaderboardTitle}</h2>
            <p className="leaderboard-subtitle">{t.leaderboardSubtitle}</p>
          </div>
        </div>

        <div className="leaderboard-header-controls">
          <div
            className="leaderboard-scope-tabs"
            role="tablist"
            aria-label={t.leaderboardTitle}
          >
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'global'}
              className={`nav-tab-btn ${scope === 'global' ? 'active' : ''}`}
              onClick={() => setScope('global')}
            >
              <Globe size={15} />
              <span>{t.leaderboardTabGlobal}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'friends'}
              className={`nav-tab-btn ${scope === 'friends' ? 'active' : ''}`}
              onClick={() => setScope('friends')}
            >
              <Users size={15} />
              <span>{t.leaderboardTabFriends}</span>
            </button>
          </div>

          <div className="leaderboard-utility-actions">
            <GameLanguageSwitcher />
            <button
              type="button"
              className="game-btn secondary compact"
              disabled={isLoading || isRefreshing || (scope === 'friends' && !user)}
              onClick={() => void fetchLeaderboard(scope, true)}
            >
              <RefreshCw
                size={15}
                className={isRefreshing ? 'spin-icon' : undefined}
              />
              <span>{t.leaderboardRefreshBtn}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Friends Scope Guest Prompt */}
      {scope === 'friends' && !user ? (
        <div className="guest-auth-card">
          <Users size={34} className="guest-auth-icon" />
          <h2>{t.leaderboardFriendsAuthTitle}</h2>
          <p>{t.leaderboardFriendsAuthDesc}</p>
          <div className="guest-auth-actions">
            <button
              type="button"
              className="nav-auth-btn primary"
              onClick={() => onOpenAuth('login')}
            >
              <LogIn size={16} />
              {t.signIn}
            </button>
            <button
              type="button"
              className="nav-auth-btn secondary"
              onClick={() => onOpenAuth('register')}
            >
              <UserPlus size={16} />
              {t.register}
            </button>
          </div>
        </div>
      ) : isLoading ? (
        <div className="clue-loading-card">
          <Loader2 size={28} className="spin-icon" />
          <p>{t.loading}</p>
        </div>
      ) : error ? (
        <div className="clue-loading-card">
          <p>{t.leaderboardLoadError}</p>
          <button
            type="button"
            className="game-btn primary compact"
            onClick={() => void fetchLeaderboard(scope, false)}
          >
            <RefreshCw size={15} />
            <span>{t.leaderboardRetryBtn}</span>
          </button>
        </div>
      ) : entries.length === 0 ? (
        <div className="clue-loading-card">
          <Trophy size={32} />
          <p>
            {scope === 'friends'
              ? t.leaderboardEmptyFriends
              : t.leaderboardEmptyGlobal}
          </p>
        </div>
      ) : (
        <>
          {/* Top 3 Podium */}
          <section className="lb-podium-grid" aria-label="Top 3">
            {podiumOrder.map((entry) => {
              const isMe = Boolean(user && entry.id === user.id);
              const tierClass = `tier-${entry.tier.toLowerCase()}`;
              return (
                <article
                  key={entry.id}
                  className={`lb-podium-card place-${entry.rank} ${isMe ? 'is-me' : ''}`}
                >
                  <div className="lb-podium-top-row">
                    <span className={`lb-rank-medal place-${entry.rank}`}>
                      {entry.rank === 1 && <Crown size={14} />}
                      #{entry.rank}
                    </span>
                    <span className={`rating-tier-badge ${tierClass}`}>
                      <Shield size={12} />
                      {getTierLabel(entry.tier, t)}
                    </span>
                  </div>

                  <button
                    type="button"
                    className="lb-podium-player-btn"
                    onClick={() => onViewProfile(entry.id)}
                  >
                    <div className="friend-avatar-wrap lb-podium-avatar-wrap">
                      {entry.avatarUrl ? (
                        <img
                          src={entry.avatarUrl}
                          alt={entry.nickname}
                          className="friend-avatar-img"
                        />
                      ) : (
                        <div className="friend-avatar-fallback">
                          <UserIcon size={24} />
                        </div>
                      )}
                      <span
                        className={`presence-dot ${entry.isOnline ? 'online' : 'offline'}`}
                        title={entry.isOnline ? t.mpOnlineLabel : t.mpOfflineLabel}
                      />
                    </div>
                    <div className="lb-podium-name-row">
                      <strong>{entry.nickname}</strong>
                      {isMe && (
                        <span className="mp-you-chip">{t.mpYouBadge}</span>
                      )}
                    </div>
                  </button>

                  <div className="lb-podium-rating">
                    <Trophy size={16} />
                    <strong>{entry.rating}</strong>
                  </div>

                  <div className="lb-podium-stats">
                    <span title={t.leaderboardColStreak}>
                      <Flame size={13} /> {entry.maxStreak}
                    </span>
                    <span title={t.leaderboardColWinRate}>
                      <Award size={13} /> {entry.winRate}% ({entry.gamesWon})
                    </span>
                  </div>
                </article>
              );
            })}
          </section>

          {/* Friends Empty Hint when only current user is in Friends scope */}
          {scope === 'friends' && entries.length === 1 && (
            <div className="lb-friends-solo-note">
              <Users size={16} />
              <span>{t.leaderboardEmptyFriends}</span>
            </div>
          )}

          {/* Ranked List (#4 – #100) */}
          {rankedList.length > 0 && (
            <section className="lb-table-card">
              <div className="lb-table-header">
                <span className="lb-col-rank">{t.leaderboardColRank}</span>
                <span className="lb-col-player">{t.leaderboardColPlayer}</span>
                <span className="lb-col-rating">{t.leaderboardColRating}</span>
                <span className="lb-col-streak">{t.leaderboardColStreak}</span>
                <span className="lb-col-winrate">{t.leaderboardColWinRate}</span>
              </div>

              <div className="lb-table-body">
                {rankedList.map((entry) => {
                  const isMe = Boolean(user && entry.id === user.id);
                  const tierClass = `tier-${entry.tier.toLowerCase()}`;
                  return (
                    <div
                      key={entry.id}
                      className={`lb-table-row ${isMe ? 'is-me' : ''}`}
                    >
                      <div className="lb-col-rank">
                        <span className="lb-row-rank">#{entry.rank}</span>
                      </div>

                      <div className="lb-col-player">
                        <button
                          type="button"
                          className="friend-identity-btn lb-player-btn"
                          onClick={() => onViewProfile(entry.id)}
                        >
                          <div className="friend-avatar-wrap">
                            {entry.avatarUrl ? (
                              <img
                                src={entry.avatarUrl}
                                alt={entry.nickname}
                                className="friend-avatar-img"
                              />
                            ) : (
                              <div className="friend-avatar-fallback">
                                <UserIcon size={16} />
                              </div>
                            )}
                            <span
                              className={`presence-dot ${entry.isOnline ? 'online' : 'offline'}`}
                              title={
                                entry.isOnline
                                  ? t.mpOnlineLabel
                                  : t.mpOfflineLabel
                              }
                            />
                          </div>
                          <div className="lb-player-name-wrap">
                            <strong>{entry.nickname}</strong>
                            {isMe && (
                              <span className="mp-you-chip">{t.mpYouBadge}</span>
                            )}
                          </div>
                        </button>
                      </div>

                      <div className="lb-col-rating">
                        <strong className="lb-rating-value">
                          {entry.rating}
                        </strong>
                        <span
                          className={`rating-tier-badge compact ${tierClass}`}
                        >
                          {getTierLabel(entry.tier, t)}
                        </span>
                      </div>

                      <div className="lb-col-streak">
                        <Flame size={14} className="lb-streak-icon" />
                        <span>{entry.maxStreak}</span>
                      </div>

                      <div className="lb-col-winrate">
                        <strong>{entry.winRate}%</strong>
                        <span className="lb-wins-sub">
                          ({entry.gamesWon} {t.leaderboardWinsShort})
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      {/* Pinned "My Rank" Sticky Summary Bar */}
      {user && currentUser && (
        <aside className="lb-my-rank-bar" aria-label={t.leaderboardMyRankLabel}>
          <div className="lb-my-rank-left">
            <span className="lb-my-rank-caption">{t.leaderboardMyRankLabel}</span>
            <span className="lb-my-rank-number">#{currentUser.rank}</span>
            <button
              type="button"
              className="friend-identity-btn lb-player-btn"
              onClick={() => onViewProfile(currentUser.id)}
            >
              <div className="friend-avatar-wrap small">
                {currentUser.avatarUrl ? (
                  <img
                    src={currentUser.avatarUrl}
                    alt={currentUser.nickname}
                    className="friend-avatar-img"
                  />
                ) : (
                  <div className="friend-avatar-fallback">
                    <UserIcon size={14} />
                  </div>
                )}
              </div>
              <strong>{currentUser.nickname}</strong>
            </button>
          </div>

          <div className="lb-my-rank-right">
            <div className="lb-my-rank-rating">
              <Trophy size={15} />
              <strong>{currentUser.rating}</strong>
              <span
                className={`rating-tier-badge compact tier-${currentUser.tier.toLowerCase()}`}
              >
                {getTierLabel(currentUser.tier, t)}
              </span>
            </div>

            {currentUser.isInTop100 ? (
              <span className="lb-top100-status in-top">
                <Crown size={14} />
                {t.leaderboardInTop100Badge}
              </span>
            ) : (
              currentUser.pointsToTop100 !== null && (
                <span className="lb-top100-status chasing">
                  <TrendingUp size={14} />
                  {t.leaderboardPointsToTop100Prefix}{' '}
                  <strong>
                    +{currentUser.pointsToTop100} {t.leaderboardPointsShort}
                  </strong>
                </span>
              )
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
