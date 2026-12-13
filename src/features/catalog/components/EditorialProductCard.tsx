import { useEffect, useState, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { Gift, Heart, PackageOpen, Sparkles, Star } from 'lucide-react';
import { Badge } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import {
  buildResponsiveImageSrcSet,
  toResponsiveSupabaseImageUrl,
} from '@/services/catalogService';

export interface EditorialProductCardProduct {
  id: string;
  title: string;
  slug: string;
  minPrice: number;
  compareAtPrice?: number | null;
  primaryImageUrl?: string | null;
  packagingPreviewUrl?: string | null;
  isPersonalizable?: boolean;
  sameDayEligible?: boolean;
  deliverySlaDays?: number | null;
  ratingAvg?: number | null;
  reviewCount?: number | null;
}

export interface EditorialProductCardProps {
  product: EditorialProductCardProduct;
  fitReason?: string;
  isWishlisted?: boolean;
  onToggleWishlist?: (productId: string) => void;
  className?: string;
}

export function EditorialProductCard({
  product,
  fitReason,
  isWishlisted = false,
  onToggleWishlist,
  className = '',
}: EditorialProductCardProps) {
  const [optimisticWishlisted, setOptimisticWishlisted] = useState(isWishlisted);
  const [showPackagingMobile, setShowPackagingMobile] = useState(false);
  const [primaryImgError, setPrimaryImgError] = useState(false);
  const [packagingImgError, setPackagingImgError] = useState(false);

  useEffect(() => {
    setOptimisticWishlisted(isWishlisted);
  }, [isWishlisted]);

  const hasPackagingPreview =
    Boolean(product.packagingPreviewUrl) && !packagingImgError;
  const hasPrimaryImage = Boolean(product.primaryImageUrl) && !primaryImgError;

  const isTomorrowDelivery =
    Boolean(product.sameDayEligible) ||
    (typeof product.deliverySlaDays === 'number' && product.deliverySlaDays <= 1);

  // Strictly max 1 badge: Personalizable priority, else Tomorrow Delivery
  const cardBadge = product.isPersonalizable
    ? { label: 'Personalizable', variant: 'brand' as const }
    : isTomorrowDelivery
      ? { label: 'Tomorrow Delivery', variant: 'trust' as const }
      : null;

  const hasDiscount =
    typeof product.compareAtPrice === 'number' &&
    product.compareAtPrice > product.minPrice;

  const hasRating =
    typeof product.ratingAvg === 'number' &&
    typeof product.reviewCount === 'number' &&
    product.reviewCount > 0;

  const handleWishlistClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setOptimisticWishlisted((prev) => !prev);
    onToggleWishlist?.(product.id);
  };

  const handleTogglePackaging = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setShowPackagingMobile((prev) => !prev);
  };

  const primarySrc = product.primaryImageUrl
    ? toResponsiveSupabaseImageUrl(product.primaryImageUrl, 640)
    : '';
  const primarySrcSet = product.primaryImageUrl
    ? buildResponsiveImageSrcSet(product.primaryImageUrl, [400, 640, 800])
    : undefined;

  const packagingSrc = product.packagingPreviewUrl
    ? toResponsiveSupabaseImageUrl(product.packagingPreviewUrl, 640)
    : '';
  const packagingSrcSet = product.packagingPreviewUrl
    ? buildResponsiveImageSrcSet(product.packagingPreviewUrl, [400, 640, 800])
    : undefined;

  return (
    <article
      className={[
        'group flex flex-col bg-surface border border-hairline rounded-sm overflow-hidden transition-editorial hover:border-ink/30',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="relative aspect-[4/5] w-full overflow-hidden bg-subtle">
        <Link
          to={`/products/${product.slug}`}
          className="block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
          aria-label={`View ${product.title}`}
        >
          {hasPrimaryImage ? (
            <img
              src={primarySrc}
              srcSet={primarySrcSet}
              sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
              alt={product.title}
              loading="lazy"
              decoding="async"
              onError={() => setPrimaryImgError(true)}
              className={[
                'h-full w-full object-cover transition-transform duration-500 ease-editorial',
                hasPackagingPreview
                  ? 'group-hover:scale-[1.03]'
                  : 'group-hover:scale-[1.04]',
              ].join(' ')}
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-subtle px-4 text-center text-muted">
              <Gift className="h-8 w-8 text-brand/60" aria-hidden="true" />
              <span className="font-serif text-xs text-muted line-clamp-2">
                {product.title}
              </span>
            </div>
          )}

          {hasPackagingPreview && (
            <img
              src={packagingSrc}
              srcSet={packagingSrcSet}
              sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
              alt={`${product.title} — how it arrives in gift packaging`}
              loading="lazy"
              decoding="async"
              onError={() => setPackagingImgError(true)}
              className={[
                'absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ease-editorial',
                showPackagingMobile
                  ? 'opacity-100'
                  : 'opacity-0 md:group-hover:opacity-100',
              ].join(' ')}
            />
          )}

          {hasPackagingPreview && (
            <div
              className={[
                'pointer-events-none absolute inset-x-2.5 bottom-2.5 z-10 flex items-center justify-center transition-opacity duration-200',
                showPackagingMobile
                  ? 'opacity-100'
                  : 'opacity-0 md:group-hover:opacity-100',
              ].join(' ')}
            >
              <span className="inline-flex items-center gap-1.5 rounded-sm border border-hairline bg-surface/95 px-2.5 py-1 text-[11px] font-medium text-ink backdrop-blur-sm">
                <PackageOpen className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                <span>How it arrives</span>
              </span>
            </div>
          )}
        </Link>

        {/* Top-left: Strictly max 1 editorial badge */}
        {cardBadge && (
          <div className="pointer-events-none absolute left-2.5 top-2.5 z-10">
            <Badge variant={cardBadge.variant}>{cardBadge.label}</Badge>
          </div>
        )}

        {/* Top-right: Optimistic wishlist toggle (44x44px touch target) */}
        <button
          type="button"
          onClick={handleWishlistClick}
          aria-pressed={optimisticWishlisted}
          aria-label={
            optimisticWishlisted
              ? `Remove ${product.title} from saved gifts`
              : `Save ${product.title} to wishlist`
          }
          className="absolute right-1.5 top-1.5 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-surface/85 text-ink backdrop-blur-sm transition-colors duration-150 ease-editorial hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <Heart
            className={[
              'h-4 w-4 transition-colors duration-150',
              optimisticWishlisted ? 'fill-brand text-brand' : 'text-ink',
            ].join(' ')}
            aria-hidden="true"
          />
        </button>

        {/* Mobile/touch packaging preview toggle when packaging image exists */}
        {hasPackagingPreview && (
          <button
            type="button"
            onClick={handleTogglePackaging}
            aria-pressed={showPackagingMobile}
            aria-label={
              showPackagingMobile
                ? `Show product photo for ${product.title}`
                : `Preview how ${product.title} arrives`
            }
            className="absolute bottom-1.5 right-1.5 z-20 flex h-11 w-11 items-center justify-center rounded-full border border-hairline bg-surface/90 text-ink backdrop-blur-sm transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand md:hidden"
          >
            <PackageOpen
              className={[
                'h-4 w-4',
                showPackagingMobile ? 'text-brand' : 'text-ink',
              ].join(' ')}
              aria-hidden="true"
            />
          </button>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between gap-2 p-3.5 sm:p-4">
        <div className="space-y-1.5">
          {fitReason && (
            <p className="inline-flex max-w-full items-center gap-1 rounded-sm bg-subtle px-2 py-0.5 text-[11px] font-medium text-muted">
              <Sparkles className="h-3 w-3 shrink-0 text-brand" aria-hidden="true" />
              <span className="truncate">{fitReason}</span>
            </p>
          )}

          <Link
            to={`/products/${product.slug}`}
            className="block focus-visible:outline-none focus-visible:underline"
          >
            <h3 className="font-serif text-base font-medium leading-snug text-ink line-clamp-2 group-hover:text-brand transition-colors duration-150">
              {product.title}
            </h3>
          </Link>
        </div>

        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 pt-1">
          <div className="flex items-baseline gap-2">
            <span className="text-sm sm:text-base font-semibold text-ink tabular-nums">
              {formatINR(product.minPrice)}
            </span>
            {hasDiscount && typeof product.compareAtPrice === 'number' && (
              <span className="text-xs text-muted line-through tabular-nums">
                {formatINR(product.compareAtPrice)}
              </span>
            )}
          </div>

          {hasRating && typeof product.ratingAvg === 'number' && (
            <span
              className="inline-flex items-center gap-1 text-xs text-muted tabular-nums"
              aria-label={`Rated ${product.ratingAvg} out of 5 from ${product.reviewCount} reviews`}
            >
              <Star
                className="h-3.5 w-3.5 fill-brand text-brand"
                aria-hidden="true"
              />
              <span className="font-medium text-ink">
                {product.ratingAvg.toFixed(1)}
              </span>
              <span>({product.reviewCount})</span>
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
