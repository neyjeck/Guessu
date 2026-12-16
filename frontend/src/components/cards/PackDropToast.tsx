import { useEffect, useState } from 'react';
import { ArrowUpRight, Package, X } from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { useLanguage } from '../../context/LanguageContext';
import { getPackTierLabel, getPackTypeLabel } from '../../utils/cards';

interface PackDropToastProps {
  onNavigateInventory: () => void;
  offsetAboveInvite?: boolean;
}

const AUTO_DISMISS_MS = 6500;

export function PackDropToast({
  onNavigateInventory,
  offsetAboveInvite = false,
}: PackDropToastProps) {
  const { activeDropToast, dismissDropToast } = useInventory();
  const { t } = useLanguage();
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!activeDropToast || paused) return;
    const timer = window.setTimeout(() => {
      dismissDropToast();
    }, AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [activeDropToast, paused, dismissDropToast]);

  if (!activeDropToast) {
    return null;
  }

  const { pack } = activeDropToast;
  const tierSlug = pack.tier.toLowerCase();
  const tierLabel = getPackTierLabel(pack.tier, t);
  const typeLabel = getPackTypeLabel(pack.packType, t);

  return (
    <aside
      className={`pack-drop-toast pack-drop-tier-${tierSlug} ${
        offsetAboveInvite ? 'has-invite-offset' : ''
      }`}
      data-hue-mode="inventory"
      role="status"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="pack-drop-toast-accent" aria-hidden="true" />

      <div className="pack-drop-toast-icon" aria-hidden="true">
        <Package size={17} strokeWidth={2} />
      </div>

      <div className="pack-drop-toast-content">
        <div className="pack-drop-toast-meta">
          <span className="pack-drop-toast-kicker font-mono">
            {t.packDropPrefix}
          </span>
          <span className={`pack-drop-tier-pill font-mono tier-${tierSlug}`}>
            {tierLabel}
          </span>
        </div>
        <strong className="pack-drop-toast-title">
          {tierLabel} {t.packUnitLabel} ({typeLabel})
        </strong>
        <a
          href="/inventory"
          className="pack-drop-toast-link font-mono"
          onClick={(e) => {
            e.preventDefault();
            dismissDropToast();
            onNavigateInventory();
          }}
        >
          <span>{t.packDropGoInventoryBtn}</span>
          <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
        </a>
      </div>

      <button
        type="button"
        className="pack-drop-toast-close"
        aria-label={t.packDropDismissAria}
        onClick={dismissDropToast}
      >
        <X size={14} strokeWidth={2} />
      </button>
    </aside>
  );
}
