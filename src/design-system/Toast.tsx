import { CheckCircle2, AlertCircle, X } from 'lucide-react';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant?: 'default' | 'success' | 'error';
}

export interface ToastProps {
  toast: ToastItem;
  onDismiss: (id: string) => void;
}

const VARIANT_STYLES: Record<NonNullable<ToastItem['variant']>, string> = {
  default: 'border-l-ink',
  success: 'border-l-trust',
  error: 'border-l-brand',
};

export function Toast({ toast, onDismiss }: ToastProps) {
  const variant = toast.variant ?? 'default';

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      aria-live={variant === 'error' ? 'assertive' : 'polite'}
      className={[
        'pointer-events-auto flex w-full items-start gap-3 rounded-sm border border-hairline border-l-4 bg-surface p-3.5 text-ink',
        'transition-all duration-200 ease-editorial',
        VARIANT_STYLES[variant],
      ].join(' ')}
    >
      {variant === 'success' && (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-trust" aria-hidden="true" />
      )}
      {variant === 'error' && (
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-sm font-medium text-ink">{toast.title}</p>
        {toast.description && (
          <p className="text-xs leading-relaxed text-muted">{toast.description}</p>
        )}
      </div>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label="Dismiss notification"
        className="-mr-1.5 -mt-1.5 flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-sm text-muted transition-colors duration-150 ease-editorial hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

export interface ToastViewportProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastViewport({ toasts, onDismiss }: ToastViewportProps) {
  if (toasts.length === 0) {
    return null;
  }

  return (
    <div
      aria-label="Notifications"
      className="safe-bottom pointer-events-none fixed inset-x-4 bottom-3 z-50 flex flex-col gap-2 sm:left-auto sm:right-5 sm:w-96"
    >
      {toasts.map((item) => (
        <Toast key={item.id} toast={item} onDismiss={onDismiss} />
      ))}
    </div>
  );
}
