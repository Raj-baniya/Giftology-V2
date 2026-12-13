import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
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
import { useBodyScrollLock } from '@/lib/useBodyScrollLock';
import { useVisualViewport } from '@/lib/useVisualViewport';
import {
  executeIntentSearch,
  type IntentSearchResponse,
  type SearchProductHit,
} from '@/services/searchService';

export interface SearchOverlayProps {
  isOpen: boolean;
  onClose: () => void;
}

const QUICK_INTENT_PROMPTS = [
  'Birthday under ₹1,000',
  'Anniversary for partner',
  'Housewarming gifts',
  'Gifts for parents',
  'Under ₹2,500',
] as const;

function formatDeliveryTag(product: SearchProductHit): string {
  if (product.same_day_eligible) return 'Same-Day';
  if (product.delivery_sla_days <= 1) return 'Next-Day';
  return `${product.delivery_sla_days}d Delivery`;
}

function formatSlugLabel(slug: string): string {
  return slug
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function buildActiveClueChips(parsed: ParsedSearchIntent): string[] {
  const chips: string[] = [];
  if (parsed.minPrice !== null && parsed.maxPrice !== null) {
    chips.push(`${formatINR(parsed.minPrice)} – ${formatINR(parsed.maxPrice)}`);
  } else if (parsed.maxPrice !== null) {
    chips.push(`Under ${formatINR(parsed.maxPrice)}`);
  } else if (parsed.minPrice !== null) {
    chips.push(`Above ${formatINR(parsed.minPrice)}`);
  }
  if (parsed.detectedOccasion) {
    chips.push(`Occasion: ${formatSlugLabel(parsed.detectedOccasion)}`);
  }
  if (parsed.detectedRecipient) {
    chips.push(`For: ${formatSlugLabel(parsed.detectedRecipient)}`);
  }
  return chips;
}

export function SearchOverlay({ isOpen, onClose }: SearchOverlayProps) {
  const navigate = useNavigate();
  const inputWrapperRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [response, setResponse] = useState<IntentSearchResponse | null>(null);

  useBodyScrollLock(isOpen);
  const { keyboardOffset } = useVisualViewport();

  // Focus input on open without requiring forwardRef on Input
  useEffect(() => {
    if (!isOpen) return;
    const frame = window.requestAnimationFrame(() => {
      const inputEl = inputWrapperRef.current?.querySelector('input');
      inputEl?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Debounced (220ms) intent search
  useEffect(() => {
    if (!isOpen) return;
    const trimmed = query.trim();

    if (trimmed.length === 0) {
      setResponse(null);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    setIsSearching(true);

    const timerId = window.setTimeout(async () => {
      const result = await executeIntentSearch(trimmed, 8);
      if (!cancelled) {
        setResponse(result);
        setIsSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [isOpen, query]);

  if (!isOpen) {
    return null;
  }

  const trimmedQuery = query.trim();
  const clueChips = response ? buildActiveClueChips(response.parsed) : [];
  const hasQuery = trimmedQuery.length > 0;
  const showRecovery =
    hasQuery && !isSearching && response !== null && response.products.length === 0;
  const giftFinderUrl = response
    ? buildGiftFinderUrl(response.parsed)
    : '/gift-finder';

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmedQuery) {
      navigate('/search');
      onClose();
      return;
    }
    navigate(`/search?q=${encodeURIComponent(trimmedQuery)}`);
    onClose();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Search gifts by intent, occasion, or budget"
      className="fixed inset-0 z-50 flex flex-col bg-canvas text-ink min-h-[100svh] h-[100dvh] motion-reduce:transition-none"
      style={{
        paddingTop: 'max(12px, env(safe-area-inset-top))',
        paddingBottom:
          keyboardOffset > 0
            ? `${keyboardOffset + 12}px`
            : 'max(16px, env(safe-area-inset-bottom))',
      }}
    >
      {/* Top Search Header */}
      <header className="border-b border-hairline bg-surface px-4 pb-3 pt-1">
        <form
          onSubmit={handleSubmit}
          className="mx-auto flex w-full max-w-4xl items-center gap-2"
        >
          <div
            ref={inputWrapperRef}
            className="relative flex flex-1 items-center"
          >
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 z-10 h-4 w-4 text-muted"
            />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Try "birthday gift under 1000" or "for partner"'
              aria-label="Search gifts"
              enterKeyHint="search"
              autoComplete="off"
              className="pl-10 pr-10"
            />
            {hasQuery && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search query"
                className="absolute right-1 z-10 flex h-11 w-11 items-center justify-center text-muted hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close search overlay"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center border border-hairline bg-surface px-3 text-sm font-medium text-ink hover:bg-subtle motion-reduce:transition-none"
          >
            <X className="h-5 w-5 sm:hidden" />
            <span className="hidden sm:inline">Close</span>
          </button>
        </form>

        {/* Live Parsed Intent Clues */}
        {clueChips.length > 0 && (
          <div className="mx-auto mt-2.5 flex w-full max-w-4xl flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium uppercase tracking-wider text-muted">
              Understood:
            </span>
            {clueChips.map((chip) => (
              <Badge key={chip} variant="subtle" className="tabular-nums text-ink">
                {chip}
              </Badge>
            ))}
          </div>
        )}
      </header>

      {/* Scrollable Results Area */}
      <div className="flex-1 overflow-y-auto px-4 py-5">
        <div className="mx-auto w-full max-w-4xl space-y-6">
          {/* Initial Empty Prompt State */}
          {!hasQuery && (
            <section className="space-y-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-muted">
                  Search by Intent, Occasion or Budget
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {QUICK_INTENT_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => setQuery(prompt)}
                      className="min-h-[44px] border border-hairline bg-surface px-3.5 py-2 text-left text-sm font-medium text-ink hover:border-brand hover:bg-subtle motion-reduce:transition-none"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="border border-hairline bg-subtle p-4 sm:flex sm:items-center sm:justify-between sm:gap-4">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-ink">
                    Not sure what to pick yet?
                  </p>
                  <p className="text-xs text-muted">
                    Answer 5 quick questions about who you are gifting and your budget.
                  </p>
                </div>
                <Link
                  to="/gift-finder"
                  onClick={onClose}
                  className="mt-3 inline-flex min-h-[44px] items-center justify-center gap-2 bg-brand px-4 py-2.5 text-sm font-medium text-white hover:opacity-95 sm:mt-0"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>Open Gift Finder</span>
                </Link>
              </div>
            </section>
          )}

          {/* Loading Skeletons */}
          {hasQuery && isSearching && (
            <div className="space-y-4" aria-busy="true" aria-label="Searching gifts">
              <div className="flex flex-wrap gap-2">
                <Skeleton className="h-9 w-28 bg-subtle" />
                <Skeleton className="h-9 w-36 bg-subtle" />
                <Skeleton className="h-9 w-24 bg-subtle" />
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div key={idx} className="space-y-2">
                    <Skeleton className="aspect-[4/5] w-full bg-subtle" />
                    <Skeleton className="h-4 w-3/4 bg-subtle" />
                    <Skeleton className="h-4 w-1/2 bg-subtle" />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Grouped Results */}
          {hasQuery && !isSearching && response && (
            <>
              {/* 1. Intents & Occasions */}
              {response.tags.length > 0 && (
                <section aria-label="Intents and occasions" className="space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-muted">
                    <Tag className="h-3.5 w-3.5" />
                    <span>Intents &amp; Occasions</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {response.tags.map((tag) => (
                      <Link
                        key={tag.id}
                        to={`/search?q=${encodeURIComponent(tag.label)}`}
                        onClick={onClose}
                        className="inline-flex min-h-[44px] items-center gap-2 border border-hairline bg-surface px-3.5 py-2 text-sm font-medium text-ink hover:border-brand hover:bg-subtle"
                      >
                        <span>{tag.label}</span>
                        <span className="text-[11px] uppercase tracking-wider text-muted">
                          {tag.group_type}
                        </span>
                      </Link>
                    ))}
                  </div>
                </section>
              )}

              {/* 2. Curated Collections */}
              {response.collections.length > 0 && (
                <section aria-label="Curated collections" className="space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-muted">
                    <Layers className="h-3.5 w-3.5" />
                    <span>Curated Collections</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {response.collections.map((collection) => (
                      <Link
                        key={collection.id}
                        to={`/collections/${collection.slug}`}
                        onClick={onClose}
                        className="flex min-h-[56px] items-center justify-between gap-3 border border-hairline bg-surface p-3 hover:border-brand hover:bg-subtle"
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

              {/* 3. Matching Products */}
              {response.products.length > 0 && (
                <section aria-label="Products" className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold uppercase tracking-widest text-muted">
                      Products
                    </p>
                    <Link
                      to={`/search?q=${encodeURIComponent(trimmedQuery)}`}
                      onClick={onClose}
                      className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-brand hover:underline"
                    >
                      <span>View all results</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {response.products.map((product) => (
                      <ProductCardLink
                        key={product.id}
                        product={product}
                        onNavigate={onClose}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* Zero-Result Recovery Protocol */}
              {showRecovery && (
                <section
                  aria-label="Gift discovery recovery"
                  className="space-y-5"
                >
                  <div className="border border-hairline bg-subtle p-4 sm:p-5 space-y-3">
                    <div className="space-y-1">
                      <p className="text-base font-semibold text-ink">
                        Let&apos;s turn &ldquo;{trimmedQuery}&rdquo; into the right gift
                      </p>
                      <p className="text-sm text-muted">
                        We couldn&apos;t match an exact product title, so here are close
                        alternatives and our tailored Gift Finder.
                      </p>
                    </div>

                    {response.didYouMean && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <span className="text-xs font-medium text-muted">
                          Did you mean:
                        </span>
                        <button
                          type="button"
                          onClick={() => setQuery(response.didYouMean ?? '')}
                          className="min-h-[44px] border border-brand bg-surface px-3.5 py-1.5 text-sm font-semibold text-brand hover:bg-canvas"
                        >
                          {response.didYouMean}
                        </button>
                      </div>
                    )}

                    <div className="pt-1">
                      <Button
                        type="button"
                        onClick={() => {
                          navigate(giftFinderUrl);
                          onClose();
                        }}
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
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        {response.trendingFallback.map((product) => (
                          <ProductCardLink
                            key={product.id}
                            product={product}
                            onNavigate={onClose}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

interface ProductCardLinkProps {
  product: SearchProductHit;
  onNavigate: () => void;
}

function ProductCardLink({ product, onNavigate }: ProductCardLinkProps) {
  const deliveryLabel = formatDeliveryTag(product);

  return (
    <Link
      to={`/products/${product.slug}`}
      onClick={onNavigate}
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
            <Gift className="h-7 w-7 opacity-60" />
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between gap-2 p-2.5">
        <p className="line-clamp-2 text-sm font-medium leading-snug text-ink">
          {product.title}
        </p>

        <div className="space-y-1.5">
          <div className="flex items-baseline gap-1.5 tabular-nums">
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

          <div className="flex flex-wrap gap-1">
            <Badge
              variant={product.same_day_eligible ? 'trust' : 'subtle'}
              className="px-1.5 py-0.5 text-[11px] tabular-nums"
            >
              <Clock className="h-2.5 w-2.5" />
              <span>{deliveryLabel}</span>
            </Badge>

            {product.is_personalizable && (
              <Badge variant="default" className="px-1.5 py-0.5 text-[11px]">
                Personalizable
              </Badge>
            )}
          </div>
        </div>
      </div>
    </Link>
  );
}
