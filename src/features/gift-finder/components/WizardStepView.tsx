import { Check, Clock, Heart, Sparkles, Tag, Users, Wallet } from 'lucide-react';
import { Badge, Button, Skeleton } from '@/design-system';
import type { GiftFinderTag, GiftFinderTagGroups } from '@/services/giftFinderService';
import {
  BASELINE_OCCASION_OPTIONS,
  BASELINE_RECIPIENT_OPTIONS,
  BUDGET_BANDS,
  findMatchingBudgetBand,
  formatBudgetLabel,
  URGENCY_OPTIONS,
  type BaselineStepOption,
  type GiftFinderCriteria,
} from '../lib/giftFinderUrl';

export interface WizardStepViewProps {
  stepIndex: number;
  criteria: GiftFinderCriteria;
  tagGroups: GiftFinderTagGroups | undefined;
  isLoadingTags: boolean;
  onSelectRecipient: (slug: string | null) => void;
  onSelectOccasion: (slug: string | null) => void;
  onToggleInterest: (slug: string) => void;
  onSelectBudget: (minPrice: number | null, maxPrice: number | null) => void;
  onSelectUrgency: (urgencyDays: number | null) => void;
  onContinue: () => void;
}

interface MergedOption {
  slug: string;
  label: string;
  caption?: string;
}

function mergeBaselineAndDbTags(
  baseline: ReadonlyArray<BaselineStepOption>,
  dbTags: GiftFinderTag[],
): MergedOption[] {
  const bySlug = new Map<string, MergedOption>();

  for (const item of baseline) {
    bySlug.set(item.slug, {
      slug: item.slug,
      label: item.label,
      caption: item.caption,
    });
  }

  for (const tag of dbTags) {
    const existing = bySlug.get(tag.slug);
    if (existing) {
      bySlug.set(tag.slug, {
        slug: tag.slug,
        label: tag.label,
        caption: existing.caption,
      });
    } else {
      bySlug.set(tag.slug, {
        slug: tag.slug,
        label: tag.label,
      });
    }
  }

  return Array.from(bySlug.values());
}

export function WizardStepView({
  stepIndex,
  criteria,
  tagGroups,
  isLoadingTags,
  onSelectRecipient,
  onSelectOccasion,
  onToggleInterest,
  onSelectBudget,
  onSelectUrgency,
  onContinue,
}: WizardStepViewProps) {
  if (stepIndex === 0) {
    const options = mergeBaselineAndDbTags(
      BASELINE_RECIPIENT_OPTIONS,
      tagGroups?.recipients ?? [],
    );

    return (
      <div className="space-y-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-widest text-muted">
            <Users className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            <span>Step 1 · Relationship</span>
          </div>
          <h1 className="font-serif text-3xl font-medium tracking-tight text-ink sm:text-4xl">
            Who are we celebrating today?
          </h1>
          <p className="max-w-lg text-sm leading-relaxed text-muted">
            Choose who will unwrap this keepsake so we can tailor the tone, packaging, and curation.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {options.map((opt) => {
            const isSelected = criteria.recipient === opt.slug;
            return (
              <button
                key={opt.slug}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectRecipient(opt.slug)}
                className={[
                  'flex min-h-[64px] w-full items-center justify-between gap-3 rounded-sm border px-4 py-3.5 text-left transition-colors duration-200 ease-editorial',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
                  isSelected
                    ? 'border-brand bg-[#F8ECE8] text-ink'
                    : 'border-hairline bg-surface text-ink hover:border-brand/60 hover:bg-subtle/60',
                ].join(' ')}
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-base font-medium text-ink">{opt.label}</p>
                  {opt.caption && (
                    <p className="text-xs text-muted">{opt.caption}</p>
                  )}
                </div>
                {isSelected && (
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-surface">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {criteria.recipient && (
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => onSelectRecipient(null)}
              className="min-h-[44px] text-xs font-medium text-muted underline-offset-4 hover:text-ink hover:underline"
            >
              Clear recipient selection
            </button>
            <Button variant="primary" onClick={onContinue}>
              Continue
            </Button>
          </div>
        )}
      </div>
    );
  }

  if (stepIndex === 1) {
    const options = mergeBaselineAndDbTags(
      BASELINE_OCCASION_OPTIONS,
      tagGroups?.occasions ?? [],
    );

    return (
      <div className="space-y-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-widest text-muted">
            <Heart className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            <span>Step 2 · Occasion</span>
          </div>
          <h1 className="font-serif text-3xl font-medium tracking-tight text-ink sm:text-4xl">
            What is the moment?
          </h1>
          <p className="max-w-lg text-sm leading-relaxed text-muted">
            Pick the occasion so we prioritize keepsakes with matching cards, ribbons, and story notes.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {options.map((opt) => {
            const isSelected = criteria.occasion === opt.slug;
            return (
              <button
                key={opt.slug}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectOccasion(opt.slug)}
                className={[
                  'flex min-h-[64px] w-full items-center justify-between gap-3 rounded-sm border px-4 py-3.5 text-left transition-colors duration-200 ease-editorial',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
                  isSelected
                    ? 'border-brand bg-[#F8ECE8] text-ink'
                    : 'border-hairline bg-surface text-ink hover:border-brand/60 hover:bg-subtle/60',
                ].join(' ')}
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-base font-medium text-ink">{opt.label}</p>
                  {opt.caption && (
                    <p className="text-xs text-muted">{opt.caption}</p>
                  )}
                </div>
                {isSelected && (
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-surface">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {criteria.occasion && (
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => onSelectOccasion(null)}
              className="min-h-[44px] text-xs font-medium text-muted underline-offset-4 hover:text-ink hover:underline"
            >
              Clear occasion selection
            </button>
            <Button variant="primary" onClick={onContinue}>
              Continue
            </Button>
          </div>
        )}
      </div>
    );
  }

  if (stepIndex === 2) {
    const personalities = tagGroups?.personalities ?? [];
    const interests = tagGroups?.interests ?? [];
    const hasAnyDbTags = personalities.length > 0 || interests.length > 0;

    return (
      <div className="space-y-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-widest text-muted">
            <Tag className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            <span>Step 3 · Personality &amp; Interests</span>
          </div>
          <h1 className="font-serif text-3xl font-medium tracking-tight text-ink sm:text-4xl">
            What feels unmistakably them?
          </h1>
          <p className="max-w-lg text-sm leading-relaxed text-muted">
            Select as many personality traits or lifestyle interests as you like, or skip straight to budget.
          </p>
        </div>

        {isLoadingTags ? (
          <div className="flex flex-wrap gap-2.5" aria-busy="true" aria-label="Loading lifestyle tags">
            {Array.from({ length: 8 }).map((_, idx) => (
              <Skeleton key={idx} className="h-11 w-28" />
            ))}
          </div>
        ) : hasAnyDbTags ? (
          <div className="space-y-5">
            {personalities.length > 0 && (
              <div className="space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-widest text-muted">
                  Personality Vibe
                </p>
                <div className="flex flex-wrap gap-2.5">
                  {personalities.map((tag) => {
                    const isSelected = criteria.interests.includes(tag.slug);
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => onToggleInterest(tag.slug)}
                        className={[
                          'inline-flex min-h-[44px] items-center gap-2 rounded-sm border px-4 py-2 text-sm font-medium transition-colors duration-200 ease-editorial',
                          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                          isSelected
                            ? 'border-brand bg-[#F8ECE8] text-brand'
                            : 'border-hairline bg-surface text-ink hover:border-brand/60 hover:bg-subtle',
                        ].join(' ')}
                      >
                        {isSelected && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                        <span>{tag.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {interests.length > 0 && (
              <div className="space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-widest text-muted">
                  Interests &amp; Rituals
                </p>
                <div className="flex flex-wrap gap-2.5">
                  {interests.map((tag) => {
                    const isSelected = criteria.interests.includes(tag.slug);
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => onToggleInterest(tag.slug)}
                        className={[
                          'inline-flex min-h-[44px] items-center gap-2 rounded-sm border px-4 py-2 text-sm font-medium transition-colors duration-200 ease-editorial',
                          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                          isSelected
                            ? 'border-brand bg-[#F8ECE8] text-brand'
                            : 'border-hairline bg-surface text-ink hover:border-brand/60 hover:bg-subtle',
                        ].join(' ')}
                      >
                        {isSelected && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                        <span>{tag.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-sm border border-hairline bg-subtle p-4 text-sm text-muted">
            No personality or interest tags are active in the catalog yet. Continue to choose your budget band.
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <p className="text-xs text-muted tabular-nums">
            {criteria.interests.length > 0
              ? `${criteria.interests.length} selected`
              : 'Optional — select one or more'}
          </p>
          <Button variant="primary" onClick={onContinue} className="w-full sm:w-auto">
            {criteria.interests.length > 0 ? 'Continue with Selections' : 'Continue'}
          </Button>
        </div>
      </div>
    );
  }

  if (stepIndex === 3) {
    const matchedBand = findMatchingBudgetBand(criteria.minPrice, criteria.maxPrice);
    const customBudgetLabel =
      !matchedBand ? formatBudgetLabel(criteria.minPrice, criteria.maxPrice) : null;

    return (
      <div className="space-y-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-widest text-muted">
            <Wallet className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            <span>Step 4 · Budget Band</span>
          </div>
          <h1 className="font-serif text-3xl font-medium tracking-tight text-ink sm:text-4xl">
            What is your target budget?
          </h1>
          <p className="max-w-lg text-sm leading-relaxed text-muted">
            Every tier includes signature Giftology presentation packaging and zero hidden fees.
          </p>
        </div>

        {customBudgetLabel && (
          <div className="flex items-center gap-2">
            <Badge variant="brand" className="tabular-nums">
              Current filter: {customBudgetLabel}
            </Badge>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {BUDGET_BANDS.map((band) => {
            const isSelected = matchedBand?.id === band.id;
            return (
              <button
                key={band.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectBudget(band.minPrice, band.maxPrice)}
                className={[
                  'flex min-h-[68px] w-full items-center justify-between gap-3 rounded-sm border px-4 py-3.5 text-left transition-colors duration-200 ease-editorial',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
                  isSelected
                    ? 'border-brand bg-[#F8ECE8] text-ink'
                    : 'border-hairline bg-surface text-ink hover:border-brand/60 hover:bg-subtle/60',
                ].join(' ')}
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-base font-semibold text-ink tabular-nums">
                    {band.label}
                  </p>
                  <p className="text-xs text-muted">{band.caption}</p>
                </div>
                {isSelected && (
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-surface">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            onClick={() => onSelectBudget(null, null)}
            className="min-h-[44px] text-xs font-medium text-muted underline-offset-4 hover:text-ink hover:underline"
          >
            Any budget works
          </button>
          {(criteria.minPrice !== null || criteria.maxPrice !== null) && (
            <Button variant="primary" onClick={onContinue}>
              Continue
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-widest text-muted">
          <Clock className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
          <span>Step 5 · Delivery Urgency</span>
        </div>
        <h1 className="font-serif text-3xl font-medium tracking-tight text-ink sm:text-4xl">
          When does it need to arrive?
        </h1>
        <p className="max-w-lg text-sm leading-relaxed text-muted">
          We align dispatch cutoffs and studio crafting times so your gift arrives right on cue.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3">
        {URGENCY_OPTIONS.map((opt) => {
          const isSelected = criteria.urgencyDays === opt.urgencyDays;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelectUrgency(opt.urgencyDays)}
              className={[
                'flex min-h-[68px] w-full items-center justify-between gap-3 rounded-sm border px-4 py-3.5 text-left transition-colors duration-200 ease-editorial',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
                isSelected
                  ? 'border-brand bg-[#F8ECE8] text-ink'
                  : 'border-hairline bg-surface text-ink hover:border-brand/60 hover:bg-subtle/60',
              ].join(' ')}
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-base font-medium text-ink tabular-nums">
                  {opt.label}
                </p>
                <p className="text-xs text-muted">{opt.caption}</p>
              </div>
              {isSelected && (
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-surface">
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="pt-2">
        <Button variant="primary" size="lg" fullWidth onClick={onContinue}>
          <Sparkles className="h-4 w-4" aria-hidden="true" />
          <span>Show Curated Gifts</span>
        </Button>
      </div>
    </div>
  );
}
