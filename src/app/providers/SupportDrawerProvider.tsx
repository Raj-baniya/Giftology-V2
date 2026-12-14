import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

const LazySupportDrawer = lazy(() =>
  import('@/features/support/components/SupportDrawer').then((m) => ({
    default: m.SupportDrawer,
  })),
);

export interface SupportContextPayload {
  productId?: string;
  productTitle?: string;
  variantLabel?: string;
  orderId?: string;
  orderNumber?: string;
  ticketCode?: string;
  token?: string;
  pageUrl?: string;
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
  const [hasOpenedOnce, setHasOpenedOnce] = useState(false);
  const [supportContext, setSupportContext] = useState<SupportContextPayload | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const ticketCode =
      params.get('supportTicket')?.trim() || params.get('ticket')?.trim() || '';
    const token = params.get('token')?.trim() || '';

    if (ticketCode && /^ENQ-/i.test(ticketCode)) {
      setSupportContext({
        ticketCode: ticketCode.toUpperCase(),
        ...(token ? { token } : {}),
        pageUrl: window.location.pathname,
      });
      setHasOpenedOnce(true);
      setIsOpen(true);
    }
  }, []);

  const openDrawer = useCallback(() => {
    setHasOpenedOnce(true);
    setIsOpen(true);
  }, []);

  const openSupport = useCallback((context?: SupportContextPayload) => {
    setSupportContext(context ?? null);
    setHasOpenedOnce(true);
    setIsOpen(true);
  }, []);

  const closeDrawer = useCallback(() => setIsOpen(false), []);
  const toggleDrawer = useCallback(() => {
    setHasOpenedOnce(true);
    setIsOpen((prev) => !prev);
  }, []);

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
      {(isOpen || hasOpenedOnce) && (
        <Suspense fallback={null}>
          <LazySupportDrawer
            isOpen={isOpen}
            onClose={closeDrawer}
            context={supportContext}
          />
        </Suspense>
      )}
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
