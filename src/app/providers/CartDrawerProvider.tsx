import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  useBagDraftStore,
  type BagDraftItem,
  type NewBagDraftInput,
} from '@/features/cart-checkout/store/bagDraftStore';
import {
  GUEST_TOKEN_STORAGE_KEY,
  mergeGuestCartOnAuth,
  syncDraftToSupabaseCart,
} from '@/services/cartService';
import { useAuth } from './AuthProvider';
import { useToast } from './ToastProvider';
import {
  CartDrawerContext,
  useBagActions,
  useCartDrawer,
  type CartDrawerContextValue,
} from './cartDrawerContext';

const LazyCartDrawer = lazy(() =>
  import('@/features/cart-checkout/components/CartDrawer').then((mod) => ({
    default: mod.CartDrawer,
  })),
);

export { useBagActions, useCartDrawer, type CartDrawerContextValue };

export function CartDrawerProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [overrideCount, setOverrideCount] = useState<number | null>(null);
  const { user } = useAuth();
  const { showToast } = useToast();

  const items = useBagDraftStore((s) => s.items);
  const addItem = useBagDraftStore((s) => s.addItem);
  const removeItem = useBagDraftStore((s) => s.removeItem);
  const updateQuantity = useBagDraftStore((s) => s.updateQuantity);
  const clearBag = useBagDraftStore((s) => s.clearBag);

  const mergedForUserRef = useRef<string | null>(null);

  useEffect(() => {
    const userId = user?.id ?? null;
    if (!userId) {
      mergedForUserRef.current = null;
      return;
    }
    if (mergedForUserRef.current === userId) {
      return;
    }
    mergedForUserRef.current = userId;

    let guestToken: string | null = null;
    try {
      guestToken = window.localStorage.getItem(GUEST_TOKEN_STORAGE_KEY)?.trim() || null;
    } catch {
      guestToken = null;
    }

    if (guestToken) {
      void mergeGuestCartOnAuth(guestToken).then((res) => {
        if (res.merged && items.length > 0) {
          void syncDraftToSupabaseCart(userId, items);
        }
      });
    } else if (items.length > 0) {
      void syncDraftToSupabaseCart(userId, items);
    }
  }, [user?.id, items]);

  useEffect(() => {
    if (items.length === 0) return;
    const timer = window.setTimeout(() => {
      void syncDraftToSupabaseCart(user?.id ?? null, items);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [items, user?.id]);

  const openDrawer = useCallback(() => setIsOpen(true), []);
  const closeDrawer = useCallback(() => setIsOpen(false), []);
  const toggleDrawer = useCallback(() => setIsOpen((prev) => !prev), []);

  const computedCount = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity, 0),
    [items],
  );
  const itemCount = overrideCount ?? computedCount;

  const subtotal = useMemo(
    () => items.reduce((sum, item) => sum + item.line_total, 0),
    [items],
  );

  const setItemCount = useCallback((count: number) => {
    setOverrideCount(count);
  }, []);

  const addDraftItem = useCallback(
    (
      input: NewBagDraftInput,
      options?: { openDrawer?: boolean; toastTitle?: string },
    ): BagDraftItem => {
      setOverrideCount(null);
      const created = addItem(input);
      const title =
        options?.toastTitle ??
        (created.item_type === 'custom_hamper'
          ? `${created.box_name} added to bag`
          : `${created.product_title} added to bag`);
      showToast({
        title,
        description: 'Ready for checkout or further customization.',
        variant: 'success',
      });
      if (options?.openDrawer !== false) {
        setIsOpen(true);
      }
      return created;
    },
    [addItem, showToast],
  );

  const removeDraftItem = useCallback(
    (id: string) => {
      setOverrideCount(null);
      removeItem(id);
    },
    [removeItem],
  );

  const updateDraftQuantity = useCallback(
    (id: string, quantity: number) => {
      setOverrideCount(null);
      updateQuantity(id, quantity);
    },
    [updateQuantity],
  );

  const clearDraftBag = useCallback(() => {
    setOverrideCount(null);
    clearBag();
  }, [clearBag]);

  const value = useMemo<CartDrawerContextValue>(
    () => ({
      isOpen,
      openDrawer,
      closeDrawer,
      toggleDrawer,
      itemCount,
      subtotal,
      items,
      setItemCount,
      addDraftItem,
      removeDraftItem,
      updateDraftQuantity,
      clearDraftBag,
    }),
    [
      isOpen,
      openDrawer,
      closeDrawer,
      toggleDrawer,
      itemCount,
      subtotal,
      items,
      setItemCount,
      addDraftItem,
      removeDraftItem,
      updateDraftQuantity,
      clearDraftBag,
    ],
  );

  return (
    <CartDrawerContext.Provider value={value}>
      {children}
      {isOpen && (
        <Suspense fallback={null}>
          <LazyCartDrawer isOpen={isOpen} onClose={closeDrawer} />
        </Suspense>
      )}
    </CartDrawerContext.Provider>
  );
}
