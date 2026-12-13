import { Link } from 'react-router-dom';
import { ArrowUpRight, ShieldCheck, Star } from 'lucide-react';
import { Badge, Button, Skeleton } from '@/design-system';
import type { HomeVerifiedReview } from '@/services/homeService';

export interface VerifiedReviewsSectionProps {
  reviews: HomeVerifiedReview[];
  isLoading: boolean;
}

function buildContextLabel(review: HomeVerifiedReview): string {
  const parts: string[] = [];
  if (review.recipientTag) {
    parts.push(`Gifted to: ${review.recipientTag}`);
  }
  if (review.occasionTag) {
    parts.push(`Occasion: ${review.occasionTag}`);
  }
  parts.push('Verified Purchase');
  return parts.join(' · ');
}

export function VerifiedReviewsSection({
  reviews,
  isLoading,
}: VerifiedReviewsSectionProps) {
  return (
    <section
      aria-labelledby="verified-reviews-heading"
      className="bg-surface"
    >
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16">
        <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-trust">
              Gifting Stories &amp; Proof
            </p>
            <h2
              id="verified-reviews-heading"
              className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl"
            >
              How real moments unfolded.
            </h2>
          </div>

          <Link
            to="/shop"
            className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-ink underline-offset-4 hover:text-brand hover:underline"
          >
            <span>Browse all gifts</span>
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        {isLoading && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <div
                key={index}
                className="space-y-4 rounded-sm border border-hairline bg-canvas p-6"
              >
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-6 w-3/4" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-7 w-4/5" />
              </div>
            ))}
          </div>
        )}

        {!isLoading && reviews.length > 0 && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 sm:gap-5">
            {reviews.map((review) => {
              const clampedRating = Math.min(5, Math.max(1, Math.round(review.rating)));
              const contextLabel = buildContextLabel(review);

              return (
                <article
                  key={review.id}
                  className="flex flex-col justify-between gap-5 rounded-sm border border-hairline bg-canvas p-5 sm:p-6"
                >
                  <div className="space-y-3">
                    <div
                      className="flex items-center gap-1 text-brand"
                      aria-label={`Rated ${clampedRating} out of 5 stars`}
                    >
                      {Array.from({ length: 5 }).map((_, starIndex) => (
                        <Star
                          key={starIndex}
                          className={[
                            'h-4 w-4',
                            starIndex < clampedRating
                              ? 'fill-brand text-brand'
                              : 'text-hairline',
                          ].join(' ')}
                          aria-hidden="true"
                        />
                      ))}
                    </div>

                    {review.title && (
                      <h3 className="font-serif text-lg font-medium leading-snug text-ink">
                        {review.title}
                      </h3>
                    )}

                    {review.body && (
                      <p className="text-sm leading-relaxed text-muted">{review.body}</p>
                    )}
                  </div>

                  <div className="space-y-3 border-t border-hairline pt-4">
                    <Badge variant="trust" className="w-fit flex-wrap">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{contextLabel}</span>
                    </Badge>

                    {review.productSlug && review.productTitle && (
                      <Link
                        to={`/products/${encodeURIComponent(review.productSlug)}`}
                        className="inline-flex min-h-[44px] items-center gap-1 text-xs font-medium text-ink underline-offset-4 hover:text-brand hover:underline"
                      >
                        <span>Gift: {review.productTitle}</span>
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {!isLoading && reviews.length === 0 && (
          <div className="rounded-sm border border-hairline bg-canvas p-6 sm:p-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-trust">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>Verified Purchase Stories</span>
              </div>
              <p className="font-serif text-xl font-medium text-ink">
                Every review carries who it was gifted to and why.
              </p>
              <p className="text-sm text-muted">
                Verified recipient stories appear here as orders are unwrapped across India.
              </p>
            </div>

            <Link to="/gift-finder" className="shrink-0">
              <Button variant="secondary" size="md">
                Find a Gift Now
              </Button>
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
