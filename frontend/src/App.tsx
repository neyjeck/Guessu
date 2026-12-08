import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Disc3,
  Image as ImageIcon,
  Loader2,
  LogIn,
  LogOut,
  MailCheck,
  MessageSquareQuote,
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
import { CommentGamePage } from './pages/CommentGamePage';
import { ImageGameTest } from './pages/ImageGameTest';
import { LandingPage } from './pages/LandingPage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { OpeningGamePage } from './pages/OpeningGamePage';
import { ProfilePage } from './pages/ProfilePage';
import { SettingsPage } from './pages/SettingsPage';
import { SoloGameTest, UserGameStats } from './pages/SoloGameTest';

export type NavSection =
  | 'play'
  | 'image-game'
  | 'opening-game'
  | 'comment-game'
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
  const [mobileAccountMenuOpen, setMobileAccountMenuOpen] = useState(false);
  const [viewingProfileUserId, setViewingProfileUserId] = useState<
    string | null
  >(null);
  const mobileAccountMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!mobileAccountMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        mobileAccountMenuRef.current &&
        !mobileAccountMenuRef.current.contains(event.target as Node)
      ) {
        setMobileAccountMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileAccountMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileAccountMenuOpen]);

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
    setMobileAccountMenuOpen(false);
  };

  const displayRating = liveStats?.rating ?? user?.rating ?? 1000;
  const displayName = user?.nickname ?? user?.username ?? '';

  const isInActiveMpMatch =
    activeSection === 'multiplayer' &&
    lobby !== null &&
    lobby.status !== 'WAITING';
  const hasBlockingModal =
    playTogetherOpen ||
    friendsMenuOpen ||
    Boolean(viewingProfileUserId) ||
    verifyModalOpen ||
    mobileAccountMenuOpen;
  const showMobileBottomNav = Boolean(
    user && !isInActiveMpMatch && !hasBlockingModal,
  );
  const isChatViewActive = Boolean(
    user &&
      (activeSection === 'play' ||
        (isInActiveMpMatch && lobby?.settings.mode === 'text')),
  );

  return (
    <div
      className={`app-root ${showMobileBottomNav ? 'has-mobile-bottom-nav' : ''}`}
    >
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
          </button>

          {user && (
            <nav className="editorial-nav" aria-label={t.navMainAria}>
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
                className={`editorial-nav-link ${activeSection === 'opening-game' ? 'active' : ''}`}
                onClick={() => setActiveSection('opening-game')}
              >
                <Disc3 size={15} strokeWidth={1.75} />
                <span>{t.navOpenings}</span>
              </button>
              <button
                type="button"
                className={`editorial-nav-link ${activeSection === 'comment-game' ? 'active' : ''}`}
                onClick={() => setActiveSection('comment-game')}
              >
                <MessageSquareQuote size={15} strokeWidth={1.75} />
                <span>{t.navComments}</span>
                <span
                  className="cm-lang-pill xs font-mono"
                  title={t.cmLangTooltip}
                >
                  {t.cmLangPill}
                </span>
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
                    aria-label={`${incomingRequestCount} ${t.pendingRequestsAria}`}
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
                  className={`header-icon-btn desktop-only-control ${activeSection === 'settings' ? 'active' : ''}`}
                  title={t.navSettings}
                  aria-label={t.navSettings}
                  onClick={() => setActiveSection('settings')}
                >
                  <Settings size={16} strokeWidth={1.75} />
                </button>

                <button
                  type="button"
                  className={`header-profile-trigger desktop-only-control ${activeSection === 'profile' ? 'active' : ''}`}
                  title={t.navProfile}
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
                  className="header-icon-btn danger desktop-only-control"
                  title={t.signOut}
                  aria-label={t.signOut}
                  onClick={() => void handleLogout()}
                >
                  <LogOut size={16} strokeWidth={1.75} />
                </button>

                {/* Compact Mobile Profile Avatar Trigger + Account Menu */}
                <div
                  className="mobile-account-menu-wrap"
                  ref={mobileAccountMenuRef}
                >
                  <button
                    type="button"
                    className={`mobile-avatar-trigger ${
                      activeSection === 'profile' ||
                      activeSection === 'settings' ||
                      mobileAccountMenuOpen
                        ? 'active'
                        : ''
                    }`}
                    aria-label={t.navProfile}
                    aria-expanded={mobileAccountMenuOpen}
                    aria-haspopup="menu"
                    onClick={() => setMobileAccountMenuOpen((prev) => !prev)}
                  >
                    <span className="header-avatar-box">
                      {user.avatarUrl ? (
                        <img
                          src={user.avatarUrl}
                          alt={displayName}
                          className="header-avatar-img"
                        />
                      ) : (
                        <User size={15} strokeWidth={1.75} />
                      )}
                    </span>
                  </button>

                  {mobileAccountMenuOpen && (
                    <div
                      className="mobile-account-popover"
                      role="menu"
                      aria-label={t.navProfile}
                    >
                      <div className="mobile-account-popover-head">
                        <strong className="mobile-account-popover-name">
                          {displayName}
                        </strong>
                        <span className="mobile-account-popover-rating font-mono">
                          {displayRating} MMR
                        </span>
                      </div>
                      <button
                        type="button"
                        role="menuitem"
                        className={`mobile-account-menu-item ${activeSection === 'profile' ? 'active' : ''}`}
                        onClick={() => {
                          setActiveSection('profile');
                          setMobileAccountMenuOpen(false);
                        }}
                      >
                        <User size={15} strokeWidth={1.75} />
                        <span>{t.navProfile}</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className={`mobile-account-menu-item ${activeSection === 'settings' ? 'active' : ''}`}
                        onClick={() => {
                          setActiveSection('settings');
                          setMobileAccountMenuOpen(false);
                        }}
                      >
                        <Settings size={15} strokeWidth={1.75} />
                        <span>{t.navSettings}</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="mobile-account-menu-item danger"
                        onClick={() => void handleLogout()}
                      >
                        <LogOut size={15} strokeWidth={1.75} />
                        <span>{t.signOut}</span>
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="nav-auth-btn ghost guest-login-btn"
                  onClick={() => openGuestAuth('login')}
                >
                  <LogIn
                    size={15}
                    strokeWidth={1.75}
                    className="guest-login-icon"
                  />
                  <span>{t.signIn}</span>
                </button>
                <button
                  type="button"
                  className="nav-auth-btn primary guest-register-btn"
                  onClick={() => openGuestAuth('register')}
                >
                  {t.register}
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <div
        className={`app-shell ${isChatViewActive ? 'app-shell-chat-active' : ''}`}
      >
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
            aria-label={t.verifyNoticeAria}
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
                    isViewActive={
                      activeSection === 'multiplayer' && !hasBlockingModal
                    }
                    onViewProfile={(id) => setViewingProfileUserId(id)}
                    onLeftLobby={() => setActiveSection('play')}
                  />
                ))}

              {activeSection === 'profile' && (
                <ProfilePage
                  onOpenSettings={() => setActiveSection('settings')}
                  onLogout={() => void handleLogout()}
                />
              )}

              {/* Keep Solo Text & Image modes mounted so switching tabs preserves active rounds */}
              <div
                style={{
                  display: activeSection === 'play' ? 'block' : 'none',
                }}
              >
                <SoloGameTest
                  isViewActive={activeSection === 'play' && !hasBlockingModal}
                  onStatsUpdate={(stats) => setLiveStats(stats)}
                />
              </div>
              <div
                style={{
                  display: activeSection === 'image-game' ? 'block' : 'none',
                }}
              >
                <ImageGameTest
                  isViewActive={
                    activeSection === 'image-game' && !hasBlockingModal
                  }
                  onStatsUpdate={(stats) => setLiveStats(stats)}
                />
              </div>
              <div
                style={{
                  display: activeSection === 'opening-game' ? 'block' : 'none',
                }}
              >
                <OpeningGamePage
                  isViewActive={
                    activeSection === 'opening-game' && !hasBlockingModal
                  }
                  onStatsUpdate={(stats) => setLiveStats(stats)}
                />
              </div>
              <div
                style={{
                  display: activeSection === 'comment-game' ? 'block' : 'none',
                }}
              >
                <CommentGamePage
                  isViewActive={
                    activeSection === 'comment-game' && !hasBlockingModal
                  }
                  onStatsUpdate={(stats) => setLiveStats(stats)}
                />
              </div>
            </>
          )}
        </main>
      </div>

      {/* Fixed Mobile Bottom Navigation Bar (authenticated users, < 768px) */}
      {showMobileBottomNav && (
        <nav
          className="mobile-bottom-nav"
          aria-label={t.navMobileAria}
        >
          <button
            type="button"
            className={`mobile-bottom-nav-btn ${activeSection === 'play' && !friendsMenuOpen && !playTogetherOpen ? 'active' : ''}`}
            onClick={() => setActiveSection('play')}
          >
            <MessageSquareText size={18} strokeWidth={1.75} />
            <span>{t.navShortText}</span>
          </button>

          <button
            type="button"
            className={`mobile-bottom-nav-btn ${activeSection === 'image-game' && !friendsMenuOpen && !playTogetherOpen ? 'active' : ''}`}
            onClick={() => setActiveSection('image-game')}
          >
            <ImageIcon size={18} strokeWidth={1.75} />
            <span>{t.navShortImages}</span>
          </button>

          <button
            type="button"
            className={`mobile-bottom-nav-btn ${activeSection === 'opening-game' && !friendsMenuOpen && !playTogetherOpen ? 'active' : ''}`}
            onClick={() => setActiveSection('opening-game')}
          >
            <Disc3 size={18} strokeWidth={1.75} />
            <span>{t.navShortOpenings}</span>
          </button>

          <button
            type="button"
            className={`mobile-bottom-nav-btn ${activeSection === 'comment-game' && !friendsMenuOpen && !playTogetherOpen ? 'active' : ''}`}
            onClick={() => setActiveSection('comment-game')}
          >
            <MessageSquareQuote size={18} strokeWidth={1.75} />
            <span>{t.navShortComments}</span>
          </button>

          <button
            type="button"
            className={`mobile-bottom-nav-btn ${lobby ? 'live-lobby' : ''} ${activeSection === 'multiplayer' || playTogetherOpen ? 'active' : ''}`}
            onClick={handleOpenPlayTogether}
          >
            <span className="mobile-nav-icon-wrap">
              {lobby ? (
                <Radio size={18} strokeWidth={1.75} />
              ) : (
                <Users size={18} strokeWidth={1.75} />
              )}
              {lobby && <span className="mobile-nav-live-dot" aria-hidden="true" />}
            </span>
            <span>{t.navShortParty}</span>
          </button>

          <button
            type="button"
            className={`mobile-bottom-nav-btn ${activeSection === 'leaderboard' && !friendsMenuOpen && !playTogetherOpen ? 'active' : ''}`}
            onClick={() => setActiveSection('leaderboard')}
          >
            <Trophy size={18} strokeWidth={1.75} />
            <span>{t.navShortTop100}</span>
          </button>

          <button
            type="button"
            className={`mobile-bottom-nav-btn ${friendsMenuOpen ? 'active' : ''}`}
            onClick={handleOpenFriends}
          >
            <span className="mobile-nav-icon-wrap">
              <UserCheck size={18} strokeWidth={1.75} />
              {incomingRequestCount > 0 && (
                <span
                  className="mobile-nav-badge-dot"
                  aria-label={`${incomingRequestCount} ${t.pendingRequestsAria}`}
                />
              )}
            </span>
            <span>{t.navShortFriends}</span>
          </button>
        </nav>
      )}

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
            {pendingInvite.mode === 'image'
              ? t.mpModeImage
              : pendingInvite.mode === 'opening'
                ? t.mpModeOpening
                : pendingInvite.mode === 'comments'
                  ? t.mpModeComments
                  : t.mpModeText}
            ,{' '}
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
