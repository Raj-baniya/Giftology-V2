import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { MessageSquareHeart } from 'lucide-react';
import {
  isPdpPath,
  shouldSuppressSupportLauncher,
} from '@/features/support/lib/supportVisibility';

export interface SupportLauncherProps {
  isOpen: boolean;
  onOpen: () => void;
  hasUnreadBadge?: boolean;
}

function detectRazorpayModalOpen(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  const hasBodyClass = document.body.classList.contains('razorpay-modal-open');
  const hasContainer = Boolean(document.querySelector('.razorpay-container'));
  return hasBodyClass || hasContainer;
}

export function SupportLauncher({
  isOpen,
  onOpen,
  hasUnreadBadge = false,
}: SupportLauncherProps) {
  const location = useLocation();
  const [isRazorpayModalOpen, setIsRazorpayModalOpen] = useState<boolean>(() =>
    detectRazorpayModalOpen(),
  );

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return;
    }

    const syncRazorpayState = () => {
      const next = detectRazorpayModalOpen();
      setIsRazorpayModalOpen((prev) => (prev === next ? prev : next));
    };

    syncRazorpayState();

    const observer = new MutationObserver(() => {
      syncRazorpayState();
    });

    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['class'],
      childList: true,
      subtree: true,
    });

    return () => {
      observer.disconnect();
    };
  }, []);

  const isSuppressed = shouldSuppressSupportLauncher({
    pathname: location.pathname,
    isRazorpayModalOpen,
  });

  if (isSuppressed) {
    return null;
  }

  const mobileBottomClass = isPdpPath(location.pathname)
    ? 'bottom-[calc(9rem+env(safe-area-inset-bottom,0px))]'
    : 'bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))]';

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="Need Help? Ask Giftology"
      aria-expanded={isOpen}
      aria-hidden={isOpen}
      tabIndex={isOpen ? -1 : 0}
      className={[
        'fixed right-4 z-40 inline-flex min-h-[44px] items-center gap-2.5 rounded-full border border-[#2F2D2B] bg-[#191817] px-4 py-2 text-[#FAF8F5]',
        'shadow-[0_6px_20px_rgba(25,24,23,0.18)]',
        'transition-all duration-300 ease-editorial',
        'hover:bg-[#2A2826] active:scale-[0.98]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B45B3E] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FAF8F5]',
        mobileBottomClass,
        'md:bottom-6 md:right-6',
        isOpen
          ? 'pointer-events-none translate-y-2 opacity-0'
          : 'pointer-events-auto translate-y-0 opacity-100',
      ].join(' ')}
    >
      <span className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#B45B3E]/20 text-[#FAF8F5]">
        <MessageSquareHeart className="h-3.5 w-3.5" aria-hidden="true" />
        {hasUnreadBadge && (
          <span
            aria-label="Unread support reply"
            className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border border-[#191817] bg-[#B45B3E]"
          />
        )}
      </span>
      <span className="whitespace-nowrap font-sans text-xs font-medium tracking-[0.01em] text-[#FAF8F5] sm:text-sm">
        Need Help? Ask Giftology
      </span>
    </button>
  );
}
