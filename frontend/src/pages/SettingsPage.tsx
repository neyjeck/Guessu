import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Eye,
  Info,
  Palette,
  Settings,
  Shield,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AppTheme, useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useAudioSettings } from '../hooks/useAudioSettings';

export function SettingsPage() {
  const { user, theme, setTheme, updateProfile } = useAuth();
  const { t } = useLanguage();
  const {
    volume,
    muted,
    effectiveVolumePercent,
    isHardwareVolumeOnly,
    setVolumePercent,
    toggleMuted,
  } = useAudioSettings();

  const AudioVolumeIcon =
    muted || volume <= 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  const [isPublicProfile, setIsPublicProfile] = useState(
    user?.isPublicProfile ?? true,
  );
  const [showStats, setShowStats] = useState(user?.showStats ?? true);
  const [showFavorites, setShowFavorites] = useState(
    user?.showFavorites ?? true,
  );
  const [showSavedToast, setShowSavedToast] = useState(false);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (user) {
      setIsPublicProfile(user.isPublicProfile);
      setShowStats(user.showStats);
      setShowFavorites(user.showFavorites);
    }
  }, [user]);

  const triggerSavedToast = () => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setShowSavedToast(true);
    toastTimerRef.current = window.setTimeout(() => {
      setShowSavedToast(false);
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
    triggerSavedToast();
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
        triggerSavedToast();
      } catch {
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
    <section
      className="settings-editorial-page"
      data-hue-mode="profile"
      aria-label={t.settingsTitle}
    >
      {showSavedToast && (
        <div
          className="editorial-toast success"
          role="status"
          aria-live="polite"
        >
          <CheckCircle2 size={15} strokeWidth={1.75} />
          <span>{t.settingsSavedToast}</span>
        </div>
      )}

      <header className="game-header-banner">
        <div className="game-header-banner-main">
          <div className="game-header-banner-left">
            <span className="game-header-banner-icon" aria-hidden="true">
              <Settings size={20} strokeWidth={2} />
            </span>
            <div className="game-header-banner-copy">
              <h1 className="game-header-banner-title">{t.settingsTitle}</h1>
              <p className="game-header-banner-sub">{t.settingsSubtitle}</p>
            </div>
          </div>
        </div>
      </header>

      {/* 1. Appearance / Archival Palettes */}
      <section className="editorial-panel">
        <div className="editorial-panel-head">
          <div>
            <span className="editorial-kicker font-mono">
              01 // {t.settingsThemeSectionTitle}
            </span>
            <h3 className="editorial-panel-title">
              <Palette size={16} strokeWidth={1.75} />
              <span>{t.settingsThemeSectionTitle}</span>
            </h3>
            <p className="editorial-panel-sub">{t.settingsThemeSectionDesc}</p>
          </div>
        </div>

        <div className="editorial-panel-body">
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
                          <Check size={13} strokeWidth={2} />
                        </span>
                      )}
                    </div>
                    <p>{preset.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2. Audio / Sound Controls (Synced globally with Opening Audio Deck) */}
      <section className="editorial-panel">
        <div className="editorial-panel-head">
          <div>
            <span className="editorial-kicker font-mono">
              02 // {t.settingsAudioSectionTitle}
            </span>
            <h3 className="editorial-panel-title">
              <Volume2 size={16} strokeWidth={1.75} />
              <span>{t.settingsAudioSectionTitle}</span>
            </h3>
            <p className="editorial-panel-sub">
              {t.settingsAudioSectionDesc}
            </p>
          </div>
        </div>

        <div className="editorial-panel-body">
          <div className="settings-audio-card">
            <div className="settings-audio-head">
              <label
                htmlFor="settings-master-volume"
                className="settings-audio-label"
              >
                <AudioVolumeIcon size={15} strokeWidth={1.75} />
                <span>{t.settingsAudioVolumeLabel}</span>
              </label>

              <div className="settings-audio-readout-wrap">
                {muted && (
                  <span className="settings-audio-muted-stamp font-mono">
                    {t.settingsAudioMutedTag}
                  </span>
                )}
                <span
                  className="settings-audio-readout font-mono"
                  aria-live="polite"
                >
                  {effectiveVolumePercent}%
                </span>
              </div>
            </div>

            <div className="settings-audio-controls-row">
              <button
                type="button"
                className={`btn-tactile btn-tactile-secondary sm settings-audio-mute-btn ${
                  muted ? 'is-muted' : ''
                }`}
                aria-pressed={muted}
                aria-label={
                  muted ? t.settingsAudioUnmuteBtn : t.settingsAudioMuteBtn
                }
                onClick={toggleMuted}
              >
                <AudioVolumeIcon size={15} strokeWidth={2} />
                <span>
                  {muted ? t.settingsAudioUnmuteBtn : t.settingsAudioMuteBtn}
                </span>
              </button>

              <div className="settings-audio-slider-wrap">
                <input
                  id="settings-master-volume"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={effectiveVolumePercent}
                  aria-label={t.settingsAudioVolumeLabel}
                  aria-valuetext={`${effectiveVolumePercent}%`}
                  className="settings-audio-slider"
                  onChange={(e) => {
                    const nextPct = Number.parseInt(e.target.value, 10);
                    if (Number.isFinite(nextPct)) {
                      setVolumePercent(nextPct);
                    }
                  }}
                />
                <div className="settings-audio-ticks font-mono">
                  {[0, 25, 50, 75, 100].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={`settings-audio-tick-btn ${
                        effectiveVolumePercent === preset ? 'active' : ''
                      }`}
                      onClick={() => setVolumePercent(preset)}
                    >
                      {preset}%
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {isHardwareVolumeOnly && (
              <p className="settings-audio-ios-note" role="note">
                <Info size={14} strokeWidth={1.75} />
                <span>{t.settingsAudioIosHint}</span>
              </p>
            )}
          </div>
        </div>
      </section>

      {/* 3. Privacy Controls */}
      <section className="editorial-panel">
        <div className="editorial-panel-head">
          <div>
            <span className="editorial-kicker font-mono">
              03 // {t.settingsPrivacySectionTitle}
            </span>
            <h3 className="editorial-panel-title">
              <Shield size={16} strokeWidth={1.75} />
              <span>{t.settingsPrivacySectionTitle}</span>
            </h3>
            <p className="editorial-panel-sub">
              {t.settingsPrivacySectionDesc}
            </p>
          </div>
        </div>

        <div className="editorial-panel-body">
          <div className="privacy-toggles-list">
            <label className="privacy-toggle-row">
              <div className="privacy-toggle-info">
                <div className="privacy-toggle-title">
                  <Eye size={15} strokeWidth={1.75} />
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
        </div>
      </section>
    </section>
  );
}
