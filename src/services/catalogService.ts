import { supabaseClient } from '@/services/supabaseClient';

export type CatalogSortOption = 'curated' | 'price_asc' | 'price_desc' | 'newest';

export interface CatalogFilterParams {
  occasion?: string | null;
  recipient?: string | null;
  category?: string | null;
  min_price?: number | null;
  max_price?: number | null;
  personalizable?: boolean;
  tomorrow_delivery?: boolean;
  top_rated?: boolean;
  collection_slug?: string | null;
  sort?: CatalogSortOption;
  page?: number;
  pageSize?: number;
}

export interface CatalogProductSummary {
  id: string;
  title: string;
  slug: string;
  shortDescription: string | null;
  minPrice: number;
  compareAtPrice: number | null;
  primaryImageUrl: string | null;
  packagingPreviewUrl: string | null;
  isPersonalizable: boolean;
  isFeatured: boolean;
  sameDayEligible: boolean;
  deliverySlaDays: number;
  ratingAvg: number | null;
  reviewCount: number;
  tagSlugs: string[];
  createdAt: string;
}

export interface CatalogTagOption {
  id: string;
  slug: string;
  label: string;
  groupType: 'occasion' | 'recipient';
}

export interface CatalogFacetCounts {
  under500: number;
  personalizable: number;
  tomorrowDelivery: number;
  topRated: number;
  occasions: Record<string, number>;
  recipients: Record<string, number>;
}

export interface CatalogCollectionMeta {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  editorialCopy: string | null;
  bannerUrl: string | null;
  collectionType: string;
}

export interface CatalogQueryResult {
  items: CatalogProductSummary[];
  totalCount: number;
  totalPages: number;
  page: number;
  pageSize: number;
  facetCounts: CatalogFacetCounts;
  collectionMeta: CatalogCollectionMeta | null;
  availableTags: {
    occasions: CatalogTagOption[];
    recipients: CatalogTagOption[];
  };
  isOfflineFallback: boolean;
}

export interface ProductMediaItem {
  id: string;
  url: string;
  altText: string | null;
  mediaType: 'image' | 'packaging_preview' | 'video';
  isPrimary: boolean;
  sortOrder: number;
}

export interface ProductVariantItem {
  id: string;
  label: string;
  sku: string;
  price: number;
  compareAtPrice: number | null;
  isAvailable: boolean;
  trackInventory: boolean;
  stockQuantity: number;
  reservedQuantity: number;
  weightGrams: number | null;
  attributes: Record<string, unknown>;
}

export interface ProductGiftTagItem {
  id: string;
  slug: string;
  label: string;
  groupType: string;
  relevanceWeight: number;
}

export interface GiftAddonItem {
  id: string;
  type: 'wrap' | 'greeting_card' | 'qr_video_card' | 'ribbon';
  title: string;
  description: string | null;
  previewUrl: string | null;
  price: number;
  configurationSchema: Record<string, unknown>;
}

export interface ProductReviewItem {
  id: string;
  rating: number;
  title: string | null;
  body: string | null;
  isVerifiedPurchase: boolean;
  recipientTag: string | null;
  occasionTag: string | null;
  mediaUrls: string[];
  createdAt: string;
}

export interface ProductDetailData {
  product: {
    id: string;
    categoryId: string | null;
    subcategoryId: string | null;
    title: string;
    slug: string;
    shortDescription: string | null;
    longDescription: string | null;
    bulletPoints: string[];
    isFeatured: boolean;
    isPersonalizable: boolean;
    personalizationSchema: Record<string, unknown>;
    deliverySlaDays: number;
    sameDayEligible: boolean;
    isHamperEligible: boolean;
    giftBoxPreviewUrl: string | null;
    showcaseVideoUrl: string | null;
    dimensionsCare: Record<string, unknown>;
    seoTitle: string | null;
    seoDescription: string | null;
  };
  category: {
    id: string;
    name: string;
    slug: string;
  } | null;
  media: ProductMediaItem[];
  variants: ProductVariantItem[];
  tags: ProductGiftTagItem[];
  addons: GiftAddonItem[];
  reviews: ProductReviewItem[];
  ratingSummary: {
    average: number | null;
    count: number;
    breakdown: Record<1 | 2 | 3 | 4 | 5, number>;
  };
}

/**
 * Transforms Supabase Storage public object URLs into responsive WebP image
 * transformation URLs. Non-Supabase or relative URLs are returned unchanged.
 */
export function toResponsiveSupabaseImageUrl(url: string, width: number): string {
  const trimmed = url.trim();
  if (!trimmed) return '';

  const safeWidth = Math.max(100, Math.min(2400, Math.round(width)));
  const publicPrefix = '/storage/v1/object/public/';
  const renderPrefix = '/storage/v1/render/image/public/';

  if (!trimmed.includes(publicPrefix) && !trimmed.includes(renderPrefix)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.pathname.includes(publicPrefix)) {
      parsed.pathname = parsed.pathname.replace(publicPrefix, renderPrefix);
    }
    parsed.searchParams.set('width', String(safeWidth));
    parsed.searchParams.set('format', 'webp');
    parsed.searchParams.set('quality', '80');
    return parsed.toString();
  } catch {
    const transformed = trimmed.includes(publicPrefix)
      ? trimmed.replace(publicPrefix, renderPrefix)
      : trimmed;
    const separator = transformed.includes('?') ? '&' : '?';
    return `${transformed}${separator}width=${safeWidth}&format=webp&quality=80`;
  }
}

export function buildResponsiveImageSrcSet(
  url: string,
  widths: number[] = [400, 640, 800],
): string | undefined {
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  const isSupabaseStorage =
    trimmed.includes('/storage/v1/object/public/') ||
    trimmed.includes('/storage/v1/render/image/public/');
  if (!isSupabaseStorage) return undefined;

  return widths
    .map((width) => `${toResponsiveSupabaseImageUrl(trimmed, width)} ${width}w`)
    .join(', ');
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function parseStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((entry): entry is string => typeof entry === 'string')
      .map((entry) => entry.trim())
      .filter(Boolean);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) {
          return parsed
            .filter((entry): entry is string => typeof entry === 'string')
            .map((entry) => entry.trim())
            .filter(Boolean);
        }
      } catch {
        return [];
      }
    }
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      return trimmed
        .slice(1, -1)
        .split(',')
        .map((item) => item.replace(/^"|"$/g, '').trim())
        .filter(Boolean);
    }
    return [trimmed];
  }
  return [];
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function toNullableFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function isVariantOrderable(variant: {
  is_available: boolean;
  track_inventory: boolean;
  stock_quantity: number;
  reserved_quantity: number;
}): boolean {
  if (!variant.is_available) return false;
  if (!variant.track_inventory) return true;
  return variant.stock_quantity - variant.reserved_quantity > 0;
}

function matchesFilters(
  item: CatalogProductSummary,
  filters: CatalogFilterParams,
  excludeKey?:
    | 'under500'
    | 'personalizable'
    | 'tomorrow_delivery'
    | 'top_rated'
    | 'occasion'
    | 'recipient',
): boolean {
  if (excludeKey !== 'occasion' && filters.occasion) {
    if (!item.tagSlugs.includes(filters.occasion)) return false;
  }
  if (excludeKey !== 'recipient' && filters.recipient) {
    if (!item.tagSlugs.includes(filters.recipient)) return false;
  }
  if (excludeKey !== 'under500') {
    if (
      typeof filters.min_price === 'number' &&
      Number.isFinite(filters.min_price) &&
      item.minPrice < filters.min_price
    ) {
      return false;
    }
    if (
      typeof filters.max_price === 'number' &&
      Number.isFinite(filters.max_price) &&
      item.minPrice > filters.max_price
    ) {
      return false;
    }
  }
  if (excludeKey !== 'personalizable' && filters.personalizable) {
    if (!item.isPersonalizable) return false;
  }
  if (excludeKey !== 'tomorrow_delivery' && filters.tomorrow_delivery) {
    if (!item.sameDayEligible && item.deliverySlaDays > 1) return false;
  }
  if (excludeKey !== 'top_rated' && filters.top_rated) {
    if (item.ratingAvg === null || item.ratingAvg < 4.5 || item.reviewCount === 0) {
      return false;
    }
  }
  return true;
}

function emptyFacetCounts(): CatalogFacetCounts {
  return {
    under500: 0,
    personalizable: 0,
    tomorrowDelivery: 0,
    topRated: 0,
    occasions: {},
    recipients: {},
  };
}

/**
 * Fetches active products from Supabase with faceted filtering, pre-flight
 * facet counts, collection scoping, sorting, and pagination.
 */
export async function fetchCatalogProducts(
  filters: CatalogFilterParams = {},
): Promise<CatalogQueryResult> {
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(48, Math.max(1, Math.floor(filters.pageSize ?? 12)));
  const sort: CatalogSortOption = filters.sort ?? 'curated';

  try {
    let collectionMeta: CatalogCollectionMeta | null = null;
    let collectionProductOrder = new Map<string, number>();
    let scopedProductIds: string[] | null = null;

    if (filters.collection_slug) {
      const { data: collectionRow, error: collectionErr } = await supabaseClient
        .from('collections')
        .select('id, slug, title, subtitle, editorial_copy, banner_url, collection_type')
        .eq('slug', filters.collection_slug)
        .eq('is_active', true)
        .maybeSingle();

      if (collectionErr) {
        return {
          items: [],
          totalCount: 0,
          totalPages: 1,
          page,
          pageSize,
          facetCounts: emptyFacetCounts(),
          collectionMeta: null,
          availableTags: { occasions: [], recipients: [] },
          isOfflineFallback: true,
        };
      }

      if (!collectionRow) {
        return {
          items: [],
          totalCount: 0,
          totalPages: 1,
          page,
          pageSize,
          facetCounts: emptyFacetCounts(),
          collectionMeta: null,
          availableTags: { occasions: [], recipients: [] },
          isOfflineFallback: false,
        };
      }

      collectionMeta = {
        id: collectionRow.id,
        slug: collectionRow.slug,
        title: collectionRow.title,
        subtitle: collectionRow.subtitle,
        editorialCopy: collectionRow.editorial_copy,
        bannerUrl: collectionRow.banner_url,
        collectionType: collectionRow.collection_type,
      };

      const { data: cpRows, error: cpErr } = await supabaseClient
        .from('collection_products')
        .select('product_id, sort_order')
        .eq('collection_id', collectionRow.id)
        .order('sort_order', { ascending: true });

      if (cpErr) {
        return {
          items: [],
          totalCount: 0,
          totalPages: 1,
          page,
          pageSize,
          facetCounts: emptyFacetCounts(),
          collectionMeta,
          availableTags: { occasions: [], recipients: [] },
          isOfflineFallback: true,
        };
      }

      scopedProductIds = (cpRows ?? []).map((row) => row.product_id);
      collectionProductOrder = new Map(
        (cpRows ?? []).map((row, index) => [row.product_id, row.sort_order ?? index]),
      );

      if (scopedProductIds.length === 0) {
        return {
          items: [],
          totalCount: 0,
          totalPages: 1,
          page,
          pageSize,
          facetCounts: emptyFacetCounts(),
          collectionMeta,
          availableTags: { occasions: [], recipients: [] },
          isOfflineFallback: false,
        };
      }
    }

    let categoryIdFilter: string | null = null;
    if (filters.category) {
      const { data: categoryRow } = await supabaseClient
        .from('categories')
        .select('id')
        .eq('slug', filters.category)
        .eq('is_active', true)
        .maybeSingle();
      categoryIdFilter = categoryRow?.id ?? null;
      if (!categoryIdFilter) {
        return {
          items: [],
          totalCount: 0,
          totalPages: 1,
          page,
          pageSize,
          facetCounts: emptyFacetCounts(),
          collectionMeta,
          availableTags: { occasions: [], recipients: [] },
          isOfflineFallback: false,
        };
      }
    }

    let productsQuery = supabaseClient
      .from('products')
      .select(
        'id, title, slug, short_description, is_featured, is_personalizable, delivery_sla_days, same_day_eligible, gift_box_preview_url, created_at',
      )
      .eq('status', 'active');

    if (scopedProductIds) {
      productsQuery = productsQuery.in('id', scopedProductIds);
    }
    if (categoryIdFilter) {
      productsQuery = productsQuery.eq('category_id', categoryIdFilter);
    }

    const { data: productRows, error: productsError } = await productsQuery;

    if (productsError) {
      return {
        items: [],
        totalCount: 0,
        totalPages: 1,
        page,
        pageSize,
        facetCounts: emptyFacetCounts(),
        collectionMeta,
        availableTags: { occasions: [], recipients: [] },
        isOfflineFallback: true,
      };
    }

    const activeProducts = productRows ?? [];
    if (activeProducts.length === 0) {
      return {
        items: [],
        totalCount: 0,
        totalPages: 1,
        page,
        pageSize,
        facetCounts: emptyFacetCounts(),
        collectionMeta,
        availableTags: { occasions: [], recipients: [] },
        isOfflineFallback: false,
      };
    }

    const productIds = activeProducts.map((p) => p.id);

    const [variantsRes, mediaRes, tagsRes, productTagsRes, reviewsRes] = await Promise.all([
      supabaseClient
        .from('product_variants')
        .select(
          'product_id, price, compare_at_price, is_available, track_inventory, stock_quantity, reserved_quantity',
        )
        .in('product_id', productIds),
      supabaseClient
        .from('product_media')
        .select('product_id, url, media_type, is_primary, sort_order')
        .in('product_id', productIds)
        .order('is_primary', { ascending: false })
        .order('sort_order', { ascending: true }),
      supabaseClient
        .from('gift_tags')
        .select('id, slug, label, group_type, sort_order')
        .eq('is_active', true)
        .in('group_type', ['occasion', 'recipient'])
        .order('sort_order', { ascending: true }),
      supabaseClient
        .from('product_gift_tags')
        .select('product_id, tag_id')
        .in('product_id', productIds),
      supabaseClient
        .from('reviews')
        .select('product_id, rating')
        .in('product_id', productIds)
        .eq('moderation_status', 'approved'),
    ]);

    const variantsByProduct = new Map<
      string,
      Array<{
        price: number;
        compareAtPrice: number | null;
        orderable: boolean;
      }>
    >();

    for (const row of variantsRes.data ?? []) {
      const price = toFiniteNumber(row.price, 0);
      const compareAtPrice = toNullableFiniteNumber(row.compare_at_price);
      const orderable = isVariantOrderable(row);
      const list = variantsByProduct.get(row.product_id) ?? [];
      list.push({ price, compareAtPrice, orderable });
      variantsByProduct.set(row.product_id, list);
    }

    const primaryImageByProduct = new Map<string, string>();
    const packagingImageByProduct = new Map<string, string>();

    for (const row of mediaRes.data ?? []) {
      if (row.media_type === 'packaging_preview') {
        if (!packagingImageByProduct.has(row.product_id)) {
          packagingImageByProduct.set(row.product_id, row.url);
        }
      } else if (row.media_type === 'image') {
        if (!primaryImageByProduct.has(row.product_id)) {
          primaryImageByProduct.set(row.product_id, row.url);
        }
      }
    }

    const tagById = new Map<string, CatalogTagOption>();
    const occasionTags: CatalogTagOption[] = [];
    const recipientTags: CatalogTagOption[] = [];

    for (const tag of tagsRes.data ?? []) {
      if (tag.group_type !== 'occasion' && tag.group_type !== 'recipient') continue;
      const option: CatalogTagOption = {
        id: tag.id,
        slug: tag.slug,
        label: tag.label,
        groupType: tag.group_type,
      };
      tagById.set(tag.id, option);
      if (tag.group_type === 'occasion') {
        occasionTags.push(option);
      } else {
        recipientTags.push(option);
      }
    }

    const tagSlugsByProduct = new Map<string, string[]>();
    for (const link of productTagsRes.data ?? []) {
      const tag = tagById.get(link.tag_id);
      if (!tag) continue;
      const list = tagSlugsByProduct.get(link.product_id) ?? [];
      if (!list.includes(tag.slug)) {
        list.push(tag.slug);
      }
      tagSlugsByProduct.set(link.product_id, list);
    }

    const ratingBuckets = new Map<string, { sum: number; count: number }>();
    for (const review of reviewsRes.data ?? []) {
      const bucket = ratingBuckets.get(review.product_id) ?? { sum: 0, count: 0 };
      bucket.sum += review.rating;
      bucket.count += 1;
      ratingBuckets.set(review.product_id, bucket);
    }

    const summaries: CatalogProductSummary[] = [];

    for (const product of activeProducts) {
      const variants = variantsByProduct.get(product.id) ?? [];
      const orderableVariants = variants.filter((v) => v.orderable);
      const pricingPool = orderableVariants.length > 0 ? orderableVariants : variants;

      if (pricingPool.length === 0) continue;

      const sortedByPrice = [...pricingPool].sort((a, b) => a.price - b.price);
      const cheapest = sortedByPrice[0];
      if (!cheapest) continue;

      const ratingBucket = ratingBuckets.get(product.id);
      const ratingAvg =
        ratingBucket && ratingBucket.count > 0
          ? Math.round((ratingBucket.sum / ratingBucket.count) * 10) / 10
          : null;

      summaries.push({
        id: product.id,
        title: product.title,
        slug: product.slug,
        shortDescription: product.short_description,
        minPrice: cheapest.price,
        compareAtPrice:
          cheapest.compareAtPrice !== null && cheapest.compareAtPrice > cheapest.price
            ? cheapest.compareAtPrice
            : null,
        primaryImageUrl: primaryImageByProduct.get(product.id) ?? null,
        packagingPreviewUrl:
          packagingImageByProduct.get(product.id) ?? product.gift_box_preview_url ?? null,
        isPersonalizable: product.is_personalizable,
        isFeatured: product.is_featured,
        sameDayEligible: product.same_day_eligible,
        deliverySlaDays: product.delivery_sla_days,
        ratingAvg,
        reviewCount: ratingBucket?.count ?? 0,
        tagSlugs: tagSlugsByProduct.get(product.id) ?? [],
        createdAt: product.created_at,
      });
    }

    const facetCounts = emptyFacetCounts();

    for (const item of summaries) {
      if (matchesFilters(item, filters, 'under500') && item.minPrice <= 500) {
        facetCounts.under500 += 1;
      }
      if (matchesFilters(item, filters, 'personalizable') && item.isPersonalizable) {
        facetCounts.personalizable += 1;
      }
      if (
        matchesFilters(item, filters, 'tomorrow_delivery') &&
        (item.sameDayEligible || item.deliverySlaDays <= 1)
      ) {
        facetCounts.tomorrowDelivery += 1;
      }
      if (
        matchesFilters(item, filters, 'top_rated') &&
        item.ratingAvg !== null &&
        item.ratingAvg >= 4.5 &&
        item.reviewCount > 0
      ) {
        facetCounts.topRated += 1;
      }
      if (matchesFilters(item, filters, 'occasion')) {
        for (const tag of occasionTags) {
          if (item.tagSlugs.includes(tag.slug)) {
            facetCounts.occasions[tag.slug] = (facetCounts.occasions[tag.slug] ?? 0) + 1;
          }
        }
      }
      if (matchesFilters(item, filters, 'recipient')) {
        for (const tag of recipientTags) {
          if (item.tagSlugs.includes(tag.slug)) {
            facetCounts.recipients[tag.slug] = (facetCounts.recipients[tag.slug] ?? 0) + 1;
          }
        }
      }
    }

    const filtered = summaries.filter((item) => matchesFilters(item, filters));

    filtered.sort((a, b) => {
      if (sort === 'price_asc') return a.minPrice - b.minPrice;
      if (sort === 'price_desc') return b.minPrice - a.minPrice;
      if (sort === 'newest') {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      if (collectionMeta) {
        const orderA = collectionProductOrder.get(a.id) ?? Number.MAX_SAFE_INTEGER;
        const orderB = collectionProductOrder.get(b.id) ?? Number.MAX_SAFE_INTEGER;
        if (orderA !== orderB) return orderA - orderB;
      }
      if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    const totalCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const safePage = Math.min(page, totalPages);
    const startIndex = (safePage - 1) * pageSize;
    const items = filtered.slice(startIndex, startIndex + pageSize);

    return {
      items,
      totalCount,
      totalPages,
      page: safePage,
      pageSize,
      facetCounts,
      collectionMeta,
      availableTags: {
        occasions: occasionTags,
        recipients: recipientTags,
      },
      isOfflineFallback: false,
    };
  } catch {
    return {
      items: [],
      totalCount: 0,
      totalPages: 1,
      page,
      pageSize,
      facetCounts: emptyFacetCounts(),
      collectionMeta: null,
      availableTags: { occasions: [], recipients: [] },
      isOfflineFallback: true,
    };
  }
}

/**
 * Fetches full product detail by slug, joining media, variants, gift tags,
 * active gift add-ons, and approved customer reviews.
 */
export async function fetchProductDetailBySlug(
  slug: string,
): Promise<ProductDetailData | null> {
  const normalizedSlug = slug.trim();
  if (!normalizedSlug) return null;

  const { data: productRow, error: productError } = await supabaseClient
    .from('products')
    .select(
      'id, category_id, subcategory_id, title, slug, short_description, long_description, bullet_points, is_featured, is_personalizable, personalization_schema, delivery_sla_days, same_day_eligible, is_hamper_eligible, gift_box_preview_url, showcase_video_url, dimensions_care, seo_title, seo_description',
    )
    .eq('slug', normalizedSlug)
    .eq('status', 'active')
    .maybeSingle();

  if (productError) {
    throw new Error(productError.message || 'Unable to load product details');
  }

  if (!productRow) {
    return null;
  }

  const [mediaRes, variantsRes, productTagsRes, addonsRes, reviewsRes, categoryRes] =
    await Promise.all([
      supabaseClient
        .from('product_media')
        .select('id, url, alt_text, media_type, is_primary, sort_order')
        .eq('product_id', productRow.id)
        .order('is_primary', { ascending: false })
        .order('sort_order', { ascending: true }),
      supabaseClient
        .from('product_variants')
        .select(
          'id, label, sku, price, compare_at_price, is_available, track_inventory, stock_quantity, reserved_quantity, weight_grams, attributes',
        )
        .eq('product_id', productRow.id)
        .order('price', { ascending: true }),
      supabaseClient
        .from('product_gift_tags')
        .select('tag_id, relevance_weight')
        .eq('product_id', productRow.id),
      supabaseClient
        .from('gift_addons')
        .select('id, type, title, description, preview_url, price, configuration_schema')
        .eq('is_active', true)
        .order('price', { ascending: true }),
      supabaseClient
        .from('reviews')
        .select(
          'id, rating, title, body, is_verified_purchase, recipient_tag, occasion_tag, media_urls, created_at',
        )
        .eq('product_id', productRow.id)
        .eq('moderation_status', 'approved')
        .order('created_at', { ascending: false }),
      productRow.category_id
        ? supabaseClient
            .from('categories')
            .select('id, name, slug')
            .eq('id', productRow.category_id)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

  const tagIds = (productTagsRes.data ?? []).map((row) => row.tag_id);
  const weightByTagId = new Map(
    (productTagsRes.data ?? []).map((row) => [row.tag_id, row.relevance_weight]),
  );

  let tags: ProductGiftTagItem[] = [];
  if (tagIds.length > 0) {
    const { data: tagRows } = await supabaseClient
      .from('gift_tags')
      .select('id, slug, label, group_type')
      .in('id', tagIds)
      .eq('is_active', true);

    tags = (tagRows ?? []).map((row) => ({
      id: row.id,
      slug: row.slug,
      label: row.label,
      groupType: row.group_type,
      relevanceWeight: weightByTagId.get(row.id) ?? 1,
    }));
  }

  const media: ProductMediaItem[] = (mediaRes.data ?? []).map((row) => ({
    id: row.id,
    url: row.url,
    altText: row.alt_text,
    mediaType:
      row.media_type === 'packaging_preview' || row.media_type === 'video'
        ? row.media_type
        : 'image',
    isPrimary: row.is_primary,
    sortOrder: row.sort_order,
  }));

  const variants: ProductVariantItem[] = (variantsRes.data ?? []).map((row) => ({
    id: row.id,
    label: row.label,
    sku: row.sku,
    price: toFiniteNumber(row.price, 0),
    compareAtPrice: toNullableFiniteNumber(row.compare_at_price),
    isAvailable: row.is_available,
    trackInventory: row.track_inventory,
    stockQuantity: row.stock_quantity,
    reservedQuantity: row.reserved_quantity,
    weightGrams: row.weight_grams,
    attributes: asRecord(row.attributes),
  }));

  const validAddonTypes = new Set<GiftAddonItem['type']>([
    'wrap',
    'greeting_card',
    'qr_video_card',
    'ribbon',
  ]);

  const addons: GiftAddonItem[] = (addonsRes.data ?? [])
    .filter((row): row is typeof row & { type: GiftAddonItem['type'] } =>
      validAddonTypes.has(row.type as GiftAddonItem['type']),
    )
    .map((row) => ({
      id: row.id,
      type: row.type,
      title: row.title,
      description: row.description,
      previewUrl: row.preview_url,
      price: toFiniteNumber(row.price, 0),
      configurationSchema: asRecord(row.configuration_schema),
    }));

  const reviews: ProductReviewItem[] = (reviewsRes.data ?? []).map((row) => ({
    id: row.id,
    rating: row.rating,
    title: row.title,
    body: row.body,
    isVerifiedPurchase: row.is_verified_purchase,
    recipientTag: row.recipient_tag,
    occasionTag: row.occasion_tag,
    mediaUrls: parseStringArray(row.media_urls),
    createdAt: row.created_at,
  }));

  const breakdown: Record<1 | 2 | 3 | 4 | 5, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
  };
  let ratingSum = 0;
  for (const review of reviews) {
    const clamped = Math.min(5, Math.max(1, Math.round(review.rating))) as
      | 1
      | 2
      | 3
      | 4
      | 5;
    breakdown[clamped] += 1;
    ratingSum += review.rating;
  }

  return {
    product: {
      id: productRow.id,
      categoryId: productRow.category_id,
      subcategoryId: productRow.subcategory_id,
      title: productRow.title,
      slug: productRow.slug,
      shortDescription: productRow.short_description,
      longDescription: productRow.long_description,
      bulletPoints: parseStringArray(productRow.bullet_points),
      isFeatured: productRow.is_featured,
      isPersonalizable: productRow.is_personalizable,
      personalizationSchema: asRecord(productRow.personalization_schema),
      deliverySlaDays: productRow.delivery_sla_days,
      sameDayEligible: productRow.same_day_eligible,
      isHamperEligible: productRow.is_hamper_eligible,
      giftBoxPreviewUrl: productRow.gift_box_preview_url,
      showcaseVideoUrl: productRow.showcase_video_url,
      dimensionsCare: asRecord(productRow.dimensions_care),
      seoTitle: productRow.seo_title,
      seoDescription: productRow.seo_description,
    },
    category: categoryRes.data
      ? {
          id: categoryRes.data.id,
          name: categoryRes.data.name,
          slug: categoryRes.data.slug,
        }
      : null,
    media,
    variants,
    tags,
    addons,
    reviews,
    ratingSummary: {
      average:
        reviews.length > 0
          ? Math.round((ratingSum / reviews.length) * 10) / 10
          : null,
      count: reviews.length,
      breakdown,
    },
  };
}
