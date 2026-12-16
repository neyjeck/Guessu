import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Bell, Loader2, MailCheck, X } from 'lucide-react';
import { AuthModal, AuthTab, AuthView } from './components/AuthModal';
import { FriendsMenu } from './components/FriendsMenu';
import { MultiplayerGame } from './components/MultiplayerGame';
import { MultiplayerLobby } from './components/MultiplayerLobby';
import { Navbar } from './components/Navbar';
import {
  mapMultiplayerError,
  PlayTogetherModal,
} from './components/PlayTogetherModal';
import { UserProfileModal } from './components/UserProfileModal';
import { PackDropToast } from './components/cards/PackDropToast';
import { useAuth } from './context/AuthContext';
import { useInventory } from './context/InventoryContext';
import { useLanguage } from './context/LanguageContext';
import { useMultiplayer } from './context/MultiplayerContext';
import { CommentGamePage } from './pages/CommentGamePage';
import { ImageGameTest } from './pages/ImageGameTest';
import { InventoryPage } from './pages/InventoryPage';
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
  | 'inventory'
  | 'profile'
  | 'settings';

export type HueMode =
  | 'home'
  | 'text'
  | 'images'
  | 'openings'
  | 'comments'
  | 'multiplayer'
  | 'inventory'
  | 'leaderboard'
  | 'profile'
  | 'friends';

function resolveHueMode(
  isAuthenticated: boolean,
  activeSection: NavSection,
  friendsMenuOpen: boolean,
  playTogetherOpen: boolean,
): HueMode {
  if (!isAuthenticated) return 'home';
  if (friendsMenuOpen) return 'friends';
  if (playTogetherOpen) return 'multiplayer';
  switch (activeSection) {
    case 'image-game':
      return 'images';
    case 'opening-game':
      return 'openings';
    case 'comment-game':
      return 'comments';
    case 'multiplayer':
      return 'multiplayer';
    case 'inventory':
      return 'inventory';
    case 'leaderboard':
      return 'leaderboard';
    case 'profile':
    case 'settings':
      return 'profile';
    case 'play':
    default:
      return 'text';
  }
}

type GuestView = 'landing' | 'auth';

export function App() {
  const { user, isLoading, authError, clearAuthError, logout } = useAuth();
  const { totalPacks } = useInventory();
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

  const [activeSection, setActiveSection] = useState<NavSection>(() => {
    if (
      typeof window !== 'undefined' &&
      /^\/inventory\/?$/i.test(window.location.pathname)
    ) {
      return 'inventory';
    }
    return 'play';
  });
  const [guestView, setGuestView] = useState<GuestView>('landing');
  const [guestAuthTab, setGuestAuthTab] = useState<AuthTab>('login');
  const [liveStats, setLiveStats] = useState<UserGameStats | null>(null);

  // Modal used for authenticated email verification flow
  const [verifyModalOpen, setVerifyModalOpen] = useState(false);
  const [verifyModalEmail, setVerifyModalEmail] = useState<string>('');

  const [playTogetherOpen, setPlayTogetherOpen] = useState(false);
  const [friendsMenuOpen, setFriendsMenuOpen] = useState(false);
  const [navOverlayOpen, setNavOverlayOpen] = useState(false);
  const [viewingProfileUserId, setViewingProfileUserId] = useState<
    string | null
  >(null);

  const handleNavOverlayChange = useCallback((isOpen: boolean) => {
    setNavOverlayOpen(isOpen);
  }, []);

  // Keep `/inventory` URL cleanly synchronized with activeSection & browser Back/Forward
  const selectSection = useCallback((next: NavSection) => {
    setActiveSection(next);
    if (typeof window !== 'undefined') {
      const isInventoryPath = /^\/inventory\/?$/i.test(
        window.location.pathname,
      );
      if (next === 'inventory' && !isInventoryPath) {
        window.history.pushState({}, '', '/inventory');
      } else if (next !== 'inventory' && isInventoryPath) {
        window.history.pushState({}, '', '/');
      }
    }
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      if (/^\/inventory\/?$/i.test(window.location.pathname)) {
        setActiveSection('inventory');
      } else {
        setActiveSection((prev) => (prev === 'inventory' ? 'play' : prev));
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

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
    setNavOverlayOpen(false);
  };

  const displayRating = liveStats?.rating ?? user?.rating ?? 1000;
  const displayName = user?.nickname ?? user?.username ?? '';

  const isInActiveMpMatch =
    activeSection === 'multiplayer' &&
    lobby !== null &&
    lobby.status !== 'WAITING';
  const hasFullScreenModal =
    playTogetherOpen ||
    friendsMenuOpen ||
    Boolean(viewingProfileUserId) ||
    verifyModalOpen;
  const hasBlockingModal = hasFullScreenModal || navOverlayOpen;
  const hideMobileBottomNav = isInActiveMpMatch || hasFullScreenModal;
  const hasMobileBottomNav = Boolean(user && !hideMobileBottomNav);
  const isChatViewActive = Boolean(
    user &&
      (activeSection === 'play' ||
        (isInActiveMpMatch && lobby?.settings.mode === 'text')),
  );

  const hueMode = resolveHueMode(
    Boolean(user),
    activeSection,
    friendsMenuOpen,
    playTogetherOpen,
  );

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-hue-mode', hueMode);
    }
  }, [hueMode]);

  return (
    <div
      className={`app-root ${hasMobileBottomNav ? 'has-mobile-bottom-nav' : ''}`}
      data-hue-mode={hueMode}
    >
      <Navbar
        activeSection={activeSection}
        onSelectSection={selectSection}
        onBrandClick={() => {
          if (user) {
            selectSection('play');
          } else {
            returnToLanding();
          }
        }}
        onOpenPlayTogether={handleOpenPlayTogether}
        onOpenFriends={handleOpenFriends}
        onOpenGuestAuth={openGuestAuth}
        onLogout={handleLogout}
        displayName={displayName}
        displayRating={displayRating}
        friendsMenuOpen={friendsMenuOpen}
        incomingRequestCount={incomingRequestCount}
        totalPacks={totalPacks}
        lobbyCode={lobby?.code ?? null}
        hideMobileBottomNav={hideMobileBottomNav}
        onOverlayOpenChange={handleNavOverlayChange}
      />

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

              {activeSection === 'inventory' && <InventoryPage />}

              {activeSection === 'multiplayer' &&
                lobby &&
                (lobby.status === 'WAITING' ? (
                  <MultiplayerLobby
                    onViewProfile={(id) => setViewingProfileUserId(id)}
                    onLeftLobby={() => selectSection('play')}
                  />
                ) : (
                  <MultiplayerGame
                    isViewActive={
                      activeSection === 'multiplayer' && !hasBlockingModal
                    }
                    onViewProfile={(id) => setViewingProfileUserId(id)}
                    onLeftLobby={() => selectSection('play')}
                  />
                ))}

              {activeSection === 'profile' && (
                <ProfilePage
                  onOpenSettings={() => selectSection('settings')}
                  onOpenInventory={() => selectSection('inventory')}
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

      {/* Real-time Lobby Invite Toast */}
      {pendingInvite && user && (
        <div
          className="mp-invite-toast"
          data-hue-mode="multiplayer"
          role="alert"
          aria-live="polite"
        >
          <div className="mp-invite-toast-header">
            <span className="mp-invite-toast-icon" aria-hidden="true">
              <Bell size={15} strokeWidth={2} />
            </span>
            <strong>{t.mpInviteReceivedTitle}</strong>
            <button
              type="button"
              className="editorial-icon-close mp-invite-toast-close"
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
            <code className="mp-invite-toast-code">{pendingInvite.code}</code>)
          </p>
          <div className="mp-invite-toast-actions">
            <button
              type="button"
              className="btn-tactile btn-tactile-primary sm"
              onClick={() => void handleAcceptInviteToast()}
            >
              {t.mpInviteJoinBtn}
            </button>
            <button
              type="button"
              className="btn-tactile btn-tactile-secondary sm"
              onClick={dismissInvite}
            >
              {t.mpInviteDismissBtn}
            </button>
          </div>
        </div>
      )}

      {/* Non-Intrusive Pack Drop Toast */}
      {user && (
        <PackDropToast
          onNavigateInventory={() => selectSection('inventory')}
          offsetAboveInvite={Boolean(pendingInvite)}
        />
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
