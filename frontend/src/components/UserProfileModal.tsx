import { useCallback, useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  Clock,
  Layers,
  Loader2,
  Lock,
  User as UserIcon,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { CollectibleCard } from './cards/CollectibleCard';
import { useLanguage } from '../context/LanguageContext';
import { useMultiplayer } from '../context/MultiplayerContext';
import { MAX_SHOWCASE_SLOTS, ProfileShowcaseCardItem } from '../utils/cards';
import { getRatingTier, getTierLabel, RatingTier } from '../utils/rating';

interface PublicProfileData {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  bio: string | null;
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
  showcaseCards?: ProfileShowcaseCardItem[];
}

interface UserProfileModalProps {
  userId: string | null;
  onClose: () => void;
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

  const showcaseCards: ProfileShowcaseCardItem[] = Array.isArray(
    profile?.showcaseCards,
  )
    ? profile.showcaseCards
    : [];

  return (
    <div className="editorial-modal-backdrop drawer-mobile" onClick={onClose}>
      <div
        className="editorial-modal-dialog dossier-profile-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-profile-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="editorial-modal-head">
          <div className="editorial-modal-title-group">
            <span className="editorial-kicker font-mono">
              {t.profileDossierKicker}
            </span>
            <h2 id="user-profile-modal-title" className="editorial-modal-title">
              <UserIcon size={17} strokeWidth={1.75} />
              <span>{t.userProfileTitle}</span>
            </h2>
          </div>
          <button
            type="button"
            className="editorial-icon-close"
            aria-label={t.modalCloseBtn}
            onClick={onClose}
          >
            <X size={17} strokeWidth={1.75} />
          </button>
        </div>

        <div className="editorial-modal-body dossier-profile-body">
          {isLoading ? (
            <div className="editorial-inline-empty">
              <Loader2 size={22} strokeWidth={1.75} className="spin-icon" />
              <span className="font-mono">{t.loading}</span>
            </div>
          ) : error || !profile ? (
            <div className="editorial-inline-empty">
              <p>{t.userProfileLoadError}</p>
            </div>
          ) : (
            <div className="player-dossier-stack">
              {/* Player Dossier Header */}
              <div className="dossier-header-grid">
                <div className="dossier-identity-col">
                  <span className="editorial-avatar-wrap">
                    <span className="editorial-avatar-box lg">
                      {profile.avatarUrl ? (
                        <img
                          src={profile.avatarUrl}
                          alt={profile.nickname}
                          className="editorial-avatar-img"
                        />
                      ) : (
                        <UserIcon size={28} strokeWidth={1.75} />
                      )}
                    </span>
                    <span
                      className={`editorial-status-dot lg ${
                        profile.isOnline ? 'online' : 'offline'
                      }`}
                    />
                  </span>

                  <div className="dossier-identity-text">
                    <div className="dossier-name-line">
                      <h3>{profile.nickname}</h3>
                      <span
                        className={`dossier-online-tag font-mono ${
                          profile.isOnline ? 'online' : ''
                        }`}
                      >
                        {profile.isOnline ? t.mpOnlineLabel : t.mpOfflineLabel}
                      </span>
                    </div>

                    <div className="dossier-meta-line font-mono">
                      <span
                        className={`editorial-tier-tag sm tier-${profileTier.toLowerCase()}`}
                      >
                        {getTierLabel(profileTier, t)}
                      </span>
                      {formattedDate && (
                        <span className="dossier-joined">
                          <Calendar size={11} strokeWidth={1.75} />
                          <span>
                            {t.userProfileMemberSince} {formattedDate}
                          </span>
                        </span>
                      )}
                    </div>

                    {!profile.isPrivate && (
                      <p className="dossier-bio-text">
                        {profile.bio || t.userProfileNoBio}
                      </p>
                    )}
                  </div>
                </div>

                {/* RATING & #RANK Monospace Stat Blocks + Action */}
                <div className="dossier-right-col">
                  <div className="dossier-key-stats font-mono">
                    <div className="dossier-key-block">
                      <span className="dossier-key-label">
                        {t.profileRatingShort}
                      </span>
                      <strong className="dossier-key-val">
                        {profile.rating}
                      </strong>
                    </div>
                    <div className="dossier-key-block">
                      <span className="dossier-key-label">
                        #{t.profileRankLabel}
                      </span>
                      <strong className="dossier-key-val">
                        #{profile.rank}
                      </strong>
                    </div>
                  </div>

                  {profile.friendshipStatus !== 'SELF' && (
                    <div className="dossier-friend-action">
                      {profile.friendshipStatus === 'NONE' && (
                        <button
                          type="button"
                          className="editorial-btn-primary compact full-width"
                          disabled={isActionBusy}
                          onClick={() => void handleFriendAction()}
                        >
                          <UserPlus size={14} strokeWidth={1.75} />
                          <span>{t.friendsAddBtn}</span>
                        </button>
                      )}
                      {profile.friendshipStatus === 'PENDING_OUTGOING' && (
                        <button
                          type="button"
                          className="editorial-btn-secondary compact full-width"
                          disabled={isActionBusy}
                          onClick={() => void handleFriendAction()}
                        >
                          <Clock size={14} strokeWidth={1.75} />
                          <span>
                            {t.friendsPendingBadge} ({t.friendsCancelBtn})
                          </span>
                        </button>
                      )}
                      {profile.friendshipStatus === 'PENDING_INCOMING' && (
                        <button
                          type="button"
                          className="editorial-btn-primary compact full-width"
                          disabled={isActionBusy}
                          onClick={() => void handleFriendAction()}
                        >
                          <Check size={14} strokeWidth={1.75} />
                          <span>{t.friendsAcceptBtn}</span>
                        </button>
                      )}
                      {profile.friendshipStatus === 'ACCEPTED' && (
                        <button
                          type="button"
                          className="editorial-btn-danger compact full-width"
                          disabled={isActionBusy}
                          onClick={() => void handleFriendAction()}
                        >
                          <UserMinus size={14} strokeWidth={1.75} />
                          <span>{t.friendsRemoveBtn}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {profile.isPrivate ? (
                <div className="dossier-private-box">
                  <Lock size={24} strokeWidth={1.75} />
                  <h4>{t.userProfilePrivateTitle}</h4>
                  <p>{t.userProfilePrivateDesc}</p>
                </div>
              ) : (
                <>
                  {/* Hairline Stats Strip */}
                  <div className="dossier-section">
                    <div className="dossier-section-head font-mono">
                      <span>01 // {t.statsSectionTitle}</span>
                    </div>
                    {profile.showStats && profile.stats ? (
                      <div className="dossier-stats-strip font-mono">
                        <div className="dossier-stat-cell">
                          <span>{t.statMaxStreak}</span>
                          <strong>{profile.stats.maxStreak}</strong>
                        </div>
                        <div className="dossier-stat-cell">
                          <span>{t.statCurrentStreak}</span>
                          <strong>{profile.stats.currentStreak}</strong>
                        </div>
                        <div className="dossier-stat-cell">
                          <span>{t.statGamesPlayed}</span>
                          <strong>{profile.stats.gamesPlayed}</strong>
                        </div>
                        <div className="dossier-stat-cell">
                          <span>{t.statWinRate}</span>
                          <strong>
                            {winRate}% <small>({profile.stats.gamesWon})</small>
                          </strong>
                        </div>
                      </div>
                    ) : (
                      <p className="editorial-muted-note">
                        {t.userProfileStatsHidden}
                      </p>
                    )}
                  </div>

                  {/* 02 // Collectible Card Showcase (up to 6 slots) */}
                  <div className="dossier-section">
                    <div className="dossier-section-head font-mono">
                      <span className="dossier-section-label">
                        <Layers size={12} strokeWidth={1.75} /> 02 //{' '}
                        {t.showcaseSectionTitle}
                      </span>
                      <span>
                        {showcaseCards.length}/{MAX_SHOWCASE_SLOTS}
                      </span>
                    </div>

                    {!profile.showFavorites ? (
                      <p className="editorial-muted-note">
                        {t.showcaseHiddenNotice}
                      </p>
                    ) : showcaseCards.length === 0 ? (
                      <p className="editorial-muted-note">
                        {t.showcaseEmptyPublic}
                      </p>
                    ) : (
                      <div className="profile-showcase-grid modal-showcase-grid">
                        {showcaseCards.map((entry) => (
                          <div
                            key={`${entry.slot}-${entry.userCardId}`}
                            className="profile-showcase-cell"
                          >
                            <CollectibleCard
                              card={entry.card}
                              count={entry.count}
                              compact
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
