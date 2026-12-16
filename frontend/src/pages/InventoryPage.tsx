import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Layers,
  Loader2,
  Package,
  PackageOpen,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { CollectibleCard } from '../components/cards/CollectibleCard';
import {
  PackOpeningModal,
  PackOpeningPhase,
} from '../components/cards/PackOpeningModal';
import { PackVisual } from '../components/cards/PackVisual';
import { useInventory } from '../context/InventoryContext';
import { useLanguage } from '../context/LanguageContext';
import {
  CARD_RARITIES_DESC,
  CardRarity,
  CardType,
  getPackTierLabel,
  getPackTypeLabel,
  getRarityLabel,
  InventoryCardItem,
  InventoryCardsResponse,
  InventoryCardSort,
  OpenedPackCardItem,
  OpenPackResponse,
  PackTier,
} from '../utils/cards';

type InventoryTab = 'packs' | 'cards';

const CARDS_PAGE_LIMIT = 20;
const SPLIT_TRANSITION_MS = 360;

interface OpeningModalState {
  isOpen: boolean;
  openKey: number;
  tier: PackTier;
  packType: CardType;
  phase: PackOpeningPhase;
  cards: OpenedPackCardItem[];
  remainingQuantity: number;
  errorMessage: string | null;
}

export function InventoryPage() {
  const { t } = useLanguage();
  const {
    packs,
    totalPacks,
    isLoadingPacks,
    packsError,
    inventoryRevision,
    refreshPacks,
    syncPackAfterOpen,
  } = useInventory();

  const [activeTab, setActiveTab] = useState<InventoryTab>('packs');

  // Cards tab state
  const [typeFilter, setTypeFilter] = useState<'ALL' | CardType>('ALL');
  const [rarityFilter, setRarityFilter] = useState<'ALL' | CardRarity>('ALL');
  const [sortBy, setSortBy] = useState<InventoryCardSort>('rarity');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);

  const [cards, setCards] = useState<InventoryCardItem[]>([]);
  const [cardsTotal, setCardsTotal] = useState(0);
  const [cardsTotalPages, setCardsTotalPages] = useState(1);
  const [isLoadingCards, setIsLoadingCards] = useState(false);
  const [cardsError, setCardsError] = useState(false);

  // Pack opening state
  const [openingPackKey, setOpeningPackKey] = useState<string | null>(null);
  const [modalState, setModalState] = useState<OpeningModalState>({
    isOpen: false,
    openKey: 0,
    tier: 'COMMON',
    packType: 'ANIME',
    phase: 'splitting',
    cards: [],
    remainingQuantity: 0,
    errorMessage: null,
  });

  const isOpeningRef = useRef(false);
  const splitTimerRef = useRef<number | null>(null);
  const openSeqRef = useRef(0);

  // Refresh packs when visiting Inventory
  useEffect(() => {
    void refreshPacks();
  }, [refreshPacks]);

  // Cleanup any split transition timeout on unmount
  useEffect(() => {
    return () => {
      if (splitTimerRef.current !== null) {
        window.clearTimeout(splitTimerRef.current);
      }
    };
  }, []);

  // Debounce search input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Fetch user's owned cards from GET /api/inventory/cards
  const fetchOwnedCards = useCallback(
    async (signal?: AbortSignal) => {
      setIsLoadingCards(true);
      setCardsError(false);
      try {
        const params: Record<string, string | number> = {
          page,
          limit: CARDS_PAGE_LIMIT,
          sort: sortBy,
        };
        if (typeFilter !== 'ALL') {
          params.type = typeFilter;
        }
        if (rarityFilter !== 'ALL') {
          params.rarity = rarityFilter;
        }
        if (debouncedQuery.length > 0) {
          params.q = debouncedQuery;
        }

        const res = await apiClient.get<InventoryCardsResponse>(
          '/inventory/cards',
          { params, signal },
        );
        if (signal?.aborted) return;
        setCards(res.data.items ?? []);
        setCardsTotal(res.data.total ?? 0);
        setCardsTotalPages(Math.max(1, res.data.totalPages ?? 1));
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === 'CanceledError') return;
        if (signal?.aborted) return;
        setCardsError(true);
      } finally {
        if (!signal?.aborted) {
          setIsLoadingCards(false);
        }
      }
    },
    [page, sortBy, typeFilter, rarityFilter, debouncedQuery],
  );

  // Load cards on mount (so unique count is accurate) and whenever filters/page/revision change
  useEffect(() => {
    const controller = new AbortController();
    void fetchOwnedCards(controller.signal);
    return () => controller.abort();
  }, [fetchOwnedCards, inventoryRevision]);

  const executeOpenPack = useCallback(
    async (tier: PackTier, packType: CardType) => {
      if (isOpeningRef.current) return;
      isOpeningRef.current = true;
      const key = `${tier}:${packType}`;
      setOpeningPackKey(key);

      if (splitTimerRef.current !== null) {
        window.clearTimeout(splitTimerRef.current);
        splitTimerRef.current = null;
      }

      openSeqRef.current += 1;
      const nextOpenKey = openSeqRef.current;
      const startedAt = performance.now();

      setModalState({
        isOpen: true,
        openKey: nextOpenKey,
        tier,
        packType,
        phase: 'splitting',
        cards: [],
        remainingQuantity: 0,
        errorMessage: null,
      });

      try {
        const res = await apiClient.post<OpenPackResponse>(
          '/inventory/packs/open',
          { tier, packType },
        );
        const { cards: openedCards, remainingQuantity } = res.data;

        // Immediately sync persisted inventory counts upon server confirmation
        syncPackAfterOpen(tier, packType, remainingQuantity);

        const elapsed = performance.now() - startedAt;
        const remainingDelay = Math.max(0, SPLIT_TRANSITION_MS - elapsed);

        const commitRevealing = () => {
          setModalState((prev) => {
            if (prev.openKey !== nextOpenKey) return prev;
            return {
              ...prev,
              phase: 'revealing',
              cards: openedCards,
              remainingQuantity,
              errorMessage: null,
            };
          });
          isOpeningRef.current = false;
          setOpeningPackKey(null);
        };

        if (remainingDelay > 16) {
          splitTimerRef.current = window.setTimeout(
            commitRevealing,
            remainingDelay,
          );
        } else {
          commitRevealing();
        }
      } catch (err: unknown) {
        const rawMsg = (
          err as { response?: { data?: { message?: string | string[] } } }
        )?.response?.data?.message;
        const message = Array.isArray(rawMsg)
          ? rawMsg.join(', ')
          : typeof rawMsg === 'string' && rawMsg.trim()
            ? rawMsg
            : t.invErrOpenPack;

        setModalState((prev) => ({
          ...prev,
          phase: 'error',
          errorMessage: message,
        }));
        isOpeningRef.current = false;
        setOpeningPackKey(null);
        void refreshPacks();
      }
    },
    [refreshPacks, syncPackAfterOpen, t.invErrOpenPack],
  );

  const handleCloseModal = () => {
    if (isOpeningRef.current) return;
    if (splitTimerRef.current !== null) {
      window.clearTimeout(splitTimerRef.current);
      splitTimerRef.current = null;
    }
    setModalState((prev) => ({ ...prev, isOpen: false }));
  };

  const hasActiveFilters =
    typeFilter !== 'ALL' ||
    rarityFilter !== 'ALL' ||
    debouncedQuery.length > 0;

  const handleResetFilters = () => {
    setTypeFilter('ALL');
    setRarityFilter('ALL');
    setSearchInput('');
    setDebouncedQuery('');
    setPage(1);
  };

  return (
    <section
      className="inventory-page kinetic-inventory-page"
      data-hue-mode="inventory"
      aria-label={t.invTitle}
    >
      {/* Unified Kinetic Game Header Banner with Docked Packs | Cards Tabs */}
      <header className="game-header-banner">
        <div className="game-header-banner-main">
          <div className="game-header-banner-left">
            <span className="game-header-banner-icon" aria-hidden="true">
              <Package size={20} strokeWidth={2} />
            </span>
            <div className="game-header-banner-copy">
              <h1 className="game-header-banner-title">{t.invTitle}</h1>
              <p className="game-header-banner-sub">{t.invSubtitle}</p>
            </div>
          </div>

          <div className="game-header-banner-stats">
            <span className="stat-pill">
              <span className="stat-pill-label">{t.invTotalPacksLabel}</span>
              <span className="stat-pill-value">{totalPacks}</span>
            </span>
            <span className="stat-pill">
              <span className="stat-pill-label">{t.invUniqueCardsLabel}</span>
              <span className="stat-pill-value">{cardsTotal}</span>
            </span>
          </div>
        </div>

        <div
          className="game-header-tabs"
          role="tablist"
          aria-label={t.invTitle}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'packs'}
            className={`game-header-tab ${activeTab === 'packs' ? 'active' : ''}`}
            onClick={() => setActiveTab('packs')}
          >
            <Package size={15} strokeWidth={2} aria-hidden="true" />
            <span>{t.invTabPacks}</span>
            {totalPacks > 0 && (
              <span className="kinetic-nav-badge font-mono">
                {totalPacks > 99 ? '99+' : totalPacks}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'cards'}
            className={`game-header-tab ${activeTab === 'cards' ? 'active' : ''}`}
            onClick={() => setActiveTab('cards')}
          >
            <Layers size={15} strokeWidth={2} aria-hidden="true" />
            <span>{t.invTabCards}</span>
            <span className="inventory-tab-count font-mono">{cardsTotal}</span>
          </button>
        </div>
      </header>

      {/* PACKS TAB */}
      {activeTab === 'packs' && (
        <div className="inventory-panel" role="tabpanel">
          {isLoadingPacks && packs.length === 0 ? (
            <div className="inventory-empty-state">
              <Loader2 size={22} strokeWidth={1.75} className="spin-icon" />
              <span className="font-mono">{t.loading}</span>
            </div>
          ) : packsError && packs.length === 0 ? (
            <div className="inventory-empty-state">
              <AlertTriangle size={22} strokeWidth={1.75} />
              <p>{t.invErrLoadPacks}</p>
              <button
                type="button"
                className="btn-tactile btn-tactile-secondary"
                onClick={() => void refreshPacks()}
              >
                <RotateCcw size={14} strokeWidth={2} />
                <span>{t.invRetryBtn}</span>
              </button>
            </div>
          ) : packs.length === 0 ? (
            <div className="inventory-empty-state">
              <Package size={28} strokeWidth={1.5} />
              <h2>{t.invPacksEmptyTitle}</h2>
              <p>{t.invPacksEmptyDesc}</p>
            </div>
          ) : (
            <div className="inventory-packs-grid">
              {packs.map((pack) => {
                const packKey = `${pack.tier}:${pack.packType}`;
                const isOpeningThis = openingPackKey === packKey;
                const isAnyOpening = openingPackKey !== null;
                const tierLabel = getPackTierLabel(pack.tier, t);
                const typeLabel = getPackTypeLabel(pack.packType, t);

                return (
                  <article
                    key={packKey}
                    className={`inventory-pack-tile pack-tile-tier-${pack.tier.toLowerCase()}`}
                  >
                    <div className="inventory-pack-visual-stage">
                      <PackVisual
                        tier={pack.tier}
                        packType={pack.packType}
                        quantity={pack.quantity}
                        size="md"
                      />
                    </div>

                    <div className="inventory-pack-meta">
                      <div className="inventory-pack-heading">
                        <strong>
                          {tierLabel} {t.packUnitLabel}
                        </strong>
                        <span className="inventory-pack-type-sub font-mono">
                          {typeLabel}
                        </span>
                      </div>

                      <button
                        type="button"
                        className="btn-tactile btn-tactile-primary full-width inventory-open-pack-btn"
                        disabled={isAnyOpening || pack.quantity <= 0}
                        onClick={() =>
                          void executeOpenPack(pack.tier, pack.packType)
                        }
                      >
                        {isOpeningThis ? (
                          <>
                            <Loader2
                              size={15}
                              strokeWidth={2}
                              className="spin-icon"
                            />
                            <span>{t.invOpeningPackBtn}</span>
                          </>
                        ) : (
                          <>
                            <PackageOpen size={15} strokeWidth={2} />
                            <span>{t.invOpenPackBtn}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* CARDS TAB */}
      {activeTab === 'cards' && (
        <div className="inventory-panel" role="tabpanel">
          {/* Filter & Search Toolbar */}
          <div className="inventory-toolbar">
            {/* Search Input (16px on mobile to prevent iOS auto-zoom) */}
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

            {/* Type Segmented Filter + Sort Select */}
            <div className="inventory-filter-controls">
              <div
                className="inventory-segmented"
                role="group"
                aria-label={t.invFilterTypeLabel}
              >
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

              <label className="inventory-sort-wrap">
                <span className="inventory-sort-label font-mono">
                  {t.invSortLabel}
                </span>
                <select
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value as InventoryCardSort);
                    setPage(1);
                  }}
                  className="inventory-sort-select"
                  aria-label={t.invSortLabel}
                >
                  <option value="rarity">{t.invSortRarity}</option>
                  <option value="count">{t.invSortCount}</option>
                  <option value="newest">{t.invSortNewest}</option>
                </select>
              </label>
            </div>

            {/* Rarity Filter Strip */}
            <div
              className="inventory-rarity-strip"
              role="group"
              aria-label={t.invFilterRarityLabel}
            >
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

          {/* Cards Grid Body */}
          {isLoadingCards && cards.length === 0 ? (
            <div className="inventory-empty-state">
              <Loader2 size={22} strokeWidth={1.75} className="spin-icon" />
              <span className="font-mono">{t.loading}</span>
            </div>
          ) : cardsError ? (
            <div className="inventory-empty-state">
              <AlertTriangle size={22} strokeWidth={1.75} />
              <p>{t.invErrLoadCards}</p>
              <button
                type="button"
                className="btn-tactile btn-tactile-secondary"
                onClick={() => void fetchOwnedCards()}
              >
                <RotateCcw size={14} strokeWidth={2} />
                <span>{t.invRetryBtn}</span>
              </button>
            </div>
          ) : cards.length === 0 ? (
            <div className="inventory-empty-state">
              <Layers size={28} strokeWidth={1.5} />
              <h2>
                {hasActiveFilters
                  ? t.invCardsEmptyFilteredTitle
                  : t.invCardsEmptyTitle}
              </h2>
              <p>
                {hasActiveFilters
                  ? t.invCardsEmptyFilteredDesc
                  : t.invCardsEmptyDesc}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  className="btn-tactile btn-tactile-secondary"
                  onClick={handleResetFilters}
                >
                  <RotateCcw size={14} strokeWidth={2} />
                  <span>{t.invResetFiltersBtn}</span>
                </button>
              )}
            </div>
          ) : (
            <>
              <div
                className={`inventory-cards-grid ${
                  isLoadingCards ? 'is-refreshing' : ''
                }`}
              >
                {cards.map((item) => (
                  <CollectibleCard
                    key={item.userCardId}
                    card={item.card}
                    count={item.count}
                  />
                ))}
              </div>

              {/* Pagination */}
              {cardsTotalPages > 1 && (
                <nav
                  className="inventory-pagination font-mono"
                  aria-label={t.invPaginationLabel}
                >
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
                    {t.invPaginationLabel} <strong>{page}</strong> /{' '}
                    {cardsTotalPages}
                  </span>

                  <button
                    type="button"
                    className="btn-tactile btn-tactile-secondary sm"
                    disabled={page >= cardsTotalPages || isLoadingCards}
                    onClick={() =>
                      setPage((p) => Math.min(cardsTotalPages, p + 1))
                    }
                  >
                    <span>{t.invPageNext}</span>
                    <ChevronRight size={14} strokeWidth={2} />
                  </button>
                </nav>
              )}
            </>
          )}
        </div>
      )}

      {/* 3-Card Flip Pack Opening Modal */}
      <PackOpeningModal
        isOpen={modalState.isOpen}
        openKey={modalState.openKey}
        tier={modalState.tier}
        packType={modalState.packType}
        phase={modalState.phase}
        cards={modalState.cards}
        remainingQuantity={modalState.remainingQuantity}
        isOpeningAnother={openingPackKey !== null}
        errorMessage={modalState.errorMessage}
        onOpenAnother={() =>
          void executeOpenPack(modalState.tier, modalState.packType)
        }
        onClose={handleCloseModal}
      />
    </section>
  );
}
