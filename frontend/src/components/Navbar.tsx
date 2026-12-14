import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Disc3,
  Image as ImageIcon,
  Loader2,
  LogIn,
  LogOut,
  MessageSquareQuote,
  MessageSquareText,
  Package,
  Radio,
  Settings,
  Trophy,
  User,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { NavSection } from '../App';
import type { AuthTab } from './AuthModal';
import { GameLanguageSwitcher } from './GameLanguageSwitcher';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

type OpenMenu = 'none' | 'modes' | 'lang' | 'profile';
type SoloModeSection = 'play' | 'image-game' | 'opening-game' | 'comment-game';

interface NavbarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  onBrandClick: () => void;
  onOpenPlayTogether: () => void;
  onOpenFriends: () => void;
  onOpenGuestAuth: (tab: AuthTab) => void;
  onLogout: () => Promise<void> | void;
  displayName: string;
  displayRating: number;
  friendsMenuOpen: boolean;
  incomingRequestCount: number;
  totalPacks: number;
  lobbyCode: string | null;
  onOverlayOpenChange?: (isOpen: boolean) => void;
}

function isSoloSection(section: NavSection): section is SoloModeSection {
  return (
    section === 'play' ||
    section === 'image-game' ||
    section === 'opening-game' ||
    section === 'comment-game'
  );
}

export function Navbar({
  activeSection,
  onSelectSection,
  onBrandClick,
  onOpenPlayTogether,
  onOpenFriends,
  onOpenGuestAuth,
  onLogout,
  displayName,
  displayRating,
  friendsMenuOpen,
  incomingRequestCount,
  totalPacks,
  lobbyCode,
  onOverlayOpenChange,
}: NavbarProps) {
  const { user, isLoading } = useAuth();
  const { t } = useLanguage();

  const [openMenu, setOpenMenu] = useState<OpenMenu>('none');
  const [lastSoloSection, setLastSoloSection] =
    useState<SoloModeSection>('play');

  const modesWrapRef = useRef<HTMLDivElement | null>(null);
  const profileWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isSoloSection(activeSection)) {
      setLastSoloSection(activeSection);
    }
  }, [activeSection]);

  useEffect(() => {
    onOverlayOpenChange?.(openMenu !== 'none');
  }, [openMenu, onOverlayOpenChange]);

  // Close modes / profile popovers on outside click or Escape
  useEffect(() => {
    if (openMenu !== 'modes' && openMenu !== 'profile') return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        openMenu === 'modes' &&
        modesWrapRef.current &&
        !modesWrapRef.current.contains(target)
      ) {
        setOpenMenu('none');
      }
      if (
        openMenu === 'profile' &&
        profileWrapRef.current &&
        !profileWrapRef.current.contains(target)
      ) {
        setOpenMenu('none');
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu('none');
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

  const soloModes: Array<{
    id: SoloModeSection;
    label: string;
    shortLabel: string;
    icon: typeof MessageSquareText;
    badge?: string;
    badgeTitle?: string;
  }> = [
    {
      id: 'play',
      label: t.navPlay,
      shortLabel: t.navShortText,
      icon: MessageSquareText,
    },
    {
      id: 'image-game',
      label: t.navImageMode,
      shortLabel: t.navShortImages,
      icon: ImageIcon,
    },
    {
      id: 'opening-game',
      label: t.navOpenings,
      shortLabel: t.navShortOpenings,
      icon: Disc3,
    },
    {
      id: 'comment-game',
      label: t.navComments,
      shortLabel: t.navShortComments,
      icon: MessageSquareQuote,
      badge: t.cmLangPill,
      badgeTitle: t.cmLangTooltip,
    },
  ];

  const activeSoloMode =
    soloModes.find((m) => m.id === lastSoloSection) ?? soloModes[0];
  const isSoloActive = isSoloSection(activeSection);

  // Determine what the compact mobile pill (<768px) displays when on non-solo sections
  const getMobilePillMeta = () => {
    if (activeSection === 'multiplayer') {
      return {
        icon: lobbyCode ? Radio : Users,
        label: lobbyCode ? `${t.navLobby} ${lobbyCode}` : t.navPlayTogether,
        badge: undefined as string | undefined,
        isLive: Boolean(lobbyCode),
      };
    }
    if (activeSection === 'leaderboard') {
      return {
        icon: Trophy,
        label: t.navLeaderboard,
        badge: undefined as string | undefined,
        isLive: false,
      };
    }
    if (activeSection === 'inventory') {
      return {
        icon: Package,
        label: t.navInventory,
        badge: undefined as string | undefined,
        isLive: false,
      };
    }
    if (activeSection === 'profile') {
      return {
        icon: User,
        label: t.navProfile,
        badge: undefined as string | undefined,
        isLive: false,
      };
    }
    if (activeSection === 'settings') {
      return {
        icon: Settings,
        label: t.navSettings,
        badge: undefined as string | undefined,
        isLive: false,
      };
    }
    return {
      icon: activeSoloMode.icon,
      label: activeSoloMode.label,
      badge: activeSoloMode.badge,
      isLive: false,
    };
  };

  const mobilePill = getMobilePillMeta();
  const ActiveSoloIcon = activeSoloMode.icon;
  const MobilePillIcon = mobilePill.icon;

  const handleSelectNav = (section: NavSection) => {
    onSelectSection(section);
    setOpenMenu('none');
  };

  const handleSelectPlayTogether = () => {
    setOpenMenu('none');
    onOpenPlayTogether();
  };

  const handleSelectFriends = () => {
    setOpenMenu('none');
    onOpenFriends();
  };

  return (
    <header className="site-header">
      <div className="site-header-inner">
        {/* Left: Compact Brand */}
        <button
          type="button"
          className="editorial-brand-btn"
          onClick={() => {
            setOpenMenu('none');
            onBrandClick();
          }}
        >
          <span className="editorial-brand-mark" aria-hidden="true" />
          <span className="editorial-brand-wordmark">{t.brandTitle}</span>
        </button>

        {/* Center: Desktop Nav (>= 1024px) */}
        {user && (
          <nav className="editorial-nav" aria-label={t.navMainAria}>
            <div className="editorial-nav-group" role="group" aria-label={t.navSoloModesLabel}>
              {soloModes.map((mode) => {
                const Icon = mode.icon;
                const isActive = activeSection === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    className={`editorial-nav-link ${isActive ? 'active' : ''}`}
                    onClick={() => handleSelectNav(mode.id)}
                  >
                    <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
                    <span>{mode.label}</span>
                    {mode.badge && (
                      <span
                        className="cm-lang-pill xs font-mono"
                        title={mode.badgeTitle}
                      >
                        {mode.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <span className="editorial-nav-divider" aria-hidden="true" />

            <div className="editorial-nav-group" role="group" aria-label={t.navSocialRankedLabel}>
              <button
                type="button"
                className={`editorial-nav-link ${lobbyCode ? 'live-lobby' : ''} ${activeSection === 'multiplayer' ? 'active' : ''}`}
                onClick={handleSelectPlayTogether}
              >
                {lobbyCode ? (
                  <Radio size={14} strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Users size={14} strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>
                  {lobbyCode ? (
                    <>
                      {t.navLobby}{' '}
                      <span className="editorial-nav-code">{lobbyCode}</span>
                    </>
                  ) : (
                    t.navPlayTogether
                  )}
                </span>
              </button>

              <button
                type="button"
                className={`editorial-nav-link ${activeSection === 'leaderboard' ? 'active' : ''}`}
                onClick={() => handleSelectNav('leaderboard')}
              >
                <Trophy size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>{t.navLeaderboard}</span>
              </button>

              <button
                type="button"
                className={`editorial-nav-link ${activeSection === 'inventory' ? 'active' : ''}`}
                onClick={() => handleSelectNav('inventory')}
              >
                <Package size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>{t.navInventory}</span>
                {totalPacks > 0 && (
                  <span
                    className="editorial-nav-dot"
                    aria-label={`${totalPacks} ${t.invTotalPacksLabel}`}
                  >
                    {totalPacks > 99 ? '99+' : totalPacks}
                  </span>
                )}
              </button>
            </div>
          </nav>
        )}

        {/* Center: Compact Nav (< 1024px) — Active-mode dropdown pill + tablet inline links / mobile sheet */}
        {user && (
          <div className="editorial-nav-compact" ref={modesWrapRef}>
            <div className="nav-popover-wrap nav-mode-wrap">
              {/* Tablet pill (>= 768px & < 1024px) shows active solo mode */}
              <button
                type="button"
                className={`header-mode-pill tablet-mode-pill ${isSoloActive ? 'active' : ''} ${openMenu === 'modes' ? 'open' : ''}`}
                aria-label={t.navModesMenuAria}
                aria-haspopup="menu"
                aria-expanded={openMenu === 'modes'}
                onClick={() =>
                  setOpenMenu((prev) => (prev === 'modes' ? 'none' : 'modes'))
                }
              >
                <ActiveSoloIcon size={14} strokeWidth={1.75} aria-hidden="true" />
                <span className="header-mode-pill-label">
                  {activeSoloMode.label}
                </span>
                {activeSoloMode.badge && (
                  <span
                    className="cm-lang-pill xs font-mono"
                    title={activeSoloMode.badgeTitle}
                  >
                    {activeSoloMode.badge}
                  </span>
                )}
                <ChevronDown
                  size={12}
                  strokeWidth={2}
                  className={`nav-chevron ${openMenu === 'modes' ? 'rotated' : ''}`}
                  aria-hidden="true"
                />
              </button>

              {/* Mobile pill (< 768px) shows current active section and opens compact mobile sheet */}
              <button
                type="button"
                className={`header-mode-pill mobile-mode-pill ${mobilePill.isLive ? 'live-lobby' : ''} ${openMenu === 'modes' ? 'open' : ''}`}
                aria-label={t.navModesMenuAria}
                aria-haspopup="dialog"
                aria-expanded={openMenu === 'modes'}
                onClick={() =>
                  setOpenMenu((prev) => (prev === 'modes' ? 'none' : 'modes'))
                }
              >
                <MobilePillIcon
                  size={14}
                  strokeWidth={1.75}
                  className="mobile-mode-pill-icon"
                  aria-hidden="true"
                />
                <span className="header-mode-pill-label">{mobilePill.label}</span>
                {mobilePill.badge && (
                  <span className="cm-lang-pill xs font-mono">
                    {mobilePill.badge}
                  </span>
                )}
                {totalPacks > 0 && (
                  <span
                    className="mobile-pack-dot"
                    aria-label={`${totalPacks} ${t.invTotalPacksLabel}`}
                  />
                )}
                <ChevronDown
                  size={12}
                  strokeWidth={2}
                  className={`nav-chevron ${openMenu === 'modes' ? 'rotated' : ''}`}
                  aria-hidden="true"
                />
              </button>

              {/* Tablet Dropdown Popover (768px–1023px) */}
              {openMenu === 'modes' && (
                <div
                  className="header-dropdown-popover header-modes-popover"
                  role="menu"
                  aria-label={t.navSoloModesLabel}
                >
                  <div className="header-dropdown-section-label font-mono">
                    {t.navSoloModesLabel}
                  </div>
                  {soloModes.map((mode) => {
                    const Icon = mode.icon;
                    const isActive = activeSection === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        role="menuitem"
                        className={`header-dropdown-item ${isActive ? 'active' : ''}`}
                        onClick={() => handleSelectNav(mode.id)}
                      >
                        <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
                        <span className="header-dropdown-item-label">
                          {mode.label}
                        </span>
                        {mode.badge && (
                          <span className="cm-lang-pill xs font-mono">
                            {mode.badge}
                          </span>
                        )}
                        {isActive && (
                          <Check
                            size={13}
                            strokeWidth={2.2}
                            className="header-dropdown-check"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Compact Mobile Drawer / Sheet (< 768px) */}
              {openMenu === 'modes' && (
                <>
                  <div
                    className="mobile-nav-backdrop"
                    aria-hidden="true"
                    onClick={() => setOpenMenu('none')}
                  />
                  <div
                    className="mobile-nav-sheet"
                    role="dialog"
                    aria-modal="true"
                    aria-label={t.navMobileAria}
                  >
                    <div className="mobile-nav-sheet-head">
                      <span className="mobile-nav-sheet-title font-mono">
                        {t.navMainAria}
                      </span>
                      <button
                        type="button"
                        className="header-icon-btn sm"
                        aria-label={t.modalCloseBtn}
                        onClick={() => setOpenMenu('none')}
                      >
                        <X size={14} strokeWidth={1.75} />
                      </button>
                    </div>

                    <div className="mobile-nav-sheet-body">
                      <div className="header-dropdown-section-label font-mono">
                        {t.navSoloModesLabel}
                      </div>
                      <div className="mobile-nav-sheet-list">
                        {soloModes.map((mode) => {
                          const Icon = mode.icon;
                          const isActive = activeSection === mode.id;
                          return (
                            <button
                              key={mode.id}
                              type="button"
                              className={`mobile-nav-sheet-item ${isActive ? 'active' : ''}`}
                              onClick={() => handleSelectNav(mode.id)}
                            >
                              <Icon size={15} strokeWidth={1.75} aria-hidden="true" />
                              <span className="header-dropdown-item-label">
                                {mode.label}
                              </span>
                              {mode.badge && (
                                <span className="cm-lang-pill xs font-mono">
                                  {mode.badge}
                                </span>
                              )}
                              {isActive && (
                                <Check
                                  size={14}
                                  strokeWidth={2.2}
                                  className="header-dropdown-check"
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>

                      <div className="mobile-nav-sheet-divider" aria-hidden="true" />

                      <div className="header-dropdown-section-label font-mono">
                        {t.navSocialRankedLabel}
                      </div>
                      <div className="mobile-nav-sheet-list">
                        <button
                          type="button"
                          className={`mobile-nav-sheet-item ${lobbyCode ? 'live-lobby' : ''} ${activeSection === 'multiplayer' ? 'active' : ''}`}
                          onClick={handleSelectPlayTogether}
                        >
                          {lobbyCode ? (
                            <Radio size={15} strokeWidth={1.75} aria-hidden="true" />
                          ) : (
                            <Users size={15} strokeWidth={1.75} aria-hidden="true" />
                          )}
                          <span className="header-dropdown-item-label">
                            {lobbyCode ? (
                              <>
                                {t.navLobby}{' '}
                                <span className="editorial-nav-code">
                                  {lobbyCode}
                                </span>
                              </>
                            ) : (
                              t.navPlayTogether
                            )}
                          </span>
                          {activeSection === 'multiplayer' && (
                            <Check
                              size={14}
                              strokeWidth={2.2}
                              className="header-dropdown-check"
                              aria-hidden="true"
                            />
                          )}
                        </button>

                        <button
                          type="button"
                          className={`mobile-nav-sheet-item ${activeSection === 'leaderboard' ? 'active' : ''}`}
                          onClick={() => handleSelectNav('leaderboard')}
                        >
                          <Trophy size={15} strokeWidth={1.75} aria-hidden="true" />
                          <span className="header-dropdown-item-label">
                            {t.navLeaderboard}
                          </span>
                          {activeSection === 'leaderboard' && (
                            <Check
                              size={14}
                              strokeWidth={2.2}
                              className="header-dropdown-check"
                              aria-hidden="true"
                            />
                          )}
                        </button>

                        <button
                          type="button"
                          className={`mobile-nav-sheet-item ${activeSection === 'inventory' ? 'active' : ''}`}
                          onClick={() => handleSelectNav('inventory')}
                        >
                          <Package size={15} strokeWidth={1.75} aria-hidden="true" />
                          <span className="header-dropdown-item-label">
                            {t.navInventory}
                          </span>
                          {totalPacks > 0 && (
                            <span
                              className="editorial-nav-dot"
                              aria-label={`${totalPacks} ${t.invTotalPacksLabel}`}
                            >
                              {totalPacks > 99 ? '99+' : totalPacks}
                            </span>
                          )}
                          {activeSection === 'inventory' && (
                            <Check
                              size={14}
                              strokeWidth={2.2}
                              className="header-dropdown-check"
                              aria-hidden="true"
                            />
                          )}
                        </button>

                        <button
                          type="button"
                          className={`mobile-nav-sheet-item ${friendsMenuOpen ? 'active' : ''}`}
                          onClick={handleSelectFriends}
                        >
                          <UserCheck size={15} strokeWidth={1.75} aria-hidden="true" />
                          <span className="header-dropdown-item-label">
                            {t.navFriends}
                          </span>
                          {incomingRequestCount > 0 && (
                            <span
                              className="editorial-nav-dot"
                              aria-label={`${incomingRequestCount} ${t.pendingRequestsAria}`}
                            >
                              {incomingRequestCount}
                            </span>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Inline Play Together + Leaderboard on Tablet (768px–1023px) */}
            <span
              className="editorial-nav-divider tablet-inline-only"
              aria-hidden="true"
            />
            <div className="tablet-inline-nav">
              <button
                type="button"
                className={`editorial-nav-link ${lobbyCode ? 'live-lobby' : ''} ${activeSection === 'multiplayer' ? 'active' : ''}`}
                onClick={handleSelectPlayTogether}
              >
                {lobbyCode ? (
                  <Radio size={14} strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Users size={14} strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>
                  {lobbyCode ? (
                    <>
                      {t.navLobby}{' '}
                      <span className="editorial-nav-code">{lobbyCode}</span>
                    </>
                  ) : (
                    t.navPlayTogether
                  )}
                </span>
              </button>

              <button
                type="button"
                className={`editorial-nav-link ${activeSection === 'leaderboard' ? 'active' : ''}`}
                onClick={() => handleSelectNav('leaderboard')}
              >
                <Trophy size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>{t.navLeaderboard}</span>
              </button>

              <button
                type="button"
                className={`editorial-nav-link ${activeSection === 'inventory' ? 'active' : ''}`}
                onClick={() => handleSelectNav('inventory')}
              >
                <Package size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>{t.navInventory}</span>
                {totalPacks > 0 && (
                  <span
                    className="editorial-nav-dot"
                    aria-label={`${totalPacks} ${t.invTotalPacksLabel}`}
                  >
                    {totalPacks > 99 ? '99+' : totalPacks}
                  </span>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Right: Decluttered Utility Cluster */}
        <div className="site-header-right">
          {isLoading ? (
            <>
              <GameLanguageSwitcher
                open={openMenu === 'lang'}
                onOpenChange={(next) => setOpenMenu(next ? 'lang' : 'none')}
              />
              <span className="lang-sync-indicator">
                <Loader2 size={14} className="spin-icon" />
              </span>
            </>
          ) : user ? (
            <>
              {/* 1. Compact Friends / Social icon button with badge + tooltip */}
              <button
                type="button"
                className={`header-icon-btn header-friends-btn ${friendsMenuOpen ? 'active' : ''}`}
                title={t.navFriends}
                aria-label={
                  incomingRequestCount > 0
                    ? `${t.navFriends} (${incomingRequestCount} ${t.pendingRequestsAria})`
                    : t.navFriends
                }
                onClick={handleSelectFriends}
              >
                <UserCheck size={15} strokeWidth={1.75} aria-hidden="true" />
                {incomingRequestCount > 0 && (
                  <span className="header-icon-badge" aria-hidden="true">
                    {incomingRequestCount > 9 ? '9+' : incomingRequestCount}
                  </span>
                )}
              </button>

              {/* 2. Compact Language dropdown pill (UA ▾) */}
              <GameLanguageSwitcher
                open={openMenu === 'lang'}
                onOpenChange={(next) => setOpenMenu(next ? 'lang' : 'none')}
              />

              {/* 3. Interactive Profile pill (avatar + nickname + rating + chevron ▾) */}
              <div className="nav-popover-wrap" ref={profileWrapRef}>
                <button
                  type="button"
                  className={`header-profile-trigger ${
                    activeSection === 'profile' ||
                    activeSection === 'settings' ||
                    openMenu === 'profile'
                      ? 'active'
                      : ''
                  }`}
                  aria-label={t.navAccountMenuAria}
                  aria-haspopup="menu"
                  aria-expanded={openMenu === 'profile'}
                  title={`${displayName} (${displayRating})`}
                  onClick={() =>
                    setOpenMenu((prev) =>
                      prev === 'profile' ? 'none' : 'profile',
                    )
                  }
                >
                  <span className="header-avatar-box">
                    {user.avatarUrl ? (
                      <img
                        src={user.avatarUrl}
                        alt={displayName}
                        className="header-avatar-img"
                      />
                    ) : (
                      <User size={13} strokeWidth={1.75} aria-hidden="true" />
                    )}
                  </span>
                  <span className="header-profile-name">{displayName}</span>
                  <span className="header-profile-rating">{displayRating}</span>
                  <ChevronDown
                    size={12}
                    strokeWidth={2}
                    className={`nav-chevron ${openMenu === 'profile' ? 'rotated' : ''}`}
                    aria-hidden="true"
                  />
                </button>

                {openMenu === 'profile' && (
                  <div
                    className="header-dropdown-popover header-profile-popover"
                    role="menu"
                    aria-label={t.navAccountMenuAria}
                  >
                    <div className="header-profile-popover-head">
                      <strong className="header-profile-popover-name">
                        {displayName}
                      </strong>
                      <span className="header-profile-popover-rating font-mono">
                        {displayRating} MMR
                      </span>
                    </div>

                    <button
                      type="button"
                      role="menuitem"
                      className={`header-dropdown-item ${activeSection === 'profile' ? 'active' : ''}`}
                      onClick={() => handleSelectNav('profile')}
                    >
                      <User size={14} strokeWidth={1.75} aria-hidden="true" />
                      <span className="header-dropdown-item-label">
                        {t.navProfile}
                      </span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      className={`header-dropdown-item ${activeSection === 'settings' ? 'active' : ''}`}
                      onClick={() => handleSelectNav('settings')}
                    >
                      <Settings size={14} strokeWidth={1.75} aria-hidden="true" />
                      <span className="header-dropdown-item-label">
                        {t.navSettings}
                      </span>
                    </button>

                    <div className="header-dropdown-divider" aria-hidden="true" />

                    <button
                      type="button"
                      role="menuitem"
                      className="header-dropdown-item danger"
                      onClick={() => {
                        setOpenMenu('none');
                        void onLogout();
                      }}
                    >
                      <LogOut size={14} strokeWidth={1.75} aria-hidden="true" />
                      <span className="header-dropdown-item-label">
                        {t.signOut}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <GameLanguageSwitcher
                open={openMenu === 'lang'}
                onOpenChange={(next) => setOpenMenu(next ? 'lang' : 'none')}
              />
              <button
                type="button"
                className="nav-auth-btn ghost guest-login-btn"
                onClick={() => {
                  setOpenMenu('none');
                  onOpenGuestAuth('login');
                }}
              >
                <LogIn
                  size={14}
                  strokeWidth={1.75}
                  className="guest-login-icon"
                />
                <span>{t.signIn}</span>
              </button>
              <button
                type="button"
                className="nav-auth-btn primary guest-register-btn"
                onClick={() => {
                  setOpenMenu('none');
                  onOpenGuestAuth('register');
                }}
              >
                {t.register}
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
