import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import { Gift, ShoppingBag, Sparkles, Trash2 } from 'lucide-react';
import { Badge, Button, Drawer, QuantityStepper } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import {
  useBagDraftStore,
  type BagDraftItem,
  type NewBagDraftInput,
} from '@/features/cart-checkout';
import { useToast } from './ToastProvider';

export interface CartDrawerContextValue {
  isOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
  itemCount: number;
  subtotal: number;
  items: BagDraftItem[];
  setItemCount: (count: number) => void;
  addDraftItem: (input: NewBagDraftInput, options?: { openDrawer?: boolean; toastTitle?: string }) => BagDraftItem;
  removeDraftItem: (id: string) => void;
  updateDraftQuantity: (id: string, quantity: number) => void;
  clearDraftBag: () => void;
}

const CartDrawerContext = createContext<CartDrawerContextValue | null>(null);

const FREE_SHIPPING_THRESHOLD_INR = 999;

export function CartDrawerProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [overrideCount, setOverrideCount] = useState<number | null>(null);
  const { showToast } = useToast();

  const items = useBagDraftStore((s) => s.items);
  const addItem = useBagDraftStore((s) => s.addItem);
  const removeItem = useBagDraftStore((s) => s.removeItem);
  const updateQuantity = useBagDraftStore((s) => s.updateQuantity);
  const clearBag = useBagDraftStore((s) => s.clearBag);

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

  const remainingForFreeShipping = Math.max(0, FREE_SHIPPING_THRESHOLD_INR - subtotal);
  const progressPct = Math.min(100, Math.round((subtotal / FREE_SHIPPING_THRESHOLD_INR) * 100));

  return (
    <CartDrawerContext.Provider value={value}>
      {children}
      <Drawer
        isOpen={isOpen}
        onClose={closeDrawer}
        title="Your Gift Bag"
        side="right"
        footer={
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>
                  {remainingForFreeShipping === 0
                    ? 'Complimentary gift-boxed shipping unlocked'
                    : `Add ${formatINR(remainingForFreeShipping)} more for free shipping`}
                </span>
                <span className="font-medium text-ink tabular-nums">
                  {formatINR(subtotal)}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                <div
                  className="h-full bg-trust transition-all duration-300 ease-editorial"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Link to="/shop" onClick={closeDrawer} className="block">
                <Button variant="secondary" fullWidth>
                  Explore Gifts
                </Button>
              </Link>
              <Link to="/checkout" onClick={closeDrawer} className="block">
                <Button variant="primary" fullWidth disabled={itemCount === 0}>
                  Proceed to Checkout
                </Button>
              </Link>
            </div>
          </div>
        }
      >
        <div className="flex h-full flex-col justify-between gap-6">
          {items.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-10 text-center space-y-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-full border border-hairline bg-subtle text-brand">
                <ShoppingBag className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="space-y-1.5 max-w-xs">
                <h3 className="font-serif text-lg font-medium text-ink">
                  Your gift bag is waiting
                </h3>
                <p className="text-sm leading-relaxed text-muted">
                  Every keepsake includes optional linen gift wrapping, letterpress cards, and digital QR video reveal notes.
                </p>
              </div>
              <div className="flex flex-col w-full max-w-xs gap-2.5 pt-2">
                <Link to="/gift-finder" onClick={closeDrawer} className="block">
                  <Button variant="primary" fullWidth>
                    <span className="inline-flex items-center gap-2">
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      <span>Launch Gift Finder</span>
                    </span>
                  </Button>
                </Link>
                <Link to="/hampers/build" onClick={closeDrawer} className="block">
                  <Button variant="subtle" fullWidth>
                    <span className="inline-flex items-center gap-2">
                      <Gift className="h-4 w-4" aria-hidden="true" />
                      <span>Build a Custom Hamper</span>
                    </span>
                  </Button>
                </Link>
              </div>
            </div>
          ) : (
            <ul className="space-y-3" aria-label="Gift bag items">
              {items.map((item) => (
                <li
                  key={item.id}
                  className="rounded-sm border border-hairline bg-surface p-3.5 space-y-3"
                >
                  <div className="flex gap-3">
                    <div className="h-20 w-16 shrink-0 overflow-hidden rounded-sm border border-hairline bg-subtle">
                      {item.image_url ? (
                        <img
                          src={item.image_url}
                          alt={
                            item.item_type === 'custom_hamper'
                              ? item.box_name
                              : item.product_title
                          }
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-muted">
                          <Gift className="h-5 w-5" aria-hidden="true" />
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-serif text-sm font-medium text-ink line-clamp-2">
                          {item.item_type === 'custom_hamper'
                            ? item.box_name
                            : item.product_title}
                        </p>
                        <button
                          type="button"
                          onClick={() => removeDraftItem(item.id)}
                          aria-label="Remove item from bag"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-subtle hover:text-ink"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>

                      {item.item_type === 'custom_hamper' ? (
                        <div className="space-y-1 text-xs text-muted">
                          <div className="flex flex-wrap gap-1.5">
                            <Badge variant="brand">Custom Hamper</Badge>
                            <span>{item.slot_items.length} curated gifts</span>
                          </div>
                          <p className="truncate">
                            Ribbon: {item.finishing_touches.ribbon_color}
                            {item.finishing_touches.qr_video_enabled
                              ? ' · QR Video Card'
                              : ''}
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-1 text-xs text-muted">
                          <p>{item.variant_label}</p>
                          {item.personalization?.recipient_name && (
                            <p className="text-trust font-medium">
                              Engraved for: {item.personalization.recipient_name}
                            </p>
                          )}
                          {item.personalization?.addon_titles &&
                            item.personalization.addon_titles.length > 0 && (
                              <p className="truncate">
                                + {item.personalization.addon_titles.join(', ')}
                              </p>
                            )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-hairline pt-2.5">
                    <QuantityStepper
                      value={item.quantity}
                      min={1}
                      max={20}
                      onChange={(qty) => updateDraftQuantity(item.id, qty)}
                      label={
                        item.item_type === 'custom_hamper'
                          ? item.box_name
                          : item.product_title
                      }
                    />
                    <span className="text-sm font-semibold text-ink tabular-nums">
                      {formatINR(item.line_total)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Drawer>
    </CartDrawerContext.Provider>
  );
}

export function useCartDrawer(): CartDrawerContextValue {
  const context = useContext(CartDrawerContext);
  if (!context) {
    throw new Error('useCartDrawer must be used within a CartDrawerProvider');
  }
  return context;
}

export function useBagActions() {
  const {
    addDraftItem,
    removeDraftItem,
    updateDraftQuantity,
    clearDraftBag,
    items,
    itemCount,
    subtotal,
    openDrawer,
  } = useCartDrawer();

  return {
    addDraftItem,
    removeDraftItem,
    updateDraftQuantity,
    clearDraftBag,
    items,
    itemCount,
    subtotal,
    openDrawer,
  };
}
