import { Minus, Plus } from 'lucide-react';

export interface QuantityStepperProps {
  value: number;
  min?: number;
  max?: number;
  onChange: (next: number) => void;
  label?: string;
  disabled?: boolean;
}

export function QuantityStepper({
  value,
  min = 1,
  max = 99,
  onChange,
  label = 'quantity',
  disabled = false,
}: QuantityStepperProps) {
  const canDecrement = !disabled && value > min;
  const canIncrement = !disabled && value < max;

  const handleDecrement = () => {
    if (!canDecrement) return;
    onChange(Math.max(min, value - 1));
  };

  const handleIncrement = () => {
    if (!canIncrement) return;
    onChange(Math.min(max, value + 1));
  };

  return (
    <div
      className="inline-flex items-center rounded-sm border border-hairline bg-surface"
      role="group"
      aria-label={`Adjust ${label}`}
    >
      <button
        type="button"
        onClick={handleDecrement}
        disabled={!canDecrement}
        aria-label={`Decrease ${label}`}
        className="flex min-h-[44px] min-w-[44px] items-center justify-center text-ink transition-colors duration-150 ease-editorial hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand disabled:pointer-events-none disabled:opacity-40"
      >
        <Minus className="h-4 w-4" aria-hidden="true" />
      </button>

      <span
        aria-live="polite"
        className="min-w-[36px] px-1 text-center text-sm font-medium text-ink tabular-nums"
      >
        {value}
      </span>

      <button
        type="button"
        onClick={handleIncrement}
        disabled={!canIncrement}
        aria-label={`Increase ${label}`}
        className="flex min-h-[44px] min-w-[44px] items-center justify-center text-ink transition-colors duration-150 ease-editorial hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand disabled:pointer-events-none disabled:opacity-40"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
