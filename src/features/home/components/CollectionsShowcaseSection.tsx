import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowRight, Gift, RefreshCw } from 'lucide-react';
import { useAuth, useToast } from '@/app/providers';
import { Button, Skeleton } from '@/design-system';
import { EditorialProductCard } from '@/features/catalog/components/EditorialProductCard';
import type {
  HomeCollectionWithProducts,
  HomeProductPreview,
} from '@/services/homeService';
import { fetchWishlistIds, toggleWishlistItem } from '@/services/wishlistService';

export interface CollectionsShowcaseSectionProps {
  collections: HomeCollectionWithProducts[];
  featuredProducts: HomeProductPreview[];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}

function ProductRowSkeleton() {
  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-8 w-64" />
        </div>
        <Skeleton className="h-10 w-32" />
      </div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4 sm:gap-5">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="space-y-3 rounded-sm border border-hairline bg-surface p-3">
            <Skeleton className="aspect-[4/5] w-full" />
            <Skeleton className="h-5 w-4/5" />
            <Skeleton className="h-4 w-1/3" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function CollectionsShowcaseSection({
  collections,
  featuredProducts,
  isLoading,
  isError,
  onRetry,
}: CollectionsShowcaseSectionProps) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const wishlistQuery = useQuery({
    queryKey: ['wishlist-ids', user?.id ?? 'guest'],
    queryFn: () => fetchWishlistIds(user?.id ?? null),
    staleTime: 60_000,
  });

  const wishlistMutation = useMutation({
    mutationFn: (productId: string) => toggleWishlistItem(user?.id ?? null, productId),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['wishlist-ids'] });
      showToast({
        title: res.saved ? 'Saved to your wishlist' : 'Removed from wishlist',
        variant: 'default',
      });
    },
  });

  const wishlistSet = new Set(wishlistQuery.data ?? []);
  const hasCollections = collections.length > 0;
  const hasFallbackProducts = !hasCollections && featuredProducts.length > 0;

  return (
    <section
      aria-labelledby="collections-showcase-heading"
      className="border-b border-hairline bg-canvas"
    >
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16 space-y-12">
        <div className="sr-only">
          <h2 id="collections-showcase-heading">Curated and Seasonal Collections</h2>
        </div>

        {isLoading && (
          <div aria-busy="true" aria-label="Loading curated collections" className="space-y-10">
            <ProductRowSkeleton />
          </div>
        )}

        {!isLoading && isError && (
          <div className="rounded-sm border border-hairline bg-surface p-8 text-center space-y-4">
            <p className="font-serif text-xl font-medium text-ink">
              We couldn&apos;t load curated collections right now.
            </p>
            <p className="mx-auto max-w-md text-sm text-muted">
              Check your connection or browse our catalog directly while we reconnect to the
              studio.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button type="button" variant="primary" onClick={onRetry}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Try Again</span>
              </Button>
              <Link to="/shop">
                <Button variant="secondary">Explore Catalog</Button>
              </Link>
            </div>
          </div>
        )}

        {!isLoading && !isError && hasCollections && (
          <div className="space-y-14">
            {collections.map((collection) => (
              <div key={collection.id} className="space-y-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand">
                      {collection.collectionType === 'seasonal'
                        ? 'Seasonal Edit'
                        : 'Curated Collection'}
                    </p>
                    <h3 className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl">
                      {collection.title}
                    </h3>
                    {(collection.subtitle || collection.editorialCopy) && (
                      <p className="max-w-2xl text-sm leading-relaxed text-muted">
                        {collection.subtitle ?? collection.editorialCopy}
                      </p>
                    )}
                  </div>

                  <Link
                    to={`/collections/${encodeURIComponent(collection.slug)}`}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 text-sm font-medium text-ink underline-offset-4 hover:text-brand hover:underline"
                  >
                    <span>View Collection</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>

                <div className="grid grid-cols-2 gap-4 md:grid-cols-4 sm:gap-5">
                  {collection.products.slice(0, 4).map((product) => (
                    <EditorialProductCard
                      key={product.id}
                      product={product}
                      isWishlisted={wishlistSet.has(product.id)}
                      onToggleWishlist={(id) => wishlistMutation.mutate(id)}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {!isLoading && !isError && hasFallbackProducts && (
          <div className="space-y-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand">
                  Studio Highlights
                </p>
                <h3 className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl">
                  Curated Keepsakes &amp; Ready-to-Ship Gifts
                </h3>
                <p className="max-w-2xl text-sm leading-relaxed text-muted">
                  Handpicked gifts from our live catalog—always crafted fresh and packed in our
                  signature box.
                </p>
              </div>

              <Link
                to="/shop"
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 text-sm font-medium text-ink underline-offset-4 hover:text-brand hover:underline"
              >
                <span>Shop All Gifts</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>

            <div className="grid grid-cols-2 gap-4 md:grid-cols-4 sm:gap-5">
              {featuredProducts.slice(0, 8).map((product) => (
                <EditorialProductCard
                  key={product.id}
                  product={product}
                  isWishlisted={wishlistSet.has(product.id)}
                  onToggleWishlist={(id) => wishlistMutation.mutate(id)}
                />
              ))}
            </div>
          </div>
        )}

        {!isLoading && !isError && !hasCollections && !hasFallbackProducts && (
          <div className="rounded-sm border border-hairline bg-surface p-8 text-center sm:p-10 space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-sm border border-hairline bg-subtle text-brand">
              <Gift className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand">
                Curated Studio
              </p>
              <h3 className="font-serif text-2xl font-medium text-ink">
                Seasonal collections are being curated.
              </h3>
              <p className="mx-auto max-w-md text-sm leading-relaxed text-muted">
                Browse the full catalog or launch our 5-step Gift Finder as new keepsakes and
                seasonal edits arrive in the studio.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <Link to="/shop">
                <Button variant="primary" size="md">
                  <span>Explore Catalog</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </Link>
              <Link to="/gift-finder">
                <Button variant="secondary" size="md">
                  Launch Gift Finder
                </Button>
              </Link>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
