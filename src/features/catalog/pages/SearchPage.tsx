import { type FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Clock,
  Gift,
  Layers,
  Search,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { Badge, Button, Input, Skeleton } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import { buildGiftFinderUrl, type ParsedSearchIntent } from '@/lib/searchParser';
import {
  executeIntentSearch,
  type SearchProductHit,
} from '@/services/searchService';

const QUICK_SEARCH_PROMPTS = [
  'Birthday under ₹1,000',
  'Anniversary for partner',
  'Housewarming gifts',
  'Gifts for parents',
  'Between ₹500 and ₹1,500',
] as const;

function formatDeliveryLabel(product: SearchProductHit): string {
  if (product.same_day_eligible) return 'Same-Day';
  if (product.delivery_sla_days <= 1) return 'Next-Day';
  return `${product.delivery_sla_days}d Delivery`;
}

function formatSlugTitle(slug: string): string {
  return slug
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function getIntentChips(parsed: ParsedSearchIntent): Array<{ key: string; label: string }> {
  const chips: Array<{ key: string; label: string }> = [];

  if (parsed.minPrice !== null && parsed.maxPrice !== null) {
    chips.push({
      key: 'budget-range',
      label: `${formatINR(parsed.minPrice)} – ${formatINR(parsed.maxPrice)}`,
    });
  } else if (parsed.maxPrice !== null) {
    chips.push({
      key: 'budget-max',
      label: `Under ${formatINR(parsed.maxPrice)}`,
    });
  } else if (parsed.minPrice !== null) {
    chips.push({
      key: 'budget-min',
      label: `Above ${formatINR(parsed.minPrice)}`,
    });
  }

  if (parsed.detectedOccasion) {
    chips.push({
      key: 'occasion',
      label: `Occasion: ${formatSlugTitle(parsed.detectedOccasion)}`,
    });
  }

  if (parsed.detectedRecipient) {
    chips.push({
      key: 'recipient',
      label: `For: ${formatSlugTitle(parsed.detectedRecipient)}`,
    });
  }

  return chips;
}

export function SearchPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQuery = (searchParams.get('q') ?? '').trim();
  const [draftQuery, setDraftQuery] = useState(urlQuery);

  useEffect(() => {
    setDraftQuery(urlQuery);
  }, [urlQuery]);

  const { data: response, isLoading } = useQuery({
    queryKey: ['intent-search', urlQuery],
    queryFn: () => executeIntentSearch(urlQuery, 24),
    enabled: urlQuery.length > 0,
    staleTime: 60_000,
  });

  function applyQuery(nextQuery: string) {
    const trimmed = nextQuery.trim();
    if (trimmed) {
      setSearchParams({ q: trimmed });
    } else {
      setSearchParams({});
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    applyQuery(draftQuery);
  }

  const hasQuery = urlQuery.length > 0;
  const activeChips = response ? getIntentChips(response.parsed) : [];
  const showZeroResultRecovery =
    hasQuery && !isLoading && response !== undefined && response.products.length === 0;
  const giftFinderUrl = response
    ? buildGiftFinderUrl(response.parsed)
    : '/gift-finder';

  return (
    <main className="min-h-[100dvh] bg-canvas text-ink px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-6xl space-y-6">
        {/* Editorial Header & Inline Search Bar */}
        <section className="space-y-4 border-b border-hairline pb-6">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-widest text-muted">
              Intent Discovery
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {hasQuery ? `Gifts for “${urlQuery}”` : 'Search Curated Gifts'}
            </h1>
          </div>

          <form
            onSubmit={handleSubmit}
            className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
          >
            <div className="relative flex flex-1 items-center">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3.5 z-10 h-4 w-4 text-muted"
              />
              <Input
                type="search"
                value={draftQuery}
                onChange={(e) => setDraftQuery(e.target.value)}
                placeholder='Search by occasion, recipient, or budget (e.g. "birthday under 1000")'
                aria-label="Search gifts"
                enterKeyHint="search"
                className="pl-10 pr-10"
              />
              {draftQuery.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftQuery('');
                    applyQuery('');
                  }}
                  aria-label="Clear search"
                  className="absolute right-1 z-10 flex h-11 w-11 items-center justify-center text-muted hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <Button
              type="submit"
              className="min-h-[44px] bg-brand px-6 py-2.5 text-sm font-semibold text-white hover:opacity-95"
            >
              Search Gifts
            </Button>
          </form>

          {/* Parsed Active Budget & Intent Chips */}
          {hasQuery && activeChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs font-medium uppercase tracking-wider text-muted">
                Active Filters:
              </span>
              {activeChips.map((chip) => (
                <Badge key={chip.key} variant="subtle" className="text-ink tabular-nums">
                  {chip.label}
                </Badge>
              ))}
              {response &&
                response.parsed.cleanedQuery.length > 0 &&
                response.parsed.cleanedQuery.toLowerCase() !== urlQuery.toLowerCase() && (
                  <button
                    type="button"
                    onClick={() => applyQuery(response.parsed.cleanedQuery)}
                    className="min-h-[44px] px-2 text-xs font-medium text-brand underline-offset-2 hover:underline"
                  >
                    Clear budget filter ({response.parsed.cleanedQuery})
                  </button>
                )}
            </div>
          )}
        </section>

        {/* Empty Query Landing State */}
        {!hasQuery && (
          <section className="space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-widest text-muted">
                Try Natural Gifting Queries
              </p>
              <div className="flex flex-wrap gap-2">
                {QUICK_SEARCH_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => applyQuery(prompt)}
                    className="min-h-[44px] border border-hairline bg-surface px-4 py-2 text-sm font-medium text-ink hover:border-brand hover:bg-subtle"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>

            <div className="border border-hairline bg-subtle p-5 sm:flex sm:items-center sm:justify-between sm:gap-6">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-ink">
                  Prefer guided gift discovery?
                </h2>
                <p className="text-sm text-muted">
                  Tell our 5-step Gift Finder who you&apos;re celebrating and we&apos;ll
                  curate tailored hampers and keepsakes.
                </p>
              </div>
              <Button
                type="button"
                onClick={() => navigate('/gift-finder')}
                className="mt-4 inline-flex min-h-[44px] items-center justify-center gap-2 bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:opacity-95 sm:mt-0"
              >
                <Sparkles className="h-4 w-4" />
                <span>Launch Gift Finder</span>
              </Button>
            </div>
          </section>
        )}

        {/* Loading Skeletons */}
        {hasQuery && isLoading && (
          <section aria-busy="true" aria-label="Loading search results" className="space-y-6">
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-10 w-32 bg-subtle" />
              <Skeleton className="h-10 w-40 bg-subtle" />
              <Skeleton className="h-10 w-28 bg-subtle" />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div key={idx} className="space-y-2.5">
                  <Skeleton className="aspect-[4/5] w-full bg-subtle" />
                  <Skeleton className="h-4 w-4/5 bg-subtle" />
                  <Skeleton className="h-4 w-1/3 bg-subtle" />
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Search Results */}
        {hasQuery && !isLoading && response && (
          <div className="space-y-8">
            {/* Matching Intents & Occasions */}
            {response.tags.length > 0 && (
              <section aria-label="Matching intents and occasions" className="space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-muted">
                  <Tag className="h-3.5 w-3.5" />
                  <span>Intents &amp; Occasions</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {response.tags.map((tag) => (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => applyQuery(tag.label)}
                      className="inline-flex min-h-[44px] items-center gap-2 border border-hairline bg-surface px-4 py-2 text-sm font-medium text-ink hover:border-brand hover:bg-subtle"
                    >
                      <span>{tag.label}</span>
                      <span className="text-[11px] uppercase tracking-wider text-muted">
                        {tag.group_type}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Matching Collections */}
            {response.collections.length > 0 && (
              <section aria-label="Curated collections" className="space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-muted">
                  <Layers className="h-3.5 w-3.5" />
                  <span>Curated Collections</span>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {response.collections.map((collection) => (
                    <Link
                      key={collection.id}
                      to={`/collections/${collection.slug}`}
                      className="flex min-h-[64px] items-center justify-between gap-3 border border-hairline bg-surface p-4 hover:border-brand hover:bg-subtle"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink">
                          {collection.title}
                        </p>
                        {collection.subtitle && (
                          <p className="truncate text-xs text-muted">
                            {collection.subtitle}
                          </p>
                        )}
                      </div>
                      <ArrowRight className="h-4 w-4 shrink-0 text-muted" />
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {/* Matching Product Grid */}
            {response.products.length > 0 && (
              <section aria-label="Matching products" className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase tracking-widest text-muted tabular-nums">
                    {response.products.length}{' '}
                    {response.products.length === 1 ? 'Gift Found' : 'Gifts Found'}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
                  {response.products.map((product) => (
                    <SearchProductCard key={product.id} product={product} />
                  ))}
                </div>
              </section>
            )}

            {/* Zero-Result Recovery Protocol */}
            {showZeroResultRecovery && (
              <section aria-label="Gift discovery recovery" className="space-y-6">
                <div className="border border-hairline bg-subtle p-5 sm:p-6 space-y-4">
                  <div className="space-y-1.5">
                    <p className="text-lg font-semibold text-ink">
                      We couldn&apos;t find an exact match for &ldquo;{urlQuery}&rdquo;
                    </p>
                    <p className="text-sm text-muted">
                      Every moment still deserves the right gift. Try a suggested
                      correction, explore trending favourites below, or hand your clues
                      directly to our Gift Finder.
                    </p>
                  </div>

                  {response.didYouMean && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-muted">
                        Did you mean:
                      </span>
                      <button
                        type="button"
                        onClick={() => applyQuery(response.didYouMean ?? '')}
                        className="min-h-[44px] border border-brand bg-surface px-4 py-2 text-sm font-semibold text-brand hover:bg-canvas"
                      >
                        {response.didYouMean}
                      </button>
                    </div>
                  )}

                  <div>
                    <Button
                      type="button"
                      onClick={() => navigate(giftFinderUrl)}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:opacity-95 sm:w-auto"
                    >
                      <Sparkles className="h-4 w-4" />
                      <span>Launch Gift Finder with these clues</span>
                    </Button>
                  </div>
                </div>

                {response.trendingFallback.length > 0 && (
                  <div className="space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-widest text-muted">
                      Trending Gifts Nationwide
                    </p>
                    <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
                      {response.trendingFallback.map((product) => (
                        <SearchProductCard key={product.id} product={product} />
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

function SearchProductCard({ product }: { product: SearchProductHit }) {
  const deliveryLabel = formatDeliveryLabel(product);

  return (
    <Link
      to={`/products/${product.slug}`}
      className="group flex flex-col border border-hairline bg-surface hover:border-brand motion-reduce:transition-none"
    >
      <div className="relative aspect-[4/5] w-full overflow-hidden bg-subtle">
        {product.primary_image_url ? (
          <img
            src={product.primary_image_url}
            alt={product.title}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transition-none motion-reduce:transform-none"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-muted">
            <Gift className="h-8 w-8 opacity-60" />
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between gap-2.5 p-3">
        <h2 className="line-clamp-2 text-sm font-medium leading-snug text-ink">
          {product.title}
        </h2>

        <div className="space-y-2">
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="text-sm font-semibold text-ink">
              {formatINR(product.min_price)}
            </span>
            {product.compare_at_price !== null &&
              product.compare_at_price > product.min_price && (
                <span className="text-xs text-muted line-through">
                  {formatINR(product.compare_at_price)}
                </span>
              )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            <Badge
              variant={product.same_day_eligible ? 'trust' : 'subtle'}
              className="px-2 py-0.5 text-[11px] tabular-nums"
            >
              <Clock className="h-3 w-3" />
              <span>{deliveryLabel}</span>
            </Badge>

            {product.is_personalizable && (
              <Badge variant="default" className="px-2 py-0.5 text-[11px]">
                Personalizable
              </Badge>
            )}
          </div>
        </div>
      </div>
    </Link>
  );
}
