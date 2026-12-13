import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import { Gift, ShoppingBag, Sparkles } from 'lucide-react';
import { Button, Drawer } from '@/design-system';
import { formatINR } from '@/lib/formatters';

export interface CartDrawerContextValue {
  isOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
  itemCount: number;
  setItemCount: (count: number) => void;
}

const CartDrawerContext = createContext<CartDrawerContextValue | null>(null);

const FREE_SHIPPING_THRESHOLD_INR = 999;

export function CartDrawerProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [itemCount, setItemCount] = useState(0);

  const openDrawer = useCallback(() => setIsOpen(true), []);
  const closeDrawer = useCallback(() => setIsOpen(false), []);
  const toggleDrawer = useCallback(() => setIsOpen((prev) => !prev), []);

  const value = useMemo<CartDrawerContextValue>(
    () => ({
      isOpen,
      openDrawer,
      closeDrawer,
      toggleDrawer,
      itemCount,
      setItemCount,
    }),
    [isOpen, openDrawer, closeDrawer, toggleDrawer, itemCount]
  );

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
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Complimentary shipping above</span>
              <span className="font-medium text-ink tabular-nums">
                {formatINR(FREE_SHIPPING_THRESHOLD_INR)}
              </span>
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
          {itemCount === 0 ? (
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
            <div className="rounded-sm border border-hairline bg-subtle/50 p-4 text-sm text-ink">
              <p className="font-medium tabular-nums">
                {itemCount} {itemCount === 1 ? 'item' : 'items'} in your gift bag
              </p>
              <p className="mt-1 text-xs text-muted">
                Full interactive cart line-items and personalization controls connect in Phase 4.
              </p>
            </div>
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
