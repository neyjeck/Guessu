import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Disc3,
  Loader2,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { resolveBackendUrl } from '../api/client';
import { useLanguage } from '../context/LanguageContext';
import {
  applyAudioSettingsToElement,
  useAudioSettings,
} from '../hooks/useAudioSettings';

export interface OpeningAudioTierSpec {
  step: 1 | 2 | 3 | 4;
  startSec: number;
  endSec: number;
  soloPoints: number;
  mpBasePoints: number;
}

export const OPENING_TIERS: readonly OpeningAudioTierSpec[] = [
  { step: 1, startSec: 0, endSec: 2, soloPoints: 25, mpBasePoints: 1000 },
  { step: 2, startSec: 2, endSec: 5, soloPoints: 18, mpBasePoints: 750 },
  { step: 3, startSec: 5, endSec: 10, soloPoints: 12, mpBasePoints: 500 },
  { step: 4, startSec: 10, endSec: 15, soloPoints: 7, mpBasePoints: 300 },
] as const;

const LOCKED_TIMELINE_MAX_SEC = 15;

function formatDeckTimestamp(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const wholeSec = Math.floor(rem);
  const tenths = Math.floor((rem - wholeSec) * 10);
  return `${String(mins).padStart(2, '0')}:${String(wholeSec).padStart(2, '0')}.${tenths}`;
}

interface OpeningAudioDeckProps {
  roundToken: string;
  audioUrl: string | null;
  currentStep: number;
  isLocked: boolean;
  mode: 'solo' | 'multiplayer';
  autoPlayOnChange?: boolean;
  isViewActive?: boolean;
  onUnlockNextSegment?: () => void;
  canUnlockNext?: boolean;
}

export function OpeningAudioDeck({
  roundToken,
  audioUrl,
  currentStep,
  isLocked,
  mode,
  autoPlayOnChange = true,
  isViewActive = true,
  onUnlockNextSegment,
  canUnlockNext = false,
}: OpeningAudioDeckProps) {
  const { t } = useLanguage();

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const stopAtSecRef = useRef<number | null>(null);
  const prevRoundTokenRef = useRef<string>('');
  const prevStepRef = useRef<number>(1);
  const timelineRef = useRef<HTMLDivElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [hasAudioError, setHasAudioError] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [activeSegmentOnly, setActiveSegmentOnly] = useState<number | null>(
    null,
  );
  const {
    volume,
    muted,
    effectiveVolumePercent,
    isHardwareVolumeOnly,
    setVolumePercent,
    toggleMuted,
  } = useAudioSettings();

  const clampedStep = Math.min(4, Math.max(1, Math.floor(currentStep || 1)));
  const currentTier = OPENING_TIERS[clampedStep - 1] ?? OPENING_TIERS[0];
  const unlockedEndSec = currentTier.endSec;

  const resolvedAudioSrc = audioUrl ? resolveBackendUrl(audioUrl) : '';

  // Sync shared global audio settings to audio element immediately (with iOS Safari fallback)
  useEffect(() => {
    applyAudioSettingsToElement(audioRef.current, { volume, muted });
  }, [volume, muted, resolvedAudioSrc]);

  // Pause audio cleanly if the tab/view becomes inactive
  useEffect(() => {
    if (!isViewActive) {
      const audio = audioRef.current;
      if (audio && !audio.paused) {
        audio.pause();
      }
    }
  }, [isViewActive]);

  const stopRaf = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const enforceClamp = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const nowSec = audio.currentTime || 0;
    const hardLimit = isLocked ? unlockedEndSec : null;
    const targetStop =
      stopAtSecRef.current !== null && hardLimit !== null
        ? Math.min(stopAtSecRef.current, hardLimit)
        : (stopAtSecRef.current ?? hardLimit);

    if (targetStop !== null && nowSec >= targetStop - 0.025) {
      audio.pause();
      audio.currentTime = targetStop;
      setCurrentTime(targetStop);
      setIsPlaying(false);
      stopAtSecRef.current = null;
      return;
    }

    setCurrentTime(nowSec);
  }, [isLocked, unlockedEndSec]);

  // 60fps playhead tracking + strict sub-frame audio clamping
  useEffect(() => {
    if (!isPlaying) {
      stopRaf();
      return;
    }

    const tick = () => {
      enforceClamp();
      const audio = audioRef.current;
      if (audio && !audio.paused && !audio.ended) {
        rafRef.current = window.requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return stopRaf;
  }, [isPlaying, enforceClamp, stopRaf]);

  const playRange = useCallback(
    async (startSec: number, endSec: number | null, segmentStep: number | null) => {
      const audio = audioRef.current;
      if (!audio || !resolvedAudioSrc) return;

      const effectiveStart = isLocked
        ? Math.max(0, Math.min(startSec, unlockedEndSec - 0.05))
        : Math.max(0, startSec);
      const effectiveEnd = isLocked
        ? Math.min(endSec ?? unlockedEndSec, unlockedEndSec)
        : endSec;

      stopAtSecRef.current = effectiveEnd;
      setActiveSegmentOnly(segmentStep);
      setHasAudioError(false);
      applyAudioSettingsToElement(audio, { volume, muted });

      try {
        audio.currentTime = effectiveStart;
      } catch {
        // Metadata may still be loading; seek once loaded
      }
      setCurrentTime(effectiveStart);

      try {
        await audio.play();
        setAutoplayBlocked(false);
        setIsPlaying(true);
      } catch (err) {
        const name = (err as { name?: string })?.name ?? '';
        if (name === 'NotAllowedError' || name === 'AbortError') {
          setAutoplayBlocked(true);
        }
        setIsPlaying(false);
      }
    },
    [isLocked, unlockedEndSec, resolvedAudioSrc, volume, muted],
  );

  // Reset & optionally autoplay when round changes or step unlocks
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !resolvedAudioSrc) return;

    const isNewRound = prevRoundTokenRef.current !== roundToken;
    const stepIncreased = !isNewRound && clampedStep > prevStepRef.current;

    prevRoundTokenRef.current = roundToken;
    prevStepRef.current = clampedStep;

    if (isNewRound) {
      stopAtSecRef.current = isLocked ? unlockedEndSec : null;
      setCurrentTime(0);
      setDuration(0);
      setHasAudioError(false);
      setAutoplayBlocked(false);
      setActiveSegmentOnly(null);
      setIsPlaying(false);
      audio.pause();
      audio.load();

      if (autoPlayOnChange && isViewActive) {
        void playRange(0, isLocked ? unlockedEndSec : null, null);
      }
      return;
    }

    if (stepIncreased && isLocked && autoPlayOnChange && isViewActive) {
      // Automatically play the newly unlocked segment (e.g., 2-5s, 5-10s, 10-15s)
      void playRange(currentTier.startSec, currentTier.endSec, currentTier.step);
    }
  }, [
    roundToken,
    resolvedAudioSrc,
    clampedStep,
    isLocked,
    unlockedEndSec,
    currentTier.startSec,
    currentTier.endSec,
    currentTier.step,
    autoPlayOnChange,
    isViewActive,
    playRange,
  ]);

  // When round finishes (unlocks full preview), lift clamp seamlessly
  useEffect(() => {
    if (!isLocked) {
      stopAtSecRef.current = null;
      setActiveSegmentOnly(null);
    }
  }, [isLocked]);

  const handleTogglePlayPause = () => {
    const audio = audioRef.current;
    if (!audio || !resolvedAudioSrc) return;

    if (!audio.paused) {
      audio.pause();
      setIsPlaying(false);
      return;
    }

    if (isLocked) {
      const atEnd = (audio.currentTime || 0) >= unlockedEndSec - 0.08;
      const start = atEnd ? 0 : audio.currentTime || 0;
      void playRange(start, unlockedEndSec, null);
    } else {
      const atEnd = duration > 0 && (audio.currentTime || 0) >= duration - 0.1;
      void playRange(atEnd ? 0 : audio.currentTime || 0, null, null);
    }
  };

  const handleTimelineSeek = (clientX: number) => {
    const bar = timelineRef.current;
    const audio = audioRef.current;
    if (!bar || !audio || !resolvedAudioSrc) return;

    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));

    if (isLocked) {
      const requestedSec = ratio * LOCKED_TIMELINE_MAX_SEC;
      const clampedSec = Math.max(0, Math.min(requestedSec, unlockedEndSec - 0.05));
      void playRange(clampedSec, unlockedEndSec, null);
    } else if (duration > 0) {
      const targetSec = ratio * duration;
      audio.currentTime = targetSec;
      setCurrentTime(targetSec);
      if (audio.paused) {
        void playRange(targetSec, null, null);
      }
    }
  };

  const displayTotalSec = isLocked
    ? LOCKED_TIMELINE_MAX_SEC
    : duration > 0
      ? duration
      : LOCKED_TIMELINE_MAX_SEC;
  const playheadPct =
    displayTotalSec > 0
      ? Math.max(0, Math.min(100, (currentTime / displayTotalSec) * 100))
      : 0;
  const unlockedPct = isLocked
    ? Math.max(0, Math.min(100, (unlockedEndSec / LOCKED_TIMELINE_MAX_SEC) * 100))
    : 100;

  const tierRangeLabelMap: Record<1 | 2 | 3 | 4, string> = {
    1: t.opTierShort1,
    2: t.opTierShort2,
    3: t.opTierShort3,
    4: t.opTierShort4,
  };

  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <div className="op-tape-deck" role="region" aria-label={t.opDeckTag}>
      {/* Hidden native audio element with strict anti-spoiler proxy source */}
      <audio
        ref={audioRef}
        src={resolvedAudioSrc || undefined}
        preload="auto"
        playsInline
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          applyAudioSettingsToElement(el, { volume, muted });
          if (Number.isFinite(el.duration) && el.duration > 0) {
            setDuration(el.duration);
          }
          setIsBuffering(false);
        }}
        onWaiting={() => setIsBuffering(true)}
        onCanPlay={() => setIsBuffering(false)}
        onPlaying={() => {
          setIsBuffering(false);
          setIsPlaying(true);
          setAutoplayBlocked(false);
        }}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          stopAtSecRef.current = null;
        }}
        onTimeUpdate={() => enforceClamp()}
        onSeeking={(e) => {
          if (isLocked && e.currentTarget.currentTime > unlockedEndSec) {
            e.currentTarget.currentTime = unlockedEndSec;
            setCurrentTime(unlockedEndSec);
          }
        }}
        onError={() => {
          setIsBuffering(false);
          setIsPlaying(false);
          if (resolvedAudioSrc) {
            setHasAudioError(true);
          }
        }}
      />

      {/* Deck Top Header Strip */}
      <div className="op-deck-head">
        <div className="op-deck-head-left">
          <Disc3
            size={15}
            strokeWidth={1.75}
            className={isPlaying ? 'op-disc-spin' : ''}
          />
          <span className="op-deck-label font-mono">{t.opDeckTag}</span>
          {!isLocked && (
            <span className="op-deck-unlocked-stamp font-mono">
              {t.opFullTrackUnlocked}
            </span>
          )}
        </div>

        <div className="op-deck-head-right">
          <span className="op-deck-timecode font-mono" aria-live="off">
            <strong className="op-time-current">
              {formatDeckTimestamp(currentTime)}
            </strong>
            <span className="op-time-sep"> / </span>
            <span className="op-time-total">
              {formatDeckTimestamp(isLocked ? LOCKED_TIMELINE_MAX_SEC : displayTotalSec)}
            </span>
          </span>
        </div>
      </div>

      {/* Autoplay Blocked Crisp One-Tap Banner */}
      {autoplayBlocked && (
        <button
          type="button"
          className="btn-tactile btn-tactile-primary op-autoplay-cta"
          onClick={() =>
            void playRange(
              isLocked && clampedStep > 1 ? currentTier.startSec : 0,
              isLocked ? unlockedEndSec : null,
              null,
            )
          }
        >
          <Play size={15} strokeWidth={2} />
          <span>{t.opAutoplayBlockedCta}</span>
        </button>
      )}

      {hasAudioError && (
        <div className="op-audio-error-strip font-mono" role="alert">
          <span>{t.opAudioErrorLabel}</span>
          <button
            type="button"
            className="op-retry-audio-btn"
            aria-label={t.opRetryAudioAria}
            title={t.opRetryAudioAria}
            onClick={() => {
              setHasAudioError(false);
              audioRef.current?.load();
              void playRange(0, isLocked ? unlockedEndSec : null, null);
            }}
          >
            <RotateCcw size={13} strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Primary Transport Row: Play/Pause + Quick Replay Controls + Volume */}
      <div className="op-deck-transport">
        <div className="op-transport-left">
          <button
            type="button"
            className={`btn-tactile ${isPlaying ? 'btn-tactile-secondary playing' : 'btn-tactile-primary'} op-play-main-btn`}
            disabled={!resolvedAudioSrc}
            onClick={handleTogglePlayPause}
            aria-label={isPlaying ? t.opPauseBtn : t.opPlayBtn}
          >
            {isBuffering ? (
              <Loader2 size={17} strokeWidth={2} className="spin-icon" />
            ) : isPlaying ? (
              <Pause size={17} strokeWidth={2} />
            ) : (
              <Play size={17} strokeWidth={2} />
            )}
            <span>{isPlaying ? t.opPauseBtn : t.opPlayBtn}</span>
          </button>

          {isLocked && (
            <>
              <button
                type="button"
                className={`btn-tactile btn-tactile-secondary sm op-transport-chip font-mono ${
                  activeSegmentOnly === null && isPlaying ? 'active' : ''
                }`}
                disabled={!resolvedAudioSrc}
                onClick={() => void playRange(0, unlockedEndSec, null)}
              >
                <RotateCcw size={13} strokeWidth={2} />
                <span>
                  {t.opReplayUnlockedBtn.replace('{end}', String(unlockedEndSec))}
                </span>
              </button>

              {clampedStep > 1 && (
                <button
                  type="button"
                  className={`btn-tactile btn-tactile-secondary sm op-transport-chip font-mono ${
                    activeSegmentOnly === currentTier.step && isPlaying
                      ? 'active'
                      : ''
                  }`}
                  disabled={!resolvedAudioSrc}
                  onClick={() =>
                    void playRange(
                      currentTier.startSec,
                      currentTier.endSec,
                      currentTier.step,
                    )
                  }
                >
                  <Play size={12} strokeWidth={2} />
                  <span>
                    {t.opReplaySegmentBtn
                      .replace('{start}', String(currentTier.startSec))
                      .replace('{end}', String(currentTier.endSec))}
                  </span>
                </button>
              )}
            </>
          )}
        </div>

        {/* Volume + Mute Control (synced globally with Settings & persisted in localStorage) */}
        <div
          className="op-volume-control"
          title={isHardwareVolumeOnly ? t.settingsAudioIosHint : undefined}
        >
          <button
            type="button"
            className="op-mute-btn"
            aria-label={muted ? t.opUnmuteAria : t.opMuteAria}
            aria-pressed={muted}
            title={muted ? t.opUnmuteAria : t.opMuteAria}
            onClick={toggleMuted}
          >
            <VolumeIcon size={15} strokeWidth={1.75} />
          </button>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={effectiveVolumePercent}
            aria-label={t.opVolumeLabel}
            aria-valuetext={`${effectiveVolumePercent}%`}
            className="op-volume-slider"
            onChange={(e) => {
              const nextPct = Number.parseInt(e.target.value, 10);
              if (Number.isFinite(nextPct)) {
                setVolumePercent(nextPct);
              }
            }}
          />
          <span className="op-volume-pct font-mono" aria-hidden="true">
            {effectiveVolumePercent}%
          </span>
        </div>
      </div>

      {/* Minimalist Architectural Scrubber Track with Vermilion Playhead */}
      <div
        ref={timelineRef}
        className={`op-scrubber-bar ${isLocked ? 'is-locked' : 'is-unlocked'}`}
        role="slider"
        tabIndex={0}
        aria-label={t.opDeckTag}
        aria-valuemin={0}
        aria-valuemax={Math.round(displayTotalSec * 10) / 10}
        aria-valuenow={Math.round(currentTime * 10) / 10}
        onClick={(e) => handleTimelineSeek(e.clientX)}
        onKeyDown={(e) => {
          if (e.key === ' ') {
            e.preventDefault();
            handleTogglePlayPause();
          }
        }}
      >
        {/* Unlocked region */}
        <div
          className="op-scrubber-unlocked"
          style={{ width: `${unlockedPct}%` }}
        />

        {/* Locked hatch region */}
        {isLocked && unlockedPct < 100 && (
          <div
            className="op-scrubber-locked-hatch"
            style={{ left: `${unlockedPct}%`, width: `${100 - unlockedPct}%` }}
          />
        )}

        {/* Segment boundary ticks at 2s, 5s, 10s when in locked 15s view */}
        {isLocked && (
          <>
            <span
              className="op-scrubber-tick"
              style={{ left: `${(2 / LOCKED_TIMELINE_MAX_SEC) * 100}%` }}
              aria-hidden="true"
            />
            <span
              className="op-scrubber-tick"
              style={{ left: `${(5 / LOCKED_TIMELINE_MAX_SEC) * 100}%` }}
              aria-hidden="true"
            />
            <span
              className="op-scrubber-tick"
              style={{ left: `${(10 / LOCKED_TIMELINE_MAX_SEC) * 100}%` }}
              aria-hidden="true"
            />
          </>
        )}

        {/* Played fill */}
        <div
          className="op-scrubber-played"
          style={{ width: `${playheadPct}%` }}
        />

        {/* Crisp Vermilion Playhead Needle */}
        <div
          className="op-scrubber-playhead"
          style={{ left: `${playheadPct}%` }}
          aria-hidden="true"
        />
      </div>

      {/* 4-Segment Stepped Timeline Cards (0-2s, 2-5s, 5-10s, 10-15s) */}
      <div
        className="op-segments-grid"
        role="group"
        aria-label={t.opAudioTiersAria}
      >
        {OPENING_TIERS.map((tier) => {
          const isUnlocked = !isLocked || tier.step <= clampedStep;
          const isCurrentTier = isLocked && tier.step === clampedStep;
          const isNextUnlockable =
            isLocked && canUnlockNext && tier.step === clampedStep + 1;
          const isPlayheadInside =
            currentTime >= tier.startSec &&
            currentTime < tier.endSec &&
            isPlaying;
          const pointsText =
            mode === 'solo' ? `+${tier.soloPoints}` : `${tier.mpBasePoints}`;

          return (
            <button
              key={tier.step}
              type="button"
              disabled={!isUnlocked && !isNextUnlockable}
              onClick={() => {
                if (isUnlocked) {
                  void playRange(tier.startSec, tier.endSec, tier.step);
                } else if (isNextUnlockable && onUnlockNextSegment) {
                  onUnlockNextSegment();
                }
              }}
              className={`op-segment-card ${
                isUnlocked ? 'unlocked' : 'locked'
              } ${isCurrentTier ? 'current-tier' : ''} ${
                isPlayheadInside ? 'playing-now' : ''
              } ${isNextUnlockable ? 'next-unlockable' : ''}`}
            >
              <div className="op-seg-top font-mono">
                <span className="op-seg-num">
                  {String(tier.step).padStart(2, '0')}
                </span>
                <span className="op-seg-pts">{pointsText}</span>
              </div>

              <div className="op-seg-range font-mono">
                {tierRangeLabelMap[tier.step]}
              </div>

              <div className="op-seg-foot font-mono">
                {isUnlocked ? (
                  <span className="op-seg-status">
                    {isCurrentTier ? t.opSegmentActive : t.opSegmentUnlocked}
                  </span>
                ) : (
                  <span className="op-seg-status locked">
                    <Lock size={11} strokeWidth={1.75} />
                    <span>{t.opSegmentLocked}</span>
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
