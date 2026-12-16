import { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Disc3,
  Film,
  LogIn,
  MessageSquareQuote,
  MessageSquareText,
  Package,
  Play,
  Trophy,
  UserCheck,
  Users,
} from 'lucide-react';
import type { HueMode } from '../App';
import { useLanguage } from '../context/LanguageContext';

interface LandingPageProps {
  onStartRegister: () => void;
  onStartLogin: () => void;
  pendingLobbyCode?: string | null;
}

type PreviewTab = 'text' | 'images' | 'inventory';

const CONTACT_FRAMES = [
  { index: '01', kanji: '難', tierKey: 'imgTierHard' as const },
  { index: '02', kanji: '準', tierKey: 'imgTierMediumHard' as const },
  { index: '03', kanji: '中', tierKey: 'imgTierMedium' as const },
  { index: '04', kanji: '易', tierKey: 'imgTierEasy' as const },
];

const PREVIEW_CARDS = [
  {
    rank: 'S',
    tierClass: 'preview-rank-s',
    kind: 'ANIME',
    title: 'STEINS;GATE',
    subtitle: '2011 · #003',
  },
  {
    rank: 'SS',
    tierClass: 'preview-rank-ss',
    kind: 'CHAR',
    title: 'KURISU M.',
    subtitle: 'LAB MEM 004',
  },
  {
    rank: 'SSS',
    tierClass: 'preview-rank-sss',
    kind: 'JADE',
    title: 'FRIEREN',
    subtitle: 'IMPERIAL FOIL',
  },
];

function ContactFrameGraphic({ step }: { step: number }) {
  return (
    <svg
      viewBox="0 0 80 100"
      className="contact-frame-svg"
      aria-hidden="true"
      focusable="false"
    >
      <line
        x1="40"
        y1="0"
        x2="40"
        y2="100"
        stroke="currentColor"
        strokeOpacity="0.14"
        strokeWidth="0.75"
      />
      <line
        x1="0"
        y1="50"
        x2="80"
        y2="50"
        stroke="currentColor"
        strokeOpacity="0.14"
        strokeWidth="0.75"
      />

      {step === 0 && (
        <>
          <rect
            x="22"
            y="30"
            width="36"
            height="40"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.38"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          <circle cx="40" cy="48" r="7" fill="currentColor" fillOpacity="0.25" />
          <line
            x1="28"
            y1="62"
            x2="52"
            y2="62"
            stroke="currentColor"
            strokeOpacity="0.34"
            strokeWidth="1.5"
          />
        </>
      )}

      {step === 1 && (
        <>
          <circle cx="40" cy="38" r="11" fill="currentColor" fillOpacity="0.32" />
          <path
            d="M22 76 C24 58, 56 58, 58 76"
            fill="currentColor"
            fillOpacity="0.24"
          />
          <rect
            x="14"
            y="18"
            width="52"
            height="64"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.36"
            strokeWidth="1"
          />
        </>
      )}

      {step === 2 && (
        <>
          <circle cx="40" cy="36" r="13" fill="currentColor" fillOpacity="0.44" />
          <path
            d="M18 82 C20 58, 60 58, 62 82"
            fill="currentColor"
            fillOpacity="0.38"
          />
          <path
            d="M12 22 L12 12 L22 12 M68 22 L68 12 L58 12 M12 78 L12 88 L22 88 M68 78 L68 88 L58 88"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.52"
            strokeWidth="1.25"
          />
        </>
      )}

      {step === 3 && (
        <>
          <circle cx="40" cy="35" r="14" fill="currentColor" fillOpacity="0.74" />
          <path
            d="M16 86 C18 57, 62 57, 64 86"
            fill="currentColor"
            fillOpacity="0.62"
          />
          <path
            d="M10 20 L10 10 L20 10 M70 20 L70 10 L60 10 M10 80 L10 90 L20 90 M70 80 L70 90 L60 90"
            fill="none"
            stroke="var(--accent)"
            strokeWidth="1.6"
          />
          <rect x="52" y="14" width="12" height="4" fill="var(--accent)" />
        </>
      )}
    </svg>
  );
}

export function LandingPage({
  onStartRegister,
  onStartLogin,
  pendingLobbyCode,
}: LandingPageProps) {
  const { t } = useLanguage();
  const [previewTab, setPreviewTab] = useState<PreviewTab>('text');
  const [activeFrameIdx, setActiveFrameIdx] = useState(3);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveFrameIdx((prev) => (prev + 1) % CONTACT_FRAMES.length);
    }, 3200);
    return () => window.clearInterval(timer);
  }, []);

  const modeShowcase: Array<{
    index: string;
    hueMode: HueMode;
    tag: string;
    icon: typeof MessageSquareText;
    title: string;
    desc: string;
  }> = [
    {
      index: '01',
      hueMode: 'text',
      tag: 'SOLO · AI',
      icon: MessageSquareText,
      title: t.landingFeature1Title,
      desc: t.landingFeature1Desc,
    },
    {
      index: '02',
      hueMode: 'images',
      tag: '04 FRAMES',
      icon: Film,
      title: t.landingFeature2Title,
      desc: t.landingFeature2Desc,
    },
    {
      index: '03',
      hueMode: 'openings',
      tag: 'AUDIO · 2–15S',
      icon: Disc3,
      title: t.landingFeature5Title,
      desc: t.landingFeature5Desc,
    },
    {
      index: '04',
      hueMode: 'comments',
      tag: '05 STAGES',
      icon: MessageSquareQuote,
      title: t.landingFeature6Title,
      desc: t.landingFeature6Desc,
    },
    {
      index: '05',
      hueMode: 'multiplayer',
      tag: 'LIVE LOBBY',
      icon: Users,
      title: t.landingFeature3Title,
      desc: t.landingFeature3Desc,
    },
    {
      index: '06',
      hueMode: 'inventory',
      tag: 'E → SSS',
      icon: Package,
      title: t.landingFeatureCardsTitle,
      desc: t.landingFeatureCardsDesc,
    },
    {
      index: '07',
      hueMode: 'leaderboard',
      tag: 'TOP 100',
      icon: Trophy,
      title: t.landingFeature4Title,
      desc: t.landingFeature4Desc,
    },
    {
      index: '08',
      hueMode: 'profile',
      tag: 'SOCIAL',
      icon: UserCheck,
      title: t.landingFeatureSocialTitle,
      desc: t.landingFeatureSocialDesc,
    },
  ];

  const previewTabs: Array<{
    id: PreviewTab;
    label: string;
    icon: typeof MessageSquareText;
  }> = [
    {
      id: 'text',
      label: t.landingPreviewTabClues,
      icon: MessageSquareText,
    },
    {
      id: 'images',
      label: t.landingPreviewTabFrames,
      icon: Film,
    },
    {
      id: 'inventory',
      label: t.landingPreviewTabCards,
      icon: Package,
    },
  ];

  return (
    <div className="landing-page">
      {pendingLobbyCode && (
        <div className="verify-email-banner" role="status">
          <div className="verify-email-banner-text">
            <Users size={17} strokeWidth={1.9} />
            <span>
              {t.mpPendingInviteLogin}{' '}
              <strong className="font-mono">{pendingLobbyCode}</strong>.
            </span>
          </div>
          <button
            type="button"
            className="btn-tactile btn-tactile-primary sm"
            onClick={onStartLogin}
          >
            <LogIn size={14} strokeWidth={2} />
            <span>{t.signIn}</span>
          </button>
        </div>
      )}

      {/* Game-Portal Hero Banner */}
      <section
        className="landing-portal-hero"
        aria-labelledby="landing-hero-heading"
      >
        <div className="landing-hero-grid">
          <div className="landing-hero-left">
            <div className="stat-pill landing-kicker-pill">
              <span className="guessu-emblem sm" aria-hidden="true">
                <span className="guessu-emblem-glyph">G</span>
              </span>
              <span className="landing-kicker-text">{t.landingKicker}</span>
            </div>

            <h1 id="landing-hero-heading" className="landing-headline">
              {t.landingHeadlineLead}
              <span className="landing-headline-accent">
                {t.landingHeadlineAccent}
              </span>
            </h1>

            <p className="landing-subcopy">{t.landingSubcopy}</p>

            <div className="landing-cta-row">
              <button
                type="button"
                className="btn-tactile btn-tactile-primary lg"
                onClick={onStartRegister}
              >
                <Play size={16} strokeWidth={2.4} fill="currentColor" />
                <span>{t.landingCtaPrimary}</span>
              </button>
              <button
                type="button"
                className="btn-tactile btn-tactile-secondary lg"
                onClick={onStartLogin}
              >
                <LogIn size={16} strokeWidth={2} />
                <span>{t.landingCtaSecondary}</span>
              </button>
            </div>

            <div
              className="landing-stats-row"
              aria-label="Platform telemetry"
            >
              <div className="stat-pill">
                <span className="stat-pill-value">21,400+</span>
                <span className="stat-pill-label">
                  {t.landingMetaFranchises}
                </span>
              </div>
              <div className="stat-pill">
                <span className="stat-pill-value">06</span>
                <span className="stat-pill-label">{t.landingMetaClues}</span>
              </div>
              <div className="stat-pill">
                <span className="stat-pill-value">04</span>
                <span className="stat-pill-label">{t.landingMetaFrames}</span>
              </div>
              <div className="stat-pill correct">
                <span className="stat-pill-value">LIVE</span>
                <span className="stat-pill-label">{t.landingMetaMode}</span>
              </div>
            </div>
          </div>

          {/* Right Column: Interactive Live Game Mode Preview Card */}
          <div
            className="portal-preview-card"
            data-hue-mode={previewTab}
            aria-label="Interactive gameplay preview"
          >
            <div className="portal-preview-tabs" role="tablist">
              {previewTabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = previewTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    data-hue-mode={tab.id}
                    className={`portal-preview-tab ${isActive ? 'active' : ''}`}
                    onClick={() => setPreviewTab(tab.id)}
                  >
                    <Icon size={14} strokeWidth={2} aria-hidden="true" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="portal-preview-body">
              {previewTab === 'text' && (
                <div className="portal-preview-pane">
                  <div className="portal-preview-head">
                    <span className="dossier-file-id">
                      {t.landingPreviewFileTag}
                    </span>
                    <span className="dossier-step-tag">
                      {t.landingPreviewStepTag}
                    </span>
                  </div>

                  <div className="dossier-clue-row">
                    <div className="dossier-clue-meta">
                      <span className="dossier-clue-index">
                        {t.clueStepLabel} 1
                      </span>
                      <span className="dossier-tier-chip hard">
                        {t.mpClueHard}
                      </span>
                    </div>
                    <p className="dossier-clue-copy">{t.landingPreviewClue1}</p>
                  </div>

                  <div className="dossier-clue-row highlighted">
                    <div className="dossier-clue-meta">
                      <span className="dossier-clue-index">
                        {t.clueStepLabel} 2
                      </span>
                      <span className="dossier-tier-chip medium">
                        {t.mpClueMedium}
                      </span>
                    </div>
                    <p className="dossier-clue-copy">{t.landingPreviewClue2}</p>
                  </div>

                  <div className="dossier-answer-strip">
                    <span className="dossier-answer-left">
                      <CheckCircle2 size={15} strokeWidth={2.1} />
                      <span>{t.landingPreviewMatchedLabel}</span>
                      <span className="dossier-answer-title">STEINS;GATE</span>
                    </span>
                    <span className="dossier-answer-mmr">+22 MMR</span>
                  </div>
                </div>
              )}

              {previewTab === 'images' && (
                <div className="portal-preview-pane">
                  <div className="portal-preview-head">
                    <span className="dossier-file-id">
                      {t.landingContactHeader}
                    </span>
                    <span className="contact-sheet-stamp">
                      {t.landingContactStamp}
                    </span>
                  </div>

                  <div className="contact-sheet-strip">
                    {CONTACT_FRAMES.map((frame, idx) => {
                      const isActive = idx === activeFrameIdx;
                      return (
                        <button
                          key={frame.index}
                          type="button"
                          className={`contact-frame-cell ${isActive ? 'active-frame' : ''}`}
                          onClick={() => setActiveFrameIdx(idx)}
                          aria-pressed={isActive}
                        >
                          <div className="contact-frame-top">
                            <span>{frame.index}</span>
                            <span>{frame.kanji}</span>
                          </div>
                          <div className="contact-frame-viewport">
                            <ContactFrameGraphic step={idx} />
                          </div>
                          <span className="contact-frame-label">
                            {t[frame.tierKey]}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="portal-preview-foot-strip font-mono">
                    <span>
                      {t.imgFrameCounterPrefix} {activeFrameIdx + 1} / 4
                    </span>
                    <span className="portal-preview-accent-readout">
                      {t[CONTACT_FRAMES[activeFrameIdx].tierKey]}
                    </span>
                  </div>
                </div>
              )}

              {previewTab === 'inventory' && (
                <div className="portal-preview-pane">
                  <div className="portal-preview-head">
                    <span className="dossier-file-id">
                      {t.landingFeatureCardsTitle} · {t.packCardsCountLabel}
                    </span>
                    <span className="dossier-step-tag">JADE · SSS</span>
                  </div>

                  <div className="portal-cards-strip">
                    {PREVIEW_CARDS.map((card) => (
                      <div
                        key={card.rank}
                        className={`portal-mini-card ${card.tierClass}`}
                      >
                        <div className="portal-mini-card-top">
                          <span className="portal-mini-card-rank font-mono">
                            {card.rank}
                          </span>
                          <span className="portal-mini-card-kind font-mono">
                            {card.kind}
                          </span>
                        </div>
                        <div className="portal-mini-card-art" aria-hidden="true">
                          <span className="portal-mini-card-monogram font-display">
                            {card.title.slice(0, 1)}
                          </span>
                        </div>
                        <div className="portal-mini-card-meta">
                          <strong className="portal-mini-card-title">
                            {card.title}
                          </strong>
                          <span className="portal-mini-card-sub font-mono">
                            {card.subtitle}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="portal-preview-foot-strip font-mono">
                    <span>DROP RATE: WIN STREAK BONUS</span>
                    <span className="portal-preview-accent-readout">
                      E → SSS
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Compact 8-Module Hue-Coded Mode Showcase Grid (1 -> 2 -> 4 cols) */}
      <section
        className="portal-modes-section"
        aria-labelledby="portal-modes-heading"
      >
        <div className="portal-modes-header">
          <h2 id="portal-modes-heading" className="portal-modes-title">
            {t.landingModesHeading}
          </h2>
          <span className="stat-pill">{t.landingModesBadge}</span>
        </div>

        <div className="portal-modes-grid">
          {modeShowcase.map((item) => {
            const IconComponent = item.icon;
            return (
              <button
                key={item.index}
                type="button"
                data-hue-mode={item.hueMode}
                className="portal-mode-card"
                onClick={onStartRegister}
              >
                <div className="portal-mode-card-top">
                  <span className="portal-mode-icon-box">
                    <IconComponent size={18} strokeWidth={2} aria-hidden="true" />
                  </span>
                  <span className="portal-mode-tag font-mono">{item.tag}</span>
                </div>
                <h3 className="portal-mode-title">{item.title}</h3>
                <p className="portal-mode-desc">{item.desc}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Clean Game-Portal Footer */}
      <footer className="landing-footer">
        <div className="landing-footer-left">
          <span className="guessu-emblem sm" aria-hidden="true">
            <span className="guessu-emblem-glyph">G</span>
          </span>
          <span className="landing-footer-brand">{t.brandTitle}</span>
          <span className="landing-footer-note">{t.landingFooterTagline}</span>
        </div>
        <button
          type="button"
          className="btn-tactile btn-tactile-secondary"
          onClick={onStartRegister}
        >
          <span>{t.landingFooterCta}</span>
          <ArrowRight size={15} strokeWidth={2} />
        </button>
      </footer>
    </div>
  );
}
