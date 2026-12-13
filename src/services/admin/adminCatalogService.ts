import { supabaseClient } from '@/services/supabaseClient';
import type { Json } from '@/types/database.types';
import {
  parsePersonalizationSchema,
  type PersonalizationSchemaConfig,
} from '@/lib/personalizationSchema';

export interface AdminCategory {
  id: string;
  name: string;
  slug: string;
  sort_order: number;
  is_active: boolean;
}

export interface AdminSubcategory {
  id: string;
  category_id: string;
  name: string;
  slug: string;
  sort_order: number;
  is_active: boolean;
}

export interface AdminProductMedia {
  id: string;
  product_id: string;
  url: string;
  alt_text: string | null;
  media_type: 'image' | 'packaging_preview' | 'video';
  is_primary: boolean;
  sort_order: number;
  created_at: string;
}

export interface AdminProductVariant {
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
  low_stock_threshold: number;
  weight_grams: number | null;
  attributes: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface AdminProduct {
  id: string;
  category_id: string | null;
  subcategory_id: string | null;
  title: string;
  slug: string;
  short_description: string | null;
  long_description: string | null;
  bullet_points: string[];
  status: 'draft' | 'active' | 'archived';
  is_featured: boolean;
  is_personalizable: boolean;
  personalization_schema: PersonalizationSchemaConfig;
  delivery_sla_days: number;
  same_day_eligible: boolean;
  is_hamper_eligible: boolean;
  gift_box_preview_url: string | null;
  showcase_video_url: string | null;
  seo_title: string | null;
  seo_description: string | null;
  created_at: string;
  updated_at: string;
  variants: AdminProductVariant[];
  media: AdminProductMedia[];
}

export interface AdminCatalogSnapshot {
  categories: AdminCategory[];
  subcategories: AdminSubcategory[];
  products: AdminProduct[];
}

export interface UpsertProductInput {
  id?: string;
  title: string;
  slug: string;
  category_id: string | null;
  subcategory_id: string | null;
  short_description: string | null;
  long_description: string | null;
  bullet_points?: string[];
  status: 'draft' | 'active' | 'archived';
  is_featured: boolean;
  is_personalizable: boolean;
  personalization_schema: PersonalizationSchemaConfig;
  delivery_sla_days: number;
  same_day_eligible: boolean;
  is_hamper_eligible: boolean;
  gift_box_preview_url: string | null;
  showcase_video_url?: string | null;
  seo_title?: string | null;
  seo_description?: string | null;
  initialVariant?: {
    label: string;
    sku: string;
    price: number;
    compare_at_price: number | null;
    weight_grams: number | null;
    is_available?: boolean;
    track_inventory?: boolean;
    stock_quantity?: number;
  };
}

export interface UpsertVariantInput {
  id?: string;
  product_id: string;
  label: string;
  sku: string;
  price: number;
  compare_at_price: number | null;
  is_available?: boolean;
  track_inventory?: boolean;
  stock_quantity?: number;
  low_stock_threshold?: number;
  weight_grams: number | null;
  attributes?: Record<string, unknown>;
}

type RpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
};

async function invokeRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const client = supabaseClient as unknown as RpcClient;
  const { data, error } = await client.rpc(fn, args);
  if (error) {
    throw new Error(error.message);
  }
  return data as T;
}

async function recordAuditLog(params: {
  action: string;
  targetTable: string;
  targetId: string | null;
  before?: unknown;
  after?: unknown;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  await invokeRpc<unknown>('log_admin_activity', {
    p_action: params.action,
    p_target_table: params.targetTable,
    p_target_id: params.targetId,
    p_before: (params.before ?? null) as Json,
    p_after: (params.after ?? null) as Json,
    p_metadata: (params.metadata ?? {}) as Json,
  });
}

function asStringArray(value: Json): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function asRecord(value: Json): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

export async function fetchAdminCatalogData(): Promise<AdminCatalogSnapshot> {
  const [catRes, subRes, prodRes, varRes, mediaRes] = await Promise.all([
    supabaseClient
      .from('categories')
      .select('id, name, slug, sort_order, is_active')
      .order('sort_order', { ascending: true }),
    supabaseClient
      .from('subcategories')
      .select('id, category_id, name, slug, sort_order, is_active')
      .order('sort_order', { ascending: true }),
    supabaseClient
      .from('products')
      .select(
        'id, category_id, subcategory_id, title, slug, short_description, long_description, bullet_points, status, is_featured, is_personalizable, personalization_schema, delivery_sla_days, same_day_eligible, is_hamper_eligible, gift_box_preview_url, showcase_video_url, seo_title, seo_description, created_at, updated_at',
      )
      .order('updated_at', { ascending: false }),
    supabaseClient
      .from('product_variants')
      .select(
        'id, product_id, label, sku, price, compare_at_price, is_available, track_inventory, stock_quantity, reserved_quantity, low_stock_threshold, weight_grams, attributes, created_at, updated_at',
      )
      .order('created_at', { ascending: true }),
    supabaseClient
      .from('product_media')
      .select('id, product_id, url, alt_text, media_type, is_primary, sort_order, created_at')
      .order('sort_order', { ascending: true }),
  ]);

  if (catRes.error) throw new Error(catRes.error.message);
  if (subRes.error) throw new Error(subRes.error.message);
  if (prodRes.error) throw new Error(prodRes.error.message);
  if (varRes.error) throw new Error(varRes.error.message);
  if (mediaRes.error) throw new Error(mediaRes.error.message);

  const variantsByProduct = new Map<string, AdminProductVariant[]>();
  for (const row of varRes.data ?? []) {
    const list = variantsByProduct.get(row.product_id) ?? [];
    list.push({
      id: row.id,
      product_id: row.product_id,
      label: row.label,
      sku: row.sku,
      price: Number(row.price),
      compare_at_price: row.compare_at_price !== null ? Number(row.compare_at_price) : null,
      is_available: row.is_available,
      track_inventory: row.track_inventory,
      stock_quantity: row.stock_quantity,
      reserved_quantity: row.reserved_quantity,
      low_stock_threshold: row.low_stock_threshold,
      weight_grams: row.weight_grams,
      attributes: asRecord(row.attributes),
      created_at: row.created_at,
      updated_at: row.updated_at,
    });
    variantsByProduct.set(row.product_id, list);
  }

  const mediaByProduct = new Map<string, AdminProductMedia[]>();
  for (const row of mediaRes.data ?? []) {
    const list = mediaByProduct.get(row.product_id) ?? [];
    list.push({
      id: row.id,
      product_id: row.product_id,
      url: row.url,
      alt_text: row.alt_text,
      media_type:
        row.media_type === 'packaging_preview' || row.media_type === 'video'
          ? row.media_type
          : 'image',
      is_primary: row.is_primary,
      sort_order: row.sort_order,
      created_at: row.created_at,
    });
    mediaByProduct.set(row.product_id, list);
  }

  const products: AdminProduct[] = (prodRes.data ?? []).map((row) => ({
    id: row.id,
    category_id: row.category_id,
    subcategory_id: row.subcategory_id,
    title: row.title,
    slug: row.slug,
    short_description: row.short_description,
    long_description: row.long_description,
    bullet_points: asStringArray(row.bullet_points),
    status:
      row.status === 'draft' || row.status === 'archived' ? row.status : 'active',
    is_featured: row.is_featured,
    is_personalizable: row.is_personalizable,
    personalization_schema: parsePersonalizationSchema(
      row.personalization_schema,
      row.is_personalizable,
    ),
    delivery_sla_days: row.delivery_sla_days,
    same_day_eligible: row.same_day_eligible,
    is_hamper_eligible: row.is_hamper_eligible,
    gift_box_preview_url: row.gift_box_preview_url,
    showcase_video_url: row.showcase_video_url,
    seo_title: row.seo_title,
    seo_description: row.seo_description,
    created_at: row.created_at,
    updated_at: row.updated_at,
    variants: variantsByProduct.get(row.id) ?? [],
    media: mediaByProduct.get(row.id) ?? [],
  }));

  return {
    categories: catRes.data ?? [],
    subcategories: subRes.data ?? [],
    products,
  };
}

export async function upsertAdminProduct(input: UpsertProductInput): Promise<string> {
  const payload = {
    title: input.title.trim(),
    slug: input.slug.trim().toLowerCase(),
    category_id: input.category_id || null,
    subcategory_id: input.subcategory_id || null,
    short_description: input.short_description?.trim() || null,
    long_description: input.long_description?.trim() || null,
    bullet_points: (input.bullet_points ?? []) as unknown as Json,
    status: input.status,
    is_featured: input.is_featured,
    is_personalizable: input.is_personalizable,
    personalization_schema: input.personalization_schema as unknown as Json,
    delivery_sla_days: Math.max(0, Math.round(input.delivery_sla_days)),
    same_day_eligible: input.same_day_eligible,
    is_hamper_eligible: input.is_hamper_eligible,
    gift_box_preview_url: input.gift_box_preview_url?.trim() || null,
    showcase_video_url: input.showcase_video_url?.trim() || null,
    seo_title: input.seo_title?.trim() || null,
    seo_description: input.seo_description?.trim() || null,
    updated_at: new Date().toISOString(),
  };

  if (input.id) {
    const { data: before } = await supabaseClient
      .from('products')
      .select('*')
      .eq('id', input.id)
      .maybeSingle();

    const { data: updated, error } = await supabaseClient
      .from('products')
      .update(payload)
      .eq('id', input.id)
      .select('*')
      .single();

    if (error || !updated) {
      throw new Error(error?.message ?? 'Failed to update product');
    }

    await recordAuditLog({
      action: 'update_product',
      targetTable: 'products',
      targetId: updated.id,
      before,
      after: updated,
    });

    return updated.id;
  }

  const { data: created, error } = await supabaseClient
    .from('products')
    .insert(payload)
    .select('*')
    .single();

  if (error || !created) {
    throw new Error(error?.message ?? 'Failed to create product');
  }

  await recordAuditLog({
    action: 'create_product',
    targetTable: 'products',
    targetId: created.id,
    before: null,
    after: created,
  });

  if (input.initialVariant) {
    await upsertAdminVariant({
      product_id: created.id,
      label: input.initialVariant.label || 'Standard',
      sku: input.initialVariant.sku,
      price: input.initialVariant.price,
      compare_at_price: input.initialVariant.compare_at_price,
      weight_grams: input.initialVariant.weight_grams,
      is_available: input.initialVariant.is_available ?? true,
      track_inventory: input.initialVariant.track_inventory ?? false,
      stock_quantity: input.initialVariant.stock_quantity ?? 0,
    });
  }

  return created.id;
}

export async function upsertAdminVariant(input: UpsertVariantInput): Promise<string> {
  // Always-Available Policy defaults: track_inventory = false, is_available = true
  const trackInventory = input.track_inventory ?? false;
  const payload = {
    product_id: input.product_id,
    label: input.label.trim() || 'Standard',
    sku: input.sku.trim().toUpperCase(),
    price: Math.max(0, Number(input.price)),
    compare_at_price:
      input.compare_at_price !== null && input.compare_at_price !== undefined
        ? Math.max(0, Number(input.compare_at_price))
        : null,
    is_available: input.is_available ?? true,
    track_inventory: trackInventory,
    stock_quantity: trackInventory ? Math.max(0, Math.round(input.stock_quantity ?? 0)) : 0,
    low_stock_threshold: Math.max(0, Math.round(input.low_stock_threshold ?? 5)),
    weight_grams:
      input.weight_grams !== null && input.weight_grams !== undefined
        ? Math.max(0, Math.round(input.weight_grams))
        : 250,
    attributes: (input.attributes ?? {}) as Json,
    updated_at: new Date().toISOString(),
  };

  if (input.id) {
    const { data: before } = await supabaseClient
      .from('product_variants')
      .select('*')
      .eq('id', input.id)
      .maybeSingle();

    const { data: updated, error } = await supabaseClient
      .from('product_variants')
      .update(payload)
      .eq('id', input.id)
      .select('*')
      .single();

    if (error || !updated) {
      throw new Error(error?.message ?? 'Failed to update variant');
    }

    await recordAuditLog({
      action: 'update_variant',
      targetTable: 'product_variants',
      targetId: updated.id,
      before,
      after: updated,
    });

    return updated.id;
  }

  const { data: created, error } = await supabaseClient
    .from('product_variants')
    .insert(payload)
    .select('*')
    .single();

  if (error || !created) {
    throw new Error(error?.message ?? 'Failed to create variant');
  }

  await recordAuditLog({
    action: 'create_variant',
    targetTable: 'product_variants',
    targetId: created.id,
    before: null,
    after: created,
  });

  return created.id;
}

export async function deleteAdminVariant(variantId: string): Promise<void> {
  const { data: before } = await supabaseClient
    .from('product_variants')
    .select('*')
    .eq('id', variantId)
    .maybeSingle();

  const { error } = await supabaseClient
    .from('product_variants')
    .delete()
    .eq('id', variantId);

  if (error) {
    throw new Error(error.message);
  }

  await recordAuditLog({
    action: 'delete_variant',
    targetTable: 'product_variants',
    targetId: variantId,
    before,
    after: null,
  });
}

export async function toggleVariantAvailability(
  variantId: string,
  isAvailable: boolean,
): Promise<boolean> {
  return invokeRpc<boolean>('admin_toggle_variant_availability', {
    p_variant_id: variantId,
    p_is_available: isAvailable,
  });
}

export async function updateProductPersonalizationSchema(
  productId: string,
  isPersonalizable: boolean,
  schema: PersonalizationSchemaConfig,
): Promise<void> {
  const { data: before } = await supabaseClient
    .from('products')
    .select('id, is_personalizable, personalization_schema')
    .eq('id', productId)
    .maybeSingle();

  const { data: after, error } = await supabaseClient
    .from('products')
    .update({
      is_personalizable: isPersonalizable,
      personalization_schema: schema as unknown as Json,
      updated_at: new Date().toISOString(),
    })
    .eq('id', productId)
    .select('id, is_personalizable, personalization_schema')
    .single();

  if (error || !after) {
    throw new Error(error?.message ?? 'Failed to update personalization schema');
  }

  await recordAuditLog({
    action: 'update_personalization_schema',
    targetTable: 'products',
    targetId: productId,
    before,
    after,
  });
}

export async function uploadProductMedia(
  productId: string,
  file: File,
  options?: {
    mediaType?: 'image' | 'packaging_preview' | 'video';
    isPrimary?: boolean;
    altText?: string;
    sortOrder?: number;
  },
): Promise<AdminProductMedia> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `products/${productId}/${Date.now()}-${safeName}`;

  const { error: uploadError } = await supabaseClient.storage
    .from('catalog-media')
    .upload(storagePath, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || undefined,
    });

  if (uploadError) {
    throw new Error(uploadError.message);
  }

  const {
    data: { publicUrl },
  } = supabaseClient.storage.from('catalog-media').getPublicUrl(storagePath);

  return addProductMediaByUrl(productId, publicUrl, {
    ...options,
    storagePath,
  });
}

export async function addProductMediaByUrl(
  productId: string,
  url: string,
  options?: {
    mediaType?: 'image' | 'packaging_preview' | 'video';
    isPrimary?: boolean;
    altText?: string;
    sortOrder?: number;
    storagePath?: string;
  },
): Promise<AdminProductMedia> {
  const isPrimary = options?.isPrimary ?? false;
  if (isPrimary) {
    await supabaseClient
      .from('product_media')
      .update({ is_primary: false })
      .eq('product_id', productId);
  }

  const { data: created, error } = await supabaseClient
    .from('product_media')
    .insert({
      product_id: productId,
      url: url.trim(),
      alt_text: options?.altText?.trim() || null,
      media_type: options?.mediaType ?? 'image',
      is_primary: isPrimary,
      sort_order: options?.sortOrder ?? 0,
    })
    .select('*')
    .single();

  if (error || !created) {
    throw new Error(error?.message ?? 'Failed to add product media');
  }

  await recordAuditLog({
    action: 'add_product_media',
    targetTable: 'product_media',
    targetId: created.id,
    before: null,
    after: created,
    metadata: options?.storagePath ? { storage_path: options.storagePath } : {},
  });

  return {
    id: created.id,
    product_id: created.product_id,
    url: created.url,
    alt_text: created.alt_text,
    media_type:
      created.media_type === 'packaging_preview' || created.media_type === 'video'
        ? created.media_type
        : 'image',
    is_primary: created.is_primary,
    sort_order: created.sort_order,
    created_at: created.created_at,
  };
}

export async function setPrimaryProductMedia(
  productId: string,
  mediaId: string,
): Promise<void> {
  const { data: before } = await supabaseClient
    .from('product_media')
    .select('id, is_primary')
    .eq('product_id', productId);

  const { error: clearErr } = await supabaseClient
    .from('product_media')
    .update({ is_primary: false })
    .eq('product_id', productId);
  if (clearErr) throw new Error(clearErr.message);

  const { data: after, error: setErr } = await supabaseClient
    .from('product_media')
    .update({ is_primary: true })
    .eq('id', mediaId)
    .select('*')
    .single();

  if (setErr || !after) {
    throw new Error(setErr?.message ?? 'Failed to set primary media');
  }

  await recordAuditLog({
    action: 'set_primary_product_media',
    targetTable: 'product_media',
    targetId: mediaId,
    before: before ?? null,
    after,
    metadata: { product_id: productId },
  });
}

export async function deleteProductMedia(mediaId: string): Promise<void> {
  const { data: before } = await supabaseClient
    .from('product_media')
    .select('*')
    .eq('id', mediaId)
    .maybeSingle();

  const { error } = await supabaseClient
    .from('product_media')
    .delete()
    .eq('id', mediaId);

  if (error) {
    throw new Error(error.message);
  }

  await recordAuditLog({
    action: 'delete_product_media',
    targetTable: 'product_media',
    targetId: mediaId,
    before,
    after: null,
  });
}
