import { useState } from 'react';
import { ArrowRight, Box, Check, Package, Ruler } from 'lucide-react';
import { Badge, Button } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import type { HamperTemplate } from '@/services/hamperService';
import {
  computeHamperDiscountRate,
  formatDimensionsSpec,
} from '../lib/hamperPricing';

export interface StepBoxSelectionProps {
  templates: HamperTemplate[];
  selectedTemplateId: string | null;
  onSelectTemplate: (template: HamperTemplate) => void;
  onContinue: () => void;
}

function BoxImageFrame({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="editorial-frame flex flex-col items-center justify-center rounded-t-sm border-b border-hairline bg-subtle text-muted">
        <Package className="h-10 w-10 text-brand/60" aria-hidden="true" />
        <span className="mt-2 text-xs font-medium uppercase tracking-wider text-muted">
          Keepsake Box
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

export function StepBoxSelection({
  templates,
  selectedTemplateId,
  onSelectTemplate,
  onContinue,
}: StepBoxSelectionProps) {
  return (
    <section aria-labelledby="step-box-heading" className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-medium uppercase tracking-widest text-brand">
            Step 1 of 3 · Foundation
          </p>
          <h2
            id="step-box-heading"
            className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl"
          >
            Select Your Keepsake Box
          </h2>
          <p className="max-w-xl text-sm leading-relaxed text-muted">
            Every Giftology hamper begins with an heirloom-grade box lined in woven linen and cushioned for safe transit across India.
          </p>
        </div>

        {selectedTemplateId && (
          <div className="hidden lg:block">
            <Button variant="primary" size="md" onClick={onContinue}>
              <span className="inline-flex items-center gap-2">
                <span>Continue to Curate Gifts</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </span>
            </Button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {templates.map((template) => {
          const isSelected = template.id === selectedTemplateId;
          const dimensionsLabel = formatDimensionsSpec(template.dimensions_spec);
          const maxDiscountPct = Math.round(
            computeHamperDiscountRate(template.max_items, template.bundle_discount_pct) * 100,
          );

          return (
            <article
              key={template.id}
              className={[
                'group flex flex-col overflow-hidden rounded-sm border bg-surface transition-all duration-200 ease-editorial',
                isSelected
                  ? 'border-brand ring-1 ring-brand shadow-sm'
                  : 'border-hairline hover:border-ink/35',
              ].join(' ')}
            >
              <div className="relative">
                <BoxImageFrame src={template.box_image_url} alt={template.title} />
                {maxDiscountPct > 0 && (
                  <div className="absolute left-3 top-3">
                    <Badge variant="trust" className="tabular-nums">
                      Up to {maxDiscountPct}% Bundle Savings
                    </Badge>
                  </div>
                )}
                {isSelected && (
                  <div className="absolute right-3 top-3">
                    <Badge variant="brand">
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Selected</span>
                    </Badge>
                  </div>
                )}
              </div>

              <div className="flex flex-1 flex-col justify-between gap-4 p-4 sm:p-5">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-serif text-lg font-medium leading-snug text-ink">
                      {template.title}
                    </h3>
                    <span className="shrink-0 font-sans text-base font-semibold text-ink tabular-nums">
                      {formatINR(template.base_price)}
                    </span>
                  </div>

                  {template.description && (
                    <p className="text-sm leading-relaxed text-muted">
                      {template.description}
                    </p>
                  )}

                  <dl className="grid grid-cols-2 gap-2 border-t border-hairline pt-3 text-xs">
                    <div className="flex items-center gap-1.5 text-muted">
                      <Box className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
                      <dt className="sr-only">Capacity</dt>
                      <dd className="tabular-nums">
                        {template.min_items}–{template.max_items} gifts
                      </dd>
                    </div>
                    <div className="flex items-center gap-1.5 text-muted">
                      <Ruler className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
                      <dt className="sr-only">Dimensions</dt>
                      <dd className="truncate">{dimensionsLabel}</dd>
                    </div>
                  </dl>
                </div>

                <Button
                  variant={isSelected ? 'primary' : 'secondary'}
                  fullWidth
                  onClick={() => {
                    onSelectTemplate(template);
                    onContinue();
                  }}
                >
                  {isSelected ? (
                    <span className="inline-flex items-center gap-2">
                      <span>Continue with This Box</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </span>
                  ) : (
                    <span>Select Box &amp; Curate</span>
                  )}
                </Button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
