import { supabaseClient } from '@/services/supabaseClient';
import type { Json } from '@/types/database.types';

export type IntakeProcessingMode = 'free_local' | 'ai_editorial' | 'keep_original';

export type IntakeBackdropPreset =
  | 'warm_alabaster'
  | 'studio_white'
  | 'soft_linen';

export type IntakeJobStatus =
  | 'queued'
  | 'queued_for_worker'
  | 'processing'
  | 'ready_for_review'
  | 'completed'
  | 'failed';

export type IntakeItemReviewStatus =
  | 'pending'
  | 'needs_input'
  | 'ready'
  | 'draft_saved'
  | 'published'
  | 'skipped'
  | 'archived';

export interface SuggestedTagEntry {
  slug: string;
  relevance_weight: number;
}

export interface IntakeVariantEntry {
  label: string;
  attributes: Record<string, unknown>;
  price: number | null;
  compare_at_price: number | null;
  sku: string | null;
  weight_grams: number;
  is_available: true;
  track_inventory: false;
}

export interface AiFinopsStatus {
  monthly_cap_usd: number;
  month_spend_usd: number;
  remaining_usd: number;
  total_jobs: number;
  pending_review_items: number;
}

export interface DuplicateHashMatch {
  intake_item_id: string;
  committed_product_id: string | null;
  matched_hash: string;
}

export interface ProductIntakeJob {
  id: string;
  created_by: string | null;
  source_channel: 'web_admin' | 'telegram';
  processing_mode: IntakeProcessingMode;
  backdrop_preset: string;
  video_duration_sec: number;
  status: IntakeJobStatus;
  total_items: number;
  processed_items: number;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductIntakeItem {
  id: string;
  job_id: string;
  source_hashes: string[];
  raw_storage_paths: string[];
  studio_image_urls: string[];
  showcase_video_url: string | null;
  title: string | null;
  slug: string | null;
  short_description: string | null;
  long_description: string | null;
  bullet_points: string[];
  base_price: number | null;
  compare_at_price: number | null;
  sku: string | null;
  weight_grams: number | null;
  category_id: string | null;
  subcategory_id: string | null;
  suggested_tag_slugs: SuggestedTagEntry[];
  suggested_collection_slugs: string[];
  is_personalizable: boolean;
  personalization_schema: Record<string, unknown>;
  is_hamper_eligible: boolean;
  dimensions_care: Record<string, unknown>;
  variants: IntakeVariantEntry[];
  seo_title: string | null;
  seo_description: string | null;
  review_status: IntakeItemReviewStatus;
  committed_product_id: string | null;
  audit_receipt: Record<string, unknown> | null;
  missing_required_fields: string[];
  confidence_score: number | null;
  created_at: string;
  updated_at: string;
}

export interface IntakeCategoryOption {
  id: string;
  name: string;
  slug: string;
  sort_order: number;
  is_active: boolean;
}

export interface IntakeSubcategoryOption {
  id: string;
  category_id: string;
  name: string;
  slug: string;
  sort_order: number;
  is_active: boolean;
}

export interface IntakeGiftTagOption {
  id: string;
  slug: string;
  label: string;
  group_type: string;
  icon: string | null;
  sort_order: number;
  is_active: boolean;
}

export interface IntakeCollectionOption {
  id: string;
  slug: string;
  title: string;
  collection_type: string;
  is_active: boolean;
}

export interface IntakeTaxonomyData {
  categories: IntakeCategoryOption[];
  subcategories: IntakeSubcategoryOption[];
  giftTags: IntakeGiftTagOption[];
  collections: IntakeCollectionOption[];
}

export interface CreateIntakeJobInput {
  processingMode: IntakeProcessingMode;
  backdropPreset: IntakeBackdropPreset;
  videoDurationSec: number;
  totalItems: number;
  createdBy?: string | null;
}

export interface CreateIntakeItemInput {
  jobId: string;
  sourceHashes: string[];
  rawStoragePaths: string[];
  studioImageUrls?: string[];
  showcaseVideoUrl?: string | null;
  title?: string | null;
  slug?: string | null;
  shortDescription?: string | null;
  basePrice?: number | null;
  compareAtPrice?: number | null;
  sku?: string | null;
  weightGrams?: number | null;
  reviewStatus?: IntakeItemReviewStatus;
  missingRequiredFields?: string[];
}

export interface UpdateIntakeItemPatch {
  studio_image_urls?: string[];
  showcase_video_url?: string | null;
  title?: string | null;
  slug?: string | null;
  short_description?: string | null;
  long_description?: string | null;
  bullet_points?: string[];
  base_price?: number | null;
  compare_at_price?: number | null;
  sku?: string | null;
  weight_grams?: number | null;
  category_id?: string | null;
  subcategory_id?: string | null;
  suggested_tag_slugs?: SuggestedTagEntry[];
  suggested_collection_slugs?: string[];
  is_personalizable?: boolean;
  personalization_schema?: Record<string, unknown>;
  is_hamper_eligible?: boolean;
  dimensions_care?: Record<string, unknown>;
  variants?: IntakeVariantEntry[];
  seo_title?: string | null;
  seo_description?: string | null;
  review_status?: IntakeItemReviewStatus;
  missing_required_fields?: string[];
  confidence_score?: number | null;
}

export interface StudioGenerateViewsResult {
  fallbackToFreeStudio: boolean;
  reason?: string;
  studioImageUrls: string[];
  storagePaths: string[];
  estimatedUsd?: number;
}

export interface KnownPriceMetaPayload {
  price: number | null;
  compare_at_price: number | null;
  sku: string | null;
  weight_grams: number | null;
  source?: 'csv_manifest' | 'xlsx_manifest' | 'filename_token' | 'manual' | 'intake_preflight' | null;
}

export interface VisionScanResult {
  item: ProductIntakeItem;
  fallbackUsed: boolean;
  fallbackReason?: string;
  estimatedUsd?: number;
}

export interface BatchDraftCommitResult {
  committed_count: number;
  skipped_count: number;
  product_ids: string[];
}

type RpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
};

async function invokeRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const client = supabaseClient as unknown as RpcClient;
  const { data, error } = await client.rpc(fn, args);
  if (error) {
    const err = new Error(error.message) as Error & { code?: string };
    err.code = error.code;
    throw err;
  }
  return data as T;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function asNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function parseSuggestedTags(value: unknown): SuggestedTagEntry[] {
  if (!Array.isArray(value)) return [];
  const out: SuggestedTagEntry[] = [];
  for (const entry of value) {
    if (typeof entry === 'string' && entry.trim()) {
      out.push({ slug: entry.trim(), relevance_weight: 5 });
    } else if (entry && typeof entry === 'object') {
      const obj = entry as Record<string, unknown>;
      const slug =
        typeof obj.slug === 'string'
          ? obj.slug.trim()
          : typeof obj.tag_slug === 'string'
            ? obj.tag_slug.trim()
            : '';
      if (!slug) continue;
      const rawWeight = Number(obj.relevance_weight ?? obj.weight ?? 5);
      const weight = Number.isFinite(rawWeight)
        ? Math.min(100, Math.max(1, Math.round(rawWeight)))
        : 5;
      out.push({ slug, relevance_weight: weight });
    }
  }
  return out;
}

function parseVariants(value: unknown): IntakeVariantEntry[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is Record<string, unknown> => Boolean(v) && typeof v === 'object')
    .map((v) => ({
      label: typeof v.label === 'string' && v.label.trim() ? v.label.trim() : 'Standard',
      attributes: asRecord(v.attributes),
      price: asNumberOrNull(v.price),
      compare_at_price: asNumberOrNull(v.compare_at_price),
      sku: typeof v.sku === 'string' && v.sku.trim() ? v.sku.trim() : null,
      weight_grams: Math.max(0, Math.round(asNumberOrNull(v.weight_grams) ?? 250)),
      is_available: true as const,
      track_inventory: false as const,
    }));
}

export function computeMissingRequiredFields(item: {
  title?: string | null;
  category_id?: string | null;
  base_price?: number | null;
}): string[] {
  const missing: string[] = [];
  if (!item.title || !item.title.trim()) {
    missing.push('title');
  }
  if (!item.category_id) {
    missing.push('category_id');
  }
  if (
    item.base_price === null ||
    item.base_price === undefined ||
    !Number.isFinite(item.base_price) ||
    item.base_price < 0
  ) {
    missing.push('price');
  }
  return missing;
}

function normalizeIntakeItem(raw: Record<string, unknown>): ProductIntakeItem {
  const basePrice = asNumberOrNull(raw.base_price);
  const title = typeof raw.title === 'string' ? raw.title : null;
  const categoryId = typeof raw.category_id === 'string' ? raw.category_id : null;
  const rawMissing = asStringArray(raw.missing_required_fields);
  const missingFields =
    rawMissing.length > 0
      ? rawMissing
      : computeMissingRequiredFields({ title, category_id: categoryId, base_price: basePrice });

  return {
    id: String(raw.id),
    job_id: String(raw.job_id),
    source_hashes: asStringArray(raw.source_hashes),
    raw_storage_paths: asStringArray(raw.raw_storage_paths),
    studio_image_urls: asStringArray(raw.studio_image_urls),
    showcase_video_url: typeof raw.showcase_video_url === 'string' ? raw.showcase_video_url : null,
    title,
    slug: typeof raw.slug === 'string' ? raw.slug : null,
    short_description: typeof raw.short_description === 'string' ? raw.short_description : null,
    long_description: typeof raw.long_description === 'string' ? raw.long_description : null,
    bullet_points: asStringArray(raw.bullet_points),
    base_price: basePrice,
    compare_at_price: asNumberOrNull(raw.compare_at_price),
    sku: typeof raw.sku === 'string' ? raw.sku : null,
    weight_grams: asNumberOrNull(raw.weight_grams),
    category_id: categoryId,
    subcategory_id: typeof raw.subcategory_id === 'string' ? raw.subcategory_id : null,
    suggested_tag_slugs: parseSuggestedTags(raw.suggested_tag_slugs),
    suggested_collection_slugs: asStringArray(raw.suggested_collection_slugs),
    is_personalizable: Boolean(raw.is_personalizable),
    personalization_schema: asRecord(raw.personalization_schema),
    is_hamper_eligible: Boolean(raw.is_hamper_eligible),
    dimensions_care: asRecord(raw.dimensions_care),
    variants: parseVariants(raw.variants),
    seo_title: typeof raw.seo_title === 'string' ? raw.seo_title : null,
    seo_description: typeof raw.seo_description === 'string' ? raw.seo_description : null,
    review_status: (raw.review_status as IntakeItemReviewStatus) ?? 'pending',
    committed_product_id:
      typeof raw.committed_product_id === 'string' ? raw.committed_product_id : null,
    audit_receipt:
      raw.audit_receipt && typeof raw.audit_receipt === 'object'
        ? (raw.audit_receipt as Record<string, unknown>)
        : null,
    missing_required_fields: missingFields,
    confidence_score: asNumberOrNull(raw.confidence_score),
    created_at: String(raw.created_at),
    updated_at: String(raw.updated_at),
  };
}

function slugifySafe(input: string): string {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || `gift-${Date.now()}`;
}

function sanitizeFileName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || `asset-${Date.now()}.bin`;
}

async function extractEdgeErrorDetails(
  error: unknown,
): Promise<{ message: string; code?: string }> {
  if (!error || typeof error !== 'object') {
    return { message: 'Edge function invocation failed.' };
  }
  const errObj = error as { message?: string; context?: Response };
  if (errObj.context && typeof errObj.context.clone === 'function') {
    try {
      const payload = (await errObj.context.clone().json()) as {
        error?: string;
        code?: string;
        reason?: string;
      };
      return {
        message: payload.error || payload.reason || errObj.message || 'Edge function error',
        code: payload.code,
      };
    } catch {
      // ignore non-JSON body
    }
  }
  return { message: errObj.message || 'Edge function invocation failed.' };
}

/**
 * Checks SHA-256 hashes against existing non-skipped/non-archived intake items.
 */
export async function checkDuplicateIntakeHashes(
  hashes: string[],
): Promise<DuplicateHashMatch[]> {
  if (hashes.length === 0) return [];
  const data = await invokeRpc<DuplicateHashMatch[] | null>(
    'check_duplicate_intake_hashes',
    { p_hashes: hashes },
  );
  return Array.isArray(data) ? data : [];
}

/**
 * Reads current monthly AI FinOps budget status and intake queue summary.
 */
export async function getAiFinopsStatus(): Promise<AiFinopsStatus> {
  try {
    const data = await invokeRpc<Record<string, unknown>>(
      'admin_get_ai_finops_status',
      {},
    );
    return {
      monthly_cap_usd: Number(data?.monthly_cap_usd ?? 50),
      month_spend_usd: Number(data?.month_spend_usd ?? 0),
      remaining_usd: Number(data?.remaining_usd ?? 50),
      total_jobs: Number(data?.total_jobs ?? 0),
      pending_review_items: Number(data?.pending_review_items ?? 0),
    };
  } catch (err) {
    const code = (err as { code?: string })?.code;
    // Graceful fallback if 0013 migration has not been applied yet in a local environment
    if (code === '42883' || (err instanceof Error && err.message.includes('admin_get_ai_finops_status'))) {
      const { count } = await supabaseClient
        .from('product_intake_jobs')
        .select('id', { count: 'exact', head: true });
      return {
        monthly_cap_usd: 50,
        month_spend_usd: 0,
        remaining_usd: 50,
        total_jobs: count ?? 0,
        pending_review_items: 0,
      };
    }
    throw err;
  }
}

/**
 * Loads live catalog taxonomy (categories, subcategories, gift tags, collections)
 * for workbench editing and client fallback reconciliation.
 */
export async function fetchIntakeTaxonomy(): Promise<IntakeTaxonomyData> {
  const [catRes, subRes, tagRes, colRes] = await Promise.all([
    supabaseClient
      .from('categories')
      .select('id, name, slug, sort_order, is_active')
      .order('sort_order', { ascending: true }),
    supabaseClient
      .from('subcategories')
      .select('id, category_id, name, slug, sort_order, is_active')
      .order('sort_order', { ascending: true }),
    supabaseClient
      .from('gift_tags')
      .select('id, slug, label, group_type, icon, sort_order, is_active')
      .order('sort_order', { ascending: true }),
    supabaseClient
      .from('collections')
      .select('id, slug, title, collection_type, is_active')
      .order('title', { ascending: true }),
  ]);

  if (catRes.error) throw new Error(catRes.error.message);
  if (subRes.error) throw new Error(subRes.error.message);
  if (tagRes.error) throw new Error(tagRes.error.message);
  if (colRes.error) throw new Error(colRes.error.message);

  return {
    categories: (catRes.data ?? []) as IntakeCategoryOption[],
    subcategories: (subRes.data ?? []) as IntakeSubcategoryOption[],
    giftTags: (tagRes.data ?? []) as IntakeGiftTagOption[],
    collections: (colRes.data ?? []) as IntakeCollectionOption[],
  };
}

/**
 * Lists recent intake jobs ordered newest first.
 */
export async function listIntakeJobs(limit = 20): Promise<ProductIntakeJob[]> {
  const { data, error } = await supabaseClient
    .from('product_intake_jobs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as ProductIntakeJob[];
}

/**
 * Fetches a single intake job and all its staged/reviewed items.
 */
export async function getIntakeJobWithItems(jobId: string): Promise<{
  job: ProductIntakeJob;
  items: ProductIntakeItem[];
}> {
  const [jobRes, itemsRes] = await Promise.all([
    supabaseClient
      .from('product_intake_jobs')
      .select('*')
      .eq('id', jobId)
      .single(),
    supabaseClient
      .from('product_intake_items')
      .select('*')
      .eq('job_id', jobId)
      .order('created_at', { ascending: true }),
  ]);

  if (jobRes.error) throw new Error(jobRes.error.message);
  if (itemsRes.error) throw new Error(itemsRes.error.message);

  return {
    job: jobRes.data as unknown as ProductIntakeJob,
    items: (itemsRes.data ?? []).map((row) =>
      normalizeIntakeItem(row as unknown as Record<string, unknown>),
    ),
  };
}

/**
 * Creates a new product_intake_jobs record.
 */
export async function createIntakeJob(
  input: CreateIntakeJobInput,
): Promise<ProductIntakeJob> {
  const { data, error } = await supabaseClient
    .from('product_intake_jobs')
    .insert({
      created_by: input.createdBy ?? null,
      source_channel: 'web_admin',
      processing_mode: input.processingMode,
      backdrop_preset: input.backdropPreset,
      video_duration_sec: input.videoDurationSec,
      status: 'processing',
      total_items: input.totalItems,
      processed_items: 0,
    })
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data as unknown as ProductIntakeJob;
}

/**
 * Updates progress or status of a product_intake_jobs row.
 */
export async function updateIntakeJob(
  jobId: string,
  patch: Partial<Pick<ProductIntakeJob, 'status' | 'processed_items' | 'total_items' | 'error_message'>>,
): Promise<ProductIntakeJob> {
  const { data, error } = await supabaseClient
    .from('product_intake_jobs')
    .update({
      ...patch,
      updated_at: new Date().toISOString(),
    })
    .eq('id', jobId)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data as unknown as ProductIntakeJob;
}

/**
 * Creates a staged product_intake_items record inside a job.
 */
export async function createIntakeItem(
  input: CreateIntakeItemInput,
): Promise<ProductIntakeItem> {
  const basePayload = {
    job_id: input.jobId,
    source_hashes: input.sourceHashes,
    raw_storage_paths: input.rawStoragePaths,
    studio_image_urls: input.studioImageUrls ?? [],
    showcase_video_url: input.showcaseVideoUrl ?? null,
    title: input.title ?? null,
    slug: input.slug ?? null,
    short_description: input.shortDescription ?? null,
    base_price: input.basePrice ?? null,
    compare_at_price: input.compareAtPrice ?? null,
    sku: input.sku ?? null,
    weight_grams: input.weightGrams ?? 250,
    review_status: input.reviewStatus ?? 'pending',
    variants: [
      {
        label: 'Standard',
        attributes: {},
        price: input.basePrice ?? null,
        compare_at_price: input.compareAtPrice ?? null,
        sku: input.sku ?? null,
        weight_grams: input.weightGrams ?? 250,
        is_available: true,
        track_inventory: false,
      },
    ] as unknown as Json,
  };

  const missingFields =
    input.missingRequiredFields ??
    computeMissingRequiredFields({
      title: input.title ?? null,
      category_id: null,
      base_price: input.basePrice ?? null,
    });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const table = supabaseClient.from('product_intake_items') as any;
  let res = await table
    .insert({
      ...basePayload,
      missing_required_fields: missingFields,
    })
    .select('*')
    .single();

  if (res.error?.code === '42703') {
    res = await table.insert(basePayload).select('*').single();
  }

  if (res.error) throw new Error(res.error.message);
  return normalizeIntakeItem(res.data as Record<string, unknown>);
}

/**
 * Updates editable fields on an intake item and keeps missing_required_fields synced.
 */
export async function updateIntakeItem(
  itemId: string,
  patch: UpdateIntakeItemPatch,
): Promise<ProductIntakeItem> {
  const payload: Record<string, unknown> = {
    ...patch,
    updated_at: new Date().toISOString(),
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const table = supabaseClient.from('product_intake_items') as any;
  let res = await table
    .update(payload)
    .eq('id', itemId)
    .select('*')
    .single();

  if (res.error?.code === '42703') {
    const fallbackPayload = { ...payload };
    delete fallbackPayload.missing_required_fields;
    delete fallbackPayload.confidence_score;
    res = await table
      .update(fallbackPayload)
      .eq('id', itemId)
      .select('*')
      .single();
  }

  if (res.error) throw new Error(res.error.message);
  return normalizeIntakeItem(res.data as Record<string, unknown>);
}

/**
 * Uploads validated raw smartphone assets to the private `intake-raw` bucket.
 */
export async function uploadRawIntakeImages(params: {
  jobId: string;
  groupId: string;
  files: File[];
}): Promise<string[]> {
  const paths: string[] = [];
  for (let i = 0; i < params.files.length; i += 1) {
    const file = params.files[i];
    if (!file) continue;
    const objectPath = `${params.jobId}/${params.groupId}/raw-${i + 1}-${sanitizeFileName(file.name)}`;
    const { error } = await supabaseClient.storage
      .from('intake-raw')
      .upload(objectPath, file, {
        contentType: file.type || 'image/jpeg',
        upsert: true,
      });
    if (error) {
      throw new Error(`Failed to upload raw asset "${file.name}": ${error.message}`);
    }
    paths.push(objectPath);
  }
  return paths;
}

/**
 * Generates short-lived signed URLs for private `intake-raw` images so the
 * workbench Before/After toggle can render original smartphone captures.
 */
export async function getSignedRawImageUrls(
  rawStoragePaths: string[],
  expiresInSec = 3600,
): Promise<string[]> {
  if (rawStoragePaths.length === 0) return [];
  const normalizedPaths = rawStoragePaths.map((p) =>
    p.replace(/^\/+/, '').replace(/^intake-raw\//, ''),
  );

  const { data, error } = await supabaseClient.storage
    .from('intake-raw')
    .createSignedUrls(normalizedPaths, expiresInSec);

  if (error || !data) {
    return [];
  }

  return data
    .map((entry) => entry.signedUrl)
    .filter((url): url is string => typeof url === 'string' && url.length > 0);
}

/**
 * Uploads 4:5 studio WebP blobs to the public `catalog-media` bucket.
 */
export async function uploadStudioImages(params: {
  jobId: string;
  itemId: string;
  blobs: Blob[];
  filePrefix?: string;
}): Promise<string[]> {
  const urls: string[] = [];
  const stamp = Date.now();
  const prefix = params.filePrefix ?? 'studio';

  for (let i = 0; i < params.blobs.length; i += 1) {
    const blob = params.blobs[i];
    if (!blob) continue;
    const ext = blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/png' ? 'png' : 'webp';
    const objectPath = `studio/${params.jobId}/${params.itemId}/${prefix}-${i + 1}-${stamp}.${ext}`;
    const { error } = await supabaseClient.storage
      .from('catalog-media')
      .upload(objectPath, blob, {
        contentType: blob.type || 'image/webp',
        upsert: true,
      });

    if (error) {
      throw new Error(`Failed to upload 4:5 studio view ${i + 1}: ${error.message}`);
    }

    const { data: urlData } = supabaseClient.storage
      .from('catalog-media')
      .getPublicUrl(objectPath);

    urls.push(urlData.publicUrl);
  }

  return urls;
}

/**
 * Uploads a generated MP4 showcase video to the public `catalog-media` bucket.
 */
export async function uploadShowcaseVideo(params: {
  jobId: string;
  itemId: string;
  videoBlob: Blob;
}): Promise<string> {
  const objectPath = `studio/${params.jobId}/${params.itemId}/showcase-${Date.now()}.mp4`;
  const { error } = await supabaseClient.storage
    .from('catalog-media')
    .upload(objectPath, params.videoBlob, {
      contentType: 'video/mp4',
      upsert: true,
    });

  if (error) {
    throw new Error(`Failed to upload showcase video: ${error.message}`);
  }

  const { data: urlData } = supabaseClient.storage
    .from('catalog-media')
    .getPublicUrl(objectPath);

  return urlData.publicUrl;
}

/**
 * Invokes `studio-generate-views` Edge Function for AI Editorial Studio mode.
 * Returns `fallbackToFreeStudio: true` cleanly if API keys are missing or FinOps cap is reached.
 */
export async function invokeStudioGenerateViews(params: {
  intakeItemId: string;
  backdropPreset: IntakeBackdropPreset;
  sourceStoragePaths: string[];
  viewsCount?: number;
}): Promise<StudioGenerateViewsResult> {
  const edgeBackdrop =
    params.backdropPreset === 'studio_white' ? 'crisp_white' : params.backdropPreset;

  try {
    const { data, error } = await supabaseClient.functions.invoke(
      'studio-generate-views',
      {
        body: {
          intake_item_id: params.intakeItemId,
          backdrop_preset: edgeBackdrop,
          source_storage_paths: params.sourceStoragePaths,
          views_count: params.viewsCount ?? 3,
        },
      },
    );

    if (error) {
      const details = await extractEdgeErrorDetails(error);
      return {
        fallbackToFreeStudio: true,
        reason: details.message,
        studioImageUrls: [],
        storagePaths: [],
      };
    }

    const payload = (data ?? {}) as {
      fallback_to_free_studio?: boolean;
      reason?: string;
      studio_image_urls?: string[];
      storage_paths?: string[];
      estimated_usd?: number;
    };

    if (payload.fallback_to_free_studio) {
      return {
        fallbackToFreeStudio: true,
        reason: payload.reason ?? 'FinOps cap reached or AI Studio unavailable.',
        studioImageUrls: [],
        storagePaths: [],
      };
    }

    return {
      fallbackToFreeStudio: false,
      studioImageUrls: Array.isArray(payload.studio_image_urls)
        ? payload.studio_image_urls
        : [],
      storagePaths: Array.isArray(payload.storage_paths) ? payload.storage_paths : [],
      estimatedUsd: payload.estimated_usd,
    };
  } catch (err) {
    return {
      fallbackToFreeStudio: true,
      reason: err instanceof Error ? err.message : 'AI Editorial Studio unavailable.',
      studioImageUrls: [],
      storagePaths: [],
    };
  }
}

/**
 * Invokes `vision-scan-product` Edge Function to populate catalog fields, taxonomy,
 * and Gift Finder tags. Gracefully falls back to client draft state (never guessing price)
 * if AI_LLM_API_KEY is unconfigured or the FinOps ceiling is exceeded.
 */
export async function invokeVisionScanProduct(params: {
  intakeItemId: string;
  imageUrls?: string[];
  knownPriceMeta?: KnownPriceMetaPayload;
  sourceHint?: string;
  fallbackTitleHint?: string;
}): Promise<VisionScanResult> {
  try {
    const { data, error } = await supabaseClient.functions.invoke(
      'vision-scan-product',
      {
        body: {
          intake_item_id: params.intakeItemId,
          image_urls: params.imageUrls,
          known_price_meta: params.knownPriceMeta,
          source_hint: params.sourceHint,
        },
      },
    );

    if (error) {
      const details = await extractEdgeErrorDetails(error);
      return await applyClientVisionFallback(
        params.intakeItemId,
        params.knownPriceMeta,
        params.fallbackTitleHint,
        details.message,
      );
    }

    const payload = (data ?? {}) as {
      item?: Record<string, unknown>;
      usage?: { estimated_usd?: number };
    };

    if (!payload.item) {
      return await applyClientVisionFallback(
        params.intakeItemId,
        params.knownPriceMeta,
        params.fallbackTitleHint,
        'Vision scanner returned an empty item payload.',
      );
    }

    return {
      item: normalizeIntakeItem(payload.item),
      fallbackUsed: false,
      estimatedUsd: payload.usage?.estimated_usd,
    };
  } catch (err) {
    return await applyClientVisionFallback(
      params.intakeItemId,
      params.knownPriceMeta,
      params.fallbackTitleHint,
      err instanceof Error ? err.message : 'Vision scanner unavailable.',
    );
  }
}

async function applyClientVisionFallback(
  intakeItemId: string,
  knownPriceMeta: KnownPriceMetaPayload | undefined,
  fallbackTitleHint: string | undefined,
  reason: string,
): Promise<VisionScanResult> {
  const cleanTitle = (fallbackTitleHint ?? '').trim();
  const basePrice =
    knownPriceMeta?.price !== undefined &&
    knownPriceMeta?.price !== null &&
    Number.isFinite(knownPriceMeta.price) &&
    knownPriceMeta.price >= 0
      ? Math.round(knownPriceMeta.price * 100) / 100
      : null;
  const compareAtPrice =
    knownPriceMeta?.compare_at_price !== undefined &&
    knownPriceMeta?.compare_at_price !== null &&
    Number.isFinite(knownPriceMeta.compare_at_price) &&
    knownPriceMeta.compare_at_price >= 0
      ? Math.round(knownPriceMeta.compare_at_price * 100) / 100
      : null;
  const weightGrams =
    knownPriceMeta?.weight_grams !== undefined &&
    knownPriceMeta?.weight_grams !== null &&
    Number.isFinite(knownPriceMeta.weight_grams)
      ? Math.max(0, Math.round(knownPriceMeta.weight_grams))
      : 250;

  const missing = computeMissingRequiredFields({
    title: cleanTitle || null,
    category_id: null,
    base_price: basePrice,
  });

  const updated = await updateIntakeItem(intakeItemId, {
    title: cleanTitle || null,
    slug: cleanTitle ? slugifySafe(cleanTitle) : null,
    base_price: basePrice,
    compare_at_price: compareAtPrice,
    sku: knownPriceMeta?.sku ?? null,
    weight_grams: weightGrams,
    variants: [
      {
        label: 'Standard',
        attributes: {},
        price: basePrice,
        compare_at_price: compareAtPrice,
        sku: knownPriceMeta?.sku ?? null,
        weight_grams: weightGrams,
        is_available: true,
        track_inventory: false,
      },
    ],
    seo_title: cleanTitle ? cleanTitle.slice(0, 160) : null,
    missing_required_fields: missing,
    review_status: 'needs_input',
  });

  return {
    item: updated,
    fallbackUsed: true,
    fallbackReason: reason,
  };
}

/**
 * Atomically commits a single intake item to products, product_media,
 * product_variants (Always-Available defaults), gift tags, and collections.
 */
export async function commitIntakeItemToCatalog(
  intakeItemId: string,
  targetStatus: 'draft' | 'active',
): Promise<string> {
  return await invokeRpc<string>('commit_intake_item_to_catalog', {
    p_intake_item_id: intakeItemId,
    p_target_status: targetStatus,
  });
}

/**
 * Batch-commits every 'ready' uncommitted item in an intake job as 'draft'.
 */
export async function commitReadyIntakeJobAsDrafts(
  jobId: string,
): Promise<BatchDraftCommitResult> {
  const result = await invokeRpc<Record<string, unknown>>(
    'commit_ready_intake_job_as_drafts',
    { p_job_id: jobId },
  );
  return {
    committed_count: Number(result?.committed_count ?? 0),
    skipped_count: Number(result?.skipped_count ?? 0),
    product_ids: asStringArray(result?.product_ids),
  };
}
