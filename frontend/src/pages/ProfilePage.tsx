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
import { CollectibleCard } from '../components/cards/CollectibleCard';
import { ShowcaseEditorModal } from '../components/cards/ShowcaseEditorModal';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { MAX_SHOWCASE_SLOTS, ProfileShowcaseCardItem } from '../utils/cards';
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

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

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
    <section className="profile-dossier-page" aria-label={t.profileTitle}>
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

      {/* Top Player Dossier Banner */}
      <header className="profile-dossier-banner">
        <div className="profile-dossier-banner-left">
          <span className="editorial-kicker font-mono">
            {t.profileDossierKicker}
          </span>
          <h1 className="profile-dossier-title">{t.profileTitle}</h1>
          <p className="profile-dossier-sub">{t.profileSubtitle}</p>
        </div>

        <div className="dossier-key-stats font-mono">
          <div className="dossier-key-block">
            <span className="dossier-key-label">{t.profileRatingShort}</span>
            <strong className="dossier-key-val">{user.rating}</strong>
          </div>
          {typeof user.rank === 'number' && (
            <div className="dossier-key-block">
              <span className="dossier-key-label">#{t.profileRankLabel}</span>
              <strong className="dossier-key-val">#{user.rank}</strong>
            </div>
          )}
          <div className="dossier-key-block">
            <span className="dossier-key-label">{t.profileTierLabel}</span>
            <strong
              className={`dossier-key-tier tier-${userTier.toLowerCase()}`}
            >
              {getTierLabel(userTier, t)}
            </strong>
          </div>
        </div>
      </header>

      {(onOpenSettings || onLogout) && (
        <div className="profile-mobile-account-bar">
          {onOpenSettings && (
            <button
              type="button"
              className="editorial-btn-secondary"
              onClick={onOpenSettings}
            >
              <Settings size={15} strokeWidth={1.75} />
              <span>{t.navSettings}</span>
            </button>
          )}
          {onLogout && (
            <button
              type="button"
              className="editorial-btn-danger"
              onClick={onLogout}
            >
              <LogOut size={15} strokeWidth={1.75} />
              <span>{t.signOut}</span>
            </button>
          )}
        </div>
      )}

      {/* Identity & Bio Panel */}
      <section className="editorial-panel">
        <div className="editorial-panel-head">
          <div>
            <span className="editorial-kicker font-mono">
              01 // {t.profileEditIdentityTitle}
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
                  alt={user.nickname ?? user.username}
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
                className="editorial-btn-secondary xs"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploadingAvatar}
              >
                <Upload size={12} strokeWidth={1.75} />
                <span>{t.avatarUploadBtn}</span>
              </button>
              <button
                type="button"
                className="editorial-btn-secondary xs"
                onClick={() => setShowUrlInput((prev) => !prev)}
                disabled={isUploadingAvatar}
              >
                <Link2 size={12} strokeWidth={1.75} />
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
                  className="editorial-btn-primary compact full-width"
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
                className="editorial-btn-primary"
                disabled={isSavingProfile}
              >
                {isSavingProfile ? (
                  <>
                    <Loader2 size={15} strokeWidth={1.75} className="spin-icon" />
                    <span>{t.savingBtn}</span>
                  </>
                ) : (
                  <>
                    <Save size={15} strokeWidth={1.75} />
                    <span>{t.saveChangesBtn}</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* Hairline Statistics Strip */}
      <section className="editorial-panel">
        <div className="editorial-panel-head">
          <span className="editorial-kicker font-mono">
            02 // {t.statsSectionTitle}
          </span>
        </div>
        <div className="dossier-stats-strip five-cols font-mono">
          <div className="dossier-stat-cell">
            <span>{t.statRating}</span>
            <strong>
              {user.rating}{' '}
              {typeof user.rank === 'number' && <small>#{user.rank}</small>}
            </strong>
          </div>
          <div className="dossier-stat-cell">
            <span>{t.statMaxStreak}</span>
            <strong>{user.maxStreak}</strong>
          </div>
          <div className="dossier-stat-cell">
            <span>{t.statCurrentStreak}</span>
            <strong>{user.currentStreak}</strong>
          </div>
          <div className="dossier-stat-cell">
            <span>{t.statGamesPlayed}</span>
            <strong>{gamesPlayed}</strong>
          </div>
          <div className="dossier-stat-cell">
            <span>{t.statWinRate}</span>
            <strong>
              {winRate}%{' '}
              <small>
                ({gamesWon} {t.statWinsCount})
              </small>
            </strong>
          </div>
        </div>
      </section>

      {/* 03 // Collectible Card Showcase (up to 6 owned cards) */}
      <section className="editorial-panel">
        <div className="editorial-panel-head showcase-panel-head">
          <div>
            <span className="editorial-kicker font-mono">
              03 // {t.showcaseSectionTitle}
            </span>
            <p className="editorial-panel-sub">{t.showcaseSectionSubtitle}</p>
          </div>

          <div className="showcase-head-actions">
            <span className="editorial-count-stamp font-mono">
              {localShowcase.length}/{MAX_SHOWCASE_SLOTS}
            </span>
            <button
              type="button"
              className="editorial-btn-secondary compact"
              onClick={() => openShowcaseEditor(0)}
            >
              <Edit3 size={14} strokeWidth={1.75} />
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
