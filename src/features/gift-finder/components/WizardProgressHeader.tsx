import { ArrowLeft, SkipForward } from 'lucide-react';
import { Button } from '@/design-system';

export interface WizardProgressHeaderProps {
  currentStep: number;
  totalSteps: number;
  stepLabel: string;
  canGoBack: boolean;
  onBack: () => void;
  onSkip: () => void;
  onJumpToResults: () => void;
}

export function WizardProgressHeader({
  currentStep,
  totalSteps,
  stepLabel,
  canGoBack,
  onBack,
  onSkip,
  onJumpToResults,
}: WizardProgressHeaderProps) {
  const progressPct = Math.round(((currentStep + 1) / totalSteps) * 100);

  return (
    <header className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {canGoBack ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={onBack}
              aria-label="Go back to previous step"
              className="-ml-2 px-2.5 text-ink"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back</span>
            </Button>
          ) : (
            <span className="inline-flex min-h-[44px] items-center text-xs font-semibold uppercase tracking-[0.14em] text-brand">
              Gift Concierge
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={onSkip}
            className="text-muted hover:text-ink"
          >
            <span>Skip</span>
            <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            variant="subtle"
            size="sm"
            onClick={onJumpToResults}
            className="hidden sm:inline-flex"
          >
            View Matches
          </Button>
        </div>
      </div>

      {/* Progress Track */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-medium text-muted tabular-nums">
          <span className="uppercase tracking-widest">{stepLabel}</span>
          <span>
            Step {currentStep + 1} of {totalSteps}
          </span>
        </div>
        <div
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={totalSteps}
          aria-valuenow={currentStep + 1}
          aria-label={`Gift Finder step ${currentStep + 1} of ${totalSteps}`}
          className="h-1.5 w-full overflow-hidden rounded-full bg-subtle"
        >
          <div
            className="h-full bg-brand transition-all duration-300 ease-editorial motion-reduce:transition-none"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>
    </header>
  );
}
