import { useEffect, useState } from 'react';
import { BottomSheet, Button } from '@/design-system';
import type { GiftFinderTag, GiftFinderTagGroups } from '@/services/giftFinderService';
import {
  BASELINE_OCCASION_OPTIONS,
  BASELINE_RECIPIENT_OPTIONS,
  BUDGET_BANDS,
  findMatchingBudgetBand,
  URGENCY_OPTIONS,
  type BaselineStepOption,
  type GiftFinderCriteria,
} from '../lib/giftFinderUrl';

export interface PreferencesEditorSheetProps {
  isOpen: boolean;
  onClose: () => void;
  criteria: GiftFinderCriteria;
  tagGroups: GiftFinderTagGroups | undefined;
  onApply: (next: GiftFinderCriteria) => void;
  onRestartWizard: () => void;
}

function mergeOptions(
  baseline: ReadonlyArray<BaselineStepOption>,
  dbTags: GiftFinderTag[],
): Array<{ slug: string; label: string }> {
  const bySlug = new Map<string, string>();
  for (const b of baseline) {
    bySlug.set(b.slug, b.label);
  }
  for (const t of dbTags) {
    bySlug.set(t.slug, t.label);
  }
  return Array.from(bySlug.entries()).map(([slug, label]) => ({ slug, label }));
}

export function PreferencesEditorSheet({
  isOpen,
  onClose,
  criteria,
  tagGroups,
  onApply,
  onRestartWizard,
}: PreferencesEditorSheetProps) {
  const [draft, setDraft] = useState<GiftFinderCriteria>(criteria);

  useEffect(() => {
    if (isOpen) {
      setDraft(criteria);
    }
  }, [isOpen, criteria]);

  const recipientOptions = mergeOptions(
    BASELINE_RECIPIENT_OPTIONS,
    tagGroups?.recipients ?? [],
  );
  const occasionOptions = mergeOptions(
    BASELINE_OCCASION_OPTIONS,
    tagGroups?.occasions ?? [],
  );
  const interestTags = [
    ...(tagGroups?.personalities ?? []),
    ...(tagGroups?.interests ?? []),
  ];
  const matchedBand = findMatchingBudgetBand(draft.minPrice, draft.maxPrice);

  function toggleInterest(slug: string) {
    setDraft((prev) => {
      const exists = prev.interests.includes(slug);
      return {
        ...prev,
        interests: exists
          ? prev.interests.filter((item) => item !== slug)
          : [...prev.interests, slug],
      };
    });
  }

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Edit Gift Preferences"
      footer={
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onClose();
              onRestartWizard();
            }}
          >
            Restart 5-Step Wizard
          </Button>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              onClick={() =>
                setDraft({
                  recipient: null,
                  occasion: null,
                  interests: [],
                  minPrice: null,
                  maxPrice: null,
                  urgencyDays: null,
                  q: null,
                  showResults: true,
                })
              }
            >
              Clear All
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                onApply({ ...draft, showResults: true });
                onClose();
              }}
            >
              Update Matches
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-6 pb-2">
        {/* Recipient */}
        <section className="space-y-2.5">
          <p className="text-xs font-semibold uppercase tracking-widest text-muted">
            Recipient
          </p>
          <div className="flex flex-wrap gap-2">
            {recipientOptions.map((opt) => {
              const active = draft.recipient === opt.slug;
              return (
                <button
                  key={opt.slug}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      recipient: active ? null : opt.slug,
                    }))
                  }
                  className={[
                    'min-h-[44px] rounded-sm border px-3.5 py-2 text-sm font-medium transition-colors',
                    active
                      ? 'border-brand bg-[#F8ECE8] text-brand'
                      : 'border-hairline bg-surface text-ink hover:bg-subtle',
                  ].join(' ')}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Occasion */}
        <section className="space-y-2.5">
          <p className="text-xs font-semibold uppercase tracking-widest text-muted">
            Occasion
          </p>
          <div className="flex flex-wrap gap-2">
            {occasionOptions.map((opt) => {
              const active = draft.occasion === opt.slug;
              return (
                <button
                  key={opt.slug}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      occasion: active ? null : opt.slug,
                    }))
                  }
                  className={[
                    'min-h-[44px] rounded-sm border px-3.5 py-2 text-sm font-medium transition-colors',
                    active
                      ? 'border-brand bg-[#F8ECE8] text-brand'
                      : 'border-hairline bg-surface text-ink hover:bg-subtle',
                  ].join(' ')}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Personality & Interests */}
        {interestTags.length > 0 && (
          <section className="space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-widest text-muted">
              Personality &amp; Interests
            </p>
            <div className="flex flex-wrap gap-2">
              {interestTags.map((tag) => {
                const active = draft.interests.includes(tag.slug);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleInterest(tag.slug)}
                    className={[
                      'min-h-[44px] rounded-sm border px-3.5 py-2 text-sm font-medium transition-colors',
                      active
                        ? 'border-brand bg-[#F8ECE8] text-brand'
                        : 'border-hairline bg-surface text-ink hover:bg-subtle',
                    ].join(' ')}
                  >
                    {tag.label}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Budget Band */}
        <section className="space-y-2.5">
          <p className="text-xs font-semibold uppercase tracking-widest text-muted">
            Budget Band
          </p>
          <div className="grid grid-cols-2 gap-2">
            {BUDGET_BANDS.map((band) => {
              const active = matchedBand?.id === band.id;
              return (
                <button
                  key={band.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      minPrice: active ? null : band.minPrice,
                      maxPrice: active ? null : band.maxPrice,
                    }))
                  }
                  className={[
                    'min-h-[44px] rounded-sm border px-3 py-2 text-left text-sm font-medium tabular-nums transition-colors',
                    active
                      ? 'border-brand bg-[#F8ECE8] text-brand'
                      : 'border-hairline bg-surface text-ink hover:bg-subtle',
                  ].join(' ')}
                >
                  {band.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Delivery Urgency */}
        <section className="space-y-2.5">
          <p className="text-xs font-semibold uppercase tracking-widest text-muted">
            Delivery Urgency
          </p>
          <div className="flex flex-wrap gap-2">
            {URGENCY_OPTIONS.map((opt) => {
              const active = draft.urgencyDays === opt.urgencyDays;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      urgencyDays: opt.urgencyDays,
                    }))
                  }
                  className={[
                    'min-h-[44px] rounded-sm border px-3.5 py-2 text-sm font-medium tabular-nums transition-colors',
                    active
                      ? 'border-brand bg-[#F8ECE8] text-brand'
                      : 'border-hairline bg-surface text-ink hover:bg-subtle',
                  ].join(' ')}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </BottomSheet>
  );
}
