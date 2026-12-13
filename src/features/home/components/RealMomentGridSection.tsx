import { Link } from 'react-router-dom';
import { ArrowUpRight, Clock, Gem, IndianRupee, Sparkles } from 'lucide-react';

interface MomentCard {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  to: string;
  spanClass: string;
  surfaceClass: string;
  icon: typeof IndianRupee;
}

const REAL_MOMENT_CARDS: MomentCard[] = [
  {
    id: 'under-500',
    eyebrow: 'Under ₹500 · High-Taste Keepsakes',
    title: 'Under ₹500 That Feels Thoughtful',
    description:
      'Design-led desk companions, small-batch brews, and keepsake cards crafted to feel personal—never last-minute.',
    to: '/shop?max_price=500',
    spanClass: 'md:col-span-7',
    surfaceClass: 'bg-surface',
    icon: IndianRupee,
  },
  {
    id: 'has-everything',
    eyebrow: 'Bespoke & Monogrammed',
    title: 'For Someone Who Has Everything',
    description:
      'Custom-engraved walnut, brass, and photo-framed memories made exclusively with their name or story.',
    to: '/shop?filter_personalizable=true',
    spanClass: 'md:col-span-5',
    surfaceClass: 'bg-subtle/70',
    icon: Sparkles,
  },
  {
    id: 'same-next-day',
    eyebrow: 'Express Metro Dispatch',
    title: 'Same-Day & Next-Day Saviors',
    description:
      'Ready-to-craft favorites curated for fast transit—still wrapped in our signature rigid gift box.',
    to: '/shop?filter_tomorrow=true',
    spanClass: 'md:col-span-5',
    surfaceClass: 'bg-subtle/70',
    icon: Clock,
  },
  {
    id: 'milestone-anniversaries',
    eyebrow: 'Heirloom Occasions',
    title: 'Milestone Anniversaries & Keepsakes',
    description:
      'Elevated keepsake hampers and QR voice-story cards designed for years of revisiting.',
    to: '/gift-finder?occasion=anniversary',
    spanClass: 'md:col-span-7',
    surfaceClass: 'bg-surface',
    icon: Gem,
  },
];

export function RealMomentGridSection() {
  return (
    <section
      aria-labelledby="real-moment-heading"
      className="border-b border-hairline bg-canvas"
    >
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16">
        <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand">
              Shop by Real Moment
            </p>
            <h2
              id="real-moment-heading"
              className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl"
            >
              Start from the feeling you want to send.
            </h2>
          </div>
          <Link
            to="/shop"
            className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-ink underline-offset-4 hover:text-brand hover:underline"
          >
            <span>Explore full catalog</span>
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        {/* Asymmetric Editorial Lookbook Grid */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12 sm:gap-5">
          {REAL_MOMENT_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.id}
                to={card.to}
                className={[
                  'group flex min-h-[210px] flex-col justify-between rounded-sm border border-hairline p-6 sm:p-7',
                  'transition-colors duration-200 ease-editorial hover:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                  card.spanClass,
                  card.surfaceClass,
                ].join(' ')}
              >
                <div className="flex items-start justify-between gap-4">
                  <span className="text-xs font-semibold uppercase tracking-widest text-muted tabular-nums">
                    {card.eyebrow}
                  </span>
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-hairline bg-canvas text-brand transition-colors group-hover:bg-brand group-hover:text-surface">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                </div>

                <div className="mt-8 space-y-2">
                  <h3 className="font-serif text-xl font-medium tracking-tight text-ink sm:text-2xl group-hover:text-brand transition-colors">
                    {card.title}
                  </h3>
                  <p className="max-w-lg text-sm leading-relaxed text-muted">
                    {card.description}
                  </p>
                </div>

                <div className="mt-6 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-brand">
                  <span>Explore Edit</span>
                  <ArrowUpRight
                    className="h-4 w-4 transition-transform duration-200 ease-editorial group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                    aria-hidden="true"
                  />
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
