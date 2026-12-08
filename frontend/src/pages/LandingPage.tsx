import { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Disc3,
  Film,
  LogIn,
  MessageSquareQuote,
  MessageSquareText,
  Trophy,
  Users,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

interface LandingPageProps {
  onStartRegister: () => void;
  onStartLogin: () => void;
  pendingLobbyCode?: string | null;
}

const CONTACT_FRAMES = [
  { index: '01', kanji: '難', tierKey: 'imgTierHard' as const },
  { index: '02', kanji: '準', tierKey: 'imgTierMediumHard' as const },
  { index: '03', kanji: '中', tierKey: 'imgTierMedium' as const },
  { index: '04', kanji: '易', tierKey: 'imgTierEasy' as const },
];

function ContactFrameGraphic({ step }: { step: number }) {
  // Progressive archival viewfinder illustration: tight obscure crop (step 1) -> clear framed subject (step 4)
  return (
    <svg
      viewBox="0 0 80 100"
      className="contact-frame-svg"
      aria-hidden="true"
      focusable="false"
    >
      {/* Subtle archival film grid */}
      <line
        x1="40"
        y1="0"
        x2="40"
        y2="100"
        stroke="currentColor"
        strokeOpacity="0.12"
        strokeWidth="0.75"
      />
      <line
        x1="0"
        y1="50"
        x2="80"
        y2="50"
        stroke="currentColor"
        strokeOpacity="0.12"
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
            strokeOpacity="0.35"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          <circle cx="40" cy="48" r="7" fill="currentColor" fillOpacity="0.22" />
          <line
            x1="28"
            y1="62"
            x2="52"
            y2="62"
            stroke="currentColor"
            strokeOpacity="0.3"
            strokeWidth="1.5"
          />
        </>
      )}

      {step === 1 && (
        <>
          <circle cx="40" cy="38" r="11" fill="currentColor" fillOpacity="0.28" />
          <path
            d="M22 76 C24 58, 56 58, 58 76"
            fill="currentColor"
            fillOpacity="0.2"
          />
          <rect
            x="14"
            y="18"
            width="52"
            height="64"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.32"
            strokeWidth="1"
          />
        </>
      )}

      {step === 2 && (
        <>
          <circle cx="40" cy="36" r="13" fill="currentColor" fillOpacity="0.4" />
          <path
            d="M18 82 C20 58, 60 58, 62 82"
            fill="currentColor"
            fillOpacity="0.34"
          />
          <path
            d="M12 22 L12 12 L22 12 M68 22 L68 12 L58 12 M12 78 L12 88 L22 88 M68 78 L68 88 L58 88"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.45"
            strokeWidth="1.25"
          />
        </>
      )}

      {step === 3 && (
        <>
          <circle cx="40" cy="35" r="14" fill="currentColor" fillOpacity="0.72" />
          <path
            d="M16 86 C18 57, 62 57, 64 86"
            fill="currentColor"
            fillOpacity="0.6"
          />
          <path
            d="M10 20 L10 10 L20 10 M70 20 L70 10 L60 10 M10 80 L10 90 L20 90 M70 80 L70 90 L60 90"
            fill="none"
            stroke="#E03E2D"
            strokeWidth="1.5"
          />
          <rect x="52" y="14" width="12" height="4" fill="#E03E2D" />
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
  const [activeFrameIdx, setActiveFrameIdx] = useState(3);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveFrameIdx((prev) => (prev + 1) % CONTACT_FRAMES.length);
    }, 3200);
    return () => window.clearInterval(timer);
  }, []);

  const features = [
    {
      index: '01',
      icon: MessageSquareText,
      title: t.landingFeature1Title,
      desc: t.landingFeature1Desc,
    },
    {
      index: '02',
      icon: Film,
      title: t.landingFeature2Title,
      desc: t.landingFeature2Desc,
    },
    {
      index: '03',
      icon: Disc3,
      title: t.landingFeature5Title,
      desc: t.landingFeature5Desc,
    },
    {
      index: '04',
      icon: MessageSquareQuote,
      title: t.landingFeature6Title,
      desc: t.landingFeature6Desc,
    },
    {
      index: '05',
      icon: Users,
      title: t.landingFeature3Title,
      desc: t.landingFeature3Desc,
    },
    {
      index: '06',
      icon: Trophy,
      title: t.landingFeature4Title,
      desc: t.landingFeature4Desc,
    },
  ];

  return (
    <div className="landing-page">
      {pendingLobbyCode && (
        <div className="verify-email-banner" role="status">
          <div className="verify-email-banner-text">
            <Users size={17} strokeWidth={1.75} />
            <span>
              {t.mpPendingInviteLogin}{' '}
              <strong className="font-mono">{pendingLobbyCode}</strong>.
            </span>
          </div>
          <button
            type="button"
            className="verify-email-banner-btn"
            onClick={onStartLogin}
          >
            <LogIn size={15} strokeWidth={1.75} />
            <span>{t.signIn}</span>
          </button>
        </div>
      )}

      {/* Asymmetric Editorial Hero */}
      <section className="landing-hero" aria-labelledby="landing-hero-heading">
        <div className="landing-hero-left">
          <div className="landing-kicker">
            <span className="landing-kicker-dot" aria-hidden="true" />
            <span>{t.landingKicker}</span>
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
              className="editorial-btn-primary"
              onClick={onStartRegister}
            >
              <span>{t.landingCtaPrimary}</span>
              <ArrowRight size={16} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className="editorial-btn-secondary"
              onClick={onStartLogin}
            >
              <span>{t.landingCtaSecondary}</span>
            </button>
          </div>

          <div className="landing-meta-strip" aria-label="Archive specifications">
            <div className="landing-meta-item">
              <span className="landing-meta-value">21,400+</span>
              <span className="landing-meta-label">
                {t.landingMetaFranchises}
              </span>
            </div>
            <span className="landing-meta-sep" aria-hidden="true" />
            <div className="landing-meta-item">
              <span className="landing-meta-value">06</span>
              <span className="landing-meta-label">{t.landingMetaClues}</span>
            </div>
            <span className="landing-meta-sep" aria-hidden="true" />
            <div className="landing-meta-item">
              <span className="landing-meta-value">04</span>
              <span className="landing-meta-label">{t.landingMetaFrames}</span>
            </div>
            <span className="landing-meta-sep" aria-hidden="true" />
            <div className="landing-meta-item">
              <span className="landing-meta-value">LIVE</span>
              <span className="landing-meta-label">{t.landingMetaMode}</span>
            </div>
          </div>
        </div>

        {/* Right Column: Overlapping Archival Clue Dossier + Contact Sheet Strip */}
        <div
          className="landing-hero-right"
          aria-label="Interactive editorial gameplay preview"
        >
          <div className="dossier-clue-card">
            <div className="dossier-card-topbar">
              <span className="dossier-file-id">{t.landingPreviewFileTag}</span>
              <span className="dossier-step-tag">
                {t.landingPreviewStepTag}
              </span>
            </div>

            <div className="dossier-clues-body">
              <div className="dossier-clue-row">
                <div className="dossier-clue-meta">
                  <span className="dossier-clue-index">01 // CLUE</span>
                  <span className="dossier-tier-chip hard">
                    {t.mpClueHard}
                  </span>
                </div>
                <p className="dossier-clue-copy">{t.landingPreviewClue1}</p>
              </div>

              <div className="dossier-clue-row highlighted">
                <div className="dossier-clue-meta">
                  <span className="dossier-clue-index">02 // CLUE</span>
                  <span className="dossier-tier-chip medium">
                    {t.mpClueMedium}
                  </span>
                </div>
                <p className="dossier-clue-copy">{t.landingPreviewClue2}</p>
              </div>

              <div className="dossier-answer-strip">
                <span className="dossier-answer-left">
                  <CheckCircle2 size={15} strokeWidth={1.75} />
                  <span>{t.landingPreviewMatchedLabel}</span>
                  <span className="dossier-answer-title">STEINS;GATE</span>
                </span>
                <span className="dossier-answer-mmr">+22 MMR</span>
              </div>
            </div>
          </div>

          <div className="dossier-contact-sheet">
            <div className="contact-sheet-header">
              <span className="contact-sheet-title">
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
                    style={{ border: 'none', textAlign: 'left', cursor: 'pointer' }}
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
          </div>
        </div>
      </section>

      {/* 4-Column Editorial Hairline Feature Index Strip */}
      <section
        className="landing-feature-strip"
        aria-label="Core game modes"
      >
        {features.map((item) => {
          const IconComponent = item.icon;
          return (
            <article key={item.index} className="landing-feature-cell">
              <div className="landing-feature-head">
                <span className="landing-feature-index">{item.index} //</span>
                <IconComponent size={18} strokeWidth={1.75} />
              </div>
              <h2 className="landing-feature-title">{item.title}</h2>
              <p className="landing-feature-desc">{item.desc}</p>
            </article>
          );
        })}
      </section>

      {/* Clean Minimal Editorial Footer */}
      <footer className="landing-footer">
        <div className="landing-footer-left">
          <span className="landing-footer-brand">{t.brandTitle}</span>
          <span className="landing-footer-note">{t.landingFooterTagline}</span>
        </div>
        <button
          type="button"
          className="editorial-btn-secondary"
          onClick={onStartRegister}
        >
          <span>{t.landingFooterCta}</span>
          <ArrowRight size={15} strokeWidth={1.75} />
        </button>
      </footer>
    </div>
  );
}
