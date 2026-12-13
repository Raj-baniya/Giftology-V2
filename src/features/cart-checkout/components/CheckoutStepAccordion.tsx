import type { ReactNode } from 'react';
import { Check, Pencil } from 'lucide-react';

export interface CheckoutStepAccordionProps {
  stepNumber: 1 | 2 | 3;
  title: string;
  subtitle: string;
  isActive: boolean;
  isCompleted: boolean;
  summary?: ReactNode;
  onEdit?: () => void;
  children: ReactNode;
}

export function CheckoutStepAccordion({
  stepNumber,
  title,
  subtitle,
  isActive,
  isCompleted,
  summary,
  onEdit,
  children,
}: CheckoutStepAccordionProps) {
  const canEdit = isCompleted && !isActive && typeof onEdit === 'function';

  return (
    <section
      aria-label={`Step ${stepNumber}: ${title}`}
      className={[
        'rounded-sm border bg-surface transition-colors duration-200 ease-editorial',
        isActive ? 'border-ink/35 shadow-sm' : 'border-hairline',
      ].join(' ')}
    >
      <div className="flex items-start justify-between gap-3 px-4 py-4 sm:px-6">
        <div className="flex items-start gap-3.5 min-w-0">
          <div
            className={[
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums',
              isActive
                ? 'border-brand bg-brand text-surface'
                : isCompleted
                  ? 'border-trust bg-[#EBF2EF] text-trust'
                  : 'border-hairline bg-subtle text-muted',
            ].join(' ')}
          >
            {isCompleted && !isActive ? (
              <Check className="h-4 w-4" aria-hidden="true" />
            ) : (
              stepNumber
            )}
          </div>

          <div className="min-w-0 space-y-0.5">
            <h2 className="font-serif text-lg font-medium text-ink sm:text-xl">
              {title}
            </h2>
            {!isActive && isCompleted && summary ? (
              <div className="text-xs text-muted leading-relaxed">{summary}</div>
            ) : (
              <p className="text-xs text-muted">{subtitle}</p>
            )}
          </div>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-sm border border-hairline bg-canvas px-3 text-xs font-medium text-ink hover:bg-subtle transition-colors"
          >
            <Pencil className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            <span>Edit</span>
          </button>
        )}
      </div>

      {isActive && (
        <div className="border-t border-hairline px-4 py-5 sm:px-6">{children}</div>
      )}
    </section>
  );
}
