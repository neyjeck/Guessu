import { Fragment, useEffect, useRef, useState } from 'react';
import { Eye, Lock, Quote } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { tokenizeShikimoriSmileys } from '../utils/shikimoriSmileyParser';

export interface CommentTextSegment {
  type: 'text' | 'redacted' | 'revealed';
  text?: string;
  length: number;
}

export interface ClientCommentItem {
  id: string;
  stage: 1 | 2 | 3 | 4;
  authorNickname: string;
  authorAvatarUrl: string | null;
  segments: CommentTextSegment[];
  isUnredacted: boolean;
}

interface CommentStageFeedProps {
  roundToken: string;
  comments: ClientCommentItem[];
  currentStep: number;
  totalSteps: number;
  isUnredacted: boolean;
  isFinished?: boolean;
}

function getAuthorInitial(nickname: string): string {
  const cleaned = nickname.trim();
  if (!cleaned) return '?';
  return cleaned.charAt(0).toUpperCase();
}

const BASE_URL_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');

function resolveSmileySrc(src: string): string {
  if (src.startsWith('http://') || src.startsWith('https://')) {
    return src;
  }
  const normalized = src.startsWith('/') ? src : `/${src}`;
  return `${BASE_URL_PREFIX}${normalized}`;
}

function ShikimoriSmiley({ bbcode, src }: { bbcode: string; src: string }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed) {
    return <>{bbcode}</>;
  }

  return (
    <img
      src={resolveSmileySrc(src)}
      alt={bbcode}
      title={bbcode}
      loading="lazy"
      decoding="async"
      className="cm-smiley-img inline-block h-[1.35em] w-auto align-[-0.25em] mx-[1px] select-none"
      onError={() => setFailed(true)}
    />
  );
}

function PlainSegmentWithSmileys({ text }: { text: string }) {
  const parts = tokenizeShikimoriSmileys(text);
  return (
    <>
      {parts.map((part, idx) =>
        part.type === 'smiley' ? (
          <ShikimoriSmiley key={idx} bbcode={part.bbcode} src={part.src} />
        ) : (
          <Fragment key={idx}>{part.value}</Fragment>
        ),
      )}
    </>
  );
}

export function CommentStageFeed({
  roundToken,
  comments,
  currentStep,
  totalSteps,
  isUnredacted,
  isFinished = false,
}: CommentStageFeedProps) {
  const { t } = useLanguage();
  const [brokenAvatars, setBrokenAvatars] = useState<Record<string, boolean>>({});
  const lastCardRef = useRef<HTMLElement | null>(null);
  const bannerRef = useRef<HTMLDivElement | null>(null);
  const prevStepRef = useRef<number>(currentStep);
  const prevTokenRef = useRef<string>(roundToken);

  useEffect(() => {
    if (prevTokenRef.current !== roundToken) {
      prevTokenRef.current = roundToken;
      prevStepRef.current = currentStep;
      setBrokenAvatars({});
      return;
    }

    if (currentStep > prevStepRef.current) {
      prevStepRef.current = currentStep;
      const target =
        currentStep >= 5 && bannerRef.current
          ? bannerRef.current
          : lastCardRef.current;
      if (target) {
        window.requestAnimationFrame(() => {
          target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
    }
  }, [currentStep, roundToken]);

  const stageNames: Record<1 | 2 | 3 | 4 | 5, string> = {
    1: t.cmStage1,
    2: t.cmStage2,
    3: t.cmStage3,
    4: t.cmStage4,
    5: t.cmStage5,
  };

  const stageShortNames: Record<1 | 2 | 3 | 4 | 5, string> = {
    1: t.cmStageShort1,
    2: t.cmStageShort2,
    3: t.cmStageShort3,
    4: t.cmStageShort4,
    5: t.cmStageShort5,
  };

  const orderedComments = [...comments].sort((a, b) => a.stage - b.stage);

  return (
    <div className="cm-feed-wrapper">
      {/* Compact 5-Stage Progress Bar */}
      <div
        className="cm-stage-rail"
        role="list"
        aria-label={t.cmStagesAria}
      >
        {([1, 2, 3, 4, 5] as const).map((stageNum) => {
          const isReached = isFinished || currentStep >= stageNum;
          const isCurrent = !isFinished && currentStep === stageNum;
          return (
            <div
              key={stageNum}
              role="listitem"
              className={`cm-stage-pill stage-${stageNum} ${
                isCurrent ? 'current' : isReached ? 'unlocked' : 'locked'
              }`}
            >
              <span className="cm-stage-pill-label font-mono">
                {stageShortNames[stageNum]}
              </span>
              {!isReached && (
                <Lock size={11} strokeWidth={1.75} className="cm-stage-lock-icon" />
              )}
              {stageNum === 5 && isReached && (
                <Eye size={11} strokeWidth={1.75} className="cm-stage-eye-icon" />
              )}
            </div>
          );
        })}
      </div>

      {/* Stage 5 Unredacted Notice */}
      {isUnredacted && !isFinished && (
        <div
          ref={bannerRef}
          className="cm-unredacted-banner"
          role="status"
        >
          <Eye size={15} strokeWidth={1.75} className="cm-unredacted-icon" />
          <div className="cm-unredacted-copy">
            <strong className="font-mono">{t.cmUnredactedBannerTitle}</strong>
            <span>{t.cmUnredactedBannerSub}</span>
          </div>
        </div>
      )}

      {/* Authentic Forum-Thread Comment Cards (Comments stay verbatim Russian!) */}
      <div className="cm-thread-list">
        {orderedComments.map((comment, idx) => {
          const isNewest = idx === orderedComments.length - 1;
          const showAvatar =
            Boolean(comment.authorAvatarUrl) && !brokenAvatars[comment.id];
          const paddedStage = String(comment.stage).padStart(2, '0');

          return (
            <article
              key={`${roundToken}-${comment.id}`}
              ref={isNewest ? lastCardRef : undefined}
              className={`cm-comment-card stage-${comment.stage} ${
                comment.isUnredacted ? 'is-unredacted' : ''
              }`}
              lang="ru"
            >
              <header className="cm-comment-head">
                <div className="cm-author-block">
                  <span className="cm-author-avatar" aria-hidden="true">
                    {showAvatar && comment.authorAvatarUrl ? (
                      <img
                        src={comment.authorAvatarUrl}
                        alt={comment.authorNickname}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="cm-author-avatar-img"
                        onError={() =>
                          setBrokenAvatars((prev) => ({
                            ...prev,
                            [comment.id]: true,
                          }))
                        }
                      />
                    ) : (
                      <span className="cm-author-initial font-mono">
                        {getAuthorInitial(comment.authorNickname)}
                      </span>
                    )}
                  </span>
                  <span className="cm-author-nick">{comment.authorNickname}</span>
                </div>

                <div className="cm-comment-meta">
                  <span
                    className={`cm-stage-badge stage-${comment.stage} font-mono`}
                  >
                    {paddedStage}/{String(totalSteps).padStart(2, '0')} //{' '}
                    {stageNames[comment.stage]}
                  </span>
                  <Quote
                    size={14}
                    strokeWidth={2}
                    className="cm-quote-mark"
                    aria-hidden="true"
                  />
                </div>
              </header>

              <p className="cm-comment-body">
                {comment.segments.map((seg, segIdx) => {
                  if (seg.type === 'redacted') {
                    const widthCh = Math.min(Math.max(seg.length, 3), 16);
                    return (
                      <span
                        key={segIdx}
                        role="img"
                        className="cm-redacted-bar"
                        style={{ width: `${widthCh}ch` }}
                        aria-label={t.cmRedactedAria}
                        title={t.cmRedactedAria}
                      />
                    );
                  }

                  if (seg.type === 'revealed') {
                    return (
                      <mark key={segIdx} className="cm-revealed-token">
                        {seg.text ? (
                          <PlainSegmentWithSmileys text={seg.text} />
                        ) : null}
                      </mark>
                    );
                  }

                  return (
                    <span key={segIdx}>
                      {seg.text ? (
                        <PlainSegmentWithSmileys text={seg.text} />
                      ) : null}
                    </span>
                  );
                })}
              </p>
            </article>
          );
        })}
      </div>
    </div>
  );
}
