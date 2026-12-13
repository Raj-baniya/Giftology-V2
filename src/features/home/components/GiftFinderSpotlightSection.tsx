import { Link } from 'react-router-dom';
import { ArrowRight, Compass, Sparkles } from 'lucide-react';
import { Badge, Button } from '@/design-system';

const FINDER_STEPS = [
  { step: '01', label: 'Recipient' },
  { step: '02', label: 'Occasion' },
  { step: '03', label: 'Vibe' },
  { step: '04', label: 'Budget' },
  { step: '05', label: 'Speed' },
] as const;

const QUICK_VIBE_LAUNCHERS = [
  { slug: 'sentimental', label: 'Sentimental' },
  { slug: 'minimalist', label: 'Minimalist' },
  { slug: 'luxury', label: 'Luxury' },
  { slug: 'foodie', label: 'Foodie' },
] as const;

export function GiftFinderSpotlightSection() {
  return (
    <section
      aria-labelledby="gift-finder-spotlight-heading"
      className="border-b border-hairline bg-surface"
    >
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16">
        <div className="rounded-sm border border-hairline bg-subtle/60 p-6 sm:p-8 lg:p-10">
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-7">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="brand">
                  <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>20-Second Guided Discovery</span>
                </Badge>
                <span className="text-xs font-medium text-muted">
                  Zero endless scrolling
                </span>
              </div>

              <h2
                id="gift-finder-spotlight-heading"
                className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl lg:text-4xl"
              >
                Not sure what fits them? Let our 5-step Gift Finder narrow it down.
              </h2>

              <p className="max-w-xl text-sm leading-relaxed text-muted sm:text-base">
                Tell us who you&apos;re celebrating, their personality, your INR budget, and
                when it needs to arrive. We&apos;ll rank matches with clear reasons why each
                gift fits.
              </p>

              {/* Step Strip */}
              <ol className="flex flex-wrap items-center gap-2 pt-1" aria-label="Gift Finder Steps">
                {FINDER_STEPS.map((item) => (
                  <li
                    key={item.step}
                    className="inline-flex items-center gap-1.5 rounded-sm border border-hairline bg-surface px-2.5 py-1.5 text-xs"
                  >
                    <span className="font-semibold text-brand tabular-nums">{item.step}</span>
                    <span className="font-medium text-ink">{item.label}</span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="space-y-5 rounded-sm border border-hairline bg-surface p-5 sm:p-6 lg:col-span-5">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-widest text-muted">
                  Jump straight in by vibe
                </p>
                <p className="text-xs text-muted">
                  Pick a personality clue or start from Step 1.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {QUICK_VIBE_LAUNCHERS.map((vibe) => (
                  <Link
                    key={vibe.slug}
                    to={`/gift-finder?interests=${encodeURIComponent(vibe.slug)}`}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-sm border border-hairline bg-canvas px-3.5 py-2 text-xs font-medium text-ink transition-colors hover:border-brand hover:bg-subtle/70 hover:text-brand"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                    <span>{vibe.label}</span>
                  </Link>
                ))}
              </div>

              <Link to="/gift-finder" className="block">
                <Button variant="primary" size="lg" fullWidth>
                  <span>Launch 20-Second Gift Finder</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
