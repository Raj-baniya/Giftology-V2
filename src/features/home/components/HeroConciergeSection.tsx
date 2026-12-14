import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Clock, Gift, MapPin, ShieldCheck, Sparkles } from 'lucide-react';
import { Badge, Button } from '@/design-system';
import { usePincode } from '@/app/providers';
import type { HomeTagOption } from '@/services/homeService';

export interface HeroConciergeSectionProps {
  recipientTags: HomeTagOption[];
  occasionTags: HomeTagOption[];
  heroVisualUrl: string | null;
  heroVisualAlt: string | null;
}

const BUDGET_PRESETS = [
  { value: '', label: 'Any Budget' },
  { value: '500', label: 'Under ₹500' },
  { value: '1500', label: 'Under ₹1,500' },
  { value: '3500', label: 'Under ₹3,500' },
  { value: '5000', label: 'Up to ₹5,000+' },
] as const;

export function HeroConciergeSection({
  recipientTags,
  occasionTags,
  heroVisualUrl,
  heroVisualAlt,
}: HeroConciergeSectionProps) {
  const navigate = useNavigate();
  const { pincode, sla, openSwitcher } = usePincode();

  const [selectedRecipient, setSelectedRecipient] = useState('');
  const [selectedOccasion, setSelectedOccasion] = useState('');
  const [selectedMaxPrice, setSelectedMaxPrice] = useState('');

  function handleQuickSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    if (selectedRecipient) params.set('recipient', selectedRecipient);
    if (selectedOccasion) params.set('occasion', selectedOccasion);
    if (selectedMaxPrice) params.set('max_price', selectedMaxPrice);

    const queryString = params.toString();
    navigate(queryString ? `/gift-finder?${queryString}` : '/gift-finder');
  }

  return (
    <section
      aria-labelledby="hero-concierge-heading"
      className="border-b border-hairline bg-canvas"
    >
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12 lg:py-16">
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
          {/* Left Editorial Column + Quick Gift Bar */}
          <div className="space-y-6 lg:col-span-7">
            {/* Live Pincode & Dispatch Promise Pill */}
            <div className="flex flex-wrap items-center gap-2.5">
              <Badge variant="trust" className="tabular-nums">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{sla.tierLabel}</span>
              </Badge>

              <button
                type="button"
                onClick={openSwitcher}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-sm border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors duration-150 ease-editorial hover:border-brand/50 hover:bg-subtle/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <MapPin className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                <span className="tabular-nums">
                  {sla.cityHint} · {pincode}
                </span>
                <span className="text-brand underline underline-offset-2">Change</span>
              </button>
            </div>

            <div className="space-y-3.5">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand">
                Giftology Concierge · Crafted Across India
              </p>
              <h1
                id="hero-concierge-heading"
                className="font-serif text-4xl font-medium leading-[1.08] tracking-tight text-ink sm:text-5xl lg:text-[3.5rem]"
              >
                Make every moment{' '}
                <span className="italic text-brand">unmistakably</span> gift-worthy.
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-muted">
                Thoughtful keepsakes, bespoke hampers, and QR video greeting cards—hand-packed
                in rigid presentation boxes with live dispatch clarity.
              </p>
              <p className="inline-flex items-center gap-1.5 text-xs font-medium text-trust tabular-nums">
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{sla.cutoffHeadline}</span>
              </p>
            </div>

            {/* Interactive Quick Gift Bar */}
            <form
              onSubmit={handleQuickSearch}
              aria-label="Quick Gift Bar"
              className="rounded-sm border border-hairline bg-surface p-4 sm:p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-muted">
                  <Sparkles className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                  <span>Quick Gift Bar</span>
                </span>
                <span className="text-xs text-muted">Tailored in 1 tap</span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <label
                    htmlFor="hero-recipient-select"
                    className="block text-xs font-medium text-muted"
                  >
                    Who is it for?
                  </label>
                  <select
                    id="hero-recipient-select"
                    value={selectedRecipient}
                    onChange={(event) => setSelectedRecipient(event.target.value)}
                    className="min-h-[44px] w-full rounded-sm border border-hairline bg-canvas px-3 py-2 text-[16px] text-ink transition-colors focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink"
                  >
                    <option value="">Any Recipient</option>
                    {recipientTags.map((tag) => (
                      <option key={tag.id} value={tag.slug}>
                        {tag.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="hero-occasion-select"
                    className="block text-xs font-medium text-muted"
                  >
                    What&apos;s the occasion?
                  </label>
                  <select
                    id="hero-occasion-select"
                    value={selectedOccasion}
                    onChange={(event) => setSelectedOccasion(event.target.value)}
                    className="min-h-[44px] w-full rounded-sm border border-hairline bg-canvas px-3 py-2 text-[16px] text-ink transition-colors focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink"
                  >
                    <option value="">Any Occasion</option>
                    {occasionTags.map((tag) => (
                      <option key={tag.id} value={tag.slug}>
                        {tag.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="hero-budget-select"
                    className="block text-xs font-medium text-muted"
                  >
                    Target budget
                  </label>
                  <select
                    id="hero-budget-select"
                    value={selectedMaxPrice}
                    onChange={(event) => setSelectedMaxPrice(event.target.value)}
                    className="min-h-[44px] w-full rounded-sm border border-hairline bg-canvas px-3 py-2 text-[16px] text-ink transition-colors focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink tabular-nums"
                  >
                    {BUDGET_PRESETS.map((preset) => (
                      <option key={preset.label} value={preset.value}>
                        {preset.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
                <Button type="submit" variant="primary" size="lg" className="w-full sm:w-auto">
                  <span>Show Curated Gifts</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>

                <div className="flex flex-wrap items-center gap-4 text-xs font-medium">
                  <Link
                    to="/shop"
                    className="inline-flex min-h-[44px] items-center gap-1 text-ink underline-offset-4 hover:text-brand hover:underline"
                  >
                    <span>Browse All Gifts</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                  <Link
                    to="/hampers/build"
                    className="inline-flex min-h-[44px] items-center gap-1 text-muted underline-offset-4 hover:text-brand hover:underline"
                  >
                    <span>Build a Hamper</span>
                  </Link>
                </div>
              </div>
            </form>
          </div>

          {/* Right Editorial Vignette Column */}
          <div className="lg:col-span-5">
            <div className="rounded-sm border border-hairline bg-surface p-3 sm:p-4">
              <div className="editorial-frame rounded-sm">
                {heroVisualUrl ? (
                  <img
                    src={heroVisualUrl}
                    alt={heroVisualAlt ?? 'Giftology curated presentation box'}
                    fetchPriority="high"
                    loading="eager"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col justify-between bg-subtle p-6 sm:p-8">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
                        Signature Presentation
                      </span>
                      <Gift className="h-5 w-5 text-brand" aria-hidden="true" />
                    </div>

                    <div className="my-auto space-y-4 py-6">
                      <div className="mx-auto flex h-28 w-28 items-center justify-center rounded-sm border border-hairline bg-surface">
                        <div className="space-y-1 text-center">
                          <span className="block font-serif text-2xl italic text-brand">G</span>
                          <span className="block text-[9px] uppercase tracking-[0.24em] text-muted">
                            Keepsake
                          </span>
                        </div>
                      </div>
                      <p className="text-center font-serif text-xl font-medium text-ink">
                        Rigid Keepsake Box, Satin Ribbon &amp; QR Greeting Card
                      </p>
                      <p className="text-center text-xs leading-relaxed text-muted">
                        Every order arrives ready to hand over—with zero visible pricing for
                        your recipient.
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2 border-t border-hairline pt-4 text-center text-[11px] text-muted">
                      <div>
                        <p className="font-semibold text-ink">Zero Rush</p>
                        <p>Record QR later</p>
                      </div>
                      <div className="border-x border-hairline px-1">
                        <p className="font-semibold text-ink">Made Fresh</p>
                        <p>Ready to craft</p>
                      </div>
                      <div>
                        <p className="font-semibold text-ink">Pan-India</p>
                        <p>Tracked SLA</p>
                      </div>
                    </div>
                  </div>
                )}

                {heroVisualUrl && (
                  <div className="absolute inset-x-3 bottom-3 rounded-sm border border-hairline bg-surface/95 p-3.5 backdrop-blur-sm">
                    <p className="text-[11px] font-semibold uppercase tracking-widest text-brand">
                      The Giftology Standard
                    </p>
                    <p className="mt-0.5 font-serif text-sm font-medium text-ink">
                      Signature keepsake box, personalized engraving &amp; QR video card included.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
