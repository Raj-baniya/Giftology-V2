import { forwardRef, useId, type TextareaHTMLAttributes } from 'react';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ label, error, hint, id, className = '', rows = 3, ...rest }, ref) => {
    const generatedId = useId();
    const textareaId = id ?? generatedId;
    const hintId = hint ? `${textareaId}-hint` : undefined;
    const errorId = error ? `${textareaId}-error` : undefined;
    const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

    return (
      <div className="w-full space-y-1.5">
        {label && (
          <label
            htmlFor={textareaId}
            className="block text-sm font-medium text-ink"
          >
            {label}
          </label>
        )}
        <textarea
          ref={ref}
          id={textareaId}
          rows={rows}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={[
            'min-h-[96px] w-full rounded-sm border bg-surface px-3.5 py-2.5',
            'text-[16px] leading-normal text-ink placeholder:text-muted/70',
            'transition-colors duration-200 ease-editorial',
            'focus:outline-none focus:ring-1',
            error
              ? 'border-brand focus:border-brand focus:ring-brand'
              : 'border-hairline focus:border-ink focus:ring-ink',
            'disabled:cursor-not-allowed disabled:bg-subtle disabled:text-muted',
            className,
          ]
            .filter(Boolean)
            .join(' ')}
          {...rest}
        />
        {error ? (
          <p id={errorId} role="alert" className="text-xs font-medium text-brand">
            {error}
          </p>
        ) : hint ? (
          <p id={hintId} className="text-xs text-muted">
            {hint}
          </p>
        ) : null}
      </div>
    );
  },
);

Textarea.displayName = 'Textarea';
