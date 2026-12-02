import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Eye,
  Palette,
  Shield,
} from 'lucide-react';
import { AppTheme, useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

export function SettingsPage() {
  const { user, theme, setTheme, updateProfile } = useAuth();
  const { t } = useLanguage();

  const [isPublicProfile, setIsPublicProfile] = useState(
    user?.isPublicProfile ?? true,
  );
  const [showStats, setShowStats] = useState(user?.showStats ?? true);
  const [showFavorites, setShowFavorites] = useState(
    user?.showFavorites ?? true,
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (user) {
      setIsPublicProfile(user.isPublicProfile);
      setShowStats(user.showStats);
      setShowFavorites(user.showFavorites);
    }
  }, [user]);

  const triggerToast = (msg: string) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastMessage(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2800);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const handleThemeSelect = async (nextTheme: AppTheme) => {
    await setTheme(nextTheme, true);
    triggerToast(t.settingsSavedToast);
  };

  const handlePrivacyToggle = async (
    field: 'isPublicProfile' | 'showStats' | 'showFavorites',
    nextValue: boolean,
  ) => {
    if (field === 'isPublicProfile') setIsPublicProfile(nextValue);
    if (field === 'showStats') setShowStats(nextValue);
    if (field === 'showFavorites') setShowFavorites(nextValue);

    if (user) {
      try {
        await updateProfile({ [field]: nextValue });
        triggerToast(t.settingsSavedToast);
      } catch {
        // Revert local state on error
        if (field === 'isPublicProfile')
          setIsPublicProfile(user.isPublicProfile);
        if (field === 'showStats') setShowStats(user.showStats);
        if (field === 'showFavorites') setShowFavorites(user.showFavorites);
      }
    }
  };

  const themePresets: Array<{
    id: AppTheme;
    name: string;
    desc: string;
    bgPreview: string;
    surfacePreview: string;
    accentPreview: string;
    textPreview: string;
  }> = [
    {
      id: 'midnight',
      name: t.themeMidnightName,
      desc: t.themeMidnightDesc,
      bgPreview: '#0E0E0D',
      surfacePreview: '#161614',
      accentPreview: '#E03E2D',
      textPreview: '#F2EFE9',
    },
    {
      id: 'obsidian',
      name: t.themeObsidianName,
      desc: t.themeObsidianDesc,
      bgPreview: '#111110',
      surfacePreview: '#191917',
      accentPreview: '#E03E2D',
      textPreview: '#F2EFE9',
    },
    {
      id: 'sakura-dusk',
      name: t.themeSakuraName,
      desc: t.themeSakuraDesc,
      bgPreview: '#141110',
      surfacePreview: '#1C1816',
      accentPreview: '#E03E2D',
      textPreview: '#F3EEE8',
    },
    {
      id: 'warm-parchment',
      name: t.themeParchmentName,
      desc: t.themeParchmentDesc,
      bgPreview: '#ECE7DC',
      surfacePreview: '#E2DCD0',
      accentPreview: '#C93222',
      textPreview: '#1A1917',
    },
  ];

  return (
    <div className="settings-page">
      {toastMessage && (
        <div
          className="toast-notification success"
          role="status"
          aria-live="polite"
        >
          <CheckCircle2 size={18} />
          <span>{toastMessage}</span>
        </div>
      )}

      <div className="settings-page-header">
        <h2>{t.settingsTitle}</h2>
        <p>{t.settingsSubtitle}</p>
      </div>

      {/* 1. Appearance / Background Theme */}
      <section className="profile-section-card">
        <div className="profile-section-header">
          <div>
            <h3>
              <Palette size={19} /> {t.settingsThemeSectionTitle}
            </h3>
            <p className="section-subcaption">{t.settingsThemeSectionDesc}</p>
          </div>
        </div>

        <div className="settings-theme-grid">
          {themePresets.map((preset) => {
            const isSelected = theme === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                className={`theme-preset-card ${isSelected ? 'active' : ''}`}
                onClick={() => void handleThemeSelect(preset.id)}
                aria-pressed={isSelected}
              >
                <div
                  className="theme-swatch-preview"
                  style={{
                    background: preset.bgPreview,
                    borderColor: preset.accentPreview,
                  }}
                >
                  <div
                    className="theme-swatch-surface"
                    style={{
                      background: preset.surfacePreview,
                      color: preset.textPreview,
                    }}
                  >
                    <span
                      className="theme-swatch-dot"
                      style={{ background: preset.accentPreview }}
                    />
                    <span className="theme-swatch-lines">Aa</span>
                  </div>
                </div>
                <div className="theme-preset-info">
                  <div className="theme-preset-title-row">
                    <strong>{preset.name}</strong>
                    {isSelected && (
                      <span className="choice-active-check">
                        <Check size={14} />
                      </span>
                    )}
                  </div>
                  <p>{preset.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. Privacy Controls */}
      <section className="profile-section-card">
        <div className="profile-section-header">
          <div>
            <h3>
              <Shield size={19} /> {t.settingsPrivacySectionTitle}
            </h3>
            <p className="section-subcaption">
              {t.settingsPrivacySectionDesc}
            </p>
          </div>
        </div>

        <div className="privacy-toggles-list">
          <label className="privacy-toggle-row">
            <div className="privacy-toggle-info">
              <div className="privacy-toggle-title">
                <Eye size={16} />
                <strong>{t.privacyPublicProfileLabel}</strong>
              </div>
              <p>{t.privacyPublicProfileDesc}</p>
            </div>
            <input
              type="checkbox"
              className="sr-only-checkbox"
              checked={isPublicProfile}
              disabled={!user}
              onChange={(e) =>
                void handlePrivacyToggle('isPublicProfile', e.target.checked)
              }
            />
            <span
              className={`toggle-switch ${isPublicProfile ? 'on' : 'off'}`}
              aria-hidden="true"
            >
              <span className="toggle-knob" />
            </span>
          </label>

          <label className="privacy-toggle-row">
            <div className="privacy-toggle-info">
              <div className="privacy-toggle-title">
                <strong>{t.privacyShowStatsLabel}</strong>
              </div>
              <p>{t.privacyShowStatsDesc}</p>
            </div>
            <input
              type="checkbox"
              className="sr-only-checkbox"
              checked={showStats}
              disabled={!user}
              onChange={(e) =>
                void handlePrivacyToggle('showStats', e.target.checked)
              }
            />
            <span
              className={`toggle-switch ${showStats ? 'on' : 'off'}`}
              aria-hidden="true"
            >
              <span className="toggle-knob" />
            </span>
          </label>

          <label className="privacy-toggle-row">
            <div className="privacy-toggle-info">
              <div className="privacy-toggle-title">
                <strong>{t.privacyShowFavoritesLabel}</strong>
              </div>
              <p>{t.privacyShowFavoritesDesc}</p>
            </div>
            <input
              type="checkbox"
              className="sr-only-checkbox"
              checked={showFavorites}
              disabled={!user}
              onChange={(e) =>
                void handlePrivacyToggle('showFavorites', e.target.checked)
              }
            />
            <span
              className={`toggle-switch ${showFavorites ? 'on' : 'off'}`}
              aria-hidden="true"
            >
              <span className="toggle-knob" />
            </span>
          </label>
        </div>
      </section>
    </div>
  );
}
