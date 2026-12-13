import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type TouchEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useBodyScrollLock } from '@/lib/useBodyScrollLock';

export interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  footer?: ReactNode;
}

const DISMISS_THRESHOLD_PX = 90;

export function BottomSheet({
  isOpen,
  onClose,
  title,
  children,
  footer,
}: BottomSheetProps) {
  const titleId = useId();
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const touchStartYRef = useRef<number | null>(null);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) {
      setDragOffset(0);
      setIsDragging(false);
      touchStartYRef.current = null;
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    const firstTouch = event.touches[0];
    if (!firstTouch) return;
    touchStartYRef.current = firstTouch.clientY;
    setIsDragging(true);
  };

  const handleTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    if (touchStartYRef.current === null) return;
    const firstTouch = event.touches[0];
    if (!firstTouch) return;
    const delta = firstTouch.clientY - touchStartYRef.current;
    setDragOffset(Math.max(0, delta));
  };

  const handleTouchEnd = () => {
    setIsDragging(false);
    touchStartYRef.current = null;
    if (dragOffset >= DISMISS_THRESHOLD_PX) {
      setDragOffset(0);
      onClose();
    } else {
      setDragOffset(0);
    }
  };

  if (typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      aria-hidden={!isOpen}
      className={[
        'fixed inset-0 z-50 flex items-end justify-center',
        isOpen ? 'pointer-events-auto visible' : 'pointer-events-none invisible',
      ].join(' ')}
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className={[
          'fixed inset-0 bg-ink/45 backdrop-blur-[1px] transition-opacity duration-300 ease-editorial',
          isOpen ? 'opacity-100' : 'opacity-0',
        ].join(' ')}
      />

      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        style={{
          transform: isOpen ? `translateY(${dragOffset}px)` : 'translateY(100%)',
          transition: isDragging ? 'none' : undefined,
        }}
        className={[
          'relative z-10 flex max-h-[90dvh] w-full max-w-2xl flex-col rounded-t-md border-t border-hairline bg-surface text-ink sm:border-x',
          'transition-transform duration-300 ease-editorial',
        ].join(' ')}
      >
        {/* Interactive drag handle */}
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          className="flex cursor-grab touch-none flex-col items-center pt-2.5 pb-1 active:cursor-grabbing"
        >
          <span
            aria-hidden="true"
            className="h-1 w-10 rounded-full bg-hairline"
          />
        </div>

        <div className="flex items-center justify-between gap-3 border-b border-hairline px-5 pb-3 pt-1">
          {title ? (
            <h2 id={titleId} className="font-serif text-lg font-medium tracking-tight text-ink">
              {title}
            </h2>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sheet"
            className="-mr-2 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm text-muted transition-colors duration-150 ease-editorial hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer ? (
          <div className="safe-bottom border-t border-hairline bg-surface px-5 pt-3.5">
            {footer}
          </div>
        ) : (
          <div className="safe-bottom" aria-hidden="true" />
        )}
      </section>
    </div>,
    document.body,
  );
}
