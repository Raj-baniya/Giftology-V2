import { parseSearchIntent, type ParsedSearchIntent } from '@/lib/searchParser';
import { supabaseClient } from '@/services/supabaseClient';

export interface SearchProductHit {
  id: string;
  title: string;
  slug: string;
  min_price: number;
  compare_at_price: number | null;
  primary_image_url: string | null;
  same_day_eligible: boolean;
  is_personalizable: boolean;
  delivery_sla_days: number;
}

export interface SearchCollectionHit {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  banner_url: string | null;
  collection_type: string;
}

export interface SearchTagHit {
  id: string;
  slug: string;
  label: string;
  group_type: string;
  icon: string | null;
}

export interface IntentSearchResponse {
  parsed: ParsedSearchIntent;
  products: SearchProductHit[];
  collections: SearchCollectionHit[];
  tags: SearchTagHit[];
  didYouMean: string | null;
  trendingFallback: SearchProductHit[];
  isZeroResult: boolean;
  isOfflineFallback: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function asNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function parseProducts(raw: unknown): SearchProductHit[] {
  if (!Array.isArray(raw)) return [];
  const hits: SearchProductHit[] = [];

  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec) continue;
    const id = asString(rec.id);
    const title = asString(rec.title);
    const slug = asString(rec.slug);
    if (!id || !title || !slug) continue;

    hits.push({
      id,
      title,
      slug,
      min_price: asNumber(rec.min_price, 0),
      compare_at_price: asNullableNumber(rec.compare_at_price),
      primary_image_url: asNullableString(rec.primary_image_url),
      same_day_eligible: Boolean(rec.same_day_eligible),
      is_personalizable: Boolean(rec.is_personalizable),
      delivery_sla_days: asNumber(rec.delivery_sla_days, 3),
    });
  }

  return hits;
}

function parseCollections(raw: unknown): SearchCollectionHit[] {
  if (!Array.isArray(raw)) return [];
  const hits: SearchCollectionHit[] = [];

  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec) continue;
    const id = asString(rec.id);
    const slug = asString(rec.slug);
    const title = asString(rec.title);
    if (!id || !slug || !title) continue;

    hits.push({
      id,
      slug,
      title,
      subtitle: asNullableString(rec.subtitle),
      banner_url: asNullableString(rec.banner_url),
      collection_type: asString(rec.collection_type, 'curated'),
    });
  }

  return hits;
}

function parseTags(raw: unknown): SearchTagHit[] {
  if (!Array.isArray(raw)) return [];
  const hits: SearchTagHit[] = [];

  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec) continue;
    const id = asString(rec.id);
    const slug = asString(rec.slug);
    const label = asString(rec.label);
    if (!id || !slug || !label) continue;

    hits.push({
      id,
      slug,
      label,
      group_type: asString(rec.group_type, 'occasion'),
      icon: asNullableString(rec.icon),
    });
  }

  return hits;
}

function buildEmptyResponse(
  parsed: ParsedSearchIntent,
  isOfflineFallback: boolean,
): IntentSearchResponse {
  const hasQuery = parsed.rawQuery.trim().length > 0;
  return {
    parsed,
    products: [],
    collections: [],
    tags: [],
    didYouMean: null,
    trendingFallback: [],
    isZeroResult: hasQuery,
    isOfflineFallback,
  };
}

/**
 * Parses natural Indian gifting queries for budget/occasion/recipient intent
 * and executes the PostgreSQL `search_catalog_intent` RPC with zero-dead-end
 * fallback handling when Supabase is offline or unconfigured.
 */
export async function executeIntentSearch(
  rawQuery: string,
  limit = 12,
): Promise<IntentSearchResponse> {
  const parsed = parseSearchIntent(rawQuery);
  const safeLimit = Math.min(Math.max(Math.floor(limit), 1), 48);

  if (
    parsed.cleanedQuery.length === 0 &&
    parsed.minPrice === null &&
    parsed.maxPrice === null &&
    rawQuery.trim().length === 0
  ) {
    return buildEmptyResponse(parsed, false);
  }

  try {
    const { data, error } = await supabaseClient.rpc('search_catalog_intent', {
      p_query: parsed.cleanedQuery,
      p_max_price: parsed.maxPrice,
      p_min_price: parsed.minPrice,
      p_limit: safeLimit,
    });

    if (error || data === null || data === undefined) {
      return buildEmptyResponse(parsed, true);
    }

    const payload = asRecord(data);
    if (!payload) {
      return buildEmptyResponse(parsed, true);
    }

    const products = parseProducts(payload.products);
    const collections = parseCollections(payload.collections);
    const tags = parseTags(payload.tags);
    const didYouMean = asNullableString(payload.did_you_mean ?? payload.didYouMean);
    const trendingFallback = parseProducts(
      payload.trending_fallback ?? payload.trendingFallback,
    );

    return {
      parsed,
      products,
      collections,
      tags,
      didYouMean,
      trendingFallback,
      isZeroResult:
        parsed.rawQuery.trim().length > 0 &&
        products.length === 0 &&
        collections.length === 0 &&
        tags.length === 0,
      isOfflineFallback: false,
    };
  } catch {
    return buildEmptyResponse(parsed, true);
  }
}
