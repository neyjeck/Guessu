import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Calendar,
  Check,
  Clock,
  Flame,
  Gamepad2,
  Heart,
  Loader2,
  Lock,
  Percent,
  Shield,
  Sparkles,
  Trophy,
  User as UserIcon,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { GameLanguageSwitcher } from './GameLanguageSwitcher';
import { AppLanguage, useLanguage } from '../context/LanguageContext';
import { useMultiplayer } from '../context/MultiplayerContext';
import { getRatingTier, getTierLabel, RatingTier } from '../utils/rating';

interface EnrichedFavoriteAnime {
  id: string;
  title: string;
  titleUk: string | null;
  titleEn: string | null;
  titleRu: string | null;
  titleRomaji: string | null;
  coverUrl: string | null;
}

interface FavoriteCharacter {
  id: number;
  name: string;
  imageUrl: string;
  animeTitle?: string;
}

interface PublicProfileData {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  bio: string | null;
  badgeTitle: string;
  rating: number;
  rank: number;
  tier: RatingTier;
  createdAt: string;
  isOnline: boolean;
  friendshipStatus:
    | 'SELF'
    | 'NONE'
    | 'PENDING_OUTGOING'
    | 'PENDING_INCOMING'
    | 'ACCEPTED';
  friendRequestId: string | null;
  isPrivate: boolean;
  showStats: boolean;
  showFavorites: boolean;
  stats: {
    rating: number;
    rank?: number;
    tier?: RatingTier;
    currentStreak: number;
    maxStreak: number;
    gamesPlayed: number;
    gamesWon: number;
  } | null;
  favoriteAnime: EnrichedFavoriteAnime[];
  favoriteCharacters: FavoriteCharacter[];
}

interface UserProfileModalProps {
  userId: string | null;
  onClose: () => void;
}

function resolveFavoriteAnimeTitle(
  item: EnrichedFavoriteAnime,
  lang: AppLanguage,
): string {
  if (lang === 'uk') {
    return item.titleUk || item.titleEn || item.titleRomaji || item.titleRu || item.title;
  }
  if (lang === 'ru') {
    return item.titleRu || item.titleEn || item.titleRomaji || item.titleUk || item.title;
  }
  return item.titleEn || item.titleRomaji || item.titleUk || item.titleRu || item.title;
}

export function UserProfileModal({ userId, onClose }: UserProfileModalProps) {
  const { lang, t } = useLanguage();
  const { refreshFriends } = useMultiplayer();

  const [profile, setProfile] = useState<PublicProfileData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isActionBusy, setIsActionBusy] = useState(false);

  const loadProfile = useCallback(async (targetId: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiClient.get<PublicProfileData>(
        `/users/${targetId}/profile`,
      );
      setProfile(res.data);
    } catch {
      setError('LOAD_ERROR');
      setProfile(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (userId) {
      void loadProfile(userId);
    } else {
      setProfile(null);
    }
  }, [userId, loadProfile]);

  if (!userId) return null;

  const handleFriendAction = async () => {
    if (!profile || isActionBusy) return;
    setIsActionBusy(true);
    try {
      if (profile.friendshipStatus === 'NONE') {
        await apiClient.post('/friends/request', { targetUserId: profile.id });
      } else if (
        profile.friendshipStatus === 'PENDING_INCOMING' &&
        profile.friendRequestId
      ) {
        await apiClient.post(
          `/friends/requests/${profile.friendRequestId}/accept`,
        );
      } else if (
        profile.friendshipStatus === 'PENDING_OUTGOING' &&
        profile.friendRequestId
      ) {
        await apiClient.post(
          `/friends/requests/${profile.friendRequestId}/decline`,
        );
      } else if (profile.friendshipStatus === 'ACCEPTED') {
        await apiClient.delete(`/friends/${profile.id}`);
      }
      await Promise.all([loadProfile(profile.id), refreshFriends()]);
    } finally {
      setIsActionBusy(false);
    }
  };

  const formattedDate = profile?.createdAt
    ? new Date(profile.createdAt).toLocaleDateString(
        lang === 'uk' ? 'uk-UA' : lang === 'ru' ? 'ru-RU' : 'en-US',
        { year: 'numeric', month: 'short', day: 'numeric' },
      )
    : '';

  const winRate =
    profile?.stats && profile.stats.gamesPlayed > 0
      ? Math.round((profile.stats.gamesWon / profile.stats.gamesPlayed) * 100)
      : 0;

  const profileTier: RatingTier =
    profile?.tier ?? getRatingTier(profile?.rating ?? 1000);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="user-profile-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-profile-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="auth-modal-header">
          <div className="auth-modal-brand">
            <UserIcon size={20} />
            <h2 id="user-profile-modal-title">{t.userProfileTitle}</h2>
          </div>
          <div className="modal-header-actions">
            <GameLanguageSwitcher />
            <button
              type="button"
              className="modal-close-btn"
              aria-label={t.modalCloseBtn}
              onClick={onClose}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {isLoading ? (
          <div className="friends-empty-state">
            <Loader2 size={24} className="spin-icon" />
            <span>{t.loading}</span>
          </div>
        ) : error || !profile ? (
          <div className="friends-empty-state">
            <p>{t.userProfileLoadError}</p>
          </div>
        ) : (
          <div className="user-profile-content">
            {/* Header */}
            <div className="user-profile-top">
              <div className="friend-avatar-wrap large">
                {profile.avatarUrl ? (
                  <img
                    src={profile.avatarUrl}
                    alt={profile.nickname}
                    className="user-profile-avatar"
                  />
                ) : (
                  <div className="user-profile-avatar-fallback">
                    <UserIcon size={36} />
                  </div>
                )}
                <span
                  className={`presence-dot large ${profile.isOnline ? 'online' : 'offline'}`}
                />
              </div>

              <div className="user-profile-info">
                <div className="user-profile-name-row">
                  <h3>{profile.nickname}</h3>
                  <span
                    className={`presence-pill ${profile.isOnline ? 'online' : 'offline'}`}
                  >
                    {profile.isOnline ? t.mpOnlineLabel : t.mpOfflineLabel}
                  </span>
                </div>

                <div className="user-profile-meta-row">
                  <span
                    className={`rating-tier-badge compact tier-${profileTier.toLowerCase()}`}
                  >
                    <Shield size={12} />
                    {getTierLabel(profileTier, t)} • {profile.rating}
                  </span>
                  {typeof profile.rank === 'number' && (
                    <span className="profile-global-rank-chip compact">
                      <Trophy size={12} /> #{profile.rank}
                    </span>
                  )}
                  <span className="profile-badge-chip compact">
                    <Sparkles size={13} />
                    {profile.badgeTitle}
                  </span>
                  {formattedDate && (
                    <span className="user-profile-joined">
                      <Calendar size={13} />
                      {t.userProfileMemberSince} {formattedDate}
                    </span>
                  )}
                </div>

                {!profile.isPrivate && (
                  <p className="user-profile-bio">
                    {profile.bio || t.userProfileNoBio}
                  </p>
                )}
              </div>

              {profile.friendshipStatus !== 'SELF' && (
                <div className="user-profile-action">
                  {profile.friendshipStatus === 'NONE' && (
                    <button
                      type="button"
                      className="game-btn primary compact"
                      disabled={isActionBusy}
                      onClick={() => void handleFriendAction()}
                    >
                      <UserPlus size={15} />
                      <span>{t.friendsAddBtn}</span>
                    </button>
                  )}
                  {profile.friendshipStatus === 'PENDING_OUTGOING' && (
                    <button
                      type="button"
                      className="game-btn secondary compact"
                      disabled={isActionBusy}
                      onClick={() => void handleFriendAction()}
                    >
                      <Clock size={15} />
                      <span>
                        {t.friendsPendingBadge} ({t.friendsCancelBtn})
                      </span>
                    </button>
                  )}
                  {profile.friendshipStatus === 'PENDING_INCOMING' && (
                    <button
                      type="button"
                      className="game-btn primary compact"
                      disabled={isActionBusy}
                      onClick={() => void handleFriendAction()}
                    >
                      <Check size={15} />
                      <span>{t.friendsAcceptBtn}</span>
                    </button>
                  )}
                  {profile.friendshipStatus === 'ACCEPTED' && (
                    <button
                      type="button"
                      className="game-btn danger compact"
                      disabled={isActionBusy}
                      onClick={() => void handleFriendAction()}
                    >
                      <UserMinus size={15} />
                      <span>{t.friendsRemoveBtn}</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {profile.isPrivate ? (
              <div className="user-profile-private-box">
                <Lock size={28} />
                <h4>{t.userProfilePrivateTitle}</h4>
                <p>{t.userProfilePrivateDesc}</p>
              </div>
            ) : (
              <>
                {/* Stats */}
                <div className="user-profile-section">
                  <h4>
                    <Trophy size={16} /> {t.statsSectionTitle}
                  </h4>
                  {profile.showStats && profile.stats ? (
                    <div className="stats-cards-grid compact">
                      <div className="stat-metric-card compact">
                        <Trophy size={17} />
                        <div>
                          <span className="stat-metric-label">{t.statRating}</span>
                          <strong>
                            {profile.stats.rating}{' '}
                            {typeof profile.rank === 'number' && (
                              <small className="stat-metric-sub">
                                (#{profile.rank})
                              </small>
                            )}
                          </strong>
                        </div>
                      </div>
                      <div className="stat-metric-card compact">
                        <Award size={17} />
                        <div>
                          <span className="stat-metric-label">
                            {t.statMaxStreak}
                          </span>
                          <strong>{profile.stats.maxStreak}</strong>
                        </div>
                      </div>
                      <div className="stat-metric-card compact">
                        <Flame size={17} />
                        <div>
                          <span className="stat-metric-label">
                            {t.statCurrentStreak}
                          </span>
                          <strong>{profile.stats.currentStreak}</strong>
                        </div>
                      </div>
                      <div className="stat-metric-card compact">
                        <Gamepad2 size={17} />
                        <div>
                          <span className="stat-metric-label">
                            {t.statGamesPlayed}
                          </span>
                          <strong>{profile.stats.gamesPlayed}</strong>
                        </div>
                      </div>
                      <div className="stat-metric-card compact">
                        <Percent size={17} />
                        <div>
                          <span className="stat-metric-label">{t.statWinRate}</span>
                          <strong>
                            {winRate}% ({profile.stats.gamesWon})
                          </strong>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="friends-muted-note">{t.userProfileStatsHidden}</p>
                  )}
                </div>

                {/* Favorite Anime */}
                <div className="user-profile-section">
                  <h4>
                    <Heart size={16} /> {t.favAnimeSectionTitle}
                  </h4>
                  {!profile.showFavorites ? (
                    <p className="friends-muted-note">
                      {t.userProfileFavoritesHidden}
                    </p>
                  ) : profile.favoriteAnime.length === 0 ? (
                    <p className="friends-muted-note">{t.userProfileNoFavorites}</p>
                  ) : (
                    <div className="profile-modal-showcase-grid">
                      {profile.favoriteAnime.map((anime) => {
                        const localizedTitle = resolveFavoriteAnimeTitle(
                          anime,
                          lang,
                        );
                        return (
                          <div key={anime.id} className="showcase-poster-card compact">
                            <div className="showcase-poster-frame">
                              {anime.coverUrl ? (
                                <img
                                  src={anime.coverUrl}
                                  alt={localizedTitle}
                                  className="showcase-poster-img"
                                />
                              ) : (
                                <div className="showcase-poster-placeholder">
                                  <Sparkles size={20} />
                                </div>
                              )}
                            </div>
                            <div className="showcase-card-caption">
                              <strong title={localizedTitle}>
                                {localizedTitle}
                              </strong>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Favorite Characters */}
                {profile.showFavorites && (
                  <div className="user-profile-section">
                    <h4>
                      <Users size={16} /> {t.favCharsSectionTitle}
                    </h4>
                    {profile.favoriteCharacters.length === 0 ? (
                      <p className="friends-muted-note">
                        {t.userProfileNoFavorites}
                      </p>
                    ) : (
                      <div className="profile-modal-showcase-grid">
                        {profile.favoriteCharacters.map((char) => (
                          <div
                            key={char.id}
                            className="showcase-poster-card compact"
                          >
                            <div className="showcase-poster-frame">
                              {char.imageUrl ? (
                                <img
                                  src={char.imageUrl}
                                  alt={char.name}
                                  className="showcase-poster-img"
                                />
                              ) : (
                                <div className="showcase-poster-placeholder">
                                  <UserIcon size={20} />
                                </div>
                              )}
                            </div>
                            <div className="showcase-card-caption">
                              <strong title={char.name}>{char.name}</strong>
                              {char.animeTitle && (
                                <span
                                  className="showcase-card-sub"
                                  title={char.animeTitle}
                                >
                                  {char.animeTitle}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
