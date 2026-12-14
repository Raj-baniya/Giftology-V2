import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Badge, Button, Skeleton } from '@/design-system';
import { toResponsiveSupabaseImageUrl } from '@/services/catalogService';
import { CatalogBrowser } from './ShopPage';

export function CollectionPage() {
  const { slug = '' } = useParams<{ slug: string }>();

  return (
    <CatalogBrowser
      collectionSlug={slug}
      renderHeader={(data, isLoading) => {
        const meta = data?.collectionMeta ?? null;

        if (isLoading) {
          return (
            <header className="border-b border-hairline bg-surface/60">
              <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-3">
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-10 w-72" />
                <Skeleton className="h-4 w-96 max-w-full" />
              </div>
            </header>
          );
        }

        if (!meta) {
          return (
            <header className="border-b border-hairline bg-surface/60">
              <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-3">
                <Link
                  to="/shop"
                  className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-medium text-muted hover:text-ink"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Back to All Gifts</span>
                </Link>
                <h1 className="font-serif text-3xl font-medium tracking-tight text-ink">
                  Collection Not Found
                </h1>
                <p className="max-w-lg text-sm text-muted">
                  This curated collection is either archived or not yet active. Browse our full gifting catalog below.
                </p>
                <Link to="/shop" className="inline-block pt-1">
                  <Button variant="primary" size="sm">
                    Browse Full Catalog
                  </Button>
                </Link>
              </div>
            </header>
          );
        }

        const bannerSrc = meta.bannerUrl
          ? toResponsiveSupabaseImageUrl(meta.bannerUrl, 1200)
          : null;

        return (
          <header className="border-b border-hairline bg-surface">
            <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-8 sm:px-6 lg:grid-cols-12 lg:items-center lg:px-8">
              <div className="space-y-3 lg:col-span-7">
                <Link
                  to="/shop"
                  className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-medium text-muted hover:text-ink"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>All Gifts</span>
                </Link>

                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="brand">
                    {meta.collectionType === 'seasonal'
                      ? 'Seasonal Edit'
                      : 'Curated Collection'}
                  </Badge>
                </div>

                <h1 className="font-serif text-3xl font-medium tracking-tight text-ink sm:text-4xl">
                  {meta.title}
                </h1>

                {meta.subtitle && (
                  <p className="text-base font-medium text-ink/80">
                    {meta.subtitle}
                  </p>
                )}

                {meta.editorialCopy && (
                  <p className="max-w-2xl text-sm leading-relaxed text-muted">
                    {meta.editorialCopy}
                  </p>
                )}
              </div>

              {bannerSrc && (
                <div className="lg:col-span-5">
                  <div className="aspect-[16/10] w-full overflow-hidden rounded-sm border border-hairline bg-subtle">
                    <img
                      src={bannerSrc}
                      alt={meta.title}
                      fetchPriority="high"
                      loading="eager"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  </div>
                </div>
              )}
            </div>
          </header>
        );
      }}
    />
  );
}
