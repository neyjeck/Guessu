import { Film, Users } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  CardType,
  getPackTierLabel,
  getPackTypeLabel,
  PackTier,
} from '../../utils/cards';

export interface PackVisualProps {
  tier: PackTier;
  packType: CardType;
  quantity?: number;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function PackVisual({
  tier,
  packType,
  quantity,
  size = 'md',
  className = '',
}: PackVisualProps) {
  const { t } = useLanguage();
  const tierSlug = tier.toLowerCase();
  const tierLabel = getPackTierLabel(tier, t);
  const typeLabel = getPackTypeLabel(packType, t);
  const showQty = typeof quantity === 'number' && quantity > 0;

  return (
    <div
      className={`pack-foil pack-tier-${tierSlug} pack-size-${size} ${className}`.trim()}
      aria-label={`${tierLabel} ${t.packUnitLabel} (${typeLabel})${showQty ? ` ×${quantity}` : ''}`}
    >
      {/* Top crimped booster seal */}
      <div className="pack-crimp pack-crimp-top" aria-hidden="true" />

      {/* Foil interior archival plate */}
      <div className="pack-body">
        <div className="pack-inner-border" aria-hidden="true" />

        <div className="pack-header-row font-mono">
          <span className="pack-cards-meta">{t.packCardsCountLabel}</span>
          {showQty && <span className="pack-qty-badge">×{quantity}</span>}
        </div>

        {/* Original geometric archival emblem */}
        <div className="pack-emblem-wrap" aria-hidden="true">
          <div className="pack-emblem-frame">
            <span className="pack-emblem-corner tl" />
            <span className="pack-emblem-corner tr" />
            <span className="pack-emblem-corner bl" />
            <span className="pack-emblem-corner br" />
            <div className="pack-emblem-core">
              {packType === 'CHARACTER' ? (
                <Users size={size === 'sm' ? 18 : 22} strokeWidth={1.6} />
              ) : (
                <Film size={size === 'sm' ? 18 : 22} strokeWidth={1.6} />
              )}
            </div>
          </div>
        </div>

        <div className="pack-title-block">
          <span className="pack-brand-micro font-mono">GUESSU // ARCHIVE</span>
          <strong className="pack-tier-name">{tierLabel}</strong>
          <span className="pack-type-stamp font-mono">{typeLabel}</span>
          {tier === 'JADE' && (
            <span className="pack-jade-guarantee font-mono">
              {t.packJadeGuaranteeTag}
            </span>
          )}
        </div>
      </div>

      {/* Bottom crimped booster seal */}
      <div className="pack-crimp pack-crimp-bottom" aria-hidden="true" />
    </div>
  );
}
