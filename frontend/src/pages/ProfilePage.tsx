import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Heart,
  Link2,
  Loader2,
  LogOut,
  Plus,
  Save,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { AnimeSearchResultItem } from '../components/AnimeAutocompleteInput';
import {
  FavoriteAnimeItem,
  FavoriteCharacterItem,
  useAuth,
} from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { getRatingTier, getTierLabel } from '../utils/rating';

interface CharacterSearchResultItem {
  id: number;
  name: string;
  imageUrl: string;
  animeTitle?: string;
}

const MAX_FAVORITE_SLOTS = 5;

interface ProfilePageProps {
  onOpenSettings?: () => void;
  onLogout?: () => void;
}

export function ProfilePage({ onOpenSettings, onLogout }: ProfilePageProps) {
  const { user, updateProfile, uploadAvatar } = useAuth();
  const { lang, t } = useLanguage();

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

  const [animeModalOpen, setAnimeModalOpen] = useState(false);
  const [animeQuery, setAnimeQuery] = useState('');
  const [animeResults, setAnimeResults] = useState<AnimeSearchResultItem[]>([]);
  const [isSearchingAnime, setIsSearchingAnime] = useState(false);

  const [charModalOpen, setCharModalOpen] = useState(false);
  const [charQuery, setCharQuery] = useState('');
  const [charResults, setCharResults] = useState<CharacterSearchResultItem[]>(
    [],
  );
  const [isSearchingChar, setIsSearchingChar] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (user) {
      setNickname(user.nickname ?? user.username);
      setBio(user.bio ?? '');
      setAvatarUrlInput(user.avatarUrl ?? '');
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

  useEffect(() => {
    if (!animeModalOpen) return;
    const trimmed = animeQuery.trim();
    if (trimmed.length < 2) {
      setAnimeResults([]);
      setIsSearchingAnime(false);
      return;
    }

    const abortController = new AbortController();
    setIsSearchingAnime(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiClient.get<AnimeSearchResultItem[]>(
          '/anime/search',
          {
            params: { q: trimmed, limit: 12 },
            signal: abortController.signal,
          },
        );
        if (!abortController.signal.aborted) {
          setAnimeResults(res.data);
        }
      } catch {
        if (!abortController.signal.aborted) {
          setAnimeResults([]);
        }
      } finally {
        if (!abortController.signal.aborted) {
          setIsSearchingAnime(false);
        }
      }
    }, 260);

    return () => {
      window.clearTimeout(timer);
      abortController.abort();
    };
  }, [animeQuery, animeModalOpen]);

  useEffect(() => {
    if (!charModalOpen) return;
    const trimmed = charQuery.trim();
    if (trimmed.length < 2) {
      setCharResults([]);
      setIsSearchingChar(false);
      return;
    }

    const abortController = new AbortController();
    setIsSearchingChar(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiClient.get<CharacterSearchResultItem[]>(
          '/anime/characters/search',
          {
            params: { q: trimmed },
            signal: abortController.signal,
          },
        );
        if (!abortController.signal.aborted) {
          setCharResults(res.data);
        }
      } catch {
        if (!abortController.signal.aborted) {
          setCharResults([]);
        }
      } finally {
        if (!abortController.signal.aborted) {
          setIsSearchingChar(false);
        }
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      abortController.abort();
    };
  }, [charQuery, charModalOpen]);

  if (!user) {
    return null;
  }

  const favoriteAnime: FavoriteAnimeItem[] = Array.isArray(user.favoriteAnime)
    ? user.favoriteAnime.slice(0, MAX_FAVORITE_SLOTS)
    : [];
  const favoriteCharacters: FavoriteCharacterItem[] = Array.isArray(
    user.favoriteCharacters,
  )
    ? user.favoriteCharacters.slice(0, MAX_FAVORITE_SLOTS)
    : [];

  const gamesPlayed = user.gamesPlayed ?? 0;
  const gamesWon = user.gamesWon ?? 0;
  const winRate =
    gamesPlayed > 0 ? Math.round((gamesWon / gamesPlayed) * 100) : 0;
  const userTier = user.tier ?? getRatingTier(user.rating);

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

  const resolveLocalizedAnimeTitle = (item: AnimeSearchResultItem): string => {
    if (lang === 'uk' && item.titleUk) return item.titleUk;
    if (lang === 'ru' && item.titleRu) return item.titleRu;
    return (
      item.titleEn ||
      item.titleRomaji ||
      item.titleJa ||
      `Anime #${item.id}`
    );
  };

  const handleAddFavoriteAnime = async (item: AnimeSearchResultItem) => {
    if (favoriteAnime.length >= MAX_FAVORITE_SLOTS) return;
    const itemId = String(item.id);
    if (favoriteAnime.some((a) => a.id === itemId)) {
      setAnimeModalOpen(false);
      return;
    }

    const nextAnime: FavoriteAnimeItem[] = [
      ...favoriteAnime,
      {
        id: itemId,
        title: resolveLocalizedAnimeTitle(item),
        coverUrl: item.coverUrl ?? '',
      },
    ];

    try {
      await updateProfile({ favoriteAnime: nextAnime });
      setAnimeModalOpen(false);
      setAnimeQuery('');
      setAnimeResults([]);
      showToast('success', t.profileSavedToast);
    } catch (err) {
      showToast('error', extractErrorMessage(err, t.profileErrFavUpdate));
    }
  };

  const handleRemoveFavoriteAnime = async (animeId: string) => {
    const nextAnime = favoriteAnime.filter((a) => a.id !== animeId);
    try {
      await updateProfile({ favoriteAnime: nextAnime });
      showToast('success', t.profileSavedToast);
    } catch (err) {
      showToast('error', extractErrorMessage(err, t.profileErrFavUpdate));
    }
  };

  const handleAddFavoriteCharacter = async (char: CharacterSearchResultItem) => {
    if (favoriteCharacters.length >= MAX_FAVORITE_SLOTS) return;
    if (favoriteCharacters.some((c) => c.id === char.id)) {
      setCharModalOpen(false);
      return;
    }

    const nextChars: FavoriteCharacterItem[] = [
      ...favoriteCharacters,
      {
        id: char.id,
        name: char.name,
        imageUrl: char.imageUrl,
        ...(char.animeTitle ? { animeTitle: char.animeTitle } : {}),
      },
    ];

    try {
      await updateProfile({ favoriteCharacters: nextChars });
      setCharModalOpen(false);
      setCharQuery('');
      setCharResults([]);
      showToast('success', t.profileSavedToast);
    } catch (err) {
      showToast('error', extractErrorMessage(err, t.profileErrFavUpdate));
    }
  };

  const handleRemoveFavoriteCharacter = async (charId: number) => {
    const nextChars = favoriteCharacters.filter((c) => c.id !== charId);
    try {
      await updateProfile({ favoriteCharacters: nextChars });
      showToast('success', t.profileSavedToast);
    } catch (err) {
      showToast('error', extractErrorMessage(err, t.profileErrFavUpdate));
    }
  };

  const emptyAnimeSlotsCount = Math.max(
    0,
    MAX_FAVORITE_SLOTS - favoriteAnime.length,
  );
  const emptyCharSlotsCount = Math.max(
    0,
    MAX_FAVORITE_SLOTS - favoriteCharacters.length,
  );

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

      {/* Favorite Anime Poster Shelf */}
      <section className="editorial-panel">
        <div className="editorial-panel-head">
          <div>
            <span className="editorial-kicker font-mono">
              03 // {t.favAnimeSectionTitle}
            </span>
            <p className="editorial-panel-sub">{t.favAnimeSectionSubtitle}</p>
          </div>
          <span className="editorial-count-stamp font-mono">
            {favoriteAnime.length}/{MAX_FAVORITE_SLOTS}
          </span>
        </div>

        <div className="editorial-panel-body">
          <div className="dossier-poster-shelf">
            {favoriteAnime.map((anime) => (
              <figure key={anime.id} className="dossier-poster-item">
                <div className="dossier-poster-frame">
                  {anime.coverUrl ? (
                    <img
                      src={anime.coverUrl}
                      alt={anime.title}
                      className="dossier-poster-img"
                    />
                  ) : (
                    <div className="dossier-poster-fallback">
                      <Sparkles size={20} strokeWidth={1.75} />
                    </div>
                  )}
                  <button
                    type="button"
                    className="dossier-poster-remove"
                    title={t.removeSlotTitle}
                    aria-label={`${t.removeSlotTitle}: ${anime.title}`}
                    onClick={() => void handleRemoveFavoriteAnime(anime.id)}
                  >
                    <Trash2 size={13} strokeWidth={1.75} />
                  </button>
                </div>
                <figcaption title={anime.title}>{anime.title}</figcaption>
              </figure>
            ))}

            {Array.from({ length: emptyAnimeSlotsCount }).map((_, idx) => (
              <button
                key={`empty-anime-${idx}`}
                type="button"
                className="dossier-poster-empty"
                onClick={() => {
                  setAnimeQuery('');
                  setAnimeResults([]);
                  setAnimeModalOpen(true);
                }}
              >
                <Plus size={18} strokeWidth={1.75} />
                <span className="font-mono">{t.addAnimeSlotBtn}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Favorite Characters Strip */}
      <section className="editorial-panel">
        <div className="editorial-panel-head">
          <div>
            <span className="editorial-kicker font-mono">
              04 // {t.favCharsSectionTitle}
            </span>
            <p className="editorial-panel-sub">{t.favCharsSectionSubtitle}</p>
          </div>
          <span className="editorial-count-stamp font-mono">
            {favoriteCharacters.length}/{MAX_FAVORITE_SLOTS}
          </span>
        </div>

        <div className="editorial-panel-body">
          <div className="dossier-poster-shelf">
            {favoriteCharacters.map((char) => (
              <figure key={char.id} className="dossier-poster-item">
                <div className="dossier-poster-frame">
                  {char.imageUrl ? (
                    <img
                      src={char.imageUrl}
                      alt={char.name}
                      className="dossier-poster-img"
                    />
                  ) : (
                    <div className="dossier-poster-fallback">
                      <UserIcon size={20} strokeWidth={1.75} />
                    </div>
                  )}
                  <button
                    type="button"
                    className="dossier-poster-remove"
                    title={t.removeSlotTitle}
                    aria-label={`${t.removeSlotTitle}: ${char.name}`}
                    onClick={() => void handleRemoveFavoriteCharacter(char.id)}
                  >
                    <Trash2 size={13} strokeWidth={1.75} />
                  </button>
                </div>
                <figcaption title={char.name}>
                  <strong>{char.name}</strong>
                  {char.animeTitle && (
                    <span title={char.animeTitle}>{char.animeTitle}</span>
                  )}
                </figcaption>
              </figure>
            ))}

            {Array.from({ length: emptyCharSlotsCount }).map((_, idx) => (
              <button
                key={`empty-char-${idx}`}
                type="button"
                className="dossier-poster-empty"
                onClick={() => {
                  setCharQuery('');
                  setCharResults([]);
                  setCharModalOpen(true);
                }}
              >
                <Plus size={18} strokeWidth={1.75} />
                <span className="font-mono">{t.addCharSlotBtn}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Favorite Anime Search Modal */}
      {animeModalOpen && (
        <div
          className="editorial-modal-backdrop drawer-mobile"
          onClick={() => setAnimeModalOpen(false)}
        >
          <div
            className="editorial-modal-dialog showcase-picker-dialog"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="editorial-modal-head">
              <div className="editorial-modal-title-group">
                <span className="editorial-kicker font-mono">
                  {t.profileSearchAnimeKicker}
                </span>
                <h2 className="editorial-modal-title">
                  <Heart size={16} strokeWidth={1.75} />
                  <span>{t.modalSearchAnimeTitle}</span>
                </h2>
              </div>
              <button
                type="button"
                className="editorial-icon-close"
                aria-label={t.modalCloseBtn}
                onClick={() => setAnimeModalOpen(false)}
              >
                <X size={17} strokeWidth={1.75} />
              </button>
            </div>

            <div className="editorial-modal-body friends-search-stack">
              <div className="search-box">
                <Search size={16} strokeWidth={1.75} />
                <input
                  type="text"
                  autoFocus
                  value={animeQuery}
                  onChange={(e) => setAnimeQuery(e.target.value)}
                  placeholder={t.modalSearchAnimePlaceholder}
                />
                {isSearchingAnime && (
                  <Loader2 size={15} strokeWidth={1.75} className="spin-icon" />
                )}
              </div>

              <div className="picker-results-list">
                {animeQuery.trim().length >= 2 &&
                  !isSearchingAnime &&
                  animeResults.length === 0 && (
                    <p className="editorial-muted-note">{t.noResults}</p>
                  )}

                {animeResults.map((item) => {
                  const title = resolveLocalizedAnimeTitle(item);
                  const alreadyAdded = favoriteAnime.some(
                    (a) => a.id === String(item.id),
                  );
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={alreadyAdded}
                      className={`picker-result-row ${alreadyAdded ? 'disabled' : ''}`}
                      onClick={() => void handleAddFavoriteAnime(item)}
                    >
                      {item.coverUrl ? (
                        <img
                          src={item.coverUrl}
                          alt={title}
                          className="picker-result-thumb"
                        />
                      ) : (
                        <div className="picker-result-thumb placeholder" />
                      )}
                      <div className="picker-result-meta">
                        <strong>{title}</strong>
                        {item.titleRomaji && item.titleRomaji !== title && (
                          <span>{item.titleRomaji}</span>
                        )}
                        {item.year && (
                          <small className="font-mono">{item.year}</small>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Favorite Character Search Modal */}
      {charModalOpen && (
        <div
          className="editorial-modal-backdrop drawer-mobile"
          onClick={() => setCharModalOpen(false)}
        >
          <div
            className="editorial-modal-dialog showcase-picker-dialog"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="editorial-modal-head">
              <div className="editorial-modal-title-group">
                <span className="editorial-kicker font-mono">
                  {t.profileSearchCharKicker}
                </span>
                <h2 className="editorial-modal-title">
                  <Users size={16} strokeWidth={1.75} />
                  <span>{t.modalSearchCharTitle}</span>
                </h2>
              </div>
              <button
                type="button"
                className="editorial-icon-close"
                aria-label={t.modalCloseBtn}
                onClick={() => setCharModalOpen(false)}
              >
                <X size={17} strokeWidth={1.75} />
              </button>
            </div>

            <div className="editorial-modal-body friends-search-stack">
              <div className="search-box">
                <Search size={16} strokeWidth={1.75} />
                <input
                  type="text"
                  autoFocus
                  value={charQuery}
                  onChange={(e) => setCharQuery(e.target.value)}
                  placeholder={t.modalSearchCharPlaceholder}
                />
                {isSearchingChar && (
                  <Loader2 size={15} strokeWidth={1.75} className="spin-icon" />
                )}
              </div>

              <div className="picker-results-list">
                {charQuery.trim().length >= 2 &&
                  !isSearchingChar &&
                  charResults.length === 0 && (
                    <p className="editorial-muted-note">{t.noResults}</p>
                  )}

                {charResults.map((char) => {
                  const alreadyAdded = favoriteCharacters.some(
                    (c) => c.id === char.id,
                  );
                  return (
                    <button
                      key={char.id}
                      type="button"
                      disabled={alreadyAdded}
                      className={`picker-result-row ${alreadyAdded ? 'disabled' : ''}`}
                      onClick={() => void handleAddFavoriteCharacter(char)}
                    >
                      <img
                        src={char.imageUrl}
                        alt={char.name}
                        className="picker-result-thumb"
                      />
                      <div className="picker-result-meta">
                        <strong>{char.name}</strong>
                        {char.animeTitle && <span>{char.animeTitle}</span>}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
