import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Gift,
  Minus,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Badge, Button, Input } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import type { HamperSlotItem } from '@/features/cart-checkout';
import type {
  HamperEligibleProduct,
  HamperProductVariant,
  HamperTemplate,
} from '@/services/hamperService';
import {
  calculateHamperTotals,
  computeHamperDiscountRate,
} from '../lib/hamperPricing';

export interface StepCurationEngineProps {
  template: HamperTemplate;
  products: HamperEligibleProduct[];
  slotItems: HamperSlotItem[];
  onAddSlotItem: (item: HamperSlotItem) => void;
  onRemoveSlotItem: (slotIndexOrProductId: number | string) => void;
  onBack: () => void;
  onContinue: () => void;
}

function ProductEditorialImage({
  src,
  alt,
}: {
  src: string | null;
  alt: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="editorial-frame flex flex-col items-center justify-center rounded-t-sm border-b border-hairline bg-subtle text-muted">
        <Gift className="h-8 w-8 text-brand/60" aria-hidden="true" />
        <span className="mt-1.5 text-[11px] font-medium uppercase tracking-wider text-muted">
          Curated Gift
        </span>
      </div>
    );
  }

  return (
    <div className="editorial-frame rounded-t-sm border-b border-hairline">
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover transition-transform duration-500 ease-editorial group-hover:scale-[1.03]"
      />
    </div>
  );
}

interface TierMilestone {
  count: number;
  label: string;
  discountPct: number;
}

export function StepCurationEngine({
  template,
  products,
  slotItems,
  onAddSlotItem,
  onRemoveSlotItem,
  onBack,
  onContinue,
}: StepCurationEngineProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedVariantByProduct, setSelectedVariantByProduct] = useState<
    Record<string, string>
  >({});

  const maxSlots = Math.max(1, template.max_items);
  const minSlots = Math.min(maxSlots, Math.max(1, template.min_items));
  const isBoxFull = slotItems.length >= maxSlots;
  const hasMinItems = slotItems.length >= minSlots;
  const remainingNeeded = Math.max(0, minSlots - slotItems.length);

  const totals = useMemo(
    () =>
      calculateHamperTotals({
        basePrice: template.base_price,
        slotItems,
        addonsTotal: 0,
        templateMaxDiscountPct: template.bundle_discount_pct,
      }),
    [template.base_price, template.bundle_discount_pct, slotItems],
  );

  const tierMilestones = useMemo<TierMilestone[]>(() => {
    const tiers = [3, 4, 5].filter((n) => n <= Math.max(5, maxSlots));
    return tiers.map((count) => ({
      count,
      label: count === 5 ? '5+ items' : `${count} items`,
      discountPct: Math.round(
        computeHamperDiscountRate(count, template.bundle_discount_pct) * 100,
      ),
    }));
  }, [maxSlots, template.bundle_discount_pct]);

  const filteredProducts = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    if (!query) return products;
    return products.filter(
      (product) =>
        product.title.toLowerCase().includes(query) ||
        (product.short_description ?? '').toLowerCase().includes(query),
    );
  }, [products, searchTerm]);

  const slotCountByProduct = useMemo(() => {
    const counts = new Map<string, number>();
    for (const slot of slotItems) {
      counts.set(slot.product_id, (counts.get(slot.product_id) ?? 0) + 1);
    }
    return counts;
  }, [slotItems]);

  const getActiveVariant = (product: HamperEligibleProduct): HamperProductVariant => {
    const chosenId = selectedVariantByProduct[product.id];
    if (chosenId) {
      const match = product.variants.find((v) => v.id === chosenId);
      if (match) return match;
    }
    return product.default_variant;
  };

  const progressPct = Math.min(100, Math.round((slotItems.length / maxSlots) * 100));
  const activeDiscountPct = Math.round(totals.discountRate * 100);

  return (
    <section aria-labelledby="step-curation-heading" className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-medium uppercase tracking-widest text-brand">
            Step 2 of 3 · Curation Engine
          </p>
          <h2
            id="step-curation-heading"
            className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl"
          >
            Fill Your {template.title}
          </h2>
          <p className="max-w-xl text-sm leading-relaxed text-muted">
            Choose {minSlots === maxSlots ? minSlots : `${minSlots} to ${maxSlots}`} keepsakes to nest inside your box. Add more gifts to unlock deeper bundle savings.
          </p>
        </div>

        <div className="hidden items-center gap-2.5 lg:flex">
          <Button variant="secondary" onClick={onBack}>
            <span className="inline-flex items-center gap-1.5">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Change Box</span>
            </span>
          </Button>
          <Button
            variant="primary"
            disabled={!hasMinItems}
            onClick={onContinue}
          >
            <span className="inline-flex items-center gap-2">
              <span>Finishing Touches</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </span>
          </Button>
        </div>
      </div>

      {/* Sticky Live Slot Manager & Tier Progress */}
      <div className="sticky top-[68px] z-20 rounded-sm border border-hairline bg-surface/95 p-3.5 shadow-sm backdrop-blur-sm sm:p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="font-serif text-base font-medium text-ink tabular-nums sm:text-lg">
              {slotItems.length} of {maxSlots} slots filled
            </span>
            {activeDiscountPct > 0 ? (
              <Badge variant="trust" className="tabular-nums">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                <span>
                  {activeDiscountPct}% off unlocked · Save {formatINR(totals.discountAmount)}
                </span>
              </Badge>
            ) : (
              <Badge variant="subtle" className="tabular-nums">
                {remainingNeeded > 0
                  ? `Add ${remainingNeeded} more to unlock box`
                  : 'Add 3+ items for bundle savings'}
              </Badge>
            )}
          </div>

          <div className="text-right">
            <span className="text-xs text-muted">Running Box Total </span>
            <span className="font-sans text-base font-semibold text-ink tabular-nums">
              {formatINR(totals.finalPrice)}
            </span>
          </div>
        </div>

        {/* Tier Discount Progress Bar */}
        <div className="space-y-2">
          <div className="h-2 w-full overflow-hidden rounded-full bg-subtle">
            <div
              className="h-full bg-trust transition-all duration-300 ease-editorial"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              {tierMilestones.map((tier) => {
                const unlocked = slotItems.length >= tier.count;
                return (
                  <span
                    key={tier.count}
                    className={[
                      'inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 tabular-nums transition-colors',
                      unlocked
                        ? 'border-[#C4D7CE] bg-[#EBF2EF] font-medium text-trust'
                        : 'border-hairline bg-canvas text-muted',
                    ].join(' ')}
                  >
                    {unlocked && (
                      <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {tier.label} = {tier.discountPct}% off
                    </span>
                  </span>
                );
              })}
            </div>
            <span className="text-muted tabular-nums">
              Base box: {formatINR(template.base_price)}
            </span>
          </div>
        </div>

        {/* Visual Slot Tiles */}
        <div
          className="grid grid-cols-3 gap-2 sm:grid-cols-5"
          aria-label="Hamper tray slots"
        >
          {Array.from({ length: maxSlots }).map((_, slotIdx) => {
            const item = slotItems[slotIdx];

            if (!item) {
              const isRequiredSlot = slotIdx < minSlots;
              return (
                <div
                  key={`empty-slot-${slotIdx}`}
                  className="flex min-h-[60px] flex-col items-center justify-center rounded-sm border border-dashed border-hairline bg-canvas/70 px-2 py-2 text-center"
                >
                  <span className="text-[11px] font-medium text-muted tabular-nums">
                    Slot {slotIdx + 1}
                  </span>
                  <span className="text-[10px] text-muted/80">
                    {isRequiredSlot ? 'Required' : 'Bonus Tier'}
                  </span>
                </div>
              );
            }

            return (
              <div
                key={`filled-slot-${slotIdx}-${item.variant_id}`}
                className="relative flex items-center gap-2 rounded-sm border border-hairline bg-canvas p-1.5 pr-1"
              >
                <div className="h-11 w-9 shrink-0 overflow-hidden rounded-sm border border-hairline bg-subtle">
                  {item.image_url ? (
                    <img
                      src={item.image_url}
                      alt={item.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-muted">
                      <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-ink">{item.title}</p>
                  <p className="text-[11px] text-muted tabular-nums">
                    {formatINR(item.price)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveSlotItem(slotIdx)}
                  aria-label={`Remove ${item.title} from slot ${slotIdx + 1}`}
                  className="flex min-h-[44px] min-w-[36px] shrink-0 items-center justify-center rounded-sm text-muted transition-colors hover:bg-subtle hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Filter Input */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter hamper-eligible gifts..."
            aria-label="Filter hamper-eligible gifts"
            className="pl-10"
          />
        </div>
        <p className="text-xs text-muted tabular-nums">
          Showing {filteredProducts.length} hamper-eligible keepsake
          {filteredProducts.length === 1 ? '' : 's'}
        </p>
      </div>

      {/* Eligible Products Grid */}
      {filteredProducts.length === 0 ? (
        <div className="rounded-sm border border-hairline bg-surface p-8 text-center space-y-3">
          <p className="font-serif text-lg font-medium text-ink">
            No matching gifts found
          </p>
          <p className="text-sm text-muted">
            {products.length === 0
              ? 'No hamper-eligible products are currently active in the catalog.'
              : `No hamper-eligible items matched "${searchTerm}".`}
          </p>
          {searchTerm && (
            <Button variant="secondary" onClick={() => setSearchTerm('')}>
              Show All Eligible Gifts
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredProducts.map((product) => {
            const activeVariant = getActiveVariant(product);
            const inBoxCount = slotCountByProduct.get(product.id) ?? 0;

            return (
              <article
                key={product.id}
                className={[
                  'group flex flex-col overflow-hidden rounded-sm border bg-surface transition-all duration-200 ease-editorial',
                  inBoxCount > 0
                    ? 'border-trust/60 ring-1 ring-trust/25'
                    : 'border-hairline hover:border-ink/35',
                ].join(' ')}
              >
                <div className="relative">
                  <ProductEditorialImage
                    src={product.primary_image_url}
                    alt={product.title}
                  />
                  {inBoxCount > 0 && (
                    <div className="absolute right-3 top-3">
                      <Badge variant="trust" className="tabular-nums">
                        In Box ×{inBoxCount}
                      </Badge>
                    </div>
                  )}
                </div>

                <div className="flex flex-1 flex-col justify-between gap-4 p-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-trust">
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-trust"
                          aria-hidden="true"
                        />
                        {product.availability_label}
                      </span>
                    </div>

                    <h3 className="font-serif text-base font-medium leading-snug text-ink">
                      {product.title}
                    </h3>

                    {product.short_description && (
                      <p className="line-clamp-2 text-xs leading-relaxed text-muted">
                        {product.short_description}
                      </p>
                    )}

                    {/* Variant Pills when multiple variants exist */}
                    {product.variants.length > 1 && (
                      <div className="flex flex-wrap gap-1.5 pt-1" role="group" aria-label={`Options for ${product.title}`}>
                        {product.variants.map((variant) => {
                          const selected = variant.id === activeVariant.id;
                          return (
                            <button
                              key={variant.id}
                              type="button"
                              onClick={() =>
                                setSelectedVariantByProduct((prev) => ({
                                  ...prev,
                                  [product.id]: variant.id,
                                }))
                              }
                              className={[
                                'min-h-[34px] rounded-sm border px-2.5 py-1 text-xs transition-colors',
                                selected
                                  ? 'border-ink bg-ink text-surface'
                                  : 'border-hairline bg-canvas text-ink hover:bg-subtle',
                              ].join(' ')}
                            >
                              {variant.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="space-y-3 border-t border-hairline pt-3">
                    <div className="flex items-baseline gap-2">
                      <span className="font-sans text-base font-semibold text-ink tabular-nums">
                        {formatINR(activeVariant.price)}
                      </span>
                      {activeVariant.compare_at_price !== null &&
                        activeVariant.compare_at_price > activeVariant.price && (
                          <span className="text-xs text-muted line-through tabular-nums">
                            {formatINR(activeVariant.compare_at_price)}
                          </span>
                        )}
                    </div>

                    <div className="flex items-center gap-2">
                      {inBoxCount > 0 && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => onRemoveSlotItem(product.id)}
                          aria-label={`Remove one ${product.title} from box`}
                          className="shrink-0"
                        >
                          <span className="inline-flex items-center gap-1">
                            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Remove</span>
                          </span>
                        </Button>
                      )}
                      <Button
                        variant={inBoxCount > 0 ? 'subtle' : 'primary'}
                        size="sm"
                        fullWidth
                        disabled={isBoxFull}
                        onClick={() =>
                          onAddSlotItem({
                            product_id: product.id,
                            variant_id: activeVariant.id,
                            title: product.title,
                            price: activeVariant.price,
                            image_url: product.primary_image_url,
                          })
                        }
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Plus className="h-4 w-4" aria-hidden="true" />
                          <span>{isBoxFull ? 'Box Full' : 'Add to Box'}</span>
                        </span>
                      </Button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
