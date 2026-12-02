import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Bell,
  Flame,
  Gamepad2,
  Image as ImageIcon,
  LogIn,
  LogOut,
  MailCheck,
  Radio,
  Settings,
  Sparkles,
  Trophy,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AuthModal, AuthTab } from './components/AuthModal';
import { FriendsMenu } from './components/FriendsMenu';
import { GameLanguageSwitcher } from './components/GameLanguageSwitcher';
import { MultiplayerGame } from './components/MultiplayerGame';
import { MultiplayerLobby } from './components/MultiplayerLobby';
import {
  mapMultiplayerError,
  PlayTogetherModal,
} from './components/PlayTogetherModal';
import { UserProfileModal } from './components/UserProfileModal';
import { useAuth } from './context/AuthContext';
import { useLanguage } from './context/LanguageContext';
import { useMultiplayer } from './context/MultiplayerContext';
import { ImageGameTest } from './pages/ImageGameTest';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { ProfilePage } from './pages/ProfilePage';
import { SettingsPage } from './pages/SettingsPage';
import { SoloGameTest, UserGameStats } from './pages/SoloGameTest';

export type NavSection =
  | 'play'
  | 'image-game'
  | 'multiplayer'
  | 'leaderboard'
  | 'profile'
  | 'settings';

export function App() {
  const { user, isLoading, authError, logout } = useAuth();
  const { t } = useLanguage();
  const {
    lobby,
    pendingInvite,
    pendingLobbyCode,
    incomingRequestCount,
    systemNotice,
    clearSystemNotice,
    dismissInvite,
    acceptInvite,
  } = useMultiplayer();

  const [activeSection, setActiveSection] = useState<NavSection>('play');
  const [liveStats, setLiveStats] = useState<UserGameStats | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<AuthTab>('login');
  const [authModalEmail, setAuthModalEmail] = useState<string>('');

  const [playTogetherOpen, setPlayTogetherOpen] = useState(false);
  const [friendsMenuOpen, setFriendsMenuOpen] = useState(false);
  const [viewingProfileUserId, setViewingProfileUserId] = useState<
    string | null
  >(null);

  useEffect(() => {
    if (user) {
      setLiveStats({
        currentStreak: user.currentStreak,
        maxStreak: user.maxStreak,
        rating: user.rating,
      });
    } else {
      setLiveStats(null);
    }
  }, [user]);

  useEffect(() => {
    if (authError) {
      setAuthModalTab('login');
      setAuthModalOpen(true);
    }
  }, [authError]);

  // Automatically navigate into the multiplayer view when a lobby is joined or reconnected
  useEffect(() => {
    if (lobby) {
      setActiveSection('multiplayer');
    } else if (activeSection === 'multiplayer') {
      setActiveSection('play');
    }
  }, [lobby?.code]);

  // Prompt login automatically if a guest opened an invite link (?lobby=CODE)
  useEffect(() => {
    if (!isLoading && !user && pendingLobbyCode) {
      setAuthModalTab('login');
      setAuthModalOpen(true);
    }
  }, [isLoading, user, pendingLobbyCode]);

  const openAuthModal = (tab: AuthTab, targetEmail = '') => {
    setAuthModalTab(tab);
    setAuthModalEmail(targetEmail);
    setAuthModalOpen(true);
  };

  const handleOpenPlayTogether = () => {
    if (!user) {
      openAuthModal('login');
      return;
    }
    if (lobby) {
      setActiveSection('multiplayer');
      return;
    }
    setPlayTogetherOpen(true);
  };

  const handleOpenFriends = () => {
    if (!user) {
      openAuthModal('login');
      return;
    }
    setFriendsMenuOpen(true);
  };

  const handleAcceptInviteToast = async () => {
    const res = await acceptInvite();
    if (res.ok) {
      setActiveSection('multiplayer');
    }
  };

  const displayStreak = liveStats?.currentStreak ?? user?.currentStreak ?? 0;
  const displayMaxStreak = liveStats?.maxStreak ?? user?.maxStreak ?? 0;
  const displayRating = liveStats?.rating ?? user?.rating ?? 1000;
  const displayName = user?.nickname ?? user?.username ?? '';

  return (
    <div className="app-shell">
      <header className="top-nav">
        <div className="top-nav-left">
          <button
            type="button"
            className="brand-btn"
            onClick={() => setActiveSection('play')}
          >
            <Sparkles size={22} />
            <span>{t.brandTitle}</span>
          </button>

          <nav className="main-nav-tabs" aria-label="Main navigation">
            <button
              type="button"
              className={`nav-tab-btn ${activeSection === 'play' ? 'active' : ''}`}
              onClick={() => setActiveSection('play')}
            >
              <Gamepad2 size={16} />
              <span>{t.navPlay}</span>
            </button>
            <button
              type="button"
              className={`nav-tab-btn ${activeSection === 'image-game' ? 'active' : ''}`}
              onClick={() => setActiveSection('image-game')}
            >
              <ImageIcon size={16} />
              <span>{t.navImageMode}</span>
            </button>
            <button
              type="button"
              className={`nav-tab-btn mp-nav-highlight ${activeSection === 'multiplayer' ? 'active' : ''}`}
              onClick={handleOpenPlayTogether}
            >
              {lobby ? <Radio size={15} /> : <Users size={16} />}
              <span>
                {lobby ? `${t.navLobby} (${lobby.code})` : t.navPlayTogether}
              </span>
            </button>
            <button
              type="button"
              className="nav-tab-btn"
              onClick={handleOpenFriends}
            >
              <Users size={16} />
              <span>{t.navFriends}</span>
              {incomingRequestCount > 0 && (
                <span className="nav-badge-count">{incomingRequestCount}</span>
              )}
            </button>
            <button
              type="button"
              className={`nav-tab-btn ${activeSection === 'leaderboard' ? 'active' : ''}`}
              onClick={() => setActiveSection('leaderboard')}
            >
              <Trophy size={16} />
              <span>{t.navLeaderboard}</span>
            </button>
            <button
              type="button"
              className={`nav-tab-btn ${activeSection === 'profile' ? 'active' : ''}`}
              onClick={() => setActiveSection('profile')}
            >
              <User size={16} />
              <span>{t.navProfile}</span>
            </button>
            <button
              type="button"
              className={`nav-tab-btn ${activeSection === 'settings' ? 'active' : ''}`}
              onClick={() => setActiveSection('settings')}
            >
              <Settings size={16} />
              <span>{t.navSettings}</span>
            </button>
          </nav>
        </div>

        <div className="nav-stats">
          <GameLanguageSwitcher />

          <span className="pill">
            <Flame size={16} /> {t.streakLabel}: <strong>{displayStreak}</strong>
          </span>
          <span className="pill">
            <Award size={16} /> {t.bestStreakLabel}:{' '}
            <strong>{displayMaxStreak}</strong>
          </span>
          <button
            type="button"
            className="pill clickable"
            onClick={() => setActiveSection('leaderboard')}
          >
            <Trophy size={16} /> {t.ratingLabel}:{' '}
            <strong>{displayRating}</strong>
          </button>

          {isLoading ? (
            <span className="pill">{t.loading}</span>
          ) : user ? (
            <>
              <button
                type="button"
                className="pill user-pill clickable"
                title={user.badgeTitle}
                onClick={() => setActiveSection('profile')}
              >
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={displayName}
                    className="nav-user-avatar"
                  />
                ) : (
                  <User size={16} />
                )}
                <strong>{displayName}</strong>
              </button>
              <button
                type="button"
                className="nav-auth-btn secondary"
                onClick={() => void logout()}
              >
                <LogOut size={15} />
                {t.signOut}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="nav-auth-btn secondary"
                onClick={() => openAuthModal('login')}
              >
                <LogIn size={15} />
                {t.signIn}
              </button>
              <button
                type="button"
                className="nav-auth-btn primary"
                onClick={() => openAuthModal('register')}
              >
                <UserPlus size={15} />
                {t.register}
              </button>
            </>
          )}
        </div>
      </header>

      {/* Pending Invite Link Login Prompt for Guests */}
      {!user && pendingLobbyCode && (
        <div className="verify-email-banner" role="status">
          <div className="verify-email-banner-text">
            <Users size={18} />
            <span>
              {t.mpPendingInviteLogin} <strong>{pendingLobbyCode}</strong>.
            </span>
          </div>
          <button
            type="button"
            className="verify-email-banner-btn"
            onClick={() => openAuthModal('login')}
          >
            <LogIn size={15} />
            {t.signIn}
          </button>
        </div>
      )}

      {/* System Notice Banner (e.g. Kicked from lobby or error) */}
      {systemNotice && (
        <div className="mp-system-notice-banner" role="alert">
          <div className="verify-email-banner-text">
            <AlertTriangle size={18} />
            <span>{mapMultiplayerError(systemNotice.code, t)}</span>
          </div>
          <button
            type="button"
            className="modal-close-btn small"
            aria-label={t.modalCloseBtn}
            onClick={clearSystemNotice}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {user && !user.isEmailVerified && (
        <div
          className="verify-email-banner"
          role="region"
          aria-label="Email verification notice"
        >
          <div className="verify-email-banner-text">
            <AlertTriangle size={18} />
            <span>
              {t.verifyBannerPrefix}
              <strong>{user.email}</strong>
              {t.verifyBannerSuffix}
            </span>
          </div>
          <button
            type="button"
            className="verify-email-banner-btn"
            onClick={() => openAuthModal('verify-email', user.email)}
          >
            <MailCheck size={15} />
            {t.verifyEmailBtn}
          </button>
        </div>
      )}

      <main className="arena">
        {/* Settings is accessible to everyone */}
        {activeSection === 'settings' && <SettingsPage />}

        {/* Leaderboard is accessible to everyone (Global Top 100 public, Friends for signed-in users) */}
        {activeSection === 'leaderboard' && (
          <LeaderboardPage
            onViewProfile={(id) => setViewingProfileUserId(id)}
            onOpenAuth={(tab) => openAuthModal(tab)}
          />
        )}

        {/* Multiplayer View */}
        {activeSection === 'multiplayer' && user && lobby && (
          lobby.status === 'WAITING' ? (
            <MultiplayerLobby
              onViewProfile={(id) => setViewingProfileUserId(id)}
              onLeftLobby={() => setActiveSection('play')}
            />
          ) : (
            <MultiplayerGame
              onViewProfile={(id) => setViewingProfileUserId(id)}
              onLeftLobby={() => setActiveSection('play')}
            />
          )
        )}

        {/* Profile View */}
        {activeSection === 'profile' &&
          (user ? (
            <ProfilePage />
          ) : (
            <div className="guest-auth-card">
              <Sparkles size={32} className="guest-auth-icon" />
              <h2>{t.authPromptTitle}</h2>
              <p>{t.authPromptDesc}</p>
              <div className="guest-auth-actions">
                <button
                  type="button"
                  className="nav-auth-btn primary"
                  onClick={() => openAuthModal('login')}
                >
                  <LogIn size={16} />
                  {t.signIn}
                </button>
                <button
                  type="button"
                  className="nav-auth-btn secondary"
                  onClick={() => openAuthModal('register')}
                >
                  <UserPlus size={16} />
                  {t.register}
                </button>
              </div>
            </div>
          ))}

        {/* Play & Image Mode Views: kept mounted when logged in so switching tabs preserves active rounds */}
        {user ? (
          <>
            <div
              style={{
                display: activeSection === 'play' ? 'block' : 'none',
              }}
            >
              <SoloGameTest onStatsUpdate={(stats) => setLiveStats(stats)} />
            </div>
            <div
              style={{
                display: activeSection === 'image-game' ? 'block' : 'none',
              }}
            >
              <ImageGameTest onStatsUpdate={(stats) => setLiveStats(stats)} />
            </div>
          </>
        ) : (
          (activeSection === 'play' || activeSection === 'image-game') && (
            <div className="guest-auth-card">
              <Sparkles size={32} className="guest-auth-icon" />
              <h2>{t.authPromptTitle}</h2>
              <p>{t.authPromptDesc}</p>
              <div className="guest-auth-actions">
                <button
                  type="button"
                  className="nav-auth-btn primary"
                  onClick={() => openAuthModal('login')}
                >
                  <LogIn size={16} />
                  {t.signIn}
                </button>
                <button
                  type="button"
                  className="nav-auth-btn secondary"
                  onClick={() => openAuthModal('register')}
                >
                  <UserPlus size={16} />
                  {t.register}
                </button>
              </div>
            </div>
          )
        )}
      </main>

      {/* Real-time Lobby Invite Toast */}
      {pendingInvite && user && (
        <div className="mp-invite-toast" role="alert" aria-live="polite">
          <div className="mp-invite-toast-header">
            <Bell size={18} />
            <strong>{t.mpInviteReceivedTitle}</strong>
            <button
              type="button"
              className="modal-close-btn small"
              aria-label={t.mpInviteDismissBtn}
              onClick={dismissInvite}
            >
              <X size={15} />
            </button>
          </div>
          <p className="mp-invite-toast-body">
            <strong>{pendingInvite.from.nickname}</strong>{' '}
            {t.mpInviteFromSuffix} (
            {pendingInvite.mode === 'image' ? t.mpModeImage : t.mpModeText},{' '}
            {pendingInvite.roundsCount} {t.mpRoundLabel.toLowerCase()} •{' '}
            <code>{pendingInvite.code}</code>)
          </p>
          <div className="mp-invite-toast-actions">
            <button
              type="button"
              className="game-btn primary compact"
              onClick={() => void handleAcceptInviteToast()}
            >
              {t.mpInviteJoinBtn}
            </button>
            <button
              type="button"
              className="game-btn secondary compact"
              onClick={dismissInvite}
            >
              {t.mpInviteDismissBtn}
            </button>
          </div>
        </div>
      )}

      <PlayTogetherModal
        isOpen={playTogetherOpen}
        onClose={() => setPlayTogetherOpen(false)}
        onLobbyEntered={() => setActiveSection('multiplayer')}
      />

      <FriendsMenu
        isOpen={friendsMenuOpen}
        onClose={() => setFriendsMenuOpen(false)}
        onViewProfile={(id) => setViewingProfileUserId(id)}
      />

      <UserProfileModal
        userId={viewingProfileUserId}
        onClose={() => setViewingProfileUserId(null)}
      />

      <AuthModal
        isOpen={authModalOpen}
        initialTab={authModalTab}
        initialEmail={authModalEmail}
        onClose={() => setAuthModalOpen(false)}
      />
    </div>
  );
}

export default App;
