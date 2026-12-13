import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import { MessageSquareHeart, Clock, ShieldCheck } from 'lucide-react';
import { Badge, Button, Drawer } from '@/design-system';

export interface SupportContextPayload {
  productId?: string;
  productTitle?: string;
  variantLabel?: string;
  orderId?: string;
}

export interface SupportDrawerContextValue {
  isOpen: boolean;
  supportContext: SupportContextPayload | null;
  openDrawer: () => void;
  openSupport: (context?: SupportContextPayload) => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
}

const SupportDrawerContext = createContext<SupportDrawerContextValue | null>(null);

export function SupportDrawerProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [supportContext, setSupportContext] = useState<SupportContextPayload | null>(null);

  const openDrawer = useCallback(() => setIsOpen(true), []);
  const openSupport = useCallback((context?: SupportContextPayload) => {
    setSupportContext(context ?? null);
    setIsOpen(true);
  }, []);
  const closeDrawer = useCallback(() => setIsOpen(false), []);
  const toggleDrawer = useCallback(() => setIsOpen((prev) => !prev), []);

  const value = useMemo<SupportDrawerContextValue>(
    () => ({
      isOpen,
      supportContext,
      openDrawer,
      openSupport,
      closeDrawer,
      toggleDrawer,
    }),
    [isOpen, supportContext, openDrawer, openSupport, closeDrawer, toggleDrawer],
  );

  return (
    <SupportDrawerContext.Provider value={value}>
      {children}
      <Drawer
        isOpen={isOpen}
        onClose={closeDrawer}
        title="Giftology Concierge"
        side="right"
      >
        <div className="space-y-5">
          {supportContext?.productTitle && (
            <div className="rounded-sm border border-brand/30 bg-surface p-3.5 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-brand">
                Product Inquiry Context Attached
              </p>
              <p className="font-serif text-sm font-medium text-ink">
                {supportContext.productTitle}
              </p>
              {supportContext.variantLabel && (
                <p className="text-xs text-muted">Variant: {supportContext.variantLabel}</p>
              )}
            </div>
          )}

          <div className="rounded-sm border border-hairline bg-subtle/60 p-4 space-y-2">
            <Badge variant="trust">Concierge Online</Badge>
            <h3 className="font-serif text-lg font-medium text-ink">
              Personal Gifting & Dispatch Assistance
            </h3>
            <p className="text-sm leading-relaxed text-muted">
              Need help choosing a gift, coordinating bulk customization, or checking corporate hamper timelines? Live AI & Owner Relay chat launches in Phase 5E.
            </p>
          </div>

          <div className="space-y-3 text-sm">
            <div className="flex items-start gap-3 rounded-sm border border-hairline bg-surface p-3.5">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-trust" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="font-medium text-ink">Same-Day & Next-Day Metro Dispatch</p>
                <p className="text-xs text-muted">
                  Orders placed before 2:00 PM IST qualify for same-day dispatch in Mumbai, Bengaluru, and Delhi NCR.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-sm border border-hairline bg-surface p-3.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="font-medium text-ink">Always-Available Craftsmanship</p>
                <p className="text-xs text-muted">
                  Personalized keepsakes and custom hampers are crafted to order with complimentary gift-box presentation checks.
                </p>
              </div>
            </div>
          </div>

          <div className="pt-2 space-y-2.5">
            <Link to="/gift-finder" onClick={closeDrawer} className="block">
              <Button variant="primary" fullWidth>
                <span className="inline-flex items-center gap-2">
                  <MessageSquareHeart className="h-4 w-4" aria-hidden="true" />
                  <span>Try the 5-Step Gift Finder</span>
                </span>
              </Button>
            </Link>
            <Link to="/account" onClick={closeDrawer} className="block">
              <Button variant="secondary" fullWidth>
                Track an Existing Order
              </Button>
            </Link>
          </div>
        </div>
      </Drawer>
    </SupportDrawerContext.Provider>
  );
}

export function useSupportDrawer(): SupportDrawerContextValue {
  const context = useContext(SupportDrawerContext);
  if (!context) {
    throw new Error('useSupportDrawer must be used within a SupportDrawerProvider');
  }
  return context;
}
