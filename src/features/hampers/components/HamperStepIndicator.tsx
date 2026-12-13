import { Check } from 'lucide-react';
import type { HamperBuilderStep } from '../store/hamperBuilderStore';

interface StepConfig {
  step: HamperBuilderStep;
  label: string;
  caption: string;
}

const STEPS: StepConfig[] = [
  { step: 1, label: 'Keepsake Box', caption: 'Dimensions & base' },
  { step: 2, label: 'Curate Gifts', caption: 'Live slot tray' },
  { step: 3, label: 'Finishing Touches', caption: 'Ribbon, card & QR' },
];

export interface HamperStepIndicatorProps {
  currentStep: HamperBuilderStep;
  canAccessStep2: boolean;
  canAccessStep3: boolean;
  onSelectStep: (step: HamperBuilderStep) => void;
}

export function HamperStepIndicator({
  currentStep,
  canAccessStep2,
  canAccessStep3,
  onSelectStep,
}: HamperStepIndicatorProps) {
  const isStepReachable = (step: HamperBuilderStep): boolean => {
    if (step === 1) return true;
    if (step === 2) return canAccessStep2;
    return canAccessStep3;
  };

  return (
    <nav aria-label="Hamper builder steps" className="w-full">
      <ol className="grid grid-cols-3 gap-2 sm:gap-3">
        {STEPS.map(({ step, label, caption }) => {
          const isCurrent = currentStep === step;
          const isCompleted = currentStep > step;
          const reachable = isStepReachable(step);

          return (
            <li key={step}>
              <button
                type="button"
                disabled={!reachable}
                onClick={() => reachable && onSelectStep(step)}
                aria-current={isCurrent ? 'step' : undefined}
                className={[
                  'flex min-h-[52px] w-full items-center gap-2.5 rounded-sm border px-2.5 py-2 text-left',
                  'transition-colors duration-200 ease-editorial',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                  isCurrent
                    ? 'border-brand bg-surface shadow-sm'
                    : isCompleted
                      ? 'border-trust/40 bg-[#EBF2EF]/50 hover:bg-[#EBF2EF]'
                      : reachable
                        ? 'border-hairline bg-surface hover:bg-subtle/60'
                        : 'cursor-not-allowed border-hairline/70 bg-subtle/40 opacity-60',
                ].join(' ')}
              >
                <span
                  className={[
                    'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums',
                    isCurrent
                      ? 'bg-brand text-surface'
                      : isCompleted
                        ? 'bg-trust text-surface'
                        : 'border border-hairline bg-canvas text-muted',
                  ].join(' ')}
                >
                  {isCompleted ? (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    step
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-ink sm:text-sm">
                    {label}
                  </span>
                  <span className="hidden truncate text-[11px] text-muted sm:block">
                    {caption}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
