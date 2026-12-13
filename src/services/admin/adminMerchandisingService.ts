import { supabaseClient } from '@/services/supabaseClient';
import type { Json } from '@/types/database.types';

export type GiftTagGroupType =
  | 'occasion'
  | 'recipient'
  | 'relationship'
  | 'personality'
  | 'interest'
  | 'urgency';

export type CollectionType =
  | 'curated'
  | 'seasonal'
  | 'limited'
  | 'budget'
  | 'premium'
  | 'last_minute';

export interface AdminGiftTag {
  id: string;
  slug: string;
  label: string;
  group_type: GiftTagGroupType;
  icon: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
}

export interface AdminProductTagAssignment {
  product_id: string;
  tag_id: string;
  relevance_weight: number;
}

export interface AdminCollection {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  editorial_copy: string | null;
  banner_url: string | null;
  collection_type: CollectionType;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AdminCollectionProduct {
  collection_id: string;
  product_id: string;
  sort_order: number;
}

export interface AdminHamperTemplate {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  box_image_url: string;
  base_price: number;
  min_items: number;
  max_items: number;
  bundle_discount_pct: number;
  dimensions_spec: Record<string, unknown>;
  is_active: boolean;
  created_at: string;
}

export interface MerchandisingProductSummary {
  id: string;
  title: string;
  slug: string;
  status: string;
  is_hamper_eligible: boolean;
  primary_image_url: string | null;
}

export interface AdminMerchandisingSnapshot {
  giftTags: AdminGiftTag[];
  productGiftTags: AdminProductTagAssignment[];
  collections: AdminCollection[];
  collectionProducts: AdminCollectionProduct[];
  hamperTemplates: AdminHamperTemplate[];
  products: MerchandisingProductSummary[];
}

export interface UpsertGiftTagInput {
  id?: string;
  slug: string;
  label: string;
  group_type: GiftTagGroupType;
  icon: string | null;
  sort_order: number;
  is_active: boolean;
}

export interface UpsertCollectionInput {
  id?: string;
  slug: string;
  title: string;
  subtitle: string | null;
  editorial_copy: string | null;
  banner_url: string | null;
  collection_type: CollectionType;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
}

export interface UpsertHamperTemplateInput {
  id?: string;
  slug: string;
  title: string;
  description: string | null;
  box_image_url: string;
  base_price: number;
  min_items: number;
  max_items: number;
  bundle_discount_pct: number;
  dimensions_spec?: Record<string, unknown>;
  is_active: boolean;
}

type RpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
};

async function recordAuditLog(params: {
  action: string;
  targetTable: string;
  targetId: string | null;
  before?: unknown;
  after?: unknown;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const client = supabaseClient as unknown as RpcClient;
  const { error } = await client.rpc('log_admin_activity', {
    p_action: params.action,
    p_target_table: params.targetTable,
    p_target_id: params.targetId,
    p_before: (params.before ?? null) as Json,
    p_after: (params.after ?? null) as Json,
    p_metadata: (params.metadata ?? {}) as Json,
  });
  if (error) {
    throw new Error(error.message);
  }
}

function normalizeGroupType(value: string): GiftTagGroupType {
  if (
    value === 'occasion' ||
    value === 'recipient' ||
    value === 'relationship' ||
    value === 'personality' ||
    value === 'interest' ||
    value === 'urgency'
  ) {
    return value;
  }
  return 'occasion';
}

function normalizeCollectionType(value: string): CollectionType {
  if (
    value === 'curated' ||
    value === 'seasonal' ||
    value === 'limited' ||
    value === 'budget' ||
    value === 'premium' ||
    value === 'last_minute'
  ) {
    return value;
  }
  return 'curated';
}

function asRecord(value: Json): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

export async function fetchAdminMerchandisingData(): Promise<AdminMerchandisingSnapshot> {
  const [tagsRes, pTagsRes, colRes, colProdRes, hamperRes, prodRes, mediaRes] =
    await Promise.all([
      supabaseClient
        .from('gift_tags')
        .select('id, slug, label, group_type, icon, sort_order, is_active, created_at')
        .order('group_type', { ascending: true })
        .order('sort_order', { ascending: true }),
      supabaseClient
        .from('product_gift_tags')
        .select('product_id, tag_id, relevance_weight'),
      supabaseClient
        .from('collections')
        .select(
          'id, slug, title, subtitle, editorial_copy, banner_url, collection_type, starts_at, ends_at, is_active, created_at, updated_at',
        )
        .order('created_at', { ascending: false }),
      supabaseClient
        .from('collection_products')
        .select('collection_id, product_id, sort_order')
        .order('sort_order', { ascending: true }),
      supabaseClient
        .from('hamper_templates')
        .select(
          'id, slug, title, description, box_image_url, base_price, min_items, max_items, bundle_discount_pct, dimensions_spec, is_active, created_at',
        )
        .order('created_at', { ascending: false }),
      supabaseClient
        .from('products')
        .select('id, title, slug, status, is_hamper_eligible')
        .order('title', { ascending: true }),
      supabaseClient
        .from('product_media')
        .select('product_id, url, is_primary, sort_order')
        .order('is_primary', { ascending: false })
        .order('sort_order', { ascending: true }),
    ]);

  if (tagsRes.error) throw new Error(tagsRes.error.message);
  if (pTagsRes.error) throw new Error(pTagsRes.error.message);
  if (colRes.error) throw new Error(colRes.error.message);
  if (colProdRes.error) throw new Error(colProdRes.error.message);
  if (hamperRes.error) throw new Error(hamperRes.error.message);
  if (prodRes.error) throw new Error(prodRes.error.message);
  if (mediaRes.error) throw new Error(mediaRes.error.message);

  const primaryImageMap = new Map<string, string>();
  for (const row of mediaRes.data ?? []) {
    if (!primaryImageMap.has(row.product_id)) {
      primaryImageMap.set(row.product_id, row.url);
    }
  }

  return {
    giftTags: (tagsRes.data ?? []).map((row) => ({
      ...row,
      group_type: normalizeGroupType(row.group_type),
    })),
    productGiftTags: pTagsRes.data ?? [],
    collections: (colRes.data ?? []).map((row) => ({
      ...row,
      collection_type: normalizeCollectionType(row.collection_type),
    })),
    collectionProducts: colProdRes.data ?? [],
    hamperTemplates: (hamperRes.data ?? []).map((row) => ({
      ...row,
      base_price: Number(row.base_price),
      bundle_discount_pct: Number(row.bundle_discount_pct),
      dimensions_spec: asRecord(row.dimensions_spec),
    })),
    products: (prodRes.data ?? []).map((row) => ({
      id: row.id,
      title: row.title,
      slug: row.slug,
      status: row.status,
      is_hamper_eligible: row.is_hamper_eligible,
      primary_image_url: primaryImageMap.get(row.id) ?? null,
    })),
  };
}

export async function upsertGiftTag(input: UpsertGiftTagInput): Promise<string> {
  const payload = {
    slug: input.slug.trim().toLowerCase(),
    label: input.label.trim(),
    group_type: input.group_type,
    icon: input.icon?.trim() || null,
    sort_order: Math.round(input.sort_order),
    is_active: input.is_active,
  };

  if (input.id) {
    const { data: before } = await supabaseClient
      .from('gift_tags')
      .select('*')
      .eq('id', input.id)
      .maybeSingle();

    const { data: after, error } = await supabaseClient
      .from('gift_tags')
      .update(payload)
      .eq('id', input.id)
      .select('*')
      .single();

    if (error || !after) throw new Error(error?.message ?? 'Failed to update gift tag');

    await recordAuditLog({
      action: 'update_gift_tag',
      targetTable: 'gift_tags',
      targetId: after.id,
      before,
      after,
    });

    return after.id;
  }

  const { data: after, error } = await supabaseClient
    .from('gift_tags')
    .insert(payload)
    .select('*')
    .single();

  if (error || !after) throw new Error(error?.message ?? 'Failed to create gift tag');

  await recordAuditLog({
    action: 'create_gift_tag',
    targetTable: 'gift_tags',
    targetId: after.id,
    before: null,
    after,
  });

  return after.id;
}

export async function deleteGiftTag(tagId: string): Promise<void> {
  const { data: before } = await supabaseClient
    .from('gift_tags')
    .select('*')
    .eq('id', tagId)
    .maybeSingle();

  const { error } = await supabaseClient
    .from('gift_tags')
    .delete()
    .eq('id', tagId);

  if (error) throw new Error(error.message);

  await recordAuditLog({
    action: 'delete_gift_tag',
    targetTable: 'gift_tags',
    targetId: tagId,
    before,
    after: null,
  });
}

export async function upsertProductGiftTagWeight(
  productId: string,
  tagId: string,
  relevanceWeight: number,
): Promise<void> {
  const clamped = Math.min(100, Math.max(1, Math.round(relevanceWeight)));

  const { data: before } = await supabaseClient
    .from('product_gift_tags')
    .select('*')
    .eq('product_id', productId)
    .eq('tag_id', tagId)
    .maybeSingle();

  const { data: after, error } = await supabaseClient
    .from('product_gift_tags')
    .upsert(
      {
        product_id: productId,
        tag_id: tagId,
        relevance_weight: clamped,
      },
      { onConflict: 'product_id,tag_id' },
    )
    .select('*')
    .single();

  if (error || !after) {
    throw new Error(error?.message ?? 'Failed to update tag relevance weight');
  }

  await recordAuditLog({
    action: before ? 'update_tag_relevance_weight' : 'assign_product_gift_tag',
    targetTable: 'product_gift_tags',
    targetId: productId,
    before,
    after,
    metadata: { product_id: productId, tag_id: tagId, relevance_weight: clamped },
  });
}

export async function removeProductGiftTag(
  productId: string,
  tagId: string,
): Promise<void> {
  const { data: before } = await supabaseClient
    .from('product_gift_tags')
    .select('*')
    .eq('product_id', productId)
    .eq('tag_id', tagId)
    .maybeSingle();

  const { error } = await supabaseClient
    .from('product_gift_tags')
    .delete()
    .eq('product_id', productId)
    .eq('tag_id', tagId);

  if (error) throw new Error(error.message);

  await recordAuditLog({
    action: 'remove_product_gift_tag',
    targetTable: 'product_gift_tags',
    targetId: productId,
    before,
    after: null,
    metadata: { product_id: productId, tag_id: tagId },
  });
}

export async function upsertCollection(input: UpsertCollectionInput): Promise<string> {
  const payload = {
    slug: input.slug.trim().toLowerCase(),
    title: input.title.trim(),
    subtitle: input.subtitle?.trim() || null,
    editorial_copy: input.editorial_copy?.trim() || null,
    banner_url: input.banner_url?.trim() || null,
    collection_type: input.collection_type,
    starts_at: input.starts_at || null,
    ends_at: input.ends_at || null,
    is_active: input.is_active,
    updated_at: new Date().toISOString(),
  };

  if (input.id) {
    const { data: before } = await supabaseClient
      .from('collections')
      .select('*')
      .eq('id', input.id)
      .maybeSingle();

    const { data: after, error } = await supabaseClient
      .from('collections')
      .update(payload)
      .eq('id', input.id)
      .select('*')
      .single();

    if (error || !after) throw new Error(error?.message ?? 'Failed to update collection');

    await recordAuditLog({
      action: 'update_collection',
      targetTable: 'collections',
      targetId: after.id,
      before,
      after,
    });

    return after.id;
  }

  const { data: after, error } = await supabaseClient
    .from('collections')
    .insert(payload)
    .select('*')
    .single();

  if (error || !after) throw new Error(error?.message ?? 'Failed to create collection');

  await recordAuditLog({
    action: 'create_collection',
    targetTable: 'collections',
    targetId: after.id,
    before: null,
    after,
  });

  return after.id;
}

export async function deleteCollection(collectionId: string): Promise<void> {
  const { data: before } = await supabaseClient
    .from('collections')
    .select('*')
    .eq('id', collectionId)
    .maybeSingle();

  const { error } = await supabaseClient
    .from('collections')
    .delete()
    .eq('id', collectionId);

  if (error) throw new Error(error.message);

  await recordAuditLog({
    action: 'delete_collection',
    targetTable: 'collections',
    targetId: collectionId,
    before,
    after: null,
  });
}

export async function saveCollectionProductsOrder(
  collectionId: string,
  items: Array<{ product_id: string; sort_order: number }>,
): Promise<void> {
  const { data: before } = await supabaseClient
    .from('collection_products')
    .select('*')
    .eq('collection_id', collectionId)
    .order('sort_order', { ascending: true });

  const { error: deleteErr } = await supabaseClient
    .from('collection_products')
    .delete()
    .eq('collection_id', collectionId);

  if (deleteErr) throw new Error(deleteErr.message);

  if (items.length > 0) {
    const rows = items.map((item, idx) => ({
      collection_id: collectionId,
      product_id: item.product_id,
      sort_order: Number.isFinite(item.sort_order) ? item.sort_order : idx,
    }));

    const { error: insertErr } = await supabaseClient
      .from('collection_products')
      .insert(rows);

    if (insertErr) throw new Error(insertErr.message);
  }

  await recordAuditLog({
    action: 'update_collection_products_order',
    targetTable: 'collection_products',
    targetId: collectionId,
    before: before ?? [],
    after: items,
    metadata: { collection_id: collectionId, count: items.length },
  });
}

export async function upsertHamperTemplate(
  input: UpsertHamperTemplateInput,
): Promise<string> {
  const minItems = Math.max(1, Math.round(input.min_items));
  const maxItems = Math.max(minItems, Math.round(input.max_items));
  const payload = {
    slug: input.slug.trim().toLowerCase(),
    title: input.title.trim(),
    description: input.description?.trim() || null,
    box_image_url: input.box_image_url.trim(),
    base_price: Math.max(0, Number(input.base_price)),
    min_items: minItems,
    max_items: maxItems,
    bundle_discount_pct: Math.min(100, Math.max(0, Number(input.bundle_discount_pct))),
    dimensions_spec: (input.dimensions_spec ?? {}) as Json,
    is_active: input.is_active,
  };

  if (input.id) {
    const { data: before } = await supabaseClient
      .from('hamper_templates')
      .select('*')
      .eq('id', input.id)
      .maybeSingle();

    const { data: after, error } = await supabaseClient
      .from('hamper_templates')
      .update(payload)
      .eq('id', input.id)
      .select('*')
      .single();

    if (error || !after) {
      throw new Error(error?.message ?? 'Failed to update hamper template');
    }

    await recordAuditLog({
      action: 'update_hamper_template',
      targetTable: 'hamper_templates',
      targetId: after.id,
      before,
      after,
    });

    return after.id;
  }

  const { data: after, error } = await supabaseClient
    .from('hamper_templates')
    .insert(payload)
    .select('*')
    .single();

  if (error || !after) {
    throw new Error(error?.message ?? 'Failed to create hamper template');
  }

  await recordAuditLog({
    action: 'create_hamper_template',
    targetTable: 'hamper_templates',
    targetId: after.id,
    before: null,
    after,
  });

  return after.id;
}

export async function deleteHamperTemplate(templateId: string): Promise<void> {
  const { data: before } = await supabaseClient
    .from('hamper_templates')
    .select('*')
    .eq('id', templateId)
    .maybeSingle();

  const { error } = await supabaseClient
    .from('hamper_templates')
    .delete()
    .eq('id', templateId);

  if (error) throw new Error(error.message);

  await recordAuditLog({
    action: 'delete_hamper_template',
    targetTable: 'hamper_templates',
    targetId: templateId,
    before,
    after: null,
  });
}
