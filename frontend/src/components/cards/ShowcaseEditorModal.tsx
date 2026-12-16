import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Layers,
  Loader2,
  Package,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { useLanguage } from '../../context/LanguageContext';
import {
  CARD_RARITIES_DESC,
  CardRarity,
  CardType,
  getRarityLabel,
  InventoryCardItem,
  InventoryCardsResponse,
  MAX_SHOWCASE_SLOTS,
  ProfileShowcaseCardItem,
  resolveLocalizedCardName,
} from '../../utils/cards';
import { CollectibleCard } from './CollectibleCard';

interface DraftSlotEntry {
  userCardId: number;
  count: number;
  obtainedAt: string;
  card: ProfileShowcaseCardItem['card'];
}

export interface ShowcaseEditorModalProps {
  isOpen: boolean;
  initialShowcase: ProfileShowcaseCardItem[];
  initialActiveSlot?: number;
  onClose: () => void;
  onSaved: (nextShowcase: ProfileShowcaseCardItem[]) => void;
  onOpenInventory?: () => void;
}

const EDITOR_PAGE_LIMIT = 18;

function buildDraftSlots(
  items: ProfileShowcaseCardItem[],
): Array<DraftSlotEntry | null> {
  const arr: Array<DraftSlotEntry | null> = Array.from(
    { length: MAX_SHOWCASE_SLOTS },
    () => null,
  );
  for (const item of items) {
    if (item.slot >= 1 && item.slot <= MAX_SHOWCASE_SLOTS) {
      arr[item.slot - 1] = {
        userCardId: item.userCardId,
        count: item.count,
        obtainedAt: item.obtainedAt,
        card: item.card,
      };
    }
  }
  return arr;
}

function findNextEmptySlot(
  slots: Array<DraftSlotEntry | null>,
  afterIdx: number,
): number {
  for (let offset = 1; offset <= MAX_SHOWCASE_SLOTS; offset += 1) {
    const idx = (afterIdx + offset) % MAX_SHOWCASE_SLOTS;
    if (!slots[idx]) return idx;
  }
  return afterIdx;
}

export function ShowcaseEditorModal({
  isOpen,
  initialShowcase,
  initialActiveSlot = 0,
  onClose,
  onSaved,
  onOpenInventory,
}: ShowcaseEditorModalProps) {
  const { lang, t } = useLanguage();

  const [draftSlots, setDraftSlots] = useState<Array<DraftSlotEntry | null>>(
    () => buildDraftSlots(initialShowcase),
  );
  const [selectedSlotIdx, setSelectedSlotIdx] = useState<number>(0);

  // Owned cards query state
  const [typeFilter, setTypeFilter] = useState<'ALL' | CardType>('ALL');
  const [rarityFilter, setRarityFilter] = useState<'ALL' | CardRarity>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);

  const [ownedCards, setOwnedCards] = useState<InventoryCardItem[]>([]);
  const [totalOwned, setTotalOwned] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoadingCards, setIsLoadingCards] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Initialize draft slots when opened
  useEffect(() => {
    if (!isOpen) return;
    const initial = buildDraftSlots(initialShowcase);
    setDraftSlots(initial);
    const boundedSlot = Math.max(
      0,
      Math.min(MAX_SHOWCASE_SLOTS - 1, initialActiveSlot),
    );
    setSelectedSlotIdx(boundedSlot);
    setSaveError(null);
    setTypeFilter('ALL');
    setRarityFilter('ALL');
    setSearchInput('');
    setDebouncedQuery('');
    setPage(1);
  }, [isOpen, initialShowcase, initialActiveSlot]);

  // Escape to close
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSaving, onClose]);

  // Debounce search
  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 240);
    return () => window.clearTimeout(timer);
  }, [searchInput, isOpen]);

  const fetchInventory = useCallback(
    async (signal?: AbortSignal) => {
      setIsLoadingCards(true);
      setLoadError(false);
      try {
        const params: Record<string, string | number> = {
          page,
          limit: EDITOR_PAGE_LIMIT,
          sort: 'rarity',
        };
        if (typeFilter !== 'ALL') params.type = typeFilter;
        if (rarityFilter !== 'ALL') params.rarity = rarityFilter;
        if (debouncedQuery.length > 0) params.q = debouncedQuery;

        const res = await apiClient.get<InventoryCardsResponse>(
          '/inventory/cards',
          { params, signal },
        );
        if (signal?.aborted) return;
        setOwnedCards(res.data.items ?? []);
        setTotalOwned(res.data.total ?? 0);
        setTotalPages(Math.max(1, res.data.totalPages ?? 1));
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === 'CanceledError') return;
        if (signal?.aborted) return;
        setLoadError(true);
      } finally {
        if (!signal?.aborted) {
          setIsLoadingCards(false);
        }
      }
    },
    [page, typeFilter, rarityFilter, debouncedQuery],
  );

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    void fetchInventory(controller.signal);
    return () => controller.abort();
  }, [isOpen, fetchInventory]);

  if (!isOpen) {
    return null;
  }

  const slotIndexByUserCardId = new Map<number, number>();
  draftSlots.forEach((entry, idx) => {
    if (entry) {
      slotIndexByUserCardId.set(entry.userCardId, idx);
    }
  });

  const handleToggleCard = (item: InventoryCardItem) => {
    setSaveError(null);
    const existingIdx = slotIndexByUserCardId.get(item.userCardId);
    if (existingIdx !== undefined) {
      // Unpin card from its current slot
      setDraftSlots((prev) => {
        const next = [...prev];
        next[existingIdx] = null;
        return next;
      });
      setSelectedSlotIdx(existingIdx);
      return;
    }

    // Assign to active selected slot and advance selection to next empty slot
    setDraftSlots((prev) => {
      const next = [...prev];
      next[selectedSlotIdx] = {
        userCardId: item.userCardId,
        count: item.count,
        obtainedAt: item.obtainedAt,
        card: item.card,
      };
      setSelectedSlotIdx(findNextEmptySlot(next, selectedSlotIdx));
      return next;
    });
  };

  const handleClearSlot = (idx: number) => {
    setSaveError(null);
    setDraftSlots((prev) => {
      const next = [...prev];
      next[idx] = null;
      return next;
    });
    setSelectedSlotIdx(idx);
  };

  const handleClearAll = () => {
    setSaveError(null);
    setDraftSlots(Array.from({ length: MAX_SHOWCASE_SLOTS }, () => null));
    setSelectedSlotIdx(0);
  };

  const handleSave = async () => {
    if (isSaving) return;
    setIsSaving(true);
    setSaveError(null);

    const slotsPayload = draftSlots
      .map((entry, idx) =>
        entry ? { slot: idx + 1, userCardId: entry.userCardId } : null,
      )
      .filter((x): x is { slot: number; userCardId: number } => x !== null);

    try {
      const res = await apiClient.put<{
        showcaseCards: ProfileShowcaseCardItem[];
      }>('/profile/showcase', { slots: slotsPayload });
      onSaved(res.data.showcaseCards ?? []);
      onClose();
    } catch (err: unknown) {
      const raw = (
        err as { response?: { data?: { message?: string | string[] } } }
      )?.response?.data?.message;
      const msg = Array.isArray(raw)
        ? raw.join(', ')
        : typeof raw === 'string' && raw.trim()
          ? raw
          : t.showcaseEditorErrSave;
      setSaveError(msg);
    } finally {
      setIsSaving(false);
    }
  };

  const filledCount = draftSlots.filter(Boolean).length;
  const hasFilters =
    typeFilter !== 'ALL' ||
    rarityFilter !== 'ALL' ||
    debouncedQuery.length > 0;

  return (
    <div
      className="editorial-modal-backdrop drawer-mobile"
      data-hue-mode="profile"
      onClick={() => {
        if (!isSaving) onClose();
      }}
    >
      <div
        className="editorial-modal-dialog showcase-editor-dialog kinetic-drawer-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="showcase-editor-title"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="editorial-modal-head mp-tournament-head showcase-editor-head">
          <div className="mp-tournament-head-left">
            <span className="game-header-banner-icon compact" aria-hidden="true">
              <Layers size={18} strokeWidth={2} />
            </span>
            <div className="editorial-modal-title-group">
              <span className="editorial-kicker font-mono">
                {t.showcaseEditorKicker}
              </span>
              <h2 id="showcase-editor-title" className="editorial-modal-title">
                <span>{t.showcaseEditorTitle}</span>
              </h2>
            </div>
          </div>
          <button
            type="button"
            className="editorial-icon-close"
            aria-label={t.modalCloseBtn}
            disabled={isSaving}
            onClick={onClose}
          >
            <X size={17} strokeWidth={1.75} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="editorial-modal-body showcase-editor-body">
          <p className="showcase-editor-sub">{t.showcaseEditorSubtitle}</p>

          {/* 6 Showcase Slots Strip */}
          <div className="showcase-editor-slots-section">
            <div className="showcase-editor-slots-head font-mono">
              <span>
                {t.showcaseEditorSlotsLabel} • {filledCount}/{MAX_SHOWCASE_SLOTS}
              </span>
              <span className="showcase-editor-active-hint">
                {t.showcaseEditorSlotSelectedHint}{' '}
                <strong>0{selectedSlotIdx + 1}</strong>
              </span>
            </div>

            <div className="showcase-editor-slots-grid">
              {draftSlots.map((entry, idx) => {
                const isActive = selectedSlotIdx === idx;
                const cardTitle = entry
                  ? resolveLocalizedCardName(entry.card, lang)
                  : t.showcaseSlotEmptyLabel;

                return (
                  <div
                    key={idx}
                    className={`showcase-editor-slot ${isActive ? 'is-active' : ''} ${
                      entry ? 'is-filled' : 'is-empty'
                    }`}
                  >
                    <button
                      type="button"
                      className="showcase-editor-slot-btn"
                      onClick={() => setSelectedSlotIdx(idx)}
                      aria-pressed={isActive}
                      title={cardTitle}
                    >
                      <span className="showcase-editor-slot-num font-mono">
                        0{idx + 1}
                      </span>
                      {entry ? (
                        <div className="showcase-editor-slot-preview">
                          {entry.card.imageUrl ? (
                            <img
                              src={entry.card.imageUrl}
                              alt={cardTitle}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                            />
                          ) : null}
                          <span
                            className={`showcase-editor-slot-rarity font-mono cc-rank-${entry.card.rarity.toLowerCase()}`}
                          >
                            {entry.card.rarity}
                          </span>
                          <span className="showcase-editor-slot-name">
                            {cardTitle}
                          </span>
                        </div>
                      ) : (
                        <span className="showcase-editor-slot-placeholder font-mono">
                          +
                        </span>
                      )}
                    </button>

                    {entry && (
                      <button
                        type="button"
                        className="showcase-editor-slot-clear"
                        aria-label={`${t.showcaseEditorClearSlotAria} 0${idx + 1}`}
                        onClick={() => handleClearSlot(idx)}
                      >
                        <X size={11} strokeWidth={2} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Owned Cards Filter Toolbar */}
          <div className="inventory-toolbar showcase-editor-toolbar">
            <div className="inventory-search-box">
              <Search
                size={15}
                strokeWidth={1.75}
                className="inventory-search-icon"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t.invSearchPlaceholder}
                aria-label={t.invSearchPlaceholder}
                className="inventory-search-input"
              />
              {searchInput && (
                <button
                  type="button"
                  className="inventory-search-clear"
                  aria-label={t.invSearchClearAria}
                  onClick={() => {
                    setSearchInput('');
                    setDebouncedQuery('');
                    setPage(1);
                  }}
                >
                  <X size={14} strokeWidth={1.75} />
                </button>
              )}
            </div>

            <div className="inventory-segmented" role="group">
              {(
                [
                  { id: 'ALL', label: t.invFilterAll },
                  { id: 'ANIME', label: t.packTypeAnime },
                  { id: 'CHARACTER', label: t.packTypeCharacter },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`inventory-seg-btn ${typeFilter === opt.id ? 'active' : ''}`}
                  onClick={() => {
                    setTypeFilter(opt.id);
                    setPage(1);
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="inventory-rarity-strip" role="group">
              <button
                type="button"
                className={`inventory-rarity-pill font-mono ${
                  rarityFilter === 'ALL' ? 'active' : ''
                }`}
                onClick={() => {
                  setRarityFilter('ALL');
                  setPage(1);
                }}
              >
                {t.invFilterAll}
              </button>
              {CARD_RARITIES_DESC.map((rarity) => (
                <button
                  key={rarity}
                  type="button"
                  title={getRarityLabel(rarity, t)}
                  className={`inventory-rarity-pill font-mono pill-rarity-${rarity.toLowerCase()} ${
                    rarityFilter === rarity ? 'active' : ''
                  }`}
                  onClick={() => {
                    setRarityFilter(rarity);
                    setPage(1);
                  }}
                >
                  {rarity}
                </button>
              ))}
            </div>
          </div>

          {/* Owned Cards Picker Grid */}
          {isLoadingCards && ownedCards.length === 0 ? (
            <div className="inventory-empty-state compact">
              <Loader2 size={20} strokeWidth={1.75} className="spin-icon" />
              <span className="font-mono">{t.loading}</span>
            </div>
          ) : loadError ? (
            <div className="inventory-empty-state compact">
              <AlertTriangle size={20} strokeWidth={1.75} />
              <p>{t.invErrLoadCards}</p>
              <button
                type="button"
                className="btn-tactile btn-tactile-secondary sm"
                onClick={() => void fetchInventory()}
              >
                <RotateCcw size={13} strokeWidth={2} />
                <span>{t.invRetryBtn}</span>
              </button>
            </div>
          ) : ownedCards.length === 0 ? (
            <div className="inventory-empty-state compact">
              <Package size={24} strokeWidth={1.5} />
              <p>
                {hasFilters
                  ? t.invCardsEmptyFilteredDesc
                  : t.showcaseEditorNoOwnedCards}
              </p>
              {hasFilters ? (
                <button
                  type="button"
                  className="btn-tactile btn-tactile-secondary sm"
                  onClick={() => {
                    setTypeFilter('ALL');
                    setRarityFilter('ALL');
                    setSearchInput('');
                    setDebouncedQuery('');
                    setPage(1);
                  }}
                >
                  <RotateCcw size={13} strokeWidth={2} />
                  <span>{t.invResetFiltersBtn}</span>
                </button>
              ) : (
                onOpenInventory && (
                  <button
                    type="button"
                    className="btn-tactile btn-tactile-primary sm"
                    onClick={() => {
                      onClose();
                      onOpenInventory();
                    }}
                  >
                    <Package size={14} strokeWidth={2} />
                    <span>{t.showcaseGoToInventoryBtn}</span>
                  </button>
                )
              )}
            </div>
          ) : (
            <>
              <div className="showcase-picker-cards-grid">
                {ownedCards.map((item) => {
                  const assignedSlot = slotIndexByUserCardId.get(
                    item.userCardId,
                  );
                  const isPinned = assignedSlot !== undefined;

                  return (
                    <CollectibleCard
                      key={item.userCardId}
                      card={item.card}
                      count={item.count}
                      compact
                      selected={isPinned}
                      slotBadge={
                        isPinned
                          ? `${t.showcaseEditorPinnedTag} 0${assignedSlot + 1}`
                          : undefined
                      }
                      onClick={() => handleToggleCard(item)}
                    />
                  );
                })}
              </div>

              {totalPages > 1 && (
                <div className="inventory-pagination font-mono">
                  <button
                    type="button"
                    className="btn-tactile btn-tactile-secondary sm"
                    disabled={page <= 1 || isLoadingCards}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft size={14} strokeWidth={2} />
                    <span>{t.invPagePrev}</span>
                  </button>
                  <span className="inventory-page-indicator">
                    {page} / {totalPages} ({totalOwned})
                  </span>
                  <button
                    type="button"
                    className="btn-tactile btn-tactile-secondary sm"
                    disabled={page >= totalPages || isLoadingCards}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    <span>{t.invPageNext}</span>
                    <ChevronRight size={14} strokeWidth={2} />
                  </button>
                </div>
              )}
            </>
          )}

          {saveError && (
            <div className="showcase-editor-error" role="alert">
              <AlertTriangle size={15} strokeWidth={1.75} />
              <span>{saveError}</span>
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="showcase-editor-footer">
          <button
            type="button"
            className="btn-tactile btn-tactile-ghost sm danger"
            disabled={isSaving || filledCount === 0}
            onClick={handleClearAll}
          >
            <Trash2 size={14} strokeWidth={2} />
            <span>{t.showcaseEditorClearAllBtn}</span>
          </button>

          <div className="showcase-editor-footer-right">
            <button
              type="button"
              className="btn-tactile btn-tactile-secondary sm"
              disabled={isSaving}
              onClick={onClose}
            >
              <span>{t.modalCloseBtn}</span>
            </button>
            <button
              type="button"
              className="btn-tactile btn-tactile-primary sm"
              disabled={isSaving}
              onClick={() => void handleSave()}
            >
              {isSaving ? (
                <>
                  <Loader2 size={15} strokeWidth={2} className="spin-icon" />
                  <span>{t.showcaseEditorSavingBtn}</span>
                </>
              ) : (
                <>
                  <Save size={15} strokeWidth={2} />
                  <span>{t.showcaseEditorSaveBtn}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
