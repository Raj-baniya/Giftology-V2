import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Gift, X } from 'lucide-react';

export const PWA_PDP_VIEW_COUNT_KEY = 'giftology_pdp_view_count';
export const PWA_HAS_ORDERED_KEY = 'giftology_has_ordered';
export const PWA_DISMISSED_UNTIL_KEY = 'giftology_pwa_dismissed_until';
export const PWA_DISMISS_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

const SUPPRESSED_ROUTE_PREFIXES = ['/checkout', '/admin', '/unwrap', '/claim'] as const;

function isSuppressedPwaRoute(pathname: string): boolean {
  const normalized = (pathname || '/').trim().toLowerCase();
  return SUPPRESSED_ROUTE_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
}

function isProductDetailPath(pathname: string): boolean {
  return /^\/products\/[^/]+/.test((pathname || '').trim());
}

function readLocalNumber(key: string): number {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return 0;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeLocalValue(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage write failures in private/restricted browser modes.
  }
}

function readHasOrdered(): boolean {
  try {
    return window.localStorage.getItem(PWA_HAS_ORDERED_KEY) === 'true';
  } catch {
    return false;
  }
}

function readIsDismissed(): boolean {
  try {
    const raw = window.localStorage.getItem(PWA_DISMISSED_UNTIL_KEY);
    if (!raw) return false;
    const until = Number(raw);
    return Number.isFinite(until) && until > Date.now();
  } catch {
    return false;
  }
}

function detectStandaloneDisplayMode(): boolean {
  if (typeof window === 'undefined') return false;
  const mediaStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return mediaStandalone || iosStandalone;
}

/**
 * Engagement-gated PWA install banner. Only surfaces after 3+ product detail
 * views or a completed order, never on checkout/admin/unwrap/claim routes, and
 * respects a 14-day localStorage dismissal snooze.
 */
export function PwaInstallBanner() {
  const { pathname } = useLocation();
  const lastCountedPathRef = useRef<string | null>(null);

  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [pdpViews, setPdpViews] = useState<number>(() =>
    typeof window === 'undefined' ? 0 : readLocalNumber(PWA_PDP_VIEW_COUNT_KEY),
  );
  const [hasOrdered, setHasOrdered] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : readHasOrdered(),
  );
  const [isDismissed, setIsDismissed] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : readIsDismissed(),
  );
  const [isStandalone, setIsStandalone] = useState<boolean>(() =>
    detectStandaloneDisplayMode(),
  );
  const [isPrompting, setIsPrompting] = useState(false);

  // Track `/products/:slug` transitions in localStorage without double-counting StrictMode.
  useEffect(() => {
    if (typeof window === 'undefined') return;

    setHasOrdered(readHasOrdered());
    setIsDismissed(readIsDismissed());
    setIsStandalone(detectStandaloneDisplayMode());

    if (isProductDetailPath(pathname) && lastCountedPathRef.current !== pathname) {
      lastCountedPathRef.current = pathname;
      const nextViews = readLocalNumber(PWA_PDP_VIEW_COUNT_KEY) + 1;
      writeLocalValue(PWA_PDP_VIEW_COUNT_KEY, String(nextViews));
      setPdpViews(nextViews);
    }
  }, [pathname]);

  // Listen for browser install prompt, installation completion, and cross-tab order/dismiss updates.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === PWA_PDP_VIEW_COUNT_KEY) {
        setPdpViews(readLocalNumber(PWA_PDP_VIEW_COUNT_KEY));
      } else if (event.key === PWA_HAS_ORDERED_KEY) {
        setHasOrdered(readHasOrdered());
      } else if (event.key === PWA_DISMISSED_UNTIL_KEY) {
        setIsDismissed(readIsDismissed());
      }
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('storage', handleStorage);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const isEligibleEngagement = pdpViews >= 3 || hasOrdered;
  const shouldShow =
    Boolean(deferredPrompt) &&
    !isStandalone &&
    !isDismissed &&
    isEligibleEngagement &&
    !isSuppressedPwaRoute(pathname);

  if (!shouldShow || !deferredPrompt) {
    return null;
  }

  const handleDismiss = () => {
    const snoozeUntil = Date.now() + PWA_DISMISS_SNOOZE_MS;
    writeLocalValue(PWA_DISMISSED_UNTIL_KEY, String(snoozeUntil));
    setIsDismissed(true);
  };

  const handleInstall = async () => {
    if (isPrompting) return;
    setIsPrompting(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
        setIsStandalone(true);
      } else {
        handleDismiss();
        setDeferredPrompt(null);
      }
    } catch {
      handleDismiss();
    } finally {
      setIsPrompting(false);
    }
  };

  const bottomOffsetClass = isProductDetailPath(pathname)
    ? 'bottom-20 sm:bottom-6'
    : 'bottom-4 sm:bottom-6';

  return (
    <aside
      aria-label="Install Giftology app"
      className={[
        'fixed left-4 right-4 z-40 sm:left-6 sm:right-auto sm:max-w-sm',
        bottomOffsetClass,
        'rounded-sm border border-[#E8E2D9] bg-[#FAF8F5] p-4 text-[#191817]',
        'shadow-[0_12px_32px_rgba(25,24,23,0.12)]',
      ].join(' ')}
    >
      <div className="flex items-start gap-3">
        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm bg-[#B45B3E] text-[#FAF8F5]"
          aria-hidden="true"
        >
          <Gift className="h-5 w-5" />
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-serif text-base font-medium leading-snug text-[#191817]">
            Keep Giftology Close
          </p>
          <p className="text-xs leading-relaxed text-[#645F5A]">
            Install for quick access to curated keepsakes, hamper builds, and live dispatch updates.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss install banner"
          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-sm text-[#645F5A] transition-colors hover:bg-[#F2ECE4] hover:text-[#191817] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B45B3E]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onClick={handleInstall}
          disabled={isPrompting}
          className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-sm bg-[#B45B3E] px-4 text-sm font-medium text-[#FAF8F5] transition-colors hover:bg-[#9D4E34] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B45B3E] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FAF8F5]"
        >
          {isPrompting ? 'Opening…' : 'Install App'}
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          className="inline-flex min-h-[44px] items-center justify-center rounded-sm border border-[#E8E2D9] bg-[#FFFFFF] px-4 text-sm font-medium text-[#191817] transition-colors hover:bg-[#F2ECE4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B45B3E]"
        >
          Not Now
        </button>
      </div>
    </aside>
  );
}
