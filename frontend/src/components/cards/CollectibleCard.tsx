import { useEffect, useState } from 'react';
import { Film, User as UserIcon } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  CardData,
  getCardTypeLabel,
  getRarityLabel,
  resolveLocalizedCardAnimeTitle,
  resolveLocalizedCardName,
} from '../../utils/cards';

export interface CollectibleCardProps {
  card: CardData;
  count?: number;
  isNew?: boolean;
  compact?: boolean;
  selected?: boolean;
  slotBadge?: string;
  onClick?: () => void;
  className?: string;
}

export function CollectibleCard({
  card,
  count,
  isNew = false,
  compact = false,
  selected = false,
  slotBadge,
  onClick,
  className = '',
}: CollectibleCardProps) {
  const { lang, t } = useLanguage();
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [card.id, card.imageUrl]);

  const title = resolveLocalizedCardName(card, lang);
  const animeSubtitle = resolveLocalizedCardAnimeTitle(card, lang);
  const typeLabel = getCardTypeLabel(card.type, t);
  const rarityLabel = getRarityLabel(card.rarity, t);
  const raritySlug = card.rarity.toLowerCase();
  const showCount = typeof count === 'number' && count > 1;
  const isInteractive = Boolean(onClick);

  const innerContent = (
    <>
      {/* Structural Inner Frame & Architectural Corner Inlays */}
      <span className="cc-inner-frame" aria-hidden="true" />
      <span className="cc-corner cc-corner-tl" aria-hidden="true" />
      <span className="cc-corner cc-corner-tr" aria-hidden="true" />
      <span className="cc-corner cc-corner-bl" aria-hidden="true" />
      <span className="cc-corner cc-corner-br" aria-hidden="true" />
      <span className="cc-notch cc-notch-left" aria-hidden="true" />
      <span className="cc-notch cc-notch-right" aria-hidden="true" />
      <span className="cc-sheen" aria-hidden="true" />

      {/* Full-bleed Portrait / Poster Stage */}
      <div className="cc-art-stage">
        {card.imageUrl && !imgFailed ? (
          <img
            src={card.imageUrl}
            alt={title}
            className="cc-art-img"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <div className="cc-art-fallback" aria-hidden="true">
            {card.type === 'CHARACTER' ? (
              <UserIcon size={28} strokeWidth={1.5} />
            ) : (
              <Film size={28} strokeWidth={1.5} />
            )}
          </div>
        )}
        <div className="cc-art-seam" aria-hidden="true" />
      </div>

      {/* Top Overlay: Sharp Archival Rank Plate (Left) & Stack / Slot / New Badge (Right) */}
      <div className="cc-top-bar">
        <span
          className={`cc-rank-badge font-mono cc-rank-${raritySlug}`}
          title={rarityLabel}
        >
          {card.rarity}
        </span>

        <div className="cc-top-right-badges">
          {slotBadge && (
            <span className="cc-slot-badge font-mono">{slotBadge}</span>
          )}
          {isNew && (
            <span className="cc-new-badge font-mono">
              {t.packModalNewBadge}
            </span>
          )}
          {showCount && (
            <span className="cc-count-badge font-mono">×{count}</span>
          )}
        </div>
      </div>

      {/* Bottom Matte Dossier Caption */}
      <div className="cc-caption">
        <div className="cc-caption-meta font-mono">
          <span className="cc-type-stamp">{typeLabel}</span>
          <span className="cc-serial-stamp">
            #{String(card.id).padStart(4, '0')}
          </span>
        </div>
        <h3 className="cc-title" title={title}>
          {title}
        </h3>
        {animeSubtitle && (
          <p className="cc-subtitle" title={animeSubtitle}>
            {animeSubtitle}
          </p>
        )}
      </div>
    </>
  );

  const classes = [
    'cc-card',
    `cc-rarity-${raritySlug}`,
    compact ? 'cc-compact' : '',
    selected ? 'cc-selected' : '',
    isInteractive ? 'cc-interactive' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  if (isInteractive) {
    return (
      <button
        type="button"
        className={classes}
        onClick={onClick}
        aria-label={`${title} (${rarityLabel})${showCount ? ` ×${count}` : ''}`}
      >
        {innerContent}
      </button>
    );
  }

  return (
    <article
      className={classes}
      aria-label={`${title} (${rarityLabel})${showCount ? ` ×${count}` : ''}`}
    >
      {innerContent}
    </article>
  );
}
