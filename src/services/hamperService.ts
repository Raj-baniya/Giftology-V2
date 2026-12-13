import { supabaseClient } from '@/services/supabaseClient';
import type { Json } from '@/types/database.types';

export interface HamperDimensionsSpec {
  length_cm?: number;
  width_cm?: number;
  height_cm?: number;
  depth_cm?: number;
  label?: string;
  material?: string;
  [key: string]: string | number | boolean | undefined;
}

export interface HamperTemplate {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  box_image_url: string;
  base_price: number;
  min_items: number;
  max_items: number;
  bundle_discount_pct: number;
  dimensions_spec: HamperDimensionsSpec;
  is_active: boolean;
}

export interface HamperProductVariant {
  id: string;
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

export interface HamperEligibleProduct {
  id: string;
  title: string;
  slug: string;
  short_description: string | null;
  delivery_sla_days: number;
  primary_image_url: string | null;
  default_variant: HamperProductVariant;
  variants: HamperProductVariant[];
  availability_label: string;
}

export type HamperAddonType = 'wrap' | 'greeting_card' | 'qr_video_card' | 'ribbon';

export interface HamperAddon {
  id: string;
  type: HamperAddonType;
  title: string;
  description: string | null;
  preview_url: string | null;
  price: number;
  is_active: boolean;
}

export interface HamperStudioData {
  templates: HamperTemplate[];
  products: HamperEligibleProduct[];
  addons: HamperAddon[];
  ribbons: HamperAddon[];
  greetingCards: HamperAddon[];
  qrVideoCard: HamperAddon | null;
  isOfflineOrError: boolean;
  errorMessage: string | null;
}

const VALID_ADDON_TYPES = new Set<HamperAddonType>([
  'wrap',
  'greeting_card',
  'qr_video_card',
  'ribbon',
]);

function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function parseDimensionsSpec(raw: Json | null | undefined): HamperDimensionsSpec {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const spec: HamperDimensionsSpec = {};
  for (const [key, val] of Object.entries(raw)) {
    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      spec[key] = val;
    }
  }
  return spec;
}

/**
 * Enforces the Always-Available Stock Policy:
 * - When `track_inventory = false` and `is_available = true`, variant is always purchasable.
 * - When `track_inventory = true`, require positive unreserved stock.
 */
function isVariantPurchasable(variant: HamperProductVariant): boolean {
  if (!variant.is_available) return false;
  if (!variant.track_inventory) return true;
  return variant.stock_quantity - variant.reserved_quantity > 0;
}

function buildEmptyStudioData(
  isOfflineOrError: boolean,
  errorMessage: string | null,
): HamperStudioData {
  return {
    templates: [],
    products: [],
    addons: [],
    ribbons: [],
    greetingCards: [],
    qrVideoCard: null,
    isOfflineOrError,
    errorMessage,
  };
}

/**
 * Fetches active hamper box templates, hamper-eligible active products
 * (with Always-Available-compliant variants and primary media), and active gift add-ons.
 * Gracefully handles unseeded or offline Supabase environments with zero dummy products.
 */
export async function fetchHamperStudioData(): Promise<HamperStudioData> {
  try {
    const [templatesRes, productsRes, addonsRes] = await Promise.all([
      supabaseClient
        .from('hamper_templates')
        .select(
          'id, slug, title, description, box_image_url, base_price, min_items, max_items, bundle_discount_pct, dimensions_spec, is_active',
        )
        .eq('is_active', true)
        .order('base_price', { ascending: true }),
      supabaseClient
        .from('products')
        .select(
          'id, title, slug, short_description, status, is_hamper_eligible, delivery_sla_days',
        )
        .eq('status', 'active')
        .eq('is_hamper_eligible', true)
        .order('created_at', { ascending: false }),
      supabaseClient
        .from('gift_addons')
        .select('id, type, title, description, preview_url, price, is_active')
        .eq('is_active', true)
        .in('type', ['ribbon', 'greeting_card', 'qr_video_card'])
        .order('price', { ascending: true }),
    ]);

    if (templatesRes.error && productsRes.error && addonsRes.error) {
      return buildEmptyStudioData(
        true,
        templatesRes.error.message || 'Unable to connect to the Giftology hamper studio.',
      );
    }

    const templates: HamperTemplate[] = (templatesRes.data ?? []).map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      description: row.description,
      box_image_url: row.box_image_url,
      base_price: toNumber(row.base_price, 0),
      min_items: Math.max(1, toNumber(row.min_items, 3)),
      max_items: Math.max(1, toNumber(row.max_items, 5)),
      bundle_discount_pct: toNumber(row.bundle_discount_pct, 0),
      dimensions_spec: parseDimensionsSpec(row.dimensions_spec),
      is_active: row.is_active,
    }));

    const addons: HamperAddon[] = (addonsRes.data ?? [])
      .filter((row): row is typeof row & { type: HamperAddonType } =>
        VALID_ADDON_TYPES.has(row.type as HamperAddonType),
      )
      .map((row) => ({
        id: row.id,
        type: row.type,
        title: row.title,
        description: row.description,
        preview_url: row.preview_url,
        price: toNumber(row.price, 0),
        is_active: row.is_active,
      }));

    const ribbons = addons.filter((addon) => addon.type === 'ribbon');
    const greetingCards = addons.filter((addon) => addon.type === 'greeting_card');
    const qrVideoCard = addons.find((addon) => addon.type === 'qr_video_card') ?? null;

    const rawProducts = productsRes.data ?? [];
    if (rawProducts.length === 0) {
      return {
        templates,
        products: [],
        addons,
        ribbons,
        greetingCards,
        qrVideoCard,
        isOfflineOrError: Boolean(templatesRes.error || productsRes.error || addonsRes.error),
        errorMessage:
          templatesRes.error?.message ??
          productsRes.error?.message ??
          addonsRes.error?.message ??
          null,
      };
    }

    const productIds = rawProducts.map((p) => p.id);

    const [variantsRes, mediaRes] = await Promise.all([
      supabaseClient
        .from('product_variants')
        .select(
          'id, product_id, label, sku, price, compare_at_price, is_available, track_inventory, stock_quantity, reserved_quantity',
        )
        .in('product_id', productIds)
        .eq('is_available', true)
        .order('price', { ascending: true }),
      supabaseClient
        .from('product_media')
        .select('product_id, url, media_type, is_primary, sort_order')
        .in('product_id', productIds)
        .order('is_primary', { ascending: false })
        .order('sort_order', { ascending: true }),
    ]);

    const variantsByProduct = new Map<string, HamperProductVariant[]>();
    for (const row of variantsRes.data ?? []) {
      const variant: HamperProductVariant = {
        id: row.id,
        product_id: row.product_id,
        label: row.label,
        sku: row.sku,
        price: toNumber(row.price, 0),
        compare_at_price: toNullableNumber(row.compare_at_price),
        is_available: row.is_available,
        track_inventory: row.track_inventory,
        stock_quantity: toNumber(row.stock_quantity, 0),
        reserved_quantity: toNumber(row.reserved_quantity, 0),
      };

      if (!isVariantPurchasable(variant)) continue;

      const list = variantsByProduct.get(row.product_id);
      if (list) {
        list.push(variant);
      } else {
        variantsByProduct.set(row.product_id, [variant]);
      }
    }

    const primaryImageByProduct = new Map<string, string>();
    for (const row of mediaRes.data ?? []) {
      if (row.media_type !== 'image') continue;
      if (!primaryImageByProduct.has(row.product_id) && row.url) {
        primaryImageByProduct.set(row.product_id, row.url);
      }
    }

    const products: HamperEligibleProduct[] = [];
    for (const prod of rawProducts) {
      const availableVariants = variantsByProduct.get(prod.id) ?? [];
      const defaultVariant = availableVariants[0];
      if (!defaultVariant) continue;

      products.push({
        id: prod.id,
        title: prod.title,
        slug: prod.slug,
        short_description: prod.short_description,
        delivery_sla_days: toNumber(prod.delivery_sla_days, 3),
        primary_image_url: primaryImageByProduct.get(prod.id) ?? null,
        default_variant: defaultVariant,
        variants: availableVariants,
        availability_label: 'Available · Ready to Craft & Ship',
      });
    }

    return {
      templates,
      products,
      addons,
      ribbons,
      greetingCards,
      qrVideoCard,
      isOfflineOrError: false,
      errorMessage: null,
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to load hamper studio data.';
    return buildEmptyStudioData(true, message);
  }
}
