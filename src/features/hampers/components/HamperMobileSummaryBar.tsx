import { useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronUp, ShoppingBag, Sparkles } from 'lucide-react';
import { Badge, BottomSheet, Button } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import type { HamperSlotItem } from '@/features/cart-checkout';
import type { HamperTemplate } from '@/services/hamperService';
import type { HamperTotals } from '../lib/hamperPricing';
import type { HamperBuilderStep } from '../store/hamperBuilderStore';

export interface HamperMobileSummaryBarProps {
  currentStep: HamperBuilderStep;
  selectedTemplate: HamperTemplate | null;
  slotItems: HamperSlotItem[];
  totals: HamperTotals;
  canProceedFromStep2: boolean;
  isSubmitting: boolean;
  onBack: () => void;
  onContinue: () => void;
  onSubmitToBag: () => void;
}

export function HamperMobileSummaryBar({
  currentStep,
  selectedTemplate,
  slotItems,
  totals,
  canProceedFromStep2,
  isSubmitting,
  onBack,
  onContinue,
  onSubmitToBag,
}: HamperMobileSummaryBarProps) {
  const [isSheetOpen, setIsSheetOpen] = useState(false);

  if (!selectedTemplate && currentStep === 1) {
    return null;
  }

  const activeDiscountPct = Math.round(totals.discountRate * 100);
  const minItems = selectedTemplate?.min_items ?? 3;
  const maxItems = selectedTemplate?.max_items ?? 5;
  const remainingNeeded = Math.max(0, minItems - slotItems.length);

  return (
    <>
      <div
        className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-surface/95 px-4 pt-3 backdrop-blur-md lg:hidden"
        role="region"
        aria-label="Hamper builder summary bar"
      >
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setIsSheetOpen(true)}
            className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            aria-label="View hamper breakdown"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="font-sans text-base font-semibold text-ink tabular-nums">
                  {formatINR(totals.finalPrice)}
                </span>
                {activeDiscountPct > 0 && (
                  <Badge variant="trust" className="px-1.5 py-0.5 text-[10px] tabular-nums">
                    {activeDiscountPct}% off
                  </Badge>
                )}
              </div>
              <p className="truncate text-xs text-muted tabular-nums">
                {selectedTemplate
                  ? `${slotItems.length}/${maxItems} gifts · ${selectedTemplate.title}`
                  : 'Select a keepsake box'}
              </p>
            </div>
            <ChevronUp className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          </button>

          <div className="flex shrink-0 items-center gap-2">
            {currentStep > 1 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={onBack}
                aria-label="Previous step"
                className="min-w-[44px] px-3"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}

            {currentStep === 1 && selectedTemplate && (
              <Button variant="primary" size="sm" onClick={onContinue}>
                <span className="inline-flex items-center gap-1.5">
                  <span>Curate</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </span>
              </Button>
            )}

            {currentStep === 2 && (
              <Button
                variant="primary"
                size="sm"
                disabled={!canProceedFromStep2}
                onClick={onContinue}
              >
                <span className="inline-flex items-center gap-1.5">
                  <span>
                    {remainingNeeded > 0
                      ? `Add ${remainingNeeded} more`
                      : 'Finishing'}
                  </span>
                  {remainingNeeded === 0 && (
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  )}
                </span>
              </Button>
            )}

            {currentStep === 3 && (
              <Button
                variant="primary"
                size="sm"
                isLoading={isSubmitting}
                onClick={onSubmitToBag}
              >
                <span className="inline-flex items-center gap-1.5">
                  <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                  <span>Add to Bag</span>
                </span>
              </Button>
            )}
          </div>
        </div>
      </div>

      <BottomSheet
        isOpen={isSheetOpen}
        onClose={() => setIsSheetOpen(false)}
        title="Your Custom Hamper"
      >
        {selectedTemplate ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <div>
                <p className="font-serif text-base font-medium text-ink">
                  {selectedTemplate.title}
                </p>
                <p className="text-xs text-muted tabular-nums">
                  {slotItems.length} of {maxItems} slots filled
                </p>
              </div>
              <span className="font-sans text-sm font-semibold text-ink tabular-nums">
                {formatINR(selectedTemplate.base_price)}
              </span>
            </div>

            {slotItems.length > 0 ? (
              <ul className="space-y-2">
                {slotItems.map((item, idx) => (
                  <li
                    key={`${item.variant_id}-${idx}`}
                    className="flex items-center justify-between gap-2 text-sm"
                  >
                    <span className="truncate text-ink">
                      {idx + 1}. {item.title}
                    </span>
                    <span className="shrink-0 font-medium text-ink tabular-nums">
                      {formatINR(item.price)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">
                No gifts added to your keepsake box yet.
              </p>
            )}

            <dl className="space-y-2 border-t border-hairline pt-3 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-muted">Gifts Subtotal</dt>
                <dd className="text-ink tabular-nums">
                  {formatINR(totals.itemsSubtotal)}
                </dd>
              </div>
              {totals.discountAmount > 0 && (
                <div className="flex items-center justify-between text-trust">
                  <dt className="inline-flex items-center gap-1 font-medium">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Bundle Discount ({activeDiscountPct}%)</span>
                  </dt>
                  <dd className="font-medium tabular-nums">
                    −{formatINR(totals.discountAmount)}
                  </dd>
                </div>
              )}
              {totals.addonsTotal > 0 && (
                <div className="flex items-center justify-between">
                  <dt className="text-muted">Card &amp; QR Greeting Add-ons</dt>
                  <dd className="text-ink tabular-nums">
                    {formatINR(totals.addonsTotal)}
                  </dd>
                </div>
              )}
              <div className="flex items-baseline justify-between border-t border-hairline pt-3">
                <dt className="font-serif text-base font-medium text-ink">
                  Estimated Total
                </dt>
                <dd className="font-sans text-lg font-semibold text-ink tabular-nums">
                  {formatINR(totals.finalPrice)}
                </dd>
              </div>
            </dl>
          </div>
        ) : null}
      </BottomSheet>
    </>
  );
}
