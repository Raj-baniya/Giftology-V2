import { supabaseClient } from '@/services/supabaseClient';

export interface HomeTagOption {
  id: string;
  slug: string;
  label: string;
  groupType: 'recipient' | 'occasion';
  sortOrder: number;
}

export interface HomeProductPreview {
  id: string;
  title: string;
  slug: string;
  minPrice: number;
  compareAtPrice: number | null;
  primaryImageUrl: string | null;
  packagingPreviewUrl: string | null;
  isPersonalizable: boolean;
  sameDayEligible: boolean;
  deliverySlaDays: number;
}

export interface HomeCollectionWithProducts {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  editorialCopy: string | null;
  bannerUrl: string | null;
  collectionType: string;
  products: HomeProductPreview[];
}

export interface HomeVerifiedReview {
  id: string;
  productId: string;
  productTitle: string | null;
  productSlug: string | null;
  rating: number;
  title: string | null;
  body: string | null;
  isVerifiedPurchase: boolean;
  recipientTag: string | null;
  occasionTag: string | null;
  mediaUrls: string[];
  createdAt: string;
}

export interface HomePagePayload {
  recipientTags: HomeTagOption[];
  occasionTags: HomeTagOption[];
  collections: HomeCollectionWithProducts[];
  featuredProducts: HomeProductPreview[];
  verifiedReviews: HomeVerifiedReview[];
  isUnseeded: boolean;
}

interface ProductRow {
  id: string;
  title: string;
  slug: string;
  short_description: string | null;
  status: string;
  is_featured: boolean;
  is_personalizable: boolean;
  delivery_sla_days: number;
  same_day_eligible: boolean;
  is_hamper_eligible: boolean;
  gift_box_preview_url: string | null;
}

interface ProductMediaRow {
  product_id: string;
  url: string;
  media_type: string;
  is_primary: boolean;
  sort_order: number;
}

interface ProductVariantRow {
  product_id: string;
  label: string;
  sku: string;
  price: number;
  compare_at_price: number | null;
  is_available: boolean;
  track_inventory: boolean;
  stock_quantity: number;
  reserved_quantity: number;
}

function parseMediaUrls(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (item): item is string => typeof item === 'string' && item.trim().length > 0,
          );
        }
      } catch {
        return [];
      }
    }
    if (trimmed.startsWith('http') || trimmed.startsWith('/')) {
      return [trimmed];
    }
  }
  return [];
}

function isVariantPurchasable(variant: ProductVariantRow): boolean {
  if (!variant.is_available) return false;
  if (!variant.track_inventory) return true;
  return variant.stock_quantity - variant.reserved_quantity > 0;
}

function buildProductPreviewMap(
  products: ProductRow[],
  mediaRows: ProductMediaRow[],
  variantRows: ProductVariantRow[],
): Map<string, HomeProductPreview> {
  const mediaByProduct = new Map<string, ProductMediaRow[]>();
  for (const media of mediaRows) {
    const list = mediaByProduct.get(media.product_id);
    if (list) {
      list.push(media);
    } else {
      mediaByProduct.set(media.product_id, [media]);
    }
  }

  const variantsByProduct = new Map<string, ProductVariantRow[]>();
  for (const variant of variantRows) {
    const list = variantsByProduct.get(variant.product_id);
    if (list) {
      list.push(variant);
    } else {
      variantsByProduct.set(variant.product_id, [variant]);
    }
  }

  const previewMap = new Map<string, HomeProductPreview>();

  for (const product of products) {
    const productVariants = variantsByProduct.get(product.id) ?? [];
    const purchasableVariants = productVariants.filter(isVariantPurchasable);
    const activeVariants =
      purchasableVariants.length > 0
        ? purchasableVariants
        : productVariants.filter((v) => v.is_available);

    if (activeVariants.length === 0) {
      continue;
    }

    let minVariant = activeVariants[0];
    if (!minVariant) continue;

    for (const candidate of activeVariants) {
      if (Number(candidate.price) < Number(minVariant.price)) {
        minVariant = candidate;
      }
    }

    const minPrice = Number(minVariant.price);
    const rawCompare =
      minVariant.compare_at_price !== null ? Number(minVariant.compare_at_price) : null;
    const compareAtPrice =
      rawCompare !== null && Number.isFinite(rawCompare) && rawCompare > minPrice
        ? rawCompare
        : null;

    const mediaList = [...(mediaByProduct.get(product.id) ?? [])].sort(
      (a, b) => a.sort_order - b.sort_order,
    );
    const imageMedia = mediaList.filter((m) => m.media_type === 'image' || !m.media_type);
    const primaryMedia = imageMedia.find((m) => m.is_primary) ?? imageMedia[0] ?? null;
    const secondaryMedia =
      imageMedia.find((m) => m.url !== primaryMedia?.url) ?? null;

    previewMap.set(product.id, {
      id: product.id,
      title: product.title,
      slug: product.slug,
      minPrice: Number.isFinite(minPrice) ? minPrice : 0,
      compareAtPrice,
      primaryImageUrl: primaryMedia?.url ?? null,
      packagingPreviewUrl: product.gift_box_preview_url ?? secondaryMedia?.url ?? null,
      isPersonalizable: product.is_personalizable,
      sameDayEligible: product.same_day_eligible,
      deliverySlaDays: product.delivery_sla_days,
    });
  }

  return previewMap;
}

async function hydrateProductsByIds(
  productIds: string[],
): Promise<Map<string, HomeProductPreview>> {
  if (productIds.length === 0) {
    return new Map();
  }

  const uniqueIds = Array.from(new Set(productIds));

  const [productsRes, mediaRes, variantsRes] = await Promise.all([
    supabaseClient
      .from('products')
      .select(
        'id, title, slug, short_description, status, is_featured, is_personalizable, delivery_sla_days, same_day_eligible, is_hamper_eligible, gift_box_preview_url',
      )
      .in('id', uniqueIds)
      .eq('status', 'active'),
    supabaseClient
      .from('product_media')
      .select('product_id, url, media_type, is_primary, sort_order')
      .in('product_id', uniqueIds)
      .order('sort_order', { ascending: true }),
    supabaseClient
      .from('product_variants')
      .select(
        'product_id, label, sku, price, compare_at_price, is_available, track_inventory, stock_quantity, reserved_quantity',
      )
      .in('product_id', uniqueIds),
  ]);

  if (productsRes.error || !productsRes.data) {
    return new Map();
  }

  return buildProductPreviewMap(
    productsRes.data,
    mediaRes.error || !mediaRes.data ? [] : mediaRes.data,
    variantsRes.error || !variantsRes.data ? [] : variantsRes.data,
  );
}

function emptyPayload(): HomePagePayload {
  return {
    recipientTags: [],
    occasionTags: [],
    collections: [],
    featuredProducts: [],
    verifiedReviews: [],
    isUnseeded: true,
  };
}

/**
 * Fetches live homepage discovery data from Supabase:
 * - Active recipient & occasion `gift_tags`
 * - Active `collections` with `collection_products` -> active `products`
 * - Fallback active featured products when no collections are linked yet
 * - Approved verified-purchase `reviews` enriched with product title/slug
 *
 * Gracefully returns empty arrays if the database is unseeded or offline.
 */
export async function fetchHomePageData(): Promise<HomePagePayload> {
  try {
    const [tagsRes, collectionsRes, reviewsRes] = await Promise.all([
      supabaseClient
        .from('gift_tags')
        .select('id, slug, label, group_type, sort_order, is_active')
        .eq('is_active', true)
        .in('group_type', ['recipient', 'occasion'])
        .order('sort_order', { ascending: true }),
      supabaseClient
        .from('collections')
        .select('id, slug, title, subtitle, editorial_copy, banner_url, collection_type, is_active')
        .eq('is_active', true)
        .order('created_at', { ascending: false })
        .limit(6),
      supabaseClient
        .from('reviews')
        .select(
          'id, product_id, rating, title, body, is_verified_purchase, moderation_status, recipient_tag, occasion_tag, media_urls, created_at',
        )
        .eq('moderation_status', 'approved')
        .eq('is_verified_purchase', true)
        .order('created_at', { ascending: false })
        .limit(6),
    ]);

    const recipientTags: HomeTagOption[] = [];
    const occasionTags: HomeTagOption[] = [];

    if (!tagsRes.error && tagsRes.data) {
      for (const tag of tagsRes.data) {
        if (tag.group_type === 'recipient') {
          recipientTags.push({
            id: tag.id,
            slug: tag.slug,
            label: tag.label,
            groupType: 'recipient',
            sortOrder: tag.sort_order,
          });
        } else if (tag.group_type === 'occasion') {
          occasionTags.push({
            id: tag.id,
            slug: tag.slug,
            label: tag.label,
            groupType: 'occasion',
            sortOrder: tag.sort_order,
          });
        }
      }
    }

    const activeCollections =
      !collectionsRes.error && collectionsRes.data ? collectionsRes.data : [];

    const collectionIds = activeCollections.map((c) => c.id);
    const collectionProductRows =
      collectionIds.length > 0
        ? await supabaseClient
            .from('collection_products')
            .select('collection_id, product_id, sort_order')
            .in('collection_id', collectionIds)
            .order('sort_order', { ascending: true })
        : { data: null, error: null };

    const cpRows =
      !collectionProductRows.error && collectionProductRows.data
        ? collectionProductRows.data
        : [];

    const linkedProductIds = cpRows.map((row) => row.product_id);
    const productPreviewMap = await hydrateProductsByIds(linkedProductIds);

    const productsByCollection = new Map<string, HomeProductPreview[]>();
    for (const row of cpRows) {
      const preview = productPreviewMap.get(row.product_id);
      if (!preview) continue;
      const list = productsByCollection.get(row.collection_id);
      if (list) {
        if (list.length < 8) list.push(preview);
      } else {
        productsByCollection.set(row.collection_id, [preview]);
      }
    }

    const collections: HomeCollectionWithProducts[] = activeCollections
      .map((col) => ({
        id: col.id,
        slug: col.slug,
        title: col.title,
        subtitle: col.subtitle,
        editorialCopy: col.editorial_copy,
        bannerUrl: col.banner_url,
        collectionType: col.collection_type,
        products: productsByCollection.get(col.id) ?? [],
      }))
      .filter((col) => col.products.length > 0);

    let featuredProducts: HomeProductPreview[] = [];
    if (collections.length === 0) {
      const featuredRes = await supabaseClient
        .from('products')
        .select('id')
        .eq('status', 'active')
        .eq('is_featured', true)
        .order('created_at', { ascending: false })
        .limit(8);

      let fallbackIds =
        !featuredRes.error && featuredRes.data
          ? featuredRes.data.map((row) => row.id)
          : [];

      if (fallbackIds.length === 0) {
        const anyActiveRes = await supabaseClient
          .from('products')
          .select('id')
          .eq('status', 'active')
          .order('created_at', { ascending: false })
          .limit(8);

        fallbackIds =
          !anyActiveRes.error && anyActiveRes.data
            ? anyActiveRes.data.map((row) => row.id)
            : [];
      }

      if (fallbackIds.length > 0) {
        const fallbackMap = await hydrateProductsByIds(fallbackIds);
        featuredProducts = fallbackIds
          .map((id) => fallbackMap.get(id))
          .filter((item): item is HomeProductPreview => item !== undefined);
      }
    }

    const rawReviews = !reviewsRes.error && reviewsRes.data ? reviewsRes.data : [];
    const reviewProductIds = Array.from(new Set(rawReviews.map((r) => r.product_id)));
    const reviewProductMeta = new Map<string, { title: string; slug: string }>();

    if (reviewProductIds.length > 0) {
      const reviewProductsRes = await supabaseClient
        .from('products')
        .select('id, title, slug')
        .in('id', reviewProductIds)
        .eq('status', 'active');

      if (!reviewProductsRes.error && reviewProductsRes.data) {
        for (const prod of reviewProductsRes.data) {
          reviewProductMeta.set(prod.id, { title: prod.title, slug: prod.slug });
        }
      }
    }

    const verifiedReviews: HomeVerifiedReview[] = rawReviews.map((review) => {
      const meta = reviewProductMeta.get(review.product_id);
      return {
        id: review.id,
        productId: review.product_id,
        productTitle: meta?.title ?? null,
        productSlug: meta?.slug ?? null,
        rating: review.rating,
        title: review.title,
        body: review.body,
        isVerifiedPurchase: review.is_verified_purchase,
        recipientTag: review.recipient_tag,
        occasionTag: review.occasion_tag,
        mediaUrls: parseMediaUrls(review.media_urls),
        createdAt: review.created_at,
      };
    });

    const isUnseeded =
      collections.length === 0 &&
      featuredProducts.length === 0 &&
      verifiedReviews.length === 0;

    return {
      recipientTags,
      occasionTags,
      collections,
      featuredProducts,
      verifiedReviews,
      isUnseeded,
    };
  } catch {
    return emptyPayload();
  }
}
