import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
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
import type { HueMode, NavSection } from '../App';
import type { AuthTab } from './AuthModal';
import { GameLanguageSwitcher } from './GameLanguageSwitcher';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { getRatingTier, getTierLabel } from '../utils/rating';

type OpenMenu = 'none' | 'modes' | 'profile';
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
  hideMobileBottomNav?: boolean;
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
  hideMobileBottomNav = false,
  onOverlayOpenChange,
}: NavbarProps) {
  const { user, isLoading } = useAuth();
  const { t } = useLanguage();

  const [openMenu, setOpenMenu] = useState<OpenMenu>('none');
  const [lastSoloSection, setLastSoloSection] =
    useState<SoloModeSection>('play');

  const profileWrapRef = useRef<HTMLDivElement | null>(null);
  const modeSheetRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isSoloSection(activeSection)) {
      setLastSoloSection(activeSection);
    }
  }, [activeSection]);

  useEffect(() => {
    if (hideMobileBottomNav && openMenu === 'modes') {
      setOpenMenu('none');
    }
  }, [hideMobileBottomNav, openMenu]);

  useEffect(() => {
    onOverlayOpenChange?.(openMenu !== 'none');
  }, [openMenu, onOverlayOpenChange]);

  // Close popovers on outside click or Escape
  useEffect(() => {
    if (openMenu === 'none') return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        openMenu === 'profile' &&
        profileWrapRef.current &&
        !profileWrapRef.current.contains(target)
      ) {
        setOpenMenu('none');
      }
      if (
        openMenu === 'modes' &&
        modeSheetRef.current &&
        !modeSheetRef.current.contains(target)
      ) {
        const trigger = (target as HTMLElement | null)?.closest?.(
          '[data-modes-trigger="true"]',
        );
        if (!trigger) {
          setOpenMenu('none');
        }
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
    hueMode: HueMode;
    label: string;
    shortLabel: string;
    icon: typeof MessageSquareText;
    badge?: string;
    badgeTitle?: string;
  }> = [
    {
      id: 'play',
      hueMode: 'text',
      label: t.navPlay,
      shortLabel: t.navShortText,
      icon: MessageSquareText,
    },
    {
      id: 'image-game',
      hueMode: 'images',
      label: t.navImageMode,
      shortLabel: t.navShortImages,
      icon: ImageIcon,
    },
    {
      id: 'opening-game',
      hueMode: 'openings',
      label: t.navOpenings,
      shortLabel: t.navShortOpenings,
      icon: Disc3,
    },
    {
      id: 'comment-game',
      hueMode: 'comments',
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
  const ActiveSoloIcon = activeSoloMode.icon;

  const userTier = getRatingTier(displayRating);
  const userTierClass = `tier-${userTier.toLowerCase()}`;
  const userTierLabel = getTierLabel(userTier, t);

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

  const showBottomBar = Boolean(user && !hideMobileBottomNav);

  return (
    <>
      <header className="site-header">
        <div className="site-header-inner">
          {/* Left: Bold Geometric Guessu Wordmark + Tilted Kinetic Emblem */}
          <button
            type="button"
            className="kinetic-brand-btn"
            onClick={() => {
              setOpenMenu('none');
              onBrandClick();
            }}
          >
            <span className="guessu-emblem" aria-hidden="true">
              <span className="guessu-emblem-glyph">G</span>
            </span>
            <span className="kinetic-brand-wordmark">{t.brandTitle}</span>
          </button>

          {/* Center: Desktop Horizontal Game-Mode Navigation (>= 1024px) */}
          {user && (
            <nav className="kinetic-desktop-nav" aria-label={t.navMainAria}>
              <div
                className="kinetic-nav-group"
                role="group"
                aria-label={t.navSoloModesLabel}
              >
                {soloModes.map((mode) => {
                  const Icon = mode.icon;
                  const isActive = activeSection === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      data-hue-mode={mode.hueMode}
                      className={`kinetic-nav-item ${isActive ? 'active' : ''}`}
                      onClick={() => handleSelectNav(mode.id)}
                    >
                      <Icon
                        size={15}
                        strokeWidth={2}
                        className="kinetic-nav-icon"
                        aria-hidden="true"
                      />
                      <span className="kinetic-nav-label-full">
                        {mode.label}
                      </span>
                      <span className="kinetic-nav-label-short">
                        {mode.shortLabel}
                      </span>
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

              <span className="kinetic-nav-divider" aria-hidden="true" />

              <div
                className="kinetic-nav-group"
                role="group"
                aria-label={t.navSocialRankedLabel}
              >
                <button
                  type="button"
                  data-hue-mode="multiplayer"
                  className={`kinetic-nav-item ${lobbyCode ? 'live-lobby' : ''} ${activeSection === 'multiplayer' ? 'active' : ''}`}
                  onClick={handleSelectPlayTogether}
                >
                  {lobbyCode ? (
                    <Radio
                      size={15}
                      strokeWidth={2}
                      className="kinetic-nav-icon"
                      aria-hidden="true"
                    />
                  ) : (
                    <Users
                      size={15}
                      strokeWidth={2}
                      className="kinetic-nav-icon"
                      aria-hidden="true"
                    />
                  )}
                  <span className="kinetic-nav-label-full">
                    {lobbyCode ? (
                      <>
                        {t.navLobby}{' '}
                        <span className="kinetic-nav-code">{lobbyCode}</span>
                      </>
                    ) : (
                      t.navPlayTogether
                    )}
                  </span>
                  <span className="kinetic-nav-label-short">
                    {lobbyCode ? (
                      <span className="kinetic-nav-code">{lobbyCode}</span>
                    ) : (
                      t.navShortParty
                    )}
                  </span>
                </button>

                <button
                  type="button"
                  data-hue-mode="leaderboard"
                  className={`kinetic-nav-item ${activeSection === 'leaderboard' ? 'active' : ''}`}
                  onClick={() => handleSelectNav('leaderboard')}
                >
                  <Trophy
                    size={15}
                    strokeWidth={2}
                    className="kinetic-nav-icon"
                    aria-hidden="true"
                  />
                  <span className="kinetic-nav-label-full">
                    {t.navLeaderboard}
                  </span>
                  <span className="kinetic-nav-label-short">
                    {t.navShortTop100}
                  </span>
                </button>

                <button
                  type="button"
                  data-hue-mode="inventory"
                  className={`kinetic-nav-item ${activeSection === 'inventory' ? 'active' : ''}`}
                  onClick={() => handleSelectNav('inventory')}
                >
                  <Package
                    size={15}
                    strokeWidth={2}
                    className="kinetic-nav-icon"
                    aria-hidden="true"
                  />
                  <span className="kinetic-nav-label-full">
                    {t.navInventory}
                  </span>
                  <span className="kinetic-nav-label-short">
                    {t.navShortInventory}
                  </span>
                  {totalPacks > 0 && (
                    <span
                      className="kinetic-nav-badge"
                      aria-label={`${totalPacks} ${t.invTotalPacksLabel}`}
                    >
                      {totalPacks > 99 ? '99+' : totalPacks}
                    </span>
                  )}
                </button>
              </div>
            </nav>
          )}

          {/* Right: Single Compact UA·EN·RU Switcher + Utility & Rich Mini User Pill */}
          <div className="site-header-right">
            {isLoading ? (
              <>
                <GameLanguageSwitcher />
                <span className="lang-sync-indicator">
                  <Loader2 size={15} className="spin-icon" />
                </span>
              </>
            ) : user ? (
              <>
                {/* Desktop: Friends icon button with incoming requests badge */}
                <button
                  type="button"
                  data-hue-mode="friends"
                  className={`header-icon-btn header-desktop-friends-btn ${friendsMenuOpen ? 'active' : ''}`}
                  title={t.navFriends}
                  aria-label={
                    incomingRequestCount > 0
                      ? `${t.navFriends} (${incomingRequestCount} ${t.pendingRequestsAria})`
                      : t.navFriends
                  }
                  onClick={handleSelectFriends}
                >
                  <UserCheck size={16} strokeWidth={1.9} aria-hidden="true" />
                  {incomingRequestCount > 0 && (
                    <span className="header-icon-badge" aria-hidden="true">
                      {incomingRequestCount > 9 ? '9+' : incomingRequestCount}
                    </span>
                  )}
                </button>

                {/* Strictly ONE UA · EN · RU segmented language switcher across all viewports */}
                <GameLanguageSwitcher />

                {/* Mobile & Tablet (< 1024px): Quick Inventory badge button in top bar */}
                <button
                  type="button"
                  data-hue-mode="inventory"
                  className={`header-icon-btn header-mobile-inventory-btn ${activeSection === 'inventory' ? 'active' : ''}`}
                  title={t.navInventory}
                  aria-label={
                    totalPacks > 0
                      ? `${t.navInventory} (${totalPacks} ${t.invTotalPacksLabel})`
                      : t.navInventory
                  }
                  onClick={() => handleSelectNav('inventory')}
                >
                  <Package size={16} strokeWidth={1.9} aria-hidden="true" />
                  {totalPacks > 0 && (
                    <span className="header-icon-badge" aria-hidden="true">
                      {totalPacks > 99 ? '99+' : totalPacks}
                    </span>
                  )}
                </button>

                {/* Rich Mini User Pill (Avatar with thin rank border + Username + Tabular Rating + Popover) */}
                <div className="nav-popover-wrap" ref={profileWrapRef}>
                  <button
                    type="button"
                    className={`kinetic-user-pill ${
                      activeSection === 'profile' ||
                      activeSection === 'settings' ||
                      openMenu === 'profile'
                        ? 'active'
                        : ''
                    }`}
                    aria-label={t.navAccountMenuAria}
                    aria-haspopup="menu"
                    aria-expanded={openMenu === 'profile'}
                    title={`${displayName} · ${displayRating} MMR (${userTierLabel})`}
                    onClick={() =>
                      setOpenMenu((prev) =>
                        prev === 'profile' ? 'none' : 'profile',
                      )
                    }
                  >
                    <span className={`kinetic-avatar-frame ${userTierClass}`}>
                      {user.avatarUrl ? (
                        <img
                          src={user.avatarUrl}
                          alt={displayName}
                          className="kinetic-avatar-img"
                        />
                      ) : (
                        <User size={14} strokeWidth={2} aria-hidden="true" />
                      )}
                    </span>
                    <span className="kinetic-user-name">{displayName}</span>
                    <span className="kinetic-user-rating font-mono">
                      {displayRating}
                    </span>
                    <ChevronDown
                      size={13}
                      strokeWidth={2.2}
                      className={`nav-chevron kinetic-user-chevron ${openMenu === 'profile' ? 'rotated' : ''}`}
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
                        <div className="header-profile-popover-meta">
                          <span className="header-profile-popover-rating font-mono">
                            {displayRating} MMR
                          </span>
                          <span
                            className={`header-profile-tier-chip font-mono ${userTierClass}`}
                          >
                            {userTierLabel}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        role="menuitem"
                        className={`header-dropdown-item ${activeSection === 'profile' ? 'active' : ''}`}
                        onClick={() => handleSelectNav('profile')}
                      >
                        <User size={15} strokeWidth={1.85} aria-hidden="true" />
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
                        <Settings
                          size={15}
                          strokeWidth={1.85}
                          aria-hidden="true"
                        />
                        <span className="header-dropdown-item-label">
                          {t.navSettings}
                        </span>
                      </button>

                      <div
                        className="header-dropdown-divider"
                        aria-hidden="true"
                      />

                      <button
                        type="button"
                        role="menuitem"
                        className="header-dropdown-item danger"
                        onClick={() => {
                          setOpenMenu('none');
                          void onLogout();
                        }}
                      >
                        <LogOut
                          size={15}
                          strokeWidth={1.85}
                          aria-hidden="true"
                        />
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
                <GameLanguageSwitcher />
                <button
                  type="button"
                  className="btn-tactile btn-tactile-ghost sm guest-login-btn"
                  onClick={() => {
                    setOpenMenu('none');
                    onOpenGuestAuth('login');
                  }}
                >
                  <LogIn
                    size={14}
                    strokeWidth={2}
                    className="guest-login-icon"
                    aria-hidden="true"
                  />
                  <span>{t.signIn}</span>
                </button>
                <button
                  type="button"
                  className="btn-tactile btn-tactile-primary sm guest-register-btn"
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

      {/* Mobile & Tablet (< 1024px): Tactile Solo Mode Picker Sheet anchored above bottom nav */}
      {showBottomBar && openMenu === 'modes' && (
        <>
          <div
            className="mobile-modes-backdrop"
            aria-hidden="true"
            onClick={() => setOpenMenu('none')}
          />
          <div
            ref={modeSheetRef}
            className="mobile-modes-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={t.navSoloModesLabel}
          >
            <div className="mobile-modes-sheet-head">
              <span className="mobile-modes-sheet-title font-mono">
                {t.navSoloModesLabel}
              </span>
              <button
                type="button"
                className="header-icon-btn sm"
                aria-label={t.modalCloseBtn}
                onClick={() => setOpenMenu('none')}
              >
                <X size={14} strokeWidth={2} />
              </button>
            </div>
            <div className="mobile-modes-grid">
              {soloModes.map((mode) => {
                const Icon = mode.icon;
                const isActive = activeSection === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    data-hue-mode={mode.hueMode}
                    className={`mobile-mode-tile ${isActive ? 'active' : ''}`}
                    onClick={() => handleSelectNav(mode.id)}
                  >
                    <span className="mobile-mode-tile-top">
                      <span className="mobile-mode-tile-icon">
                        <Icon size={17} strokeWidth={2} aria-hidden="true" />
                      </span>
                      {mode.badge && (
                        <span className="cm-lang-pill xs font-mono">
                          {mode.badge}
                        </span>
                      )}
                      {isActive && (
                        <Check
                          size={14}
                          strokeWidth={2.4}
                          className="mobile-mode-tile-check"
                          aria-hidden="true"
                        />
                      )}
                    </span>
                    <span className="mobile-mode-tile-label">{mode.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* Mobile & Tablet (< 1024px): Tactile Fixed Bottom Navigation Bar */}
      {showBottomBar && (
        <nav
          className="kinetic-bottom-nav"
          aria-label={t.navMobileAria}
        >
          <div className="kinetic-bottom-nav-inner">
            <button
              type="button"
              data-modes-trigger="true"
              className={`kinetic-bottom-btn ${isSoloActive || openMenu === 'modes' ? 'active' : ''}`}
              aria-expanded={openMenu === 'modes'}
              aria-haspopup="dialog"
              onClick={() =>
                setOpenMenu((prev) => (prev === 'modes' ? 'none' : 'modes'))
              }
            >
              <span className="kinetic-bottom-icon-wrap">
                <ActiveSoloIcon size={19} strokeWidth={2} aria-hidden="true" />
                <ChevronUp
                  size={10}
                  strokeWidth={2.6}
                  className={`kinetic-bottom-caret ${openMenu === 'modes' ? 'open' : ''}`}
                  aria-hidden="true"
                />
              </span>
              <span className="kinetic-bottom-label">
                {activeSoloMode.shortLabel}
              </span>
            </button>

            <button
              type="button"
              data-hue-mode="multiplayer"
              className={`kinetic-bottom-btn ${lobbyCode ? 'live-lobby' : ''} ${activeSection === 'multiplayer' ? 'active' : ''}`}
              onClick={handleSelectPlayTogether}
            >
              <span className="kinetic-bottom-icon-wrap">
                {lobbyCode ? (
                  <Radio size={19} strokeWidth={2} aria-hidden="true" />
                ) : (
                  <Users size={19} strokeWidth={2} aria-hidden="true" />
                )}
                {lobbyCode && (
                  <span className="kinetic-bottom-live-dot" aria-hidden="true" />
                )}
              </span>
              <span className="kinetic-bottom-label">
                {lobbyCode ? lobbyCode : t.navShortParty}
              </span>
            </button>

            <button
              type="button"
              data-hue-mode="leaderboard"
              className={`kinetic-bottom-btn ${activeSection === 'leaderboard' ? 'active' : ''}`}
              onClick={() => handleSelectNav('leaderboard')}
            >
              <span className="kinetic-bottom-icon-wrap">
                <Trophy size={19} strokeWidth={2} aria-hidden="true" />
              </span>
              <span className="kinetic-bottom-label">{t.navShortTop100}</span>
            </button>

            <button
              type="button"
              data-hue-mode="friends"
              className={`kinetic-bottom-btn ${friendsMenuOpen ? 'active' : ''}`}
              onClick={handleSelectFriends}
            >
              <span className="kinetic-bottom-icon-wrap">
                <UserCheck size={19} strokeWidth={2} aria-hidden="true" />
                {incomingRequestCount > 0 && (
                  <span className="kinetic-bottom-badge" aria-hidden="true">
                    {incomingRequestCount > 9 ? '9+' : incomingRequestCount}
                  </span>
                )}
              </span>
              <span className="kinetic-bottom-label">{t.navShortFriends}</span>
            </button>

            <button
              type="button"
              data-hue-mode="profile"
              className={`kinetic-bottom-btn ${activeSection === 'profile' || activeSection === 'settings' ? 'active' : ''}`}
              onClick={() => handleSelectNav('profile')}
            >
              <span className="kinetic-bottom-icon-wrap">
                <User size={19} strokeWidth={2} aria-hidden="true" />
              </span>
              <span className="kinetic-bottom-label">{t.navProfile}</span>
            </button>
          </div>
        </nav>
      )}
    </>
  );
}
