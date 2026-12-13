import { z } from 'npm:zod@3.24.2';

/**
 * Strict Zod schema for raw multimodal Vision Scanner output (Deno Edge Runtime).
 * Keep aligned with src/features/admin/auto-list/lib/visionReconciler.ts.
 */
export const visionTagSuggestionSchema = z.object({
  slug: z.string().trim().min(1),
  relevance_weight: z.number().min(1).max(10),
});

export const visionVariantRawSchema = z.object({
  label: z.string().trim().min(1).max(120),
  attributes: z.record(z.unknown()).optional().default({}),
  price: z.number().nullable().optional(),
  compare_at_price: z.number().nullable().optional(),
  sku: z.string().trim().nullable().optional(),
  weight_grams: z.number().int().nonnegative().nullable().optional(),
});

export const visionScannerRawSchema = z.object({
  title: z.string().trim().max(200),
  slug: z.string().trim().max(220),
  category_id: z.string().trim(),
  subcategory_id: z.string().trim().nullable(),
  short_description: z.string().trim().max(500),
  long_description: z.string().trim().max(4000),
  bullet_points: z.array(z.string().trim().min(1).max(300)).max(12).default([]),
  gift_tag_slugs: z.array(visionTagSuggestionSchema).default([]),
  suggested_collection_slugs: z.array(z.string().trim().min(1)).default([]),
  is_personalizable: z.boolean().default(false),
  personalization_schema: z.record(z.unknown()).default({}),
  is_hamper_eligible: z.boolean().default(false),
  dimensions_care: z.record(z.unknown()).default({}),
  variants: z.array(visionVariantRawSchema).default([]),
  seo_title: z.string().trim().max(160),
  seo_description: z.string().trim().max(320),
  confidence_score: z.number().min(0).max(1),
});

export type VisionTagSuggestion = z.infer<typeof visionTagSuggestionSchema>;
export type VisionVariantRaw = z.infer<typeof visionVariantRawSchema>;
export type VisionScannerRawOutput = z.infer<typeof visionScannerRawSchema>;

export interface TaxonomyCategory {
  id: string;
  name?: string;
  slug?: string;
  is_active?: boolean;
}

export interface TaxonomySubcategory {
  id: string;
  category_id: string;
  name?: string;
  slug?: string;
  is_active?: boolean;
}

export interface TaxonomyGiftTag {
  id?: string;
  slug: string;
  label?: string;
  group_type?: string;
  is_active?: boolean;
}

export interface TaxonomyCollection {
  id?: string;
  slug: string;
  title?: string;
  is_active?: boolean;
}

export interface LiveTaxonomy {
  categories: TaxonomyCategory[];
  subcategories: TaxonomySubcategory[];
  giftTags: TaxonomyGiftTag[];
  collections: TaxonomyCollection[];
}

export interface KnownPriceMeta {
  price?: number | null;
  compare_at_price?: number | null;
  sku?: string | null;
  weight_grams?: number | null;
  source?: 'csv_manifest' | 'xlsx_manifest' | 'filename_token' | 'manual' | 'intake_preflight' | null;
}

export interface ReconciledVariant {
  label: string;
  attributes: Record<string, unknown>;
  price: number | null;
  compare_at_price: number | null;
  sku: string | null;
  weight_grams: number;
  is_available: true;
  track_inventory: false;
}

export interface ReconciledVisionOutput {
  title: string;
  slug: string;
  short_description: string;
  long_description: string;
  bullet_points: string[];
  base_price: number | null;
  compare_at_price: number | null;
  category_id: string | null;
  subcategory_id: string | null;
  suggested_tag_slugs: Array<{ slug: string; relevance_weight: number }>;
  suggested_collection_slugs: string[];
  is_personalizable: boolean;
  personalization_schema: Record<string, unknown>;
  is_hamper_eligible: boolean;
  dimensions_care: Record<string, unknown>;
  variants: ReconciledVariant[];
  seo_title: string;
  seo_description: string;
  confidence_score: number;
  missing_required_fields: string[];
  review_status: 'needs_input' | 'ready';
}

export function slugifyTitle(input: string): string {
  const normalized = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'gift-item';
}

function sanitizeKnownPrice(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.round(value * 100) / 100;
}

function sanitizeWeightGrams(
  primary: number | null | undefined,
  fallback: number | null | undefined,
): number {
  if (typeof primary === 'number' && Number.isFinite(primary) && primary >= 0) {
    return Math.round(primary);
  }
  if (typeof fallback === 'number' && Number.isFinite(fallback) && fallback >= 0) {
    return Math.round(fallback);
  }
  return 250;
}

/**
 * Extracts raw JSON object text from a model response that may wrap output in markdown fences.
 */
export function extractJsonFromModelText(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch?.[1]?.trim() ?? trimmed;
  return JSON.parse(candidate);
}

/**
 * Reconciles multimodal vision output against live database taxonomy constraints,
 * enforces the Zero-Guessing Price Guard, and applies Giftology's Always-Available
 * stock policy across every variant.
 */
export function reconcileVisionOutputWithTaxonomy(
  rawOutput: VisionScannerRawOutput,
  liveTaxonomy: LiveTaxonomy,
  knownPriceMeta?: KnownPriceMeta | null,
): ReconciledVisionOutput {
  const activeCategories = new Set(
    liveTaxonomy.categories.filter((c) => c.is_active !== false).map((c) => c.id),
  );
  const category_id =
    rawOutput.category_id && activeCategories.has(rawOutput.category_id)
      ? rawOutput.category_id
      : null;

  const activeSubcategories = new Map(
    liveTaxonomy.subcategories
      .filter((s) => s.is_active !== false)
      .map((s) => [s.id, s.category_id]),
  );

  let subcategory_id: string | null = null;
  if (category_id !== null && rawOutput.subcategory_id) {
    const parentCategoryId = activeSubcategories.get(rawOutput.subcategory_id);
    if (parentCategoryId === category_id) {
      subcategory_id = rawOutput.subcategory_id;
    }
  }

  const activeTagSlugs = new Set(
    liveTaxonomy.giftTags.filter((t) => t.is_active !== false).map((t) => t.slug),
  );
  const dedupedTags = new Map<string, number>();
  for (const tag of rawOutput.gift_tag_slugs) {
    if (!activeTagSlugs.has(tag.slug)) continue;
    const clampedWeight = Math.min(10, Math.max(1, Math.round(tag.relevance_weight)));
    const existing = dedupedTags.get(tag.slug);
    if (existing === undefined || clampedWeight > existing) {
      dedupedTags.set(tag.slug, clampedWeight);
    }
  }
  const suggested_tag_slugs = Array.from(dedupedTags.entries()).map(
    ([slug, relevance_weight]) => ({ slug, relevance_weight }),
  );

  const activeCollectionSlugs = new Set(
    liveTaxonomy.collections.filter((c) => c.is_active !== false).map((c) => c.slug),
  );
  const suggested_collection_slugs = Array.from(
    new Set(
      rawOutput.suggested_collection_slugs.filter((slug) =>
        activeCollectionSlugs.has(slug),
      ),
    ),
  );

  // Zero-Guessing Price Guard: strictly discard any AI-generated prices.
  const base_price = sanitizeKnownPrice(knownPriceMeta?.price ?? null);
  const compare_at_price = sanitizeKnownPrice(knownPriceMeta?.compare_at_price ?? null);
  const fallbackSku = knownPriceMeta?.sku?.trim() || null;
  const fallbackWeight = knownPriceMeta?.weight_grams ?? null;

  // Always-Available Stock Policy: every variant defaults to is_available = true, track_inventory = false.
  const rawVariants = rawOutput.variants.length > 0
    ? rawOutput.variants
    : [{ label: 'Standard', attributes: {}, sku: fallbackSku, weight_grams: fallbackWeight }];

  const variants: ReconciledVariant[] = rawVariants.map((variant, index) => ({
    label: variant.label.trim() || 'Standard',
    attributes: variant.attributes ?? {},
    price: base_price,
    compare_at_price,
    sku: variant.sku?.trim() || (index === 0 ? fallbackSku : null),
    weight_grams: sanitizeWeightGrams(variant.weight_grams, fallbackWeight),
    is_available: true,
    track_inventory: false,
  }));

  const title = rawOutput.title.trim();
  const slug = slugifyTitle(rawOutput.slug || title);
  const short_description = rawOutput.short_description.trim();
  const long_description = rawOutput.long_description.trim();
  const seo_title = (rawOutput.seo_title.trim() || title).slice(0, 160);
  const seo_description = (
    rawOutput.seo_description.trim() || short_description
  ).slice(0, 320);

  const missing_required_fields: string[] = [];
  if (!title) {
    missing_required_fields.push('title');
  }
  if (category_id === null) {
    missing_required_fields.push('category_id');
  }
  if (base_price === null || base_price < 0) {
    missing_required_fields.push('price');
  }

  const review_status: 'needs_input' | 'ready' =
    missing_required_fields.length > 0 ? 'needs_input' : 'ready';

  return {
    title,
    slug,
    short_description,
    long_description,
    bullet_points: rawOutput.bullet_points.map((b) => b.trim()).filter(Boolean),
    base_price,
    compare_at_price,
    category_id,
    subcategory_id,
    suggested_tag_slugs,
    suggested_collection_slugs,
    is_personalizable: rawOutput.is_personalizable,
    personalization_schema: rawOutput.is_personalizable
      ? rawOutput.personalization_schema ?? {}
      : {},
    is_hamper_eligible: rawOutput.is_hamper_eligible,
    dimensions_care: rawOutput.dimensions_care ?? {},
    variants,
    seo_title,
    seo_description,
    confidence_score: Math.round(Math.min(1, Math.max(0, rawOutput.confidence_score)) * 10000) / 10000,
    missing_required_fields,
    review_status,
  };
}
