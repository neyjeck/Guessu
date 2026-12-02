import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Image as ImageIcon,
  Loader2,
  LogOut,
  MailCheck,
  MessageSquareText,
  Radio,
  Settings,
  Trophy,
  User,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { AuthModal, AuthTab, AuthView } from './components/AuthModal';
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
import { LandingPage } from './pages/LandingPage';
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

type GuestView = 'landing' | 'auth';

export function App() {
  const { user, isLoading, authError, clearAuthError, logout } = useAuth();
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
  const [guestView, setGuestView] = useState<GuestView>('landing');
  const [guestAuthTab, setGuestAuthTab] = useState<AuthTab>('login');
  const [liveStats, setLiveStats] = useState<UserGameStats | null>(null);

  // Modal used for authenticated email verification flow
  const [verifyModalOpen, setVerifyModalOpen] = useState(false);
  const [verifyModalEmail, setVerifyModalEmail] = useState<string>('');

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
    if (authError && !user) {
      setGuestAuthTab('login');
      setGuestView('auth');
    }
  }, [authError, user]);

  // Automatically navigate into the multiplayer view when a lobby is joined or reconnected
  useEffect(() => {
    if (lobby) {
      setActiveSection('multiplayer');
    } else if (activeSection === 'multiplayer') {
      setActiveSection('play');
    }
  }, [lobby?.code]);

  // Route unauthenticated users arriving via ?lobby=CODE directly to Login while preserving invite state
  useEffect(() => {
    if (!isLoading && !user && pendingLobbyCode) {
      setGuestAuthTab('login');
      setGuestView('auth');
    }
  }, [isLoading, user, pendingLobbyCode]);

  const openGuestAuth = (tab: AuthTab) => {
    setGuestAuthTab(tab);
    setGuestView('auth');
  };

  const returnToLanding = () => {
    clearAuthError();
    setGuestView('landing');
  };

  const handleOpenPlayTogether = () => {
    if (!user) {
      openGuestAuth('login');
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
      openGuestAuth('login');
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

  const handleLogout = async () => {
    await logout();
    setActiveSection('play');
    setGuestView('landing');
    setFriendsMenuOpen(false);
    setPlayTogetherOpen(false);
  };

  const displayRating = liveStats?.rating ?? user?.rating ?? 1000;
  const displayName = user?.nickname ?? user?.username ?? '';

  return (
    <div className="app-root">
      {/* Unified Persistent Editorial Header — contains THE ONLY language switcher in the app */}
      <header className="site-header">
        <div className="site-header-inner">
          <button
            type="button"
            className="editorial-brand-btn"
            onClick={() => {
              if (user) {
                setActiveSection('play');
              } else {
                returnToLanding();
              }
            }}
          >
            <span className="editorial-brand-mark" aria-hidden="true" />
            <span className="editorial-brand-wordmark">{t.brandTitle}</span>
            <span className="editorial-brand-divider" aria-hidden="true" />
            <span className="editorial-brand-kana">当てろ</span>
          </button>

          {user && (
            <nav className="editorial-nav" aria-label="Main navigation">
              <button
                type="button"
                className={`editorial-nav-link ${activeSection === 'play' ? 'active' : ''}`}
                onClick={() => setActiveSection('play')}
              >
                <MessageSquareText size={15} strokeWidth={1.75} />
                <span>{t.navPlay}</span>
              </button>
              <button
                type="button"
                className={`editorial-nav-link ${activeSection === 'image-game' ? 'active' : ''}`}
                onClick={() => setActiveSection('image-game')}
              >
                <ImageIcon size={15} strokeWidth={1.75} />
                <span>{t.navImageMode}</span>
              </button>
              <button
                type="button"
                className={`editorial-nav-link ${lobby ? 'live-lobby' : ''} ${activeSection === 'multiplayer' ? 'active' : ''}`}
                onClick={handleOpenPlayTogether}
              >
                {lobby ? (
                  <Radio size={15} strokeWidth={1.75} />
                ) : (
                  <Users size={15} strokeWidth={1.75} />
                )}
                <span>
                  {lobby ? (
                    <>
                      {t.navLobby}{' '}
                      <span className="editorial-nav-code">{lobby.code}</span>
                    </>
                  ) : (
                    t.navPlayTogether
                  )}
                </span>
              </button>
              <button
                type="button"
                className={`editorial-nav-link ${activeSection === 'leaderboard' ? 'active' : ''}`}
                onClick={() => setActiveSection('leaderboard')}
              >
                <Trophy size={15} strokeWidth={1.75} />
                <span>{t.navLeaderboard}</span>
              </button>
              <button
                type="button"
                className={`editorial-nav-link ${friendsMenuOpen ? 'active' : ''}`}
                onClick={handleOpenFriends}
              >
                <UserCheck size={15} strokeWidth={1.75} />
                <span>{t.navFriends}</span>
                {incomingRequestCount > 0 && (
                  <span
                    className="editorial-nav-dot"
                    aria-label={`${incomingRequestCount} pending`}
                  >
                    {incomingRequestCount}
                  </span>
                )}
              </button>
            </nav>
          )}

          <div className="site-header-right">
            <GameLanguageSwitcher />

            <span className="header-divider-v" aria-hidden="true" />

            {isLoading ? (
              <span className="lang-sync-indicator">
                <Loader2 size={14} className="spin-icon" />
              </span>
            ) : user ? (
              <>
                <button
                  type="button"
                  className={`header-icon-btn ${activeSection === 'settings' ? 'active' : ''}`}
                  title={t.navSettings}
                  aria-label={t.navSettings}
                  onClick={() => setActiveSection('settings')}
                >
                  <Settings size={16} strokeWidth={1.75} />
                </button>

                <button
                  type="button"
                  className={`header-profile-trigger ${activeSection === 'profile' ? 'active' : ''}`}
                  title={user.badgeTitle || t.navProfile}
                  onClick={() => setActiveSection('profile')}
                >
                  <span className="header-avatar-box">
                    {user.avatarUrl ? (
                      <img
                        src={user.avatarUrl}
                        alt={displayName}
                        className="header-avatar-img"
                      />
                    ) : (
                      <User size={14} strokeWidth={1.75} />
                    )}
                  </span>
                  <span className="header-profile-name">{displayName}</span>
                  <span className="header-profile-rating">{displayRating}</span>
                </button>

                <button
                  type="button"
                  className="header-icon-btn danger"
                  title={t.signOut}
                  aria-label={t.signOut}
                  onClick={() => void handleLogout()}
                >
                  <LogOut size={16} strokeWidth={1.75} />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="nav-auth-btn ghost"
                  onClick={() => openGuestAuth('login')}
                >
                  {t.signIn}
                </button>
                <button
                  type="button"
                  className="nav-auth-btn primary"
                  onClick={() => openGuestAuth('register')}
                >
                  {t.register}
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="app-shell">
        {/* System Notice Banner (e.g. Kicked from lobby or error) */}
        {systemNotice && (
          <div className="mp-system-notice-banner" role="alert">
            <div className="verify-email-banner-text">
              <AlertTriangle size={17} strokeWidth={1.75} />
              <span>{mapMultiplayerError(systemNotice.code, t)}</span>
            </div>
            <button
              type="button"
              className="modal-close-btn small"
              aria-label={t.modalCloseBtn}
              onClick={clearSystemNotice}
            >
              <X size={15} strokeWidth={1.75} />
            </button>
          </div>
        )}

        {/* Unverified Email Notice for Signed-In Users */}
        {user && !user.isEmailVerified && (
          <div
            className="verify-email-banner"
            role="region"
            aria-label="Email verification notice"
          >
            <div className="verify-email-banner-text">
              <AlertTriangle size={17} strokeWidth={1.75} />
              <span>
                {t.verifyBannerPrefix}
                <strong>{user.email}</strong>
                {t.verifyBannerSuffix}
              </span>
            </div>
            <button
              type="button"
              className="verify-email-banner-btn"
              onClick={() => {
                setVerifyModalEmail(user.email);
                setVerifyModalOpen(true);
              }}
            >
              <MailCheck size={15} strokeWidth={1.75} />
              <span>{t.verifyEmailBtn}</span>
            </button>
          </div>
        )}

        <main className="arena">
          {isLoading ? (
            <div className="clue-loading-card">
              <Loader2 size={24} strokeWidth={1.75} className="spin-icon" />
              <p className="font-mono">{t.loading}</p>
            </div>
          ) : !user ? (
            guestView === 'auth' ? (
              <AuthView
                initialTab={guestAuthTab}
                pendingLobbyCode={pendingLobbyCode}
                onBackHome={returnToLanding}
                onSuccess={() => setGuestView('landing')}
              />
            ) : (
              <LandingPage
                onStartRegister={() => openGuestAuth('register')}
                onStartLogin={() => openGuestAuth('login')}
                pendingLobbyCode={pendingLobbyCode}
              />
            )
          ) : (
            <>
              {activeSection === 'settings' && <SettingsPage />}

              {activeSection === 'leaderboard' && (
                <LeaderboardPage
                  onViewProfile={(id) => setViewingProfileUserId(id)}
                  onOpenAuth={(tab) => openGuestAuth(tab)}
                />
              )}

              {activeSection === 'multiplayer' &&
                lobby &&
                (lobby.status === 'WAITING' ? (
                  <MultiplayerLobby
                    onViewProfile={(id) => setViewingProfileUserId(id)}
                    onLeftLobby={() => setActiveSection('play')}
                  />
                ) : (
                  <MultiplayerGame
                    onViewProfile={(id) => setViewingProfileUserId(id)}
                    onLeftLobby={() => setActiveSection('play')}
                  />
                ))}

              {activeSection === 'profile' && <ProfilePage />}

              {/* Keep Solo Text & Image modes mounted so switching tabs preserves active rounds */}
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
          )}
        </main>
      </div>

      {/* Real-time Lobby Invite Toast */}
      {pendingInvite && user && (
        <div className="mp-invite-toast" role="alert" aria-live="polite">
          <div className="mp-invite-toast-header">
            <Bell size={17} strokeWidth={1.75} />
            <strong>{t.mpInviteReceivedTitle}</strong>
            <button
              type="button"
              className="modal-close-btn small"
              aria-label={t.mpInviteDismissBtn}
              onClick={dismissInvite}
            >
              <X size={15} strokeWidth={1.75} />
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

      {user && (
        <>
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
            isOpen={verifyModalOpen}
            initialTab="verify-email"
            initialEmail={verifyModalEmail}
            onClose={() => setVerifyModalOpen(false)}
          />
        </>
      )}
    </div>
  );
}

export default App;
