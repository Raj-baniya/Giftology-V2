import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Gift,
  Mail,
  QrCode,
  ShoppingBag,
  Sparkles,
  Video,
} from 'lucide-react';
import { Badge, Button, Textarea } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import type { HamperSlotItem } from '@/features/cart-checkout';
import type { HamperAddon, HamperTemplate } from '@/services/hamperService';
import {
  NOTE_INSPIRATION_CHIPS,
  RIBBON_PALETTE,
  calculateHamperTotals,
  formatDimensionsSpec,
} from '../lib/hamperPricing';
import type { FinishingTouchesDraft } from '../store/hamperBuilderStore';

export interface StepFinishingTouchesProps {
  template: HamperTemplate;
  slotItems: HamperSlotItem[];
  greetingCards: HamperAddon[];
  qrVideoCard: HamperAddon | null;
  finishingTouches: FinishingTouchesDraft;
  validationError: string | null;
  isSubmitting: boolean;
  onUpdateFinishingTouches: (touches: Partial<FinishingTouchesDraft>) => void;
  onBack: () => void;
  onSubmitToBag: () => void;
}

export function StepFinishingTouches({
  template,
  slotItems,
  greetingCards,
  qrVideoCard,
  finishingTouches,
  validationError,
  isSubmitting,
  onUpdateFinishingTouches,
  onBack,
  onSubmitToBag,
}: StepFinishingTouchesProps) {
  const [boxImgFailed, setBoxImgFailed] = useState(false);

  const selectedCard = useMemo(
    () =>
      greetingCards.find((card) => card.id === finishingTouches.selectedCardId) ??
      null,
    [greetingCards, finishingTouches.selectedCardId],
  );

  const qrPrice = qrVideoCard?.price ?? 0;
  const addonsTotal =
    (selectedCard?.price ?? 0) + (finishingTouches.qrVideoEnabled ? qrPrice : 0);

  const totals = useMemo(
    () =>
      calculateHamperTotals({
        basePrice: template.base_price,
        slotItems,
        addonsTotal,
        templateMaxDiscountPct: template.bundle_discount_pct,
      }),
    [template.base_price, template.bundle_discount_pct, slotItems, addonsTotal],
  );

  const selectedRibbon =
    RIBBON_PALETTE.find((r) => r.name === finishingTouches.ribbonColor) ??
    RIBBON_PALETTE[0];

  const activeDiscountPct = Math.round(totals.discountRate * 100);

  return (
    <section aria-labelledby="step-finishing-heading" className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-medium uppercase tracking-widest text-brand">
            Step 3 of 3 · Presentation &amp; Sentiment
          </p>
          <h2
            id="step-finishing-heading"
            className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl"
          >
            Add Finishing Touches
          </h2>
          <p className="max-w-xl text-sm leading-relaxed text-muted">
            Tailor the silk ribbon, choose a letterpress card, and include an optional QR video unwrap moment.
          </p>
        </div>

        <div className="hidden lg:block">
          <Button variant="secondary" onClick={onBack}>
            <span className="inline-flex items-center gap-1.5">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Edit Curated Gifts</span>
            </span>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left column: Ribbon, Card, Note, QR */}
        <div className="space-y-6 lg:col-span-7">
          {/* Silk Ribbon Color Palette */}
          <div className="rounded-sm border border-hairline bg-surface p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-serif text-lg font-medium text-ink">
                  Silk Ribbon Palette
                </h3>
                <p className="text-xs text-muted">
                  Hand-tied around your {template.title} before dispatch
                </p>
              </div>
              <Badge variant="subtle">{finishingTouches.ribbonColor}</Badge>
            </div>

            <div
              className="grid grid-cols-2 gap-2.5 sm:grid-cols-3"
              role="radiogroup"
              aria-label="Silk ribbon color"
            >
              {RIBBON_PALETTE.map((swatch) => {
                const selected = finishingTouches.ribbonColor === swatch.name;
                return (
                  <button
                    key={swatch.name}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() =>
                      onUpdateFinishingTouches({ ribbonColor: swatch.name })
                    }
                    className={[
                      'flex min-h-[52px] items-center gap-3 rounded-sm border p-2.5 text-left transition-all duration-200 ease-editorial',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                      selected
                        ? 'border-ink bg-canvas ring-1 ring-ink'
                        : 'border-hairline bg-surface hover:bg-subtle/50',
                    ].join(' ')}
                  >
                    <span
                      className={[
                        'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-ink/15',
                        selected ? `ring-2 ring-offset-2 ${swatch.ringClass}` : '',
                      ].join(' ')}
                      style={{ backgroundColor: swatch.hex }}
                      aria-hidden="true"
                    >
                      {selected && (
                        <Check
                          className="h-3.5 w-3.5 text-surface drop-shadow"
                          aria-hidden="true"
                        />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold text-ink">
                        {swatch.name}
                      </span>
                      <span className="block truncate text-[11px] text-muted">
                        Included
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Greeting Card Selector */}
          <div className="rounded-sm border border-hairline bg-surface p-4 sm:p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5">
                <h3 className="font-serif text-lg font-medium text-ink">
                  Greeting Card
                </h3>
                <p className="text-xs text-muted">
                  Printed on archival cotton cardstock and slipped inside your box
                </p>
              </div>
              <Mail className="h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
            </div>

            <div
              className="space-y-2.5"
              role="radiogroup"
              aria-label="Greeting card selection"
            >
              <button
                type="button"
                role="radio"
                aria-checked={finishingTouches.selectedCardId === null}
                onClick={() =>
                  onUpdateFinishingTouches({
                    selectedCardId: null,
                    selectedCardTitle: null,
                  })
                }
                className={[
                  'flex min-h-[52px] w-full items-center justify-between gap-3 rounded-sm border px-3.5 py-3 text-left transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                  finishingTouches.selectedCardId === null
                    ? 'border-ink bg-canvas ring-1 ring-ink'
                    : 'border-hairline bg-surface hover:bg-subtle/50',
                ].join(' ')}
              >
                <div>
                  <p className="text-sm font-medium text-ink">
                    Simple Printed Slip (No Card)
                  </p>
                  <p className="text-xs text-muted">
                    Include a complimentary minimalist gift note slip
                  </p>
                </div>
                <span className="text-xs font-semibold text-trust tabular-nums">
                  Included
                </span>
              </button>

              {greetingCards.map((card) => {
                const selected = finishingTouches.selectedCardId === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() =>
                      onUpdateFinishingTouches({
                        selectedCardId: card.id,
                        selectedCardTitle: card.title,
                      })
                    }
                    className={[
                      'flex min-h-[64px] w-full items-center justify-between gap-3 rounded-sm border px-3.5 py-3 text-left transition-colors',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                      selected
                        ? 'border-brand bg-[#FAF4F1] ring-1 ring-brand'
                        : 'border-hairline bg-surface hover:bg-subtle/50',
                    ].join(' ')}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {card.preview_url && (
                        <img
                          src={card.preview_url}
                          alt={card.title}
                          className="h-12 w-10 shrink-0 rounded-sm border border-hairline object-cover"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">
                          {card.title}
                        </p>
                        {card.description && (
                          <p className="line-clamp-2 text-xs text-muted">
                            {card.description}
                          </p>
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 text-sm font-semibold text-ink tabular-nums">
                      {card.price > 0 ? `+${formatINR(card.price)}` : 'Complimentary'}
                    </span>
                  </button>
                );
              })}

              {greetingCards.length === 0 && (
                <p className="text-xs text-muted">
                  Complimentary gift note slip is automatically included with your hamper.
                </p>
              )}
            </div>
          </div>

          {/* Personal Note */}
          <div className="rounded-sm border border-hairline bg-surface p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-serif text-lg font-medium text-ink">
                Personal Gift Note
              </h3>
              <span className="text-xs text-muted tabular-nums">
                {finishingTouches.personalNote.length} / 500
              </span>
            </div>

            <div className="flex flex-wrap gap-2" aria-label="Note inspiration presets">
              {NOTE_INSPIRATION_CHIPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() =>
                    onUpdateFinishingTouches({ personalNote: chip.copy })
                  }
                  className="inline-flex min-h-[38px] items-center rounded-sm border border-hairline bg-canvas px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-brand hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  {chip.label} note
                </button>
              ))}
            </div>

            <Textarea
              label="Your message for the recipient"
              placeholder="Write something heartfelt — we will print it cleanly inside your hamper..."
              maxLength={500}
              rows={4}
              value={finishingTouches.personalNote}
              onChange={(e) =>
                onUpdateFinishingTouches({ personalNote: e.target.value })
              }
              hint="Prices are never printed inside the gift box."
            />
          </div>

          {/* Optional QR Video Greeting Toggle */}
          <div
            className={[
              'rounded-sm border p-4 sm:p-5 transition-colors',
              finishingTouches.qrVideoEnabled
                ? 'border-trust bg-[#EBF2EF]/60'
                : 'border-hairline bg-surface',
            ].join(' ')}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-hairline bg-surface text-trust">
                  <Video className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-serif text-base font-medium text-ink sm:text-lg">
                      {qrVideoCard?.title ?? 'Digital QR Video Greeting Card'}
                    </h3>
                    <Badge variant="trust" className="tabular-nums">
                      {qrPrice > 0 ? `+${formatINR(qrPrice)}` : 'Included'}
                    </Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-muted">
                    {qrVideoCard?.description ??
                      'A scannable keepsake QR card printed inside your hamper so the recipient can unwrap your personal video or voice message.'}
                  </p>
                  <p className="inline-flex items-center gap-1.5 pt-1 text-xs font-medium text-trust">
                    <QrCode className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Record your video or voice note right after checkout — zero rush
                    </span>
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={finishingTouches.qrVideoEnabled}
                aria-label="Toggle QR Video Greeting"
                onClick={() =>
                  onUpdateFinishingTouches({
                    qrVideoEnabled: !finishingTouches.qrVideoEnabled,
                  })
                }
                className={[
                  'relative inline-flex h-[44px] w-[68px] shrink-0 cursor-pointer items-center rounded-full border p-1 transition-colors duration-200 ease-editorial',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                  finishingTouches.qrVideoEnabled
                    ? 'border-trust bg-trust'
                    : 'border-hairline bg-subtle',
                ].join(' ')}
              >
                <span
                  aria-hidden="true"
                  className={[
                    'inline-block h-8 w-8 rounded-full bg-surface shadow-sm transition-transform duration-200 ease-editorial',
                    finishingTouches.qrVideoEnabled
                      ? 'translate-x-[26px]'
                      : 'translate-x-0',
                  ].join(' ')}
                />
              </button>
            </div>
          </div>
        </div>

        {/* Right column: Visual Box Summary & CTA */}
        <aside
          aria-label="Custom hamper summary"
          className="rounded-sm border border-hairline bg-surface p-4 sm:p-5 space-y-5 lg:sticky lg:top-[84px] lg:col-span-5"
        >
          <div className="flex items-start gap-3.5 border-b border-hairline pb-4">
            <div className="h-20 w-16 shrink-0 overflow-hidden rounded-sm border border-hairline bg-subtle">
              {template.box_image_url && !boxImgFailed ? (
                <img
                  src={template.box_image_url}
                  alt={template.title}
                  onError={() => setBoxImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-muted">
                  <Gift className="h-6 w-6" aria-hidden="true" />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <Badge variant="brand">Custom Hamper</Badge>
              <h3 className="font-serif text-lg font-medium text-ink">
                {template.title}
              </h3>
              <p className="text-xs text-muted">
                {formatDimensionsSpec(template.dimensions_spec)} ·{' '}
                <span className="tabular-nums">{slotItems.length}</span> curated gifts
              </p>
            </div>
          </div>

          {/* Curated Items List */}
          <div className="space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">
              Inside Your Box
            </p>
            <ul className="space-y-2">
              {slotItems.map((item, idx) => (
                <li
                  key={`${item.variant_id}-${idx}`}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  <span className="min-w-0 flex-1 truncate text-ink">
                    {idx + 1}. {item.title}
                  </span>
                  <span className="shrink-0 font-medium text-ink tabular-nums">
                    {formatINR(item.price)}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {/* Finishing Preview Pills */}
          <div className="space-y-2 border-t border-hairline pt-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Silk Ribbon</span>
              <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                <span
                  className="h-3 w-3 rounded-full border border-ink/20"
                  style={{ backgroundColor: selectedRibbon?.hex ?? '#214E3E' }}
                  aria-hidden="true"
                />
                {finishingTouches.ribbonColor}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Greeting Card</span>
              <span className="font-medium text-ink">
                {selectedCard ? selectedCard.title : 'Minimalist Note Slip'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">QR Video Unwrap</span>
              <span className="font-medium text-ink">
                {finishingTouches.qrVideoEnabled ? 'Enabled (Record Post-Checkout)' : 'Not Added'}
              </span>
            </div>
          </div>

          {/* Price Breakdown */}
          <dl className="space-y-2 border-t border-hairline pt-3.5 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-muted">Keepsake Box Base</dt>
              <dd className="text-ink tabular-nums">
                {formatINR(template.base_price)}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">
                Curated Gifts ({slotItems.length})
              </dt>
              <dd className="text-ink tabular-nums">
                {formatINR(totals.itemsSubtotal)}
              </dd>
            </div>
            {totals.discountAmount > 0 && (
              <div className="flex items-center justify-between text-trust">
                <dt className="inline-flex items-center gap-1 font-medium">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Bundle Savings ({activeDiscountPct}%)</span>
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
                Custom Hamper Total
              </dt>
              <dd className="font-sans text-xl font-semibold text-ink tabular-nums">
                {formatINR(totals.finalPrice)}
              </dd>
            </div>
          </dl>

          {validationError && (
            <p
              role="alert"
              className="rounded-sm border border-brand/40 bg-[#F8ECE8] px-3 py-2 text-xs font-medium text-brand"
            >
              {validationError}
            </p>
          )}

          <div className="hidden lg:block space-y-2">
            <Button
              variant="primary"
              size="lg"
              fullWidth
              isLoading={isSubmitting}
              onClick={onSubmitToBag}
            >
              <span className="inline-flex items-center gap-2">
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                <span>Add Custom Hamper to Bag</span>
              </span>
            </Button>
            <p className="text-center text-[11px] text-muted">
              Crafted &amp; packed to order · Ships safely across India
            </p>
          </div>
        </aside>
      </div>
    </section>
  );
}
