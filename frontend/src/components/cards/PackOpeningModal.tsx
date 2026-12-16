import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  Loader2,
  PackageOpen,
  RotateCw,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  CardType,
  getPackTierLabel,
  getPackTypeLabel,
  OpenedPackCardItem,
  PackTier,
} from '../../utils/cards';
import { CollectibleCard } from './CollectibleCard';
import { PackVisual } from './PackVisual';

export type PackOpeningPhase = 'splitting' | 'revealing' | 'error';

export interface PackOpeningModalProps {
  isOpen: boolean;
  openKey: number;
  tier: PackTier;
  packType: CardType;
  phase: PackOpeningPhase;
  cards: OpenedPackCardItem[];
  remainingQuantity: number;
  isOpeningAnother: boolean;
  errorMessage: string | null;
  onOpenAnother: () => void;
  onClose: () => void;
}

export function PackOpeningModal({
  isOpen,
  openKey,
  tier,
  packType,
  phase,
  cards,
  remainingQuantity,
  isOpeningAnother,
  errorMessage,
  onOpenAnother,
  onClose,
}: PackOpeningModalProps) {
  const { t } = useLanguage();
  const [flippedIndices, setFlippedIndices] = useState<boolean[]>([
    false,
    false,
    false,
  ]);

  // Reset flipped card states whenever a fresh pack is opened
  useEffect(() => {
    setFlippedIndices([false, false, false]);
  }, [openKey, isOpen]);

  // Close on Escape when not actively opening another pack
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isOpeningAnother) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isOpeningAnother, onClose]);

  if (!isOpen) {
    return null;
  }

  const tierLabel = getPackTierLabel(tier, t);
  const typeLabel = getPackTypeLabel(packType, t);
  const allRevealed =
    cards.length > 0 && cards.every((_, idx) => Boolean(flippedIndices[idx]));

  const handleFlipCard = (index: number) => {
    setFlippedIndices((prev) => {
      if (prev[index]) return prev;
      const next = [...prev];
      next[index] = true;
      return next;
    });
  };

  const handleRevealAll = () => {
    setFlippedIndices(cards.map(() => true));
  };

  return (
    <div
      className="editorial-modal-backdrop pack-open-backdrop"
      data-hue-mode="inventory"
      onClick={() => {
        if (!isOpeningAnother) {
          onClose();
        }
      }}
    >
      <div
        className={`editorial-modal-dialog pack-open-dialog pack-open-tier-${tier.toLowerCase()}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pack-opening-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="editorial-modal-head pack-open-head mp-tournament-head">
          <div className="mp-tournament-head-left">
            <span className="game-header-banner-icon compact" aria-hidden="true">
              <PackageOpen size={18} strokeWidth={2} />
            </span>
            <div className="editorial-modal-title-group">
              <span className="editorial-kicker font-mono">
                {t.packModalKicker}
              </span>
              <h2 id="pack-opening-modal-title" className="editorial-modal-title">
                <span>
                  {tierLabel} {t.packUnitLabel} • {typeLabel}
                </span>
              </h2>
            </div>
          </div>

          <button
            type="button"
            className="editorial-icon-close"
            aria-label={t.modalCloseBtn}
            disabled={isOpeningAnother}
            onClick={onClose}
          >
            <X size={17} strokeWidth={1.75} />
          </button>
        </div>

        {/* Body */}
        <div className="pack-open-body">
          {phase === 'splitting' && (
            <div className="pack-split-stage" aria-live="polite">
              <div className="pack-split-visual" aria-hidden="true">
                <div className="pack-split-half pack-split-left">
                  <PackVisual tier={tier} packType={packType} size="md" />
                </div>
                <div className="pack-split-half pack-split-right">
                  <PackVisual tier={tier} packType={packType} size="md" />
                </div>
                <div className="pack-split-seam" />
              </div>
              <p className="pack-split-caption font-mono">
                <Loader2 size={14} strokeWidth={1.75} className="spin-icon" />
                <span>{t.packModalOpeningStatus}</span>
              </p>
            </div>
          )}

          {phase === 'error' && (
            <div className="pack-open-error" role="alert">
              <AlertTriangle size={22} strokeWidth={1.75} />
              <p>{errorMessage || t.invErrOpenPack}</p>
            </div>
          )}

          {phase === 'revealing' && cards.length > 0 && (
            <>
              <p className="pack-open-hint font-mono">
                {allRevealed
                  ? t.packModalAllRevealedLabel
                  : t.packModalTapHint}
              </p>

              <div className="pack-flip-grid">
                {cards.map((item, idx) => {
                  const isFlipped = Boolean(flippedIndices[idx]);
                  const isSss = item.card.rarity === 'SSS';

                  return (
                    <div
                      key={`${openKey}-${idx}-${item.card.id}`}
                      className="pack-flip-slot"
                    >
                      <div
                        className={`pack-flip-scene ${isFlipped ? 'is-flipped' : ''}`}
                        role={!isFlipped ? 'button' : undefined}
                        tabIndex={!isFlipped ? 0 : -1}
                        aria-label={
                          !isFlipped
                            ? `${t.packModalCardBackAria} #${idx + 1}`
                            : undefined
                        }
                        onClick={() => {
                          if (!isFlipped) handleFlipCard(idx);
                        }}
                        onKeyDown={(e) => {
                          if (
                            !isFlipped &&
                            (e.key === 'Enter' || e.key === ' ')
                          ) {
                            e.preventDefault();
                            handleFlipCard(idx);
                          }
                        }}
                      >
                        <div className="pack-flip-inner">
                          {/* Face-Down Card Back */}
                          <div
                            className={`pack-card-back ${isSss ? 'has-sss-hint' : ''}`}
                          >
                            <span
                              className="pack-card-back-frame"
                              aria-hidden="true"
                            />
                            <span
                              className="pack-card-back-slot font-mono"
                              aria-hidden="true"
                            >
                              0{idx + 1} // 03
                            </span>
                            <span
                              className="pack-card-back-q font-display"
                              aria-hidden="true"
                            >
                              ?
                            </span>
                            <span
                              className="pack-card-back-foot font-mono"
                              aria-hidden="true"
                            >
                              GUESSU
                            </span>
                          </div>

                          {/* Face-Up Collectible Card */}
                          <div className="pack-card-front">
                            <CollectibleCard card={item.card} />
                          </div>
                        </div>
                      </div>

                      {/* Post-flip Status Strip */}
                      <div className="pack-flip-status font-mono">
                        {isFlipped ? (
                          item.isNew ? (
                            <span className="pack-status-pill is-new">
                              {t.packModalNewBadge}
                            </span>
                          ) : (
                            <span className="pack-status-pill is-dupe">
                              ×{item.count}
                            </span>
                          )
                        ) : (
                          <span className="pack-status-pill is-hidden">
                            0{idx + 1}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="pack-open-footer">
          <div className="pack-open-remaining font-mono">
            {phase !== 'error' && (
              <span>
                {t.packModalRemainingLabel}{' '}
                <strong>×{Math.max(0, remainingQuantity)}</strong>
              </span>
            )}
          </div>

          <div className="pack-open-actions">
            {phase === 'revealing' && !allRevealed && (
              <button
                type="button"
                className="btn-tactile btn-tactile-secondary"
                onClick={handleRevealAll}
              >
                <Eye size={15} strokeWidth={2} />
                <span>{t.packModalRevealAllBtn}</span>
              </button>
            )}

            {phase !== 'splitting' && remainingQuantity > 0 && (
              <button
                type="button"
                className="btn-tactile btn-tactile-primary"
                disabled={isOpeningAnother}
                onClick={onOpenAnother}
              >
                {isOpeningAnother ? (
                  <>
                    <Loader2 size={15} strokeWidth={2} className="spin-icon" />
                    <span>{t.invOpeningPackBtn}</span>
                  </>
                ) : (
                  <>
                    <RotateCw size={15} strokeWidth={2} />
                    <span>{t.packModalOpenAnotherBtn}</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              className="btn-tactile btn-tactile-ghost"
              disabled={isOpeningAnother}
              onClick={onClose}
            >
              <span>{t.modalCloseBtn}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
