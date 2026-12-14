import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { apiClient } from '../api/client';
import { useAuth } from './AuthContext';
import {
  CardType,
  DroppedPack,
  InventoryPackItem,
  InventoryPacksResponse,
  PACK_TIER_ORDER,
  PackTier,
} from '../utils/cards';

export interface ActivePackDropToast {
  id: number;
  pack: DroppedPack;
}

interface InventoryContextValue {
  packs: InventoryPackItem[];
  totalPacks: number;
  isLoadingPacks: boolean;
  packsError: boolean;
  activeDropToast: ActivePackDropToast | null;
  inventoryRevision: number;
  refreshPacks: () => Promise<void>;
  notifyPackDrop: (pack: DroppedPack | null | undefined) => void;
  dismissDropToast: () => void;
  syncPackAfterOpen: (
    tier: PackTier,
    packType: CardType,
    remainingQuantity: number,
  ) => void;
}

const InventoryContext = createContext<InventoryContextValue | undefined>(
  undefined,
);

const TIER_RANK = new Map<PackTier, number>(
  PACK_TIER_ORDER.map((tier, idx) => [tier, idx]),
);

function sortPacks(items: InventoryPackItem[]): InventoryPackItem[] {
  return [...items].sort((a, b) => {
    const diff = (TIER_RANK.get(a.tier) ?? 0) - (TIER_RANK.get(b.tier) ?? 0);
    if (diff !== 0) return diff;
    return a.packType.localeCompare(b.packType);
  });
}

export function InventoryProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();

  const [packs, setPacks] = useState<InventoryPackItem[]>([]);
  const [totalPacks, setTotalPacks] = useState<number>(0);
  const [isLoadingPacks, setIsLoadingPacks] = useState<boolean>(false);
  const [packsError, setPacksError] = useState<boolean>(false);
  const [activeDropToast, setActiveDropToast] =
    useState<ActivePackDropToast | null>(null);
  const [inventoryRevision, setInventoryRevision] = useState<number>(0);

  const toastSeqRef = useRef(0);
  const userIdRef = useRef<string | null>(user?.id ?? null);
  userIdRef.current = user?.id ?? null;

  const refreshPacks = useCallback(async () => {
    if (!userIdRef.current) {
      setPacks([]);
      setTotalPacks(0);
      setPacksError(false);
      return;
    }

    setIsLoadingPacks(true);
    setPacksError(false);
    try {
      const res = await apiClient.get<InventoryPacksResponse>('/inventory/packs');
      if (!userIdRef.current) return;
      const nextPacks = sortPacks(
        (res.data.packs ?? []).filter((p) => p.quantity > 0),
      );
      setPacks(nextPacks);
      setTotalPacks(
        typeof res.data.totalPacks === 'number'
          ? res.data.totalPacks
          : nextPacks.reduce((sum, p) => sum + p.quantity, 0),
      );
    } catch {
      if (userIdRef.current) {
        setPacksError(true);
      }
    } finally {
      if (userIdRef.current) {
        setIsLoadingPacks(false);
      }
    }
  }, []);

  useEffect(() => {
    if (user) {
      void refreshPacks();
    } else {
      setPacks([]);
      setTotalPacks(0);
      setPacksError(false);
      setActiveDropToast(null);
      setInventoryRevision(0);
    }
  }, [user?.id, refreshPacks]);

  const dismissDropToast = useCallback(() => {
    setActiveDropToast(null);
  }, []);

  const notifyPackDrop = useCallback(
    (pack: DroppedPack | null | undefined) => {
      if (!pack || !userIdRef.current) return;

      toastSeqRef.current += 1;
      setActiveDropToast({
        id: toastSeqRef.current,
        pack,
      });

      // Immediately update local badge & grouped pack state, then reconcile with server
      setPacks((prev) => {
        const idx = prev.findIndex(
          (item) => item.tier === pack.tier && item.packType === pack.packType,
        );
        if (idx >= 0) {
          const updated = prev.map((item, i) =>
            i === idx
              ? {
                  ...item,
                  quantity: item.quantity + 1,
                  updatedAt: new Date().toISOString(),
                }
              : item,
          );
          return sortPacks(updated);
        }
        return sortPacks([
          ...prev,
          {
            tier: pack.tier,
            packType: pack.packType,
            quantity: 1,
            updatedAt: new Date().toISOString(),
          },
        ]);
      });
      setTotalPacks((prev) => prev + 1);
      void refreshPacks();
    },
    [refreshPacks],
  );

  const syncPackAfterOpen = useCallback(
    (tier: PackTier, packType: CardType, remainingQuantity: number) => {
      const safeRemaining = Math.max(0, remainingQuantity);
      setPacks((prev) => {
        const next = prev
          .map((item) =>
            item.tier === tier && item.packType === packType
              ? {
                  ...item,
                  quantity: safeRemaining,
                  updatedAt: new Date().toISOString(),
                }
              : item,
          )
          .filter((item) => item.quantity > 0);
        const sorted = sortPacks(next);
        setTotalPacks(sorted.reduce((sum, item) => sum + item.quantity, 0));
        return sorted;
      });
      setInventoryRevision((prev) => prev + 1);
    },
    [],
  );

  const value = useMemo<InventoryContextValue>(
    () => ({
      packs,
      totalPacks,
      isLoadingPacks,
      packsError,
      activeDropToast,
      inventoryRevision,
      refreshPacks,
      notifyPackDrop,
      dismissDropToast,
      syncPackAfterOpen,
    }),
    [
      packs,
      totalPacks,
      isLoadingPacks,
      packsError,
      activeDropToast,
      inventoryRevision,
      refreshPacks,
      notifyPackDrop,
      dismissDropToast,
      syncPackAfterOpen,
    ],
  );

  return (
    <InventoryContext.Provider value={value}>
      {children}
    </InventoryContext.Provider>
  );
}

export function useInventory(): InventoryContextValue {
  const ctx = useContext(InventoryContext);
  if (!ctx) {
    throw new Error('useInventory must be used within an InventoryProvider');
  }
  return ctx;
}
