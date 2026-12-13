import { useState } from 'react';
import { Check, Copy, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { Badge, Button } from '@/design-system';
import {
  formatBudgetLabel,
  formatSlugLabel,
  URGENCY_OPTIONS,
  type GiftFinderCriteria,
} from '../lib/giftFinderUrl';

export interface ResultsSummaryBarProps {
  criteria: GiftFinderCriteria;
  resultCount: number;
  isLoading: boolean;
  onUpdateCriteria: (next: GiftFinderCriteria) => void;
  onOpenEditor: () => void;
  onRestartWizard: () => void;
}

interface FilterChip {
  key: string;
  label: string;
  onRemove: () => void;
}

export function ResultsSummaryBar({
  criteria,
  resultCount,
  isLoading,
  onUpdateCriteria,
  onOpenEditor,
  onRestartWizard,
}: ResultsSummaryBarProps) {
  const [copied, setCopied] = useState(false);

  const chips: FilterChip[] = [];

  if (criteria.recipient) {
    chips.push({
      key: 'recipient',
      label: `For: ${formatSlugLabel(criteria.recipient)}`,
      onRemove: () => onUpdateCriteria({ ...criteria, recipient: null, showResults: true }),
    });
  }

  if (criteria.occasion) {
    chips.push({
      key: 'occasion',
      label: `Occasion: ${formatSlugLabel(criteria.occasion)}`,
      onRemove: () => onUpdateCriteria({ ...criteria, occasion: null, showResults: true }),
    });
  }

  for (const interest of criteria.interests) {
    chips.push({
      key: `interest-${interest}`,
      label: formatSlugLabel(interest),
      onRemove: () =>
        onUpdateCriteria({
          ...criteria,
          interests: criteria.interests.filter((item) => item !== interest),
          showResults: true,
        }),
    });
  }

  const budgetLabel = formatBudgetLabel(criteria.minPrice, criteria.maxPrice);
  if (budgetLabel) {
    chips.push({
      key: 'budget',
      label: budgetLabel,
      onRemove: () =>
        onUpdateCriteria({
          ...criteria,
          minPrice: null,
          maxPrice: null,
          showResults: true,
        }),
    });
  }

  if (criteria.urgencyDays !== null) {
    const matchedUrgency = URGENCY_OPTIONS.find(
      (opt) => opt.urgencyDays === criteria.urgencyDays,
    );
    chips.push({
      key: 'urgency',
      label: matchedUrgency ? matchedUrgency.label : `Within ${criteria.urgencyDays}d`,
      onRemove: () =>
        onUpdateCriteria({ ...criteria, urgencyDays: null, showResults: true }),
    });
  }

  if (criteria.q) {
    chips.push({
      key: 'search-clue',
      label: `Clue: “${criteria.q}”`,
      onRemove: () => onUpdateCriteria({ ...criteria, q: null, showResults: true }),
    });
  }

  async function handleCopyShareLink() {
    if (typeof window === 'undefined') return;
    const shareUrl = window.location.href;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const input = document.createElement('input');
        input.value = shareUrl;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Ignore clipboard permission errors silently
    }
  }

  return (
    <section
      aria-label="Gift Finder active preferences"
      className="rounded-sm border border-hairline bg-surface p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-widest text-brand">
            Curated Gift Concierge
          </p>
          <h1 className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl">
            {isLoading
              ? 'Curating gifts for your moment…'
              : resultCount > 0
                ? `${resultCount} ${resultCount === 1 ? 'Tailored Gift' : 'Tailored Gifts'}`
                : 'No exact matches for this mix yet'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={onOpenEditor}
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            <span>Edit Preferences</span>
          </Button>

          <Button
            variant="subtle"
            size="sm"
            onClick={handleCopyShareLink}
            aria-live="polite"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4 text-trust" aria-hidden="true" />
                <span className="text-trust">Link Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>Copy Share Link</span>
              </>
            )}
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={onRestartWizard}
            className="text-muted hover:text-ink"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Start Over</span>
          </Button>
        </div>
      </div>

      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-t border-hairline/70 pt-3">
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.onRemove}
              aria-label={`Remove filter ${chip.label}`}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-sm border border-hairline bg-subtle px-3 py-1.5 text-xs font-medium text-ink tabular-nums transition-colors hover:border-brand hover:bg-[#F8ECE8]"
            >
              <span>{chip.label}</span>
              <X className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}

      {chips.length === 0 && (
        <div className="flex items-center gap-2 border-t border-hairline/70 pt-3">
          <Badge variant="subtle">Showing all curated recommendations</Badge>
        </div>
      )}
    </section>
  );
}
