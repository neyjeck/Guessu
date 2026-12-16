import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Edit3,
  Layers,
  Link2,
  Loader2,
  LogOut,
  Plus,
  Save,
  Settings,
  Upload,
  User as UserIcon,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { CollectibleCard } from '../components/cards/CollectibleCard';
import { ShowcaseEditorModal } from '../components/cards/ShowcaseEditorModal';
import { useAuth } from '../context/AuthContext';
import { useInventory } from '../context/InventoryContext';
import { useLanguage } from '../context/LanguageContext';
import {
  InventoryCardsResponse,
  MAX_SHOWCASE_SLOTS,
  ProfileShowcaseCardItem,
} from '../utils/cards';
import { getRatingTier, getTierLabel } from '../utils/rating';

interface ProfilePageProps {
  onOpenSettings?: () => void;
  onOpenInventory?: () => void;
  onLogout?: () => void;
}

export function ProfilePage({
  onOpenSettings,
  onOpenInventory,
  onLogout,
}: ProfilePageProps) {
  const { user, refreshProfile, updateProfile, uploadAvatar } = useAuth();
  const { inventoryRevision } = useInventory();
  const { t } = useLanguage();

  const [nickname, setNickname] = useState(
    user?.nickname ?? user?.username ?? '',
  );
  const [bio, setBio] = useState(user?.bio ?? '');
  const [avatarUrlInput, setAvatarUrlInput] = useState(user?.avatarUrl ?? '');
  const [showUrlInput, setShowUrlInput] = useState(false);

  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [toast, setToast] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [showcaseEditorOpen, setShowcaseEditorOpen] = useState(false);
  const [editorInitialSlot, setEditorInitialSlot] = useState(0);
  const [localShowcase, setLocalShowcase] = useState<ProfileShowcaseCardItem[]>(
    user?.showcaseCards ?? [],
  );
  const [cardsCollectedCount, setCardsCollectedCount] = useState<number | null>(
    null,
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Fetch accurate total unique cards collected for the Profile Stat Strip
  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    void apiClient
      .get<InventoryCardsResponse>('/inventory/cards', {
        params: { page: 1, limit: 1 },
        signal: controller.signal,
      })
      .then((res) => {
        if (!controller.signal.aborted && typeof res.data.total === 'number') {
          setCardsCollectedCount(res.data.total);
        }
      })
      .catch(() => {
        // Keep graceful fallback
      });
    return () => controller.abort();
  }, [user?.id, inventoryRevision]);

  useEffect(() => {
    if (user) {
      setNickname(user.nickname ?? user.username);
      setBio(user.bio ?? '');
      setAvatarUrlInput(user.avatarUrl ?? '');
      setLocalShowcase(Array.isArray(user.showcaseCards) ? user.showcaseCards : []);
    }
  }, [user]);

  const showToast = (type: 'success' | 'error', message: string) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ type, message });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3500);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  if (!user) {
    return null;
  }

  const gamesPlayed = user.gamesPlayed ?? 0;
  const gamesWon = user.gamesWon ?? 0;
  const winRate =
    gamesPlayed > 0 ? Math.round((gamesWon / gamesPlayed) * 100) : 0;
  const userTier = user.tier ?? getRatingTier(user.rating);

  const showcaseBySlot = new Map<number, ProfileShowcaseCardItem>();
  for (const item of localShowcase) {
    if (item.slot >= 1 && item.slot <= MAX_SHOWCASE_SLOTS) {
      showcaseBySlot.set(item.slot, item);
    }
  }

  const featuredBannerCard = showcaseBySlot.get(1) ?? localShowcase[0] ?? null;
  const bannerBackdropUrl = featuredBannerCard?.card.imageUrl ?? null;
  const displayName = user.nickname ?? user.username;
  const cardsCollectedDisplay =
    cardsCollectedCount !== null ? cardsCollectedCount : localShowcase.length;

  const extractErrorMessage = (err: unknown, fallback: string): string => {
    const raw = (err as { response?: { data?: { message?: string | string[] } } })
      ?.response?.data?.message;
    if (Array.isArray(raw)) return raw.join(', ');
    if (typeof raw === 'string' && raw.trim()) return raw;
    return fallback;
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedNick = nickname.trim();
    if (trimmedNick.length < 3 || trimmedNick.length > 24) {
      showToast('error', t.profileErrNicknameLength);
      return;
    }

    setIsSavingProfile(true);
    try {
      await updateProfile({
        nickname: trimmedNick,
        bio: bio.trim() || null,
      });
      showToast('success', t.profileSavedToast);
    } catch (err) {
      showToast('error', extractErrorMessage(err, t.profileErrUpdate));
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 3 * 1024 * 1024) {
      showToast('error', t.avatarHint);
      return;
    }

    setIsUploadingAvatar(true);
    try {
      await uploadAvatar(file);
      showToast('success', t.avatarSavedToast);
    } catch (err) {
      showToast('error', extractErrorMessage(err, t.profileErrAvatarUpload));
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleApplyAvatarUrl = async () => {
    const trimmedUrl = avatarUrlInput.trim();
    setIsUploadingAvatar(true);
    try {
      await updateProfile({
        avatarUrl: trimmedUrl || null,
      });
      setShowUrlInput(false);
      showToast('success', t.avatarSavedToast);
    } catch (err) {
      showToast('error', extractErrorMessage(err, t.profileErrAvatarUrl));
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const openShowcaseEditor = (slotIdx = 0) => {
    setEditorInitialSlot(slotIdx);
    setShowcaseEditorOpen(true);
  };

  const handleShowcaseSaved = (nextShowcase: ProfileShowcaseCardItem[]) => {
    setLocalShowcase(nextShowcase);
    showToast('success', t.showcaseEditorSavedToast);
    void refreshProfile();
  };

  return (
    <section
      className="profile-dossier-page kinetic-profile-page"
      data-hue-mode="profile"
      aria-label={t.profileTitle}
    >
      {toast && (
        <div
          className={`editorial-toast ${toast.type}`}
          role="status"
          aria-live="polite"
        >
          <CheckCircle2 size={15} strokeWidth={1.75} />
          <span>{toast.message}</span>
        </div>
      )}

      {/* osu!-Caliber Visual Profile Header Card */}
      <header className="kinetic-profile-banner-card">
        <div className="kinetic-profile-hero">
          {bannerBackdropUrl && (
            <img
              src={bannerBackdropUrl}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="kinetic-profile-hero-img"
            />
          )}
          <div className="kinetic-profile-hero-scrim" aria-hidden="true" />
        </div>

        <div className="kinetic-profile-header-body">
          <div className="kinetic-profile-header-left">
            <div
              className={`kinetic-profile-avatar tier-${userTier.toLowerCase()}`}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              aria-label={t.avatarUploadBtn}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  fileInputRef.current?.click();
                }
              }}
            >
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={displayName}
                  className="editorial-avatar-img"
                />
              ) : (
                <div className="profile-avatar-empty">
                  <UserIcon size={34} strokeWidth={1.75} />
                </div>
              )}
              <div className="profile-avatar-overlay">
                {isUploadingAvatar ? (
                  <Loader2 size={20} strokeWidth={1.75} className="spin-icon" />
                ) : (
                  <Camera size={18} strokeWidth={1.75} />
                )}
              </div>
            </div>

            <div className="kinetic-profile-identity">
              <div className="kinetic-profile-name-row">
                <h1 className="kinetic-profile-username">{displayName}</h1>
                <span
                  className={`editorial-tier-tag font-mono tier-${userTier.toLowerCase()}`}
                >
                  {getTierLabel(userTier, t)}
                </span>
              </div>

              <div className="kinetic-profile-pills">
                <span className="stat-pill">
                  <span className="stat-pill-label">
                    {t.profileRatingShort}
                  </span>
                  <span className="stat-pill-value">{user.rating}</span>
                </span>
                {typeof user.rank === 'number' && (
                  <span className="stat-pill">
                    <span className="stat-pill-label">
                      {t.profileRankLabel}
                    </span>
                    <span className="stat-pill-value">#{user.rank}</span>
                  </span>
                )}
              </div>

              {user.bio && (
                <p className="kinetic-profile-bio-preview">{user.bio}</p>
              )}
            </div>
          </div>

          <div className="kinetic-profile-actions">
            <button
              type="button"
              className="btn-tactile btn-tactile-primary sm"
              onClick={() => openShowcaseEditor(0)}
            >
              <Edit3 size={14} strokeWidth={2} />
              <span>{t.showcaseEditBtn}</span>
            </button>

            {onOpenSettings && (
              <button
                type="button"
                className="btn-tactile btn-tactile-secondary sm"
                onClick={onOpenSettings}
              >
                <Settings size={14} strokeWidth={2} />
                <span>{t.navSettings}</span>
              </button>
            )}

            {onLogout && (
              <button
                type="button"
                className="btn-tactile btn-tactile-ghost sm danger"
                onClick={onLogout}
              >
                <LogOut size={14} strokeWidth={2} />
                <span>{t.signOut}</span>
              </button>
            )}
          </div>
        </div>

        {/* Compact 4-Tile Stat Strip (grid-cols-2 sm:grid-cols-4) */}
        <div className="kinetic-profile-stats-grid font-mono">
          <div className="kinetic-stat-tile">
            <span className="kinetic-stat-tile-label">{t.statRating}</span>
            <strong className="kinetic-stat-tile-val">
              {user.rating}
              {typeof user.rank === 'number' && <small> #{user.rank}</small>}
            </strong>
          </div>
          <div className="kinetic-stat-tile">
            <span className="kinetic-stat-tile-label">{t.statWinRate}</span>
            <strong className="kinetic-stat-tile-val">
              {gamesWon}{' '}
              <small>
                ({winRate}%)
              </small>
            </strong>
          </div>
          <div className="kinetic-stat-tile">
            <span className="kinetic-stat-tile-label">{t.statMaxStreak}</span>
            <strong className="kinetic-stat-tile-val">
              {user.maxStreak}
              {user.currentStreak > 0 && (
                <small> · {user.currentStreak}</small>
              )}
            </strong>
          </div>
          <div className="kinetic-stat-tile">
            <span className="kinetic-stat-tile-label">
              {t.invUniqueCardsLabel}
            </span>
            <strong className="kinetic-stat-tile-val">
              {cardsCollectedDisplay}
            </strong>
          </div>
        </div>
      </header>

      {/* Collectible Card Showcase (up to 6 owned cards) */}
      <section className="editorial-panel kinetic-surface-panel">
        <div className="editorial-panel-head showcase-panel-head">
          <div>
            <span className="editorial-kicker font-mono">
              01 // {t.showcaseSectionTitle}
            </span>
            <p className="editorial-panel-sub">{t.showcaseSectionSubtitle}</p>
          </div>

          <div className="showcase-head-actions">
            <span className="stat-pill">
              <span className="stat-pill-value">
                {localShowcase.length}/{MAX_SHOWCASE_SLOTS}
              </span>
            </span>
            <button
              type="button"
              className="btn-tactile btn-tactile-secondary sm"
              onClick={() => openShowcaseEditor(0)}
            >
              <Edit3 size={14} strokeWidth={2} />
              <span>{t.showcaseEditBtn}</span>
            </button>
          </div>
        </div>

        <div className="editorial-panel-body">
          {localShowcase.length === 0 && (
            <p className="showcase-empty-lead">
              <Layers size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>{t.showcaseEmptyOwn}</span>
            </p>
          )}

          <div className="profile-showcase-grid">
            {Array.from({ length: MAX_SHOWCASE_SLOTS }).map((_, idx) => {
              const slotNum = idx + 1;
              const entry = showcaseBySlot.get(slotNum);
              if (entry) {
                return (
                  <div key={slotNum} className="profile-showcase-cell">
                    <CollectibleCard
                      card={entry.card}
                      count={entry.count}
                      onClick={() => openShowcaseEditor(idx)}
                    />
                  </div>
                );
              }
              return (
                <button
                  key={slotNum}
                  type="button"
                  className="showcase-empty-slot"
                  onClick={() => openShowcaseEditor(idx)}
                >
                  <span className="showcase-empty-slot-index font-mono">
                    0{slotNum}
                  </span>
                  <Plus size={20} strokeWidth={1.6} aria-hidden="true" />
                  <span className="showcase-empty-slot-label font-mono">
                    {t.showcaseSlotEmptyLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Identity & Bio Editor Panel */}
      <section className="editorial-panel kinetic-surface-panel">
        <div className="editorial-panel-head">
          <div>
            <span className="editorial-kicker font-mono">
              02 // {t.profileEditIdentityTitle}
            </span>
          </div>
        </div>

        <div className="profile-identity-grid">
          <div className="profile-avatar-col">
            <div
              className="profile-avatar-frame"
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              aria-label={t.avatarUploadBtn}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  fileInputRef.current?.click();
                }
              }}
            >
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={displayName}
                  className="editorial-avatar-img"
                />
              ) : (
                <div className="profile-avatar-empty">
                  <UserIcon size={36} strokeWidth={1.75} />
                </div>
              )}
              <div className="profile-avatar-overlay">
                {isUploadingAvatar ? (
                  <Loader2 size={20} strokeWidth={1.75} className="spin-icon" />
                ) : (
                  <>
                    <Camera size={18} strokeWidth={1.75} />
                    <span>{t.avatarUploadBtn}</span>
                  </>
                )}
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only-file-input"
              onChange={(e) => void handleFileChange(e)}
            />

            <div className="profile-avatar-btns">
              <button
                type="button"
                className="btn-tactile btn-tactile-secondary sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploadingAvatar}
              >
                <Upload size={12} strokeWidth={2} />
                <span>{t.avatarUploadBtn}</span>
              </button>
              <button
                type="button"
                className="btn-tactile btn-tactile-secondary sm"
                onClick={() => setShowUrlInput((prev) => !prev)}
                disabled={isUploadingAvatar}
              >
                <Link2 size={12} strokeWidth={2} />
                <span>{t.avatarUrlBtn}</span>
              </button>
            </div>
            <span className="profile-avatar-hint font-mono">
              {t.avatarHint}
            </span>

            {showUrlInput && (
              <div className="profile-url-box">
                <input
                  type="url"
                  value={avatarUrlInput}
                  onChange={(e) => setAvatarUrlInput(e.target.value)}
                  placeholder={t.avatarUrlPlaceholder}
                  className="editorial-input"
                />
                <button
                  type="button"
                  className="btn-tactile btn-tactile-primary sm full-width"
                  disabled={isUploadingAvatar}
                  onClick={() => void handleApplyAvatarUrl()}
                >
                  {t.avatarApplyBtn}
                </button>
              </div>
            )}
          </div>

          <form
            className="editorial-form-stack profile-fields-col"
            onSubmit={handleSaveProfile}
          >
            <div className="editorial-field">
              <label
                htmlFor="profile-nickname"
                className="editorial-field-label font-mono"
              >
                {t.nicknameLabel}
              </label>
              <input
                id="profile-nickname"
                type="text"
                minLength={3}
                maxLength={24}
                required
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder={t.nicknamePlaceholder}
                className="editorial-input"
              />
            </div>

            <div className="editorial-field">
              <div className="editorial-label-with-hint">
                <label
                  htmlFor="profile-bio"
                  className="editorial-field-label font-mono"
                >
                  {t.bioLabel}
                </label>
                <span className="editorial-field-hint font-mono">
                  {bio.length}/250
                </span>
              </div>
              <textarea
                id="profile-bio"
                rows={3}
                maxLength={250}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder={t.bioPlaceholder}
                className="editorial-textarea"
              />
            </div>

            <div className="profile-save-actions">
              <button
                type="submit"
                className="btn-tactile btn-tactile-primary"
                disabled={isSavingProfile}
              >
                {isSavingProfile ? (
                  <>
                    <Loader2 size={15} strokeWidth={2} className="spin-icon" />
                    <span>{t.savingBtn}</span>
                  </>
                ) : (
                  <>
                    <Save size={15} strokeWidth={2} />
                    <span>{t.saveChangesBtn}</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </section>

      <ShowcaseEditorModal
        isOpen={showcaseEditorOpen}
        initialShowcase={localShowcase}
        initialActiveSlot={editorInitialSlot}
        onClose={() => setShowcaseEditorOpen(false)}
        onSaved={handleShowcaseSaved}
        onOpenInventory={onOpenInventory}
      />
    </section>
  );
}
