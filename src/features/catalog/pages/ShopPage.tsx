import { useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Gift,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth, useToast } from '@/app/providers';
import { SeoHead } from '@/app/components/SeoHead';
import { Badge, BottomSheet, Button, Input, Skeleton } from '@/design-system';
import { publicEnv } from '@/lib/env';
import { DEFAULT_SITE_URL, buildBreadcrumbJsonLd } from '@/lib/seo';
import { EditorialProductCard } from '@/features/catalog/components/EditorialProductCard';
import {
  fetchCatalogProducts,
  type CatalogFilterParams,
  type CatalogQueryResult,
  type CatalogSortOption,
} from '@/services/catalogService';
import {
  fetchWishlistIds,
  toggleWishlistItem,
} from '@/services/wishlistService';

const SORT_OPTIONS: Array<{ value: CatalogSortOption; label: string }> = [
  { value: 'curated', label: 'Curated' },
  { value: 'price_asc', label: 'Price: Low to High' },
  { value: 'price_desc', label: 'Price: High to Low' },
  { value: 'newest', label: 'Newest Arrivals' },
];

const BUDGET_PRESETS = [
  { label: 'Any Budget', min: null, max: null },
  { label: 'Under ₹500', min: null, max: 500 },
  { label: '₹500 – ₹1,500', min: 500, max: 1500 },
  { label: '₹1,500 – ₹3,500', min: 1500, max: 3500 },
  { label: '₹3,500+', min: 3500, max: null },
] as const;

function parseBooleanParam(value: string | null): boolean {
  return value === 'true' || value === '1';
}

function parseNumberParam(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function parseSortParam(value: string | null): CatalogSortOption {
  if (
    value === 'price_asc' ||
    value === 'price_desc' ||
    value === 'newest' ||
    value === 'curated'
  ) {
    return value;
  }
  return 'curated';
}

function parsePageParam(value: string | null): number {
  if (!value) return 1;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
}

export interface CatalogBrowserProps {
  collectionSlug?: string | null;
  headerSlot?: ReactNode;
  renderHeader?: (data: CatalogQueryResult | undefined, isLoading: boolean) => ReactNode;
}

export function CatalogBrowser({
  collectionSlug = null,
  headerSlot,
  renderHeader,
}: CatalogBrowserProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [isDesktopSidebarOpen, setIsDesktopSidebarOpen] = useState(true);
  const [isMobileSheetOpen, setIsMobileSheetOpen] = useState(false);

  const { user } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const wishlistQueryKey = useMemo(
    () => ['wishlist', user?.id ?? 'guest'] as const,
    [user?.id],
  );

  const filters: CatalogFilterParams = useMemo(() => {
    return {
      occasion: searchParams.get('occasion'),
      recipient: searchParams.get('recipient'),
      category: searchParams.get('category'),
      min_price: parseNumberParam(searchParams.get('min_price')),
      max_price: parseNumberParam(searchParams.get('max_price')),
      personalizable: parseBooleanParam(searchParams.get('filter_personalizable')),
      tomorrow_delivery: parseBooleanParam(searchParams.get('filter_tomorrow')),
      top_rated: parseBooleanParam(searchParams.get('filter_top_rated')),
      collection_slug: collectionSlug,
      sort: parseSortParam(searchParams.get('sort')),
      page: parsePageParam(searchParams.get('page')),
      pageSize: 12,
    };
  }, [collectionSlug, searchParams]);

  const [draftMinPrice, setDraftMinPrice] = useState(
    filters.min_price !== null && filters.min_price !== undefined
      ? String(filters.min_price)
      : '',
  );
  const [draftMaxPrice, setDraftMaxPrice] = useState(
    filters.max_price !== null && filters.max_price !== undefined
      ? String(filters.max_price)
      : '',
  );

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['catalog-products', filters],
    queryFn: () => fetchCatalogProducts(filters),
    staleTime: 60_000,
  });

  const { data: wishlistIds = [] } = useQuery({
    queryKey: wishlistQueryKey,
    queryFn: () => fetchWishlistIds(user?.id ?? null),
    staleTime: 60_000,
  });

  const wishlistSet = useMemo(() => new Set(wishlistIds), [wishlistIds]);

  const toggleWishlistMutation = useMutation({
    mutationFn: (productId: string) =>
      toggleWishlistItem(user?.id ?? null, productId),
    onMutate: async (productId: string) => {
      await queryClient.cancelQueries({ queryKey: wishlistQueryKey });
      const previous = queryClient.getQueryData<string[]>(wishlistQueryKey) ?? [];
      const exists = previous.includes(productId);
      const optimistic = exists
        ? previous.filter((id) => id !== productId)
        : [...previous, productId];
      queryClient.setQueryData<string[]>(wishlistQueryKey, optimistic);
      return { previous };
    },
    onError: (_err, _productId, context) => {
      if (context?.previous) {
        queryClient.setQueryData(wishlistQueryKey, context.previous);
      }
      showToast({
        title: 'Could not update wishlist',
        description: 'Please try again in a moment.',
        variant: 'error',
      });
    },
    onSuccess: (res) => {
      showToast({
        title: res.saved ? 'Saved to your wishlist' : 'Removed from wishlist',
        variant: 'default',
        durationMs: 2200,
      });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: wishlistQueryKey });
    },
  });

  const updateParams = (
    updater: (next: URLSearchParams) => void,
    resetPage = true,
  ) => {
    const next = new URLSearchParams(searchParams);
    updater(next);
    if (resetPage) {
      next.delete('page');
    }
    setSearchParams(next);
  };

  const toggleBooleanFilter = (paramKey: string, current: boolean) => {
    updateParams((next) => {
      if (current) next.delete(paramKey);
      else next.set(paramKey, 'true');
    });
  };

  const isUnder500Active =
    (filters.min_price === null || filters.min_price === undefined) &&
    filters.max_price === 500;

  const toggleUnder500 = () => {
    updateParams((next) => {
      if (isUnder500Active) {
        next.delete('max_price');
        setDraftMaxPrice('');
      } else {
        next.delete('min_price');
        next.set('max_price', '500');
        setDraftMinPrice('');
        setDraftMaxPrice('500');
      }
    });
  };

  const applyBudgetPreset = (min: number | null, max: number | null) => {
    updateParams((next) => {
      if (min === null) next.delete('min_price');
      else next.set('min_price', String(min));

      if (max === null) next.delete('max_price');
      else next.set('max_price', String(max));
    });
    setDraftMinPrice(min !== null ? String(min) : '');
    setDraftMaxPrice(max !== null ? String(max) : '');
  };

  const applyCustomPrice = () => {
    const min = parseNumberParam(draftMinPrice);
    const max = parseNumberParam(draftMaxPrice);
    updateParams((next) => {
      if (min === null) next.delete('min_price');
      else next.set('min_price', String(min));

      if (max === null) next.delete('max_price');
      else next.set('max_price', String(max));
    });
  };

  const resetAllFilters = () => {
    setDraftMinPrice('');
    setDraftMaxPrice('');
    const next = new URLSearchParams();
    const sortVal = searchParams.get('sort');
    if (sortVal && sortVal !== 'curated') {
      next.set('sort', sortVal);
    }
    setSearchParams(next);
  };

  const activeFilterCount = [
    filters.occasion,
    filters.recipient,
    filters.category,
    filters.min_price !== null && filters.min_price !== undefined ? 'min' : null,
    filters.max_price !== null && filters.max_price !== undefined ? 'max' : null,
    filters.personalizable ? 'pers' : null,
    filters.tomorrow_delivery ? 'tom' : null,
    filters.top_rated ? 'top' : null,
  ].filter(Boolean).length;

  const facetCounts = data?.facetCounts;
  const occasionOptions = data?.availableTags.occasions ?? [];
  const recipientOptions = data?.availableTags.recipients ?? [];

  const filterPanelContent = (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="font-serif text-base font-medium text-ink">
          Refine Gifts
        </h2>
        {activeFilterCount > 0 && (
          <button
            type="button"
            onClick={resetAllFilters}
            className="inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-brand hover:underline"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset ({activeFilterCount})</span>
          </button>
        )}
      </div>

      {/* Delivery & Craft */}
      <div className="space-y-2.5 border-t border-hairline pt-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">
          Craft &amp; Speed
        </p>
        <div className="space-y-1.5">
          {[
            {
              key: 'filter_personalizable',
              label: 'Personalizable',
              count: facetCounts?.personalizable ?? 0,
              checked: Boolean(filters.personalizable),
            },
            {
              key: 'filter_tomorrow',
              label: 'Tomorrow Delivery',
              count: facetCounts?.tomorrowDelivery ?? 0,
              checked: Boolean(filters.tomorrow_delivery),
            },
            {
              key: 'filter_top_rated',
              label: 'Top Rated (4.5+)',
              count: facetCounts?.topRated ?? 0,
              checked: Boolean(filters.top_rated),
            },
          ].map((item) => (
            <label
              key={item.key}
              className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-subtle/60"
            >
              <span className="flex items-center gap-2.5 text-ink">
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={() => toggleBooleanFilter(item.key, item.checked)}
                  className="h-4 w-4 rounded-sm border-hairline accent-[#B45B3E]"
                />
                <span>{item.label}</span>
              </span>
              <span className="text-xs text-muted tabular-nums">({item.count})</span>
            </label>
          ))}
        </div>
      </div>

      {/* Budget Range */}
      <div className="space-y-3 border-t border-hairline pt-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">
          Budget (INR)
        </p>
        <div className="flex flex-wrap gap-1.5">
          {BUDGET_PRESETS.map((preset) => {
            const isSelected =
              (filters.min_price ?? null) === preset.min &&
              (filters.max_price ?? null) === preset.max;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => applyBudgetPreset(preset.min, preset.max)}
                className={[
                  'min-h-[36px] rounded-sm border px-2.5 py-1 text-xs font-medium transition-colors',
                  isSelected
                    ? 'border-brand bg-[#F8ECE8] text-brand'
                    : 'border-hairline bg-surface text-ink hover:bg-subtle',
                ].join(' ')}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <Input
            label="Min ₹"
            type="number"
            inputMode="numeric"
            min={0}
            placeholder="0"
            value={draftMinPrice}
            onChange={(e) => setDraftMinPrice(e.target.value)}
            onBlur={applyCustomPrice}
          />
          <Input
            label="Max ₹"
            type="number"
            inputMode="numeric"
            min={0}
            placeholder="5000"
            value={draftMaxPrice}
            onChange={(e) => setDraftMaxPrice(e.target.value)}
            onBlur={applyCustomPrice}
          />
        </div>
      </div>

      {/* Occasions */}
      {occasionOptions.length > 0 && (
        <div className="space-y-2.5 border-t border-hairline pt-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">
            Occasion
          </p>
          <div className="flex flex-wrap gap-1.5">
            {occasionOptions.map((tag) => {
              const isSelected = filters.occasion === tag.slug;
              const count = facetCounts?.occasions[tag.slug] ?? 0;
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() =>
                    updateParams((next) => {
                      if (isSelected) next.delete('occasion');
                      else next.set('occasion', tag.slug);
                    })
                  }
                  className={[
                    'inline-flex min-h-[36px] items-center gap-1 rounded-sm border px-2.5 py-1 text-xs font-medium transition-colors',
                    isSelected
                      ? 'border-brand bg-[#F8ECE8] text-brand'
                      : 'border-hairline bg-surface text-ink hover:bg-subtle',
                  ].join(' ')}
                >
                  <span>{tag.label}</span>
                  <span className="text-[11px] opacity-75 tabular-nums">({count})</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Recipients */}
      {recipientOptions.length > 0 && (
        <div className="space-y-2.5 border-t border-hairline pt-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">
            Recipient
          </p>
          <div className="flex flex-wrap gap-1.5">
            {recipientOptions.map((tag) => {
              const isSelected = filters.recipient === tag.slug;
              const count = facetCounts?.recipients[tag.slug] ?? 0;
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() =>
                    updateParams((next) => {
                      if (isSelected) next.delete('recipient');
                      else next.set('recipient', tag.slug);
                    })
                  }
                  className={[
                    'inline-flex min-h-[36px] items-center gap-1 rounded-sm border px-2.5 py-1 text-xs font-medium transition-colors',
                    isSelected
                      ? 'border-brand bg-[#F8ECE8] text-brand'
                      : 'border-hairline bg-surface text-ink hover:bg-subtle',
                  ].join(' ')}
                >
                  <span>{tag.label}</span>
                  <span className="text-[11px] opacity-75 tabular-nums">({count})</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  const items = data?.items ?? [];
  const totalCount = data?.totalCount ?? 0;
  const totalPages = data?.totalPages ?? 1;
  const currentPage = data?.page ?? 1;
  const siteUrl = publicEnv.VITE_SITE_URL || DEFAULT_SITE_URL;
  const collectionMeta = data?.collectionMeta ?? null;
  const seoTitle = collectionSlug
    ? `${collectionMeta?.title ?? 'Curated Collection'} — Giftology`
    : 'Shop All Curated Gifts & Keepsakes — Giftology';
  const seoDescription = collectionSlug
    ? collectionMeta?.editorialCopy ||
      collectionMeta?.subtitle ||
      'Explore curated seasonal and occasion gift collections crafted to order in India.'
    : 'Browse personalized keepsakes, fast-dispatch gifts, and artisanal hampers across every budget.';
  const seoPathname = collectionSlug
    ? `/collections/${collectionSlug}`
    : '/shop';
  const seoBreadcrumbs = buildBreadcrumbJsonLd([
    { name: 'Home', url: `${siteUrl}/` },
    { name: 'Shop', url: `${siteUrl}/shop` },
    ...(collectionSlug
      ? [
          {
            name: collectionMeta?.title ?? collectionSlug,
            url: `${siteUrl}/collections/${collectionSlug}`,
          },
        ]
      : []),
  ]);

  return (
    <div className="min-h-dvh-safe bg-canvas text-ink">
      <SeoHead
        title={seoTitle}
        description={seoDescription}
        pathname={seoPathname}
        search={searchParams.toString()}
        imageUrl={collectionMeta?.bannerUrl ?? undefined}
        jsonLd={seoBreadcrumbs}
      />
      {renderHeader ? renderHeader(data, isLoading) : headerSlot}

      {/* Sticky Horizontal Quick-Filter Pills Bar */}
      <div className="sticky top-[64px] z-20 border-y border-hairline bg-canvas/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
          <div className="flex flex-1 items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
            <button
              type="button"
              onClick={() => setIsMobileSheetOpen(true)}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-sm border border-hairline bg-surface px-3 text-xs font-medium text-ink hover:bg-subtle lg:hidden"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
              <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsDesktopSidebarOpen((prev) => !prev)}
              className="hidden lg:inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-sm border border-hairline bg-surface px-3 text-xs font-medium text-ink hover:bg-subtle"
            >
              {isDesktopSidebarOpen ? (
                <PanelLeftClose className="h-4 w-4 text-muted" aria-hidden="true" />
              ) : (
                <PanelLeftOpen className="h-4 w-4 text-brand" aria-hidden="true" />
              )}
              <span>{isDesktopSidebarOpen ? 'Hide Filters' : 'Show Filters'}</span>
            </button>

            <button
              type="button"
              onClick={toggleUnder500}
              aria-pressed={isUnder500Active}
              className={[
                'inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-sm border px-3 text-xs font-medium transition-colors',
                isUnder500Active
                  ? 'border-brand bg-[#F8ECE8] text-brand'
                  : 'border-hairline bg-surface text-ink hover:bg-subtle',
              ].join(' ')}
            >
              <span>Under ₹500</span>
              <span className="opacity-75 tabular-nums">
                ({facetCounts?.under500 ?? 0})
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                toggleBooleanFilter(
                  'filter_personalizable',
                  Boolean(filters.personalizable),
                )
              }
              aria-pressed={Boolean(filters.personalizable)}
              className={[
                'inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-sm border px-3 text-xs font-medium transition-colors',
                filters.personalizable
                  ? 'border-brand bg-[#F8ECE8] text-brand'
                  : 'border-hairline bg-surface text-ink hover:bg-subtle',
              ].join(' ')}
            >
              <span>Personalizable</span>
              <span className="opacity-75 tabular-nums">
                ({facetCounts?.personalizable ?? 0})
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                toggleBooleanFilter(
                  'filter_tomorrow',
                  Boolean(filters.tomorrow_delivery),
                )
              }
              aria-pressed={Boolean(filters.tomorrow_delivery)}
              className={[
                'inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-sm border px-3 text-xs font-medium transition-colors',
                filters.tomorrow_delivery
                  ? 'border-trust bg-[#EBF2EF] text-trust'
                  : 'border-hairline bg-surface text-ink hover:bg-subtle',
              ].join(' ')}
            >
              <span>Tomorrow Delivery</span>
              <span className="opacity-75 tabular-nums">
                ({facetCounts?.tomorrowDelivery ?? 0})
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                toggleBooleanFilter('filter_top_rated', Boolean(filters.top_rated))
              }
              aria-pressed={Boolean(filters.top_rated)}
              className={[
                'inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-sm border px-3 text-xs font-medium transition-colors',
                filters.top_rated
                  ? 'border-brand bg-[#F8ECE8] text-brand'
                  : 'border-hairline bg-surface text-ink hover:bg-subtle',
              ].join(' ')}
            >
              <span>Top Rated (4.5+)</span>
              <span className="opacity-75 tabular-nums">
                ({facetCounts?.topRated ?? 0})
              </span>
            </button>
          </div>

          <div className="shrink-0">
            <label htmlFor="catalog-sort" className="sr-only">
              Sort gifts
            </label>
            <select
              id="catalog-sort"
              value={filters.sort ?? 'curated'}
              onChange={(e) =>
                updateParams((next) => {
                  next.set('sort', e.target.value);
                })
              }
              className="min-h-[44px] rounded-sm border border-hairline bg-surface px-3 py-2 text-[16px] sm:text-xs font-medium text-ink focus:border-ink focus:outline-none"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <div className="flex items-start gap-8">
          {/* Desktop Collapsible Sidebar */}
          {isDesktopSidebarOpen && (
            <aside
              aria-label="Catalog filters"
              className="hidden lg:block w-64 shrink-0 rounded-sm border border-hairline bg-surface p-4"
            >
              {filterPanelContent}
            </aside>
          )}

          {/* Product Grid Column */}
          <div className="min-w-0 flex-1 space-y-6">
            {/* Active Filters & Result Count Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <p className="tabular-nums">
                {isLoading
                  ? 'Loading curated gifts...'
                  : `${totalCount} ${totalCount === 1 ? 'gift' : 'gifts'} available`}
                {isFetching && !isLoading ? ' · Updating...' : ''}
              </p>

              {activeFilterCount > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {filters.occasion && (
                    <button
                      type="button"
                      onClick={() =>
                        updateParams((next) => next.delete('occasion'))
                      }
                      className="inline-flex min-h-[28px] items-center gap-1 rounded-sm border border-hairline bg-surface px-2 py-0.5 text-xs text-ink hover:bg-subtle"
                    >
                      <span>Occasion: {filters.occasion}</span>
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                  {filters.recipient && (
                    <button
                      type="button"
                      onClick={() =>
                        updateParams((next) => next.delete('recipient'))
                      }
                      className="inline-flex min-h-[28px] items-center gap-1 rounded-sm border border-hairline bg-surface px-2 py-0.5 text-xs text-ink hover:bg-subtle"
                    >
                      <span>For: {filters.recipient}</span>
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="text-xs font-medium text-brand hover:underline px-1"
                  >
                    Clear all
                  </button>
                </div>
              )}
            </div>

            {isLoading ? (
              <div className="grid grid-cols-2 gap-4 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
                {Array.from({ length: 8 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="space-y-3 rounded-sm border border-hairline bg-surface p-3"
                  >
                    <Skeleton className="aspect-[4/5] w-full" />
                    <Skeleton className="h-4 w-4/5" />
                    <Skeleton className="h-4 w-2/5" />
                  </div>
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="rounded-sm border border-hairline bg-surface p-8 text-center sm:p-12 space-y-4">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-hairline bg-subtle text-brand">
                  <Gift className="h-6 w-6" aria-hidden="true" />
                </div>
                <div className="mx-auto max-w-md space-y-1.5">
                  <h2 className="font-serif text-xl font-medium text-ink">
                    {activeFilterCount > 0
                      ? 'No gifts match this filter combination'
                      : data?.isOfflineFallback
                        ? 'Catalog is waiting for Supabase connection'
                        : 'No active gifts published yet'}
                  </h2>
                  <p className="text-sm leading-relaxed text-muted">
                    {activeFilterCount > 0
                      ? 'Try broadening your budget or clearing one of the active filters, or let our 5-Step Gift Finder curate a match.'
                      : 'Once your Supabase database is seeded with active products, curated keepsakes and gift hampers will appear right here.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  {activeFilterCount > 0 && (
                    <Button variant="primary" onClick={resetAllFilters}>
                      Reset All Filters
                    </Button>
                  )}
                  <Link to="/gift-finder">
                    <Button variant={activeFilterCount > 0 ? 'secondary' : 'primary'}>
                      <span className="inline-flex items-center gap-2">
                        <Sparkles className="h-4 w-4" aria-hidden="true" />
                        <span>Launch Gift Finder</span>
                      </span>
                    </Button>
                  </Link>
                </div>
              </div>
            ) : (
              <>
                <div
                  className={[
                    'grid grid-cols-2 gap-4 sm:gap-5 md:grid-cols-3',
                    isDesktopSidebarOpen ? 'lg:grid-cols-3' : 'lg:grid-cols-4',
                  ].join(' ')}
                >
                  {items.map((product) => (
                    <EditorialProductCard
                      key={product.id}
                      product={product}
                      isWishlisted={wishlistSet.has(product.id)}
                      onToggleWishlist={(id) => toggleWishlistMutation.mutate(id)}
                    />
                  ))}
                </div>

                {/* Pagination */}
                {totalPages > 1 && (
                  <nav
                    aria-label="Catalog pagination"
                    className="flex items-center justify-between border-t border-hairline pt-6"
                  >
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={currentPage <= 1}
                      onClick={() => {
                        updateParams(
                          (next) => next.set('page', String(currentPage - 1)),
                          false,
                        );
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      <span className="inline-flex items-center gap-1">
                        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                        <span>Previous</span>
                      </span>
                    </Button>

                    <span className="text-xs font-medium text-muted tabular-nums">
                      Page {currentPage} of {totalPages}
                    </span>

                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={currentPage >= totalPages}
                      onClick={() => {
                        updateParams(
                          (next) => next.set('page', String(currentPage + 1)),
                          false,
                        );
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      <span className="inline-flex items-center gap-1">
                        <span>Next</span>
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                      </span>
                    </Button>
                  </nav>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Mobile BottomSheet Filter Drawer */}
      <BottomSheet
        isOpen={isMobileSheetOpen}
        onClose={() => setIsMobileSheetOpen(false)}
        title="Filter Gifts"
        footer={
          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="secondary"
              fullWidth
              onClick={() => {
                resetAllFilters();
                setIsMobileSheetOpen(false);
              }}
            >
              Reset
            </Button>
            <Button
              variant="primary"
              fullWidth
              onClick={() => setIsMobileSheetOpen(false)}
            >
              Show {totalCount} Gifts
            </Button>
          </div>
        }
      >
        {filterPanelContent}
      </BottomSheet>
    </div>
  );
}

export function ShopPage() {
  return (
    <CatalogBrowser
      headerSlot={
        <header className="border-b border-hairline bg-surface/60">
          <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="brand">Curated Catalog</Badge>
              <Badge variant="trust">Always-Available Craftsmanship</Badge>
            </div>
            <h1 className="font-serif text-3xl font-medium tracking-tight text-ink sm:text-4xl">
              Thoughtful Gifts for Every Moment
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-muted">
              Explore personalized keepsakes, fast-dispatch desk rituals, and artisanal hampers crafted to order with transparent gift-box packaging.
            </p>
          </div>
        </header>
      }
    />
  );
}
