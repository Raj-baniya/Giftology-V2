import { useEffect, useId, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useBodyScrollLock } from '@/lib/useBodyScrollLock';

export interface DrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  side?: 'left' | 'right';
  children: ReactNode;
  footer?: ReactNode;
}

export function Drawer({
  isOpen,
  onClose,
  title,
  side = 'right',
  children,
  footer,
}: DrawerProps) {
  const titleId = useId();

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) {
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

  if (typeof document === 'undefined') {
    return null;
  }

  const isLeft = side === 'left';
  const hiddenTransform = isLeft ? '-translate-x-full' : 'translate-x-full';

  return createPortal(
    <div
      aria-hidden={!isOpen}
      className={[
        'fixed inset-0 z-50 flex',
        isLeft ? 'justify-start' : 'justify-end',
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

      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        className={[
          'h-dvh-safe relative z-10 flex w-full max-w-md flex-col bg-surface text-ink',
          isLeft ? 'border-r border-hairline' : 'border-l border-hairline',
          'transition-transform duration-300 ease-editorial',
          isOpen ? 'translate-x-0' : hiddenTransform,
        ].join(' ')}
      >
        <div className="safe-top flex items-center justify-between gap-3 border-b border-hairline px-5 pb-3.5">
          {title ? (
            <h2 id={titleId} className="font-serif text-xl font-medium tracking-tight text-ink">
              {title}
            </h2>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="-mr-2 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm text-muted transition-colors duration-150 ease-editorial hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer && (
          <div className="safe-bottom border-t border-hairline bg-surface px-5 pt-3.5">
            {footer}
          </div>
        )}
      </aside>
    </div>,
    document.body,
  );
}
