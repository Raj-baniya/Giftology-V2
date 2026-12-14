import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Gift,
  Heart,
  MapPin,
  MessageCircle,
  MessageSquareHeart,
  PackageOpen,
  Play,
  ShieldCheck,
  Sparkles,
  Star,
  Truck,
  Volume2,
  VolumeX,
  ZoomIn,
} from 'lucide-react';
import {
  useAuth,
  useBagActions,
  usePincode,
  useSupportDrawer,
  useToast,
} from '@/app/providers';
import {
  Badge,
  Button,
  Modal,
  QuantityStepper,
  Skeleton,
} from '@/design-system';
import {
  createInitialPersonalizationValue,
  PersonalizationStudio,
  type PersonalizationStudioValue,
} from '@/features/personalization';
import { WhatsAppEnquiryModal } from '@/features/enquiry';
import type { EnquirySnapshotItem } from '@/lib/whatsappEnquiry';
import { formatINR } from '@/lib/formatters';
import { SeoHead } from '@/app/components/SeoHead';
import { publicEnv } from '@/lib/env';
import {
  DEFAULT_SITE_URL,
  buildBreadcrumbJsonLd,
  buildProductJsonLd,
} from '@/lib/seo';
import {
  buildResponsiveImageSrcSet,
  fetchProductDetailBySlug,
  toResponsiveSupabaseImageUrl,
  type ProductVariantItem,
} from '@/services/catalogService';
import {
  fetchWishlistIds,
  toggleWishlistItem,
} from '@/services/wishlistService';

const FREE_SHIPPING_THRESHOLD_INR = 999;

interface GallerySlide {
  id: string;
  kind: 'image' | 'video' | 'packaging';
  url: string | null;
  alt: string;
  caption?: string;
}

function formatCareKey(rawKey: string): string {
  return rawKey
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function getAvailabilityDisplay(variant: ProductVariantItem | undefined): {
  canOrder: boolean;
  label: string;
  tone: 'trust' | 'brand' | 'subtle';
} {
  if (!variant) {
    return {
      canOrder: false,
      label: 'Select a variant',
      tone: 'subtle',
    };
  }

  if (!variant.isAvailable) {
    return {
      canOrder: false,
      label: 'Currently Paused',
      tone: 'brand',
    };
  }

  if (!variant.trackInventory) {
    return {
      canOrder: true,
      label: 'Available · Ready to Craft & Ship',
      tone: 'trust',
    };
  }

  const available = Math.max(0, variant.stockQuantity - variant.reservedQuantity);
  if (available <= 0) {
    return {
      canOrder: false,
      label: 'Out of Stock',
      tone: 'brand',
    };
  }

  return {
    canOrder: true,
    label: `In Stock · ${available} available`,
    tone: 'trust',
  };
}

function computeEstimatedArrivalLabel(
  slaDays: number,
  sameDayEligible: boolean,
  tier: 'same_day' | 'next_day' | 'standard_express',
): string {
  const effectiveDays =
    sameDayEligible && tier === 'same_day'
      ? 0
      : tier === 'next_day'
        ? Math.max(1, Math.min(slaDays, 2))
        : Math.max(2, slaDays);

  const targetDate = new Date();
  targetDate.setDate(targetDate.getDate() + effectiveDays);

  if (effectiveDays === 0) {
    return 'Arrives Today (Same-Day Metro Dispatch)';
  }

  const formatted = targetDate.toLocaleDateString('en-IN', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  return `Estimated delivery by ${formatted}`;
}

export function ProductDetailPage() {
  const { slug = '' } = useParams<{ slug: string }>();
  const { user } = useAuth();
  const { pincode, sla, openSwitcher } = usePincode();
  const { addDraftItem, subtotal: bagSubtotal } = useBagActions();
  const { openSupport } = useSupportDrawer();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const galleryScrollerRef = useRef<HTMLDivElement | null>(null);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);
  const [isVideoMuted, setIsVideoMuted] = useState(true);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [personalization, setPersonalization] =
    useState<PersonalizationStudioValue>(() => createInitialPersonalizationValue());
  const [openAccordion, setOpenAccordion] = useState<
    'details' | 'dimensions' | 'shipping' | null
  >('details');
  const [reviewOccasionFilter, setReviewOccasionFilter] = useState<string>('all');
  const [reviewRecipientFilter, setReviewRecipientFilter] = useState<string>('all');
  const [isEnquiryOpen, setIsEnquiryOpen] = useState(false);

  const {
    data: detail,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['product-detail', slug],
    queryFn: () => fetchProductDetailBySlug(slug),
    enabled: slug.length > 0,
    staleTime: 60_000,
  });

  const wishlistQueryKey = useMemo(
    () => ['wishlist', user?.id ?? 'guest'] as const,
    [user?.id],
  );

  const { data: wishlistIds = [] } = useQuery({
    queryKey: wishlistQueryKey,
    queryFn: () => fetchWishlistIds(user?.id ?? null),
    staleTime: 60_000,
  });

  const isWishlisted = detail ? wishlistIds.includes(detail.product.id) : false;

  const toggleWishlistMutation = useMutation({
    mutationFn: (productId: string) =>
      toggleWishlistItem(user?.id ?? null, productId),
    onMutate: async (productId: string) => {
      await queryClient.cancelQueries({ queryKey: wishlistQueryKey });
      const previous = queryClient.getQueryData<string[]>(wishlistQueryKey) ?? [];
      const exists = previous.includes(productId);
      const next = exists
        ? previous.filter((id) => id !== productId)
        : [...previous, productId];
      queryClient.setQueryData<string[]>(wishlistQueryKey, next);
      return { previous };
    },
    onError: (_err, _id, context) => {
      if (context?.previous) {
        queryClient.setQueryData(wishlistQueryKey, context.previous);
      }
      showToast({
        title: 'Could not update wishlist',
        variant: 'error',
      });
    },
    onSuccess: (res) => {
      showToast({
        title: res.saved ? 'Saved to your wishlist' : 'Removed from wishlist',
        durationMs: 2200,
      });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: wishlistQueryKey });
    },
  });

  // Reset per-product local state when slug changes
  useEffect(() => {
    setActiveSlideIndex(0);
    setSelectedVariantId(null);
    setQuantity(1);
    setPersonalization(createInitialPersonalizationValue());
    setReviewOccasionFilter('all');
    setReviewRecipientFilter('all');
  }, [slug]);

  useEffect(() => {
    if (!detail || detail.variants.length === 0) return;
    setSelectedVariantId((current) => {
      if (current && detail.variants.some((v) => v.id === current)) {
        return current;
      }
      const firstAvailable = detail.variants.find((v) => v.isAvailable);
      return firstAvailable?.id ?? detail.variants[0]?.id ?? null;
    });
  }, [detail]);

  const slides: GallerySlide[] = useMemo(() => {
    if (!detail) return [];
    const list: GallerySlide[] = [];

    const imageMedia = detail.media.filter((m) => m.mediaType === 'image');
    for (const m of imageMedia) {
      list.push({
        id: m.id,
        kind: 'image',
        url: m.url,
        alt: m.altText ?? detail.product.title,
      });
    }

    if (list.length === 0) {
      list.push({
        id: 'placeholder-primary',
        kind: 'image',
        url: null,
        alt: detail.product.title,
      });
    }

    const videoMedia = detail.media.find((m) => m.mediaType === 'video');
    const videoUrl = detail.product.showcaseVideoUrl ?? videoMedia?.url ?? null;
    if (videoUrl) {
      list.push({
        id: 'showcase-video',
        kind: 'video',
        url: videoUrl,
        alt: `${detail.product.title} studio showcase video`,
        caption: 'Studio Showcase Reel',
      });
    }

    const packagingMedia = detail.media.find(
      (m) => m.mediaType === 'packaging_preview',
    );
    const packagingUrl =
      packagingMedia?.url ?? detail.product.giftBoxPreviewUrl ?? null;

    list.push({
      id: 'how-it-arrives',
      kind: 'packaging',
      url: packagingUrl,
      alt: `${detail.product.title} — How It Arrives Gift Packaging`,
      caption: 'How It Arrives (Gift Packaging)',
    });

    return list;
  }, [detail]);

  const scrollToSlide = (index: number) => {
    const clamped = Math.max(0, Math.min(slides.length - 1, index));
    setActiveSlideIndex(clamped);
    const scroller = galleryScrollerRef.current;
    if (scroller) {
      scroller.scrollTo({
        left: clamped * scroller.clientWidth,
        behavior: 'smooth',
      });
    }
  };

  const handleGalleryScroll = () => {
    const scroller = galleryScrollerRef.current;
    if (!scroller || scroller.clientWidth === 0) return;
    const index = Math.round(scroller.scrollLeft / scroller.clientWidth);
    if (index !== activeSlideIndex && index >= 0 && index < slides.length) {
      setActiveSlideIndex(index);
    }
  };

  const selectedVariant = useMemo(() => {
    if (!detail) return undefined;
    return (
      detail.variants.find((v) => v.id === selectedVariantId) ??
      detail.variants[0]
    );
  }, [detail, selectedVariantId]);

  const availability = getAvailabilityDisplay(selectedVariant);

  const unitWithPersonalization =
    (selectedVariant?.price ?? 0) +
    personalization.engravingFee +
    personalization.addonTotal;
  const lineRunningTotal = unitWithPersonalization * quantity;

  const enquirySnapshotItems = useMemo<EnquirySnapshotItem[]>(() => {
    if (!detail || !selectedVariant) return [];
    const primaryImage =
      detail.media.find((m) => m.mediaType === 'image' && m.isPrimary) ??
      detail.media.find((m) => m.mediaType === 'image');

    const hasCustomFields = personalization.engravingText.trim().length > 0;
    const hasPersonalizationData =
      hasCustomFields ||
      personalization.recipientName.trim().length > 0 ||
      personalization.senderName.trim().length > 0 ||
      personalization.giftMessage.trim().length > 0 ||
      personalization.selectedAddons.length > 0 ||
      personalization.qrVideoEnabled;

    return [
      {
        product_id: detail.product.id,
        product_title: detail.product.title,
        variant_id: selectedVariant.id,
        variant_label: selectedVariant.label,
        quantity,
        unit_price: unitWithPersonalization,
        image_url: primaryImage?.url ?? null,
        personalization: hasPersonalizationData
          ? {
              recipient_name: personalization.recipientName.trim() || null,
              sender_name: personalization.senderName.trim() || null,
              gift_message: personalization.giftMessage.trim() || null,
              addon_titles: personalization.selectedAddons.map((a) => a.title),
              qr_video_enabled: personalization.qrVideoEnabled,
              custom_fields: hasCustomFields
                ? { engraving_text: personalization.engravingText.trim() }
                : null,
            }
          : null,
      },
    ];
  }, [detail, selectedVariant, quantity, unitWithPersonalization, personalization]);
  const projectedBagTotal = bagSubtotal + lineRunningTotal;
  const remainingForFreeShipping = Math.max(
    0,
    FREE_SHIPPING_THRESHOLD_INR - projectedBagTotal,
  );
  const freeShippingProgressPct = Math.min(
    100,
    Math.round((projectedBagTotal / FREE_SHIPPING_THRESHOLD_INR) * 100),
  );

  const reviewFilterOptions = useMemo(() => {
    if (!detail) return { occasions: [], recipients: [] };
    const occasions = Array.from(
      new Set(
        detail.reviews
          .map((r) => r.occasionTag)
          .filter((tag): tag is string => Boolean(tag && tag.trim())),
      ),
    );
    const recipients = Array.from(
      new Set(
        detail.reviews
          .map((r) => r.recipientTag)
          .filter((tag): tag is string => Boolean(tag && tag.trim())),
      ),
    );
    return { occasions, recipients };
  }, [detail]);

  const filteredReviews = useMemo(() => {
    if (!detail) return [];
    return detail.reviews.filter((review) => {
      if (
        reviewOccasionFilter !== 'all' &&
        review.occasionTag !== reviewOccasionFilter
      ) {
        return false;
      }
      if (
        reviewRecipientFilter !== 'all' &&
        review.recipientTag !== reviewRecipientFilter
      ) {
        return false;
      }
      return true;
    });
  }, [detail, reviewOccasionFilter, reviewRecipientFilter]);

  const handleAddToBag = () => {
    if (!detail || !selectedVariant || !availability.canOrder) return;

    const primaryImage =
      detail.media.find((m) => m.mediaType === 'image' && m.isPrimary) ??
      detail.media.find((m) => m.mediaType === 'image');

    const hasCustomFields = personalization.engravingText.trim().length > 0;
    const hasPersonalizationData =
      hasCustomFields ||
      personalization.recipientName.trim().length > 0 ||
      personalization.senderName.trim().length > 0 ||
      personalization.giftMessage.trim().length > 0 ||
      Boolean(personalization.photoStoragePath) ||
      personalization.selectedAddons.length > 0;

    addDraftItem({
      item_type: 'standard',
      product_id: detail.product.id,
      product_title: detail.product.title,
      product_slug: detail.product.slug,
      variant_id: selectedVariant.id,
      variant_label: selectedVariant.label,
      unit_price: selectedVariant.price + personalization.engravingFee,
      quantity,
      image_url: primaryImage?.url ?? null,
      personalization: hasPersonalizationData
        ? {
            recipient_name: personalization.recipientName.trim() || undefined,
            sender_name: personalization.senderName.trim() || undefined,
            gift_message: personalization.giftMessage.trim() || undefined,
            photo_storage_path: personalization.photoStoragePath,
            photo_signed_url: personalization.photoSignedUrl,
            addon_ids: personalization.selectedAddons.map((a) => a.id),
            addon_titles: personalization.selectedAddons.map((a) => a.title),
            addon_total: personalization.addonTotal,
            qr_video_enabled: personalization.qrVideoEnabled,
            custom_fields: hasCustomFields
              ? { engraving_text: personalization.engravingText.trim() }
              : undefined,
          }
        : undefined,
    });
  };

  if (isLoading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="lg:col-span-6 space-y-3">
            <Skeleton className="aspect-[4/5] w-full" />
            <div className="grid grid-cols-4 gap-2">
              <Skeleton className="aspect-[4/5] w-full" />
              <Skeleton className="aspect-[4/5] w-full" />
              <Skeleton className="aspect-[4/5] w-full" />
              <Skeleton className="aspect-[4/5] w-full" />
            </div>
          </div>
          <div className="lg:col-span-6 space-y-4">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-10 w-3/4" />
            <Skeleton className="h-8 w-40" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-52 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="mx-auto flex min-h-[60dvh] max-w-2xl items-center justify-center px-4 py-12">
        <div className="w-full rounded-sm border border-hairline bg-surface p-8 text-center space-y-4">
          <h1 className="font-serif text-2xl font-medium text-ink">
            Unable to load this gift right now
          </h1>
          <p className="text-sm text-muted">
            We could not reach the catalog service. Please check your connection and try again.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button variant="primary" onClick={() => void refetch()}>
              Retry
            </Button>
            <Link to="/shop">
              <Button variant="secondary">Back to Catalog</Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="mx-auto flex min-h-[60dvh] max-w-2xl items-center justify-center px-4 py-12">
        <div className="w-full rounded-sm border border-hairline bg-surface p-8 text-center space-y-4">
          <Gift className="mx-auto h-10 w-10 text-brand" aria-hidden="true" />
          <h1 className="font-serif text-2xl font-medium text-ink">
            This keepsake could not be found
          </h1>
          <p className="text-sm text-muted">
            The gift may have moved or is not currently active. Explore our curated collections or launch the 5-step Gift Finder.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link to="/shop">
              <Button variant="primary">Browse All Gifts</Button>
            </Link>
            <Link to="/gift-finder">
              <Button variant="secondary">Launch Gift Finder</Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { product, category, variants, tags, addons, reviews, ratingSummary } =
    detail;

  const dimensionsEntries = Object.entries(product.dimensionsCare).filter(
    ([, val]) => val !== null && val !== undefined && String(val).trim().length > 0,
  );

  const hasDiscount =
    selectedVariant?.compareAtPrice !== null &&
    selectedVariant?.compareAtPrice !== undefined &&
    selectedVariant.compareAtPrice > selectedVariant.price;

  const savingsAmount =
    hasDiscount && selectedVariant?.compareAtPrice
      ? selectedVariant.compareAtPrice - selectedVariant.price
      : 0;

  const siteUrl = publicEnv.VITE_SITE_URL || DEFAULT_SITE_URL;
  const seoImages = detail.media
    .filter((m) => m.mediaType === 'image' && Boolean(m.url))
    .map((m) => m.url);
  const pdpJsonLd = [
    buildBreadcrumbJsonLd([
      { name: 'Home', url: `${siteUrl}/` },
      { name: 'Shop', url: `${siteUrl}/shop` },
      ...(category
        ? [{ name: category.name, url: `${siteUrl}/shop?category=${category.slug}` }]
        : []),
      { name: product.title, url: `${siteUrl}/products/${product.slug}` },
    ]),
    buildProductJsonLd({
      siteUrl,
      slug: product.slug,
      name: product.seoTitle || product.title,
      description:
        product.seoDescription ||
        product.shortDescription ||
        `${product.title} curated gift from Giftology.`,
      imageUrls: seoImages,
      sku: selectedVariant?.sku ?? null,
      priceInr: selectedVariant?.price ?? 0,
      isAvailable: availability.canOrder,
      ratingValue: ratingSummary.count > 0 ? ratingSummary.average : null,
      reviewCount: ratingSummary.count,
    }),
  ];

  return (
    <div className="min-h-dvh-safe bg-canvas text-ink pb-28 lg:pb-14">
      <SeoHead
        title={`${product.seoTitle || product.title} — Giftology`}
        description={
          product.seoDescription ||
          product.shortDescription ||
          `${product.title} — personalized Indian gift crafted to order with keepsake packaging.`
        }
        pathname={`/products/${product.slug}`}
        ogType="product"
        imageUrl={seoImages[0]}
        jsonLd={pdpJsonLd}
      />
      {/* Breadcrumb Bar */}
      <div className="border-b border-hairline bg-surface/60">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-2 text-xs text-muted overflow-x-auto whitespace-nowrap"
          >
            <Link
              to="/shop"
              className="inline-flex min-h-[36px] items-center gap-1 font-medium text-ink hover:text-brand"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Catalog</span>
            </Link>
            {category && (
              <>
                <span aria-hidden="true">/</span>
                <Link
                  to={`/shop?category=${category.slug}`}
                  className="hover:text-ink"
                >
                  {category.name}
                </Link>
              </>
            )}
            <span aria-hidden="true">/</span>
            <span className="truncate text-ink/80">{product.title}</span>
          </nav>

          <button
            type="button"
            onClick={() => toggleWishlistMutation.mutate(product.id)}
            aria-pressed={isWishlisted}
            aria-label={
              isWishlisted ? 'Remove from wishlist' : 'Save gift to wishlist'
            }
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-sm border border-hairline bg-surface px-3 text-xs font-medium text-ink hover:bg-subtle"
          >
            <Heart
              className={[
                'h-4 w-4',
                isWishlisted ? 'fill-brand text-brand' : 'text-ink',
              ].join(' ')}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">
              {isWishlisted ? 'Saved' : 'Save'}
            </span>
          </button>
        </div>
      </div>

      {/* Main Split PDP */}
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
          {/* Left: Scroll-Snap Media Gallery */}
          <div className="lg:col-span-6 lg:sticky lg:top-[84px] space-y-3">
            <div className="relative overflow-hidden rounded-sm border border-hairline bg-subtle">
              <div
                ref={galleryScrollerRef}
                onScroll={handleGalleryScroll}
                className="flex snap-x snap-mandatory overflow-x-auto scroll-smooth no-scrollbar"
                role="region"
                aria-label="Product media gallery"
              >
                {slides.map((slide, slideIdx) => (
                  <div
                    key={slide.id}
                    className="relative aspect-[4/5] w-full shrink-0 snap-center bg-subtle"
                  >
                    {slide.kind === 'video' && slide.url ? (
                      <div className="relative h-full w-full bg-ink">
                        <video
                          src={slide.url}
                          autoPlay
                          muted={isVideoMuted}
                          loop
                          playsInline
                          className="h-full w-full object-cover"
                        />
                        <div className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-2">
                          <Badge variant="default">
                            <Play className="h-3 w-3 text-brand" aria-hidden="true" />
                            <span>Studio Showcase</span>
                          </Badge>
                          <button
                            type="button"
                            onClick={() => setIsVideoMuted((m) => !m)}
                            aria-label={isVideoMuted ? 'Unmute video' : 'Mute video'}
                            className="flex h-11 w-11 items-center justify-center rounded-full bg-surface/90 text-ink backdrop-blur-sm hover:bg-surface"
                          >
                            {isVideoMuted ? (
                              <VolumeX className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Volume2 className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>
                    ) : slide.kind === 'packaging' ? (
                      <div className="relative flex h-full w-full flex-col justify-between bg-[#F3ECE2]">
                        {slide.url ? (
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxImageUrl(
                                toResponsiveSupabaseImageUrl(slide.url!, 1200),
                              )
                            }
                            className="group relative h-full w-full text-left focus-visible:outline-none"
                            aria-label="Zoom gift packaging preview"
                          >
                            <img
                              src={toResponsiveSupabaseImageUrl(slide.url, 900)}
                              srcSet={buildResponsiveImageSrcSet(slide.url, [600, 900, 1200])}
                              sizes="(max-width: 1024px) 100vw, 50vw"
                              alt={slide.alt}
                              className="h-full w-full object-cover"
                            />
                            <span className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-sm border border-hairline bg-surface/90 px-2.5 py-1.5 text-xs font-medium text-ink">
                              <ZoomIn className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                              <span>Zoom</span>
                            </span>
                          </button>
                        ) : (
                          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center space-y-4">
                            <div className="flex h-16 w-16 items-center justify-center rounded-full border border-hairline bg-surface text-brand">
                              <PackageOpen className="h-8 w-8" aria-hidden="true" />
                            </div>
                            <div className="max-w-sm space-y-1.5">
                              <p className="text-xs font-semibold uppercase tracking-widest text-brand">
                                Unboxing Promise
                              </p>
                              <h3 className="font-serif text-2xl font-medium text-ink">
                                How Your Gift Arrives
                              </h3>
                              <p className="text-sm text-muted">
                                Presented ready-to-hand-over with zero price tags inside when marked as a gift.
                              </p>
                            </div>
                          </div>
                        )}

                        <div className="border-t border-hairline bg-surface/95 p-4 backdrop-blur-sm">
                          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-brand">
                            How It Arrives (Gift Packaging)
                          </p>
                          <div className="grid grid-cols-2 gap-2 text-xs text-ink">
                            <span className="inline-flex items-center gap-1.5">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-trust" aria-hidden="true" />
                              <span>Rigid Keepsake Box</span>
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-trust" aria-hidden="true" />
                              <span>Protective Linen Cushion</span>
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-trust" aria-hidden="true" />
                              <span>Signature Ribbon Wrap</span>
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-trust" aria-hidden="true" />
                              <span>Archival Note Card</span>
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : slide.url ? (
                      <button
                        type="button"
                        onClick={() =>
                          setLightboxImageUrl(
                            toResponsiveSupabaseImageUrl(slide.url!, 1200),
                          )
                        }
                        aria-label={`Zoom ${slide.alt}`}
                        className="group relative h-full w-full focus-visible:outline-none"
                      >
                        <img
                          src={toResponsiveSupabaseImageUrl(slide.url, 900)}
                          srcSet={buildResponsiveImageSrcSet(slide.url, [600, 900, 1200])}
                          sizes="(max-width: 1024px) 100vw, 50vw"
                          alt={slide.alt}
                          fetchPriority={slideIdx === 0 ? 'high' : 'auto'}
                          loading={slideIdx === 0 ? 'eager' : 'lazy'}
                          decoding="async"
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-sm border border-hairline bg-surface/90 px-2.5 py-1.5 text-xs font-medium text-ink opacity-90 transition-opacity group-hover:opacity-100">
                          <ZoomIn className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                          <span>Zoom</span>
                        </span>
                      </button>
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center text-muted">
                        <Gift className="h-12 w-12 text-brand/60" aria-hidden="true" />
                        <p className="font-serif text-lg text-ink">{product.title}</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {slides.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => scrollToSlide(activeSlideIndex - 1)}
                    disabled={activeSlideIndex === 0}
                    aria-label="Previous slide"
                    className="absolute left-2 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full border border-hairline bg-surface/90 text-ink backdrop-blur-sm transition-opacity hover:bg-surface disabled:opacity-30"
                  >
                    <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollToSlide(activeSlideIndex + 1)}
                    disabled={activeSlideIndex >= slides.length - 1}
                    aria-label="Next slide"
                    className="absolute right-2 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full border border-hairline bg-surface/90 text-ink backdrop-blur-sm transition-opacity hover:bg-surface disabled:opacity-30"
                  >
                    <ChevronRight className="h-5 w-5" aria-hidden="true" />
                  </button>
                  <div className="pointer-events-none absolute left-3 top-3 rounded-sm border border-hairline bg-surface/90 px-2.5 py-1 text-xs font-medium text-ink tabular-nums">
                    {activeSlideIndex + 1} / {slides.length}
                  </div>
                </>
              )}
            </div>

            {/* Slide Thumbnails */}
            {slides.length > 1 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {slides.map((slide, idx) => {
                  const isActive = idx === activeSlideIndex;
                  return (
                    <button
                      key={slide.id}
                      type="button"
                      onClick={() => scrollToSlide(idx)}
                      aria-label={
                        slide.caption ?? `View slide ${idx + 1}`
                      }
                      className={[
                        'relative h-20 w-16 shrink-0 overflow-hidden rounded-sm border transition-all',
                        isActive
                          ? 'border-brand ring-1 ring-brand'
                          : 'border-hairline opacity-75 hover:opacity-100',
                      ].join(' ')}
                    >
                      {slide.kind === 'video' ? (
                        <div className="flex h-full w-full flex-col items-center justify-center bg-ink text-surface text-[10px] gap-1">
                          <Play className="h-4 w-4" aria-hidden="true" />
                          <span>Reel</span>
                        </div>
                      ) : slide.url ? (
                        <img
                          src={toResponsiveSupabaseImageUrl(slide.url, 200)}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center bg-subtle px-1 text-center text-[10px] font-medium text-ink">
                          <PackageOpen className="h-4 w-4 text-brand mb-0.5" aria-hidden="true" />
                          <span>Box</span>
                        </div>
                      )}
                      {slide.kind === 'packaging' && (
                        <span className="absolute inset-x-0 bottom-0 bg-ink/80 py-0.5 text-center text-[9px] font-medium text-surface">
                          Arrives
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Commercial Summary & Personalization Studio */}
          <div className="lg:col-span-6 space-y-6">
            {/* Title, Tags & Reviews */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {product.isPersonalizable && (
                  <Badge variant="brand">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Personalizable</span>
                  </Badge>
                )}
                {product.isHamperEligible && (
                  <Link to="/hampers/build">
                    <Badge variant="subtle">Hamper Eligible · Build Custom Box</Badge>
                  </Link>
                )}
                {tags.slice(0, 3).map((tag) => (
                  <Badge key={tag.id} variant="subtle">
                    {tag.label}
                  </Badge>
                ))}
              </div>

              <h1 className="font-serif text-3xl font-medium leading-tight tracking-tight text-ink sm:text-4xl">
                {product.title}
              </h1>

              {product.shortDescription && (
                <p className="text-sm sm:text-base leading-relaxed text-muted">
                  {product.shortDescription}
                </p>
              )}

              {ratingSummary.count > 0 && ratingSummary.average !== null && (
                <a
                  href="#verified-reviews"
                  className="inline-flex min-h-[36px] items-center gap-2 text-sm text-ink hover:text-brand"
                >
                  <span className="inline-flex items-center gap-1 font-semibold tabular-nums">
                    <Star
                      className="h-4 w-4 fill-brand text-brand"
                      aria-hidden="true"
                    />
                    {ratingSummary.average.toFixed(1)}
                  </span>
                  <span className="text-muted underline underline-offset-4 tabular-nums">
                    {ratingSummary.count}{' '}
                    {ratingSummary.count === 1 ? 'verified review' : 'verified reviews'}
                  </span>
                </a>
              )}
            </div>

            {/* Pricing, Availability Policy & Free Shipping Bar */}
            <div className="rounded-sm border border-hairline bg-surface p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <div className="flex flex-wrap items-baseline gap-2.5">
                  <span className="text-2xl sm:text-3xl font-semibold text-ink tabular-nums">
                    {formatINR(unitWithPersonalization)}
                  </span>
                  {hasDiscount && selectedVariant?.compareAtPrice && (
                    <>
                      <span className="text-sm text-muted line-through tabular-nums">
                        {formatINR(selectedVariant.compareAtPrice)}
                      </span>
                      <Badge variant="brand" className="tabular-nums">
                        Save {formatINR(savingsAmount)}
                      </Badge>
                    </>
                  )}
                </div>

                {/* Always-Available Stock Policy Badge */}
                <Badge variant={availability.tone}>
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{availability.label}</span>
                </Badge>
              </div>

              {(personalization.addonTotal > 0 || personalization.engravingFee > 0) && (
                <p className="text-xs text-muted tabular-nums">
                  Base {formatINR(selectedVariant?.price ?? 0)}
                  {personalization.engravingFee > 0
                    ? ` + Engraving ${formatINR(personalization.engravingFee)}`
                    : ''}
                  {personalization.addonTotal > 0
                    ? ` + Gift Add-Ons ${formatINR(personalization.addonTotal)}`
                    : ''}
                </p>
              )}

              {/* Free Shipping Threshold Progress Bar */}
              <div className="space-y-1.5 border-t border-hairline pt-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                    <Truck className="h-3.5 w-3.5 text-trust" aria-hidden="true" />
                    {remainingForFreeShipping === 0 ? (
                      <span className="text-trust">
                        Qualifies for Complimentary Gift-Boxed Shipping
                      </span>
                    ) : (
                      <span>
                        Add <strong className="tabular-nums">{formatINR(remainingForFreeShipping)}</strong> more for Free Shipping (₹999+)
                      </span>
                    )}
                  </span>
                  <span className="text-muted tabular-nums">
                    {freeShippingProgressPct}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                  <div
                    className="h-full bg-trust transition-all duration-300 ease-editorial"
                    style={{ width: `${freeShippingProgressPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Variant Selector */}
            {variants.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold uppercase tracking-wider text-muted">
                    Option / Finish
                  </span>
                  {selectedVariant && (
                    <span className="font-medium text-ink">
                      {selectedVariant.label}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {variants.map((variant) => {
                    const isSelected = variant.id === selectedVariant?.id;
                    const variantStatus = getAvailabilityDisplay(variant);
                    return (
                      <button
                        key={variant.id}
                        type="button"
                        onClick={() => setSelectedVariantId(variant.id)}
                        className={[
                          'min-h-[44px] rounded-sm border px-3.5 py-2 text-sm font-medium transition-colors',
                          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                          isSelected
                            ? 'border-brand bg-[#F8ECE8] text-brand'
                            : 'border-hairline bg-surface text-ink hover:bg-subtle',
                          !variantStatus.canOrder ? 'opacity-60' : '',
                        ].join(' ')}
                      >
                        <span>{variant.label}</span>
                        <span className="ml-2 text-xs opacity-80 tabular-nums">
                          {formatINR(variant.price)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Pincode Delivery Estimator & Cutoff Clock */}
            <div className="rounded-sm border border-hairline bg-surface p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-ink">
                  <MapPin className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                  <span>
                    Delivering to <strong className="tabular-nums">{pincode}</strong> ({sla.cityHint})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={openSwitcher}
                  className="min-h-[44px] px-2 text-xs font-semibold text-brand hover:underline"
                >
                  Change Pincode
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={sla.tier === 'standard_express' ? 'subtle' : 'trust'}>
                  {sla.tierLabel}
                </Badge>
                <span className="text-xs font-medium text-ink">
                  {computeEstimatedArrivalLabel(
                    product.deliverySlaDays,
                    product.sameDayEligible,
                    sla.tier,
                  )}
                </span>
              </div>

              <p className="inline-flex items-center gap-1.5 text-xs text-muted tabular-nums">
                <Clock className="h-3.5 w-3.5 shrink-0 text-trust" aria-hidden="true" />
                <span>{sla.cutoffHeadline}</span>
              </p>
            </div>

            {/* Inline Personalization Studio */}
            <PersonalizationStudio
              productSlug={product.slug}
              isPersonalizable={product.isPersonalizable}
              rawSchema={product.personalizationSchema}
              addons={addons}
              value={personalization}
              onChange={setPersonalization}
            />

            {/* Quantity & Desktop Add to Bag */}
            <div className="hidden lg:block space-y-2.5 pt-1">
              <div className="flex items-center gap-3">
                <QuantityStepper
                  value={quantity}
                  min={1}
                  max={20}
                  onChange={setQuantity}
                  label={product.title}
                  disabled={!availability.canOrder}
                />
                <Button
                  variant="primary"
                  size="lg"
                  fullWidth
                  disabled={!availability.canOrder}
                  onClick={handleAddToBag}
                >
                  {availability.canOrder
                    ? `Add Gift to Bag · ${formatINR(lineRunningTotal)}`
                    : availability.label}
                </Button>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                fullWidth
                disabled={!selectedVariant}
                onClick={() => setIsEnquiryOpen(true)}
              >
                <MessageCircle className="h-4 w-4 text-trust" aria-hidden="true" />
                <span>Enquire on WhatsApp</span>
              </Button>
            </div>

            {/* Concierge Support Escalation */}
            <div className="rounded-sm border border-hairline bg-subtle/50 p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-ink">
                <MessageSquareHeart
                  className="h-4 w-4 shrink-0 text-brand"
                  aria-hidden="true"
                />
                <span>
                  Need bulk quantities or special customization?
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  openSupport({
                    productId: product.id,
                    productTitle: product.title,
                    variantLabel: selectedVariant?.label,
                  })
                }
                className="min-h-[44px] rounded-sm border border-hairline bg-surface px-3 text-xs font-semibold text-brand hover:bg-subtle"
              >
                Ask our team
              </button>
            </div>

            {/* Technical Specifications & Details Accordions */}
            <div className="divide-y divide-hairline rounded-sm border border-hairline bg-surface">
              {/* Highlights & Craftsmanship */}
              <div>
                <button
                  type="button"
                  onClick={() =>
                    setOpenAccordion((prev) =>
                      prev === 'details' ? null : 'details',
                    )
                  }
                  aria-expanded={openAccordion === 'details'}
                  className="flex min-h-[52px] w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-ink hover:bg-subtle/40"
                >
                  <span>Craftsmanship &amp; Highlights</span>
                  {openAccordion === 'details' ? (
                    <ChevronUp className="h-4 w-4 text-muted" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-muted" aria-hidden="true" />
                  )}
                </button>
                {openAccordion === 'details' && (
                  <div className="space-y-3 border-t border-hairline px-4 py-4 text-sm text-muted">
                    {product.longDescription && (
                      <p className="leading-relaxed text-ink/90">
                        {product.longDescription}
                      </p>
                    )}
                    {product.bulletPoints.length > 0 && (
                      <ul className="list-disc space-y-1.5 pl-5">
                        {product.bulletPoints.map((point) => (
                          <li key={point}>{point}</li>
                        ))}
                      </ul>
                    )}
                    {!product.longDescription &&
                      product.bulletPoints.length === 0 && (
                        <p>
                          Thoughtfully inspected and hand-packed in our Mumbai gifting studio before dispatch.
                        </p>
                      )}
                  </div>
                )}
              </div>

              {/* Dimensions, Materials & Care */}
              <div>
                <button
                  type="button"
                  onClick={() =>
                    setOpenAccordion((prev) =>
                      prev === 'dimensions' ? null : 'dimensions',
                    )
                  }
                  aria-expanded={openAccordion === 'dimensions'}
                  className="flex min-h-[52px] w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-ink hover:bg-subtle/40"
                >
                  <span>Materials, Dimensions &amp; Care</span>
                  {openAccordion === 'dimensions' ? (
                    <ChevronUp className="h-4 w-4 text-muted" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-muted" aria-hidden="true" />
                  )}
                </button>
                {openAccordion === 'dimensions' && (
                  <div className="space-y-2 border-t border-hairline px-4 py-4 text-sm text-muted">
                    {dimensionsEntries.length > 0 ? (
                      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {dimensionsEntries.map(([key, val]) => (
                          <div key={key} className="space-y-0.5">
                            <dt className="text-xs font-semibold uppercase tracking-wider text-muted">
                              {formatCareKey(key)}
                            </dt>
                            <dd className="text-sm text-ink">{String(val)}</dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                    {selectedVariant?.weightGrams && (
                      <p className="text-xs text-muted tabular-nums">
                        Packaged Weight: {selectedVariant.weightGrams}g
                      </p>
                    )}
                    {dimensionsEntries.length === 0 &&
                      !selectedVariant?.weightGrams && (
                        <p>
                          Crafted from archival-grade natural materials. Wipe gently with a dry lint-free cloth and keep away from direct moisture.
                        </p>
                      )}
                  </div>
                )}
              </div>

              {/* Gift Packaging & Returns */}
              <div>
                <button
                  type="button"
                  onClick={() =>
                    setOpenAccordion((prev) =>
                      prev === 'shipping' ? null : 'shipping',
                    )
                  }
                  aria-expanded={openAccordion === 'shipping'}
                  className="flex min-h-[52px] w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-ink hover:bg-subtle/40"
                >
                  <span>Gift Packaging &amp; Care Guarantee</span>
                  {openAccordion === 'shipping' ? (
                    <ChevronUp className="h-4 w-4 text-muted" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-muted" aria-hidden="true" />
                  )}
                </button>
                {openAccordion === 'shipping' && (
                  <div className="space-y-2 border-t border-hairline px-4 py-4 text-sm leading-relaxed text-muted">
                    <p className="flex items-start gap-2">
                      <ShieldCheck
                        className="mt-0.5 h-4 w-4 shrink-0 text-trust"
                        aria-hidden="true"
                      />
                      <span>
                        Every gift ships in cushioned keepsake packaging with invoices concealed when sent directly to a recipient. Transit-damaged items are replaced immediately at zero cost.
                      </span>
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Verified Reviews Section */}
        <section
          id="verified-reviews"
          aria-label="Verified customer reviews"
          className="mt-14 border-t border-hairline pt-10 space-y-6"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-widest text-brand">
                Verified Gifting Stories
              </p>
              <h2 className="font-serif text-2xl font-medium text-ink sm:text-3xl">
                How Recipients Felt
              </h2>
            </div>

            {ratingSummary.count > 0 && ratingSummary.average !== null && (
              <div className="flex items-center gap-3 rounded-sm border border-hairline bg-surface px-4 py-2.5">
                <Star className="h-5 w-5 fill-brand text-brand" aria-hidden="true" />
                <div>
                  <p className="text-lg font-semibold text-ink tabular-nums leading-none">
                    {ratingSummary.average.toFixed(1)} / 5
                  </p>
                  <p className="text-xs text-muted tabular-nums">
                    {ratingSummary.count} verified reviews
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Occasion & Recipient Review Filters */}
          {(reviewFilterOptions.occasions.length > 0 ||
            reviewFilterOptions.recipients.length > 0) && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setReviewOccasionFilter('all');
                  setReviewRecipientFilter('all');
                }}
                className={[
                  'min-h-[36px] rounded-sm border px-3 text-xs font-medium transition-colors',
                  reviewOccasionFilter === 'all' &&
                  reviewRecipientFilter === 'all'
                    ? 'border-brand bg-[#F8ECE8] text-brand'
                    : 'border-hairline bg-surface text-ink hover:bg-subtle',
                ].join(' ')}
              >
                All Stories ({reviews.length})
              </button>

              {reviewFilterOptions.occasions.map((occ) => (
                <button
                  key={occ}
                  type="button"
                  onClick={() =>
                    setReviewOccasionFilter((prev) =>
                      prev === occ ? 'all' : occ,
                    )
                  }
                  className={[
                    'min-h-[36px] rounded-sm border px-3 text-xs font-medium transition-colors',
                    reviewOccasionFilter === occ
                      ? 'border-brand bg-[#F8ECE8] text-brand'
                      : 'border-hairline bg-surface text-ink hover:bg-subtle',
                  ].join(' ')}
                >
                  Occasion: {occ}
                </button>
              ))}

              {reviewFilterOptions.recipients.map((rec) => (
                <button
                  key={rec}
                  type="button"
                  onClick={() =>
                    setReviewRecipientFilter((prev) =>
                      prev === rec ? 'all' : rec,
                    )
                  }
                  className={[
                    'min-h-[36px] rounded-sm border px-3 text-xs font-medium transition-colors',
                    reviewRecipientFilter === rec
                      ? 'border-trust bg-[#EBF2EF] text-trust'
                      : 'border-hairline bg-surface text-ink hover:bg-subtle',
                  ].join(' ')}
                >
                  Gifted to: {rec}
                </button>
              ))}
            </div>
          )}

          {filteredReviews.length === 0 ? (
            <div className="rounded-sm border border-hairline bg-surface p-6 text-center text-sm text-muted">
              No verified gifting reviews for this filter yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filteredReviews.map((review) => (
                <article
                  key={review.id}
                  className="flex flex-col justify-between gap-3 rounded-sm border border-hairline bg-surface p-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-0.5">
                        {Array.from({ length: 5 }).map((_, starIdx) => (
                          <Star
                            key={starIdx}
                            className={[
                              'h-3.5 w-3.5',
                              starIdx < review.rating
                                ? 'fill-brand text-brand'
                                : 'text-hairline',
                            ].join(' ')}
                            aria-hidden="true"
                          />
                        ))}
                      </div>
                      {review.isVerifiedPurchase && (
                        <Badge variant="trust">Verified Purchase</Badge>
                      )}
                    </div>

                    {review.title && (
                      <h3 className="font-serif text-base font-medium text-ink">
                        {review.title}
                      </h3>
                    )}

                    {review.body && (
                      <p className="text-sm leading-relaxed text-muted">
                        {review.body}
                      </p>
                    )}

                    {review.mediaUrls.length > 0 && (
                      <div className="flex gap-2 pt-1">
                        {review.mediaUrls.slice(0, 3).map((imgUrl, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setLightboxImageUrl(imgUrl)}
                            className="h-14 w-14 overflow-hidden rounded-sm border border-hairline bg-subtle"
                          >
                            <img
                              src={toResponsiveSupabaseImageUrl(imgUrl, 200)}
                              alt="Customer review photo"
                              className="h-full w-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-hairline pt-2.5 text-[11px] text-muted">
                    {review.recipientTag && (
                      <span>Gifted to: {review.recipientTag}</span>
                    )}
                    {review.recipientTag && review.occasionTag && (
                      <span aria-hidden="true">·</span>
                    )}
                    {review.occasionTag && (
                      <span>Occasion: {review.occasionTag}</span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Mobile Sticky Bottom Bar (safe-bottom) */}
      <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-surface/95 px-4 pt-3 backdrop-blur-md lg:hidden">
        <div className="mx-auto flex max-w-2xl items-center gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
              Total ({quantity} {quantity === 1 ? 'gift' : 'gifts'})
            </p>
            <p className="text-lg font-semibold text-ink tabular-nums">
              {formatINR(lineRunningTotal)}
            </p>
          </div>
          <div className="flex flex-1 items-center justify-end gap-2">
            <QuantityStepper
              value={quantity}
              min={1}
              max={20}
              onChange={setQuantity}
              label={product.title}
              disabled={!availability.canOrder}
            />
            <Button
              variant="primary"
              size="lg"
              fullWidth
              disabled={!availability.canOrder}
              onClick={handleAddToBag}
            >
              {availability.canOrder ? 'Add Gift to Bag' : availability.label}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              disabled={!selectedVariant}
              onClick={() => setIsEnquiryOpen(true)}
              aria-label="Enquire on WhatsApp"
              className="shrink-0 px-3"
            >
              <MessageCircle className="h-4 w-4 text-trust" aria-hidden="true" />
              <span>WhatsApp</span>
            </Button>
          </div>
        </div>
      </div>

      <WhatsAppEnquiryModal
        isOpen={isEnquiryOpen}
        onClose={() => setIsEnquiryOpen(false)}
        source="product_page"
        items={enquirySnapshotItems}
        estimatedTotal={lineRunningTotal}
      />

      {/* Click-to-Zoom Lightbox Modal */}
      <Modal
        isOpen={Boolean(lightboxImageUrl)}
        onClose={() => setLightboxImageUrl(null)}
        maxWidthClass="max-w-3xl"
      >
        {lightboxImageUrl && (
          <div className="flex items-center justify-center bg-canvas p-2">
            <img
              src={lightboxImageUrl}
              alt={product.title}
              className="max-h-[75dvh] w-auto rounded-sm object-contain"
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
