import { supabaseClient } from '@/services/supabaseClient';

export interface GiftFinderTag {
  id: string;
  slug: string;
  label: string;
  group_type: string;
  icon: string | null;
  sort_order: number;
}

export interface GiftFinderTagGroups {
  recipients: GiftFinderTag[];
  occasions: GiftFinderTag[];
  personalities: GiftFinderTag[];
  interests: GiftFinderTag[];
  urgencies: GiftFinderTag[];
  isOfflineOrError: boolean;
}

export interface GiftFinderQueryParams {
  recipientSlug?: string | null;
  occasionSlug?: string | null;
  interestSlugs?: string[];
  minPrice?: number | null;
  maxPrice?: number | null;
  urgencyDays?: number | null;
  limit?: number;
  offset?: number;
}

export interface GiftRecommendation {
  product_id: string;
  title: string;
  slug: string;
  base_price: number;
  compare_at_price: number | null;
  primary_image_url: string | null;
  packaging_preview_url: string | null;
  is_personalizable: boolean;
  same_day_eligible: boolean;
  delivery_sla_days: number;
  match_score: number;
  fit_reason: string;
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

function emptyTagGroups(isOfflineOrError: boolean): GiftFinderTagGroups {
  return {
    recipients: [],
    occasions: [],
    personalities: [],
    interests: [],
    urgencies: [],
    isOfflineOrError,
  };
}

/**
 * Fetches active gift discovery tags from Supabase `gift_tags` grouped by wizard step.
 * Never returns dummy products; degrades cleanly if Supabase is offline or unseeded.
 */
export async function fetchGiftFinderTags(): Promise<GiftFinderTagGroups> {
  try {
    const { data, error } = await supabaseClient
      .from('gift_tags')
      .select('id, slug, label, group_type, icon, sort_order')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('label', { ascending: true });

    if (error || !data) {
      return emptyTagGroups(true);
    }

    const groups = emptyTagGroups(false);

    for (const row of data) {
      const tag: GiftFinderTag = {
        id: row.id,
        slug: row.slug,
        label: row.label,
        group_type: row.group_type,
        icon: row.icon,
        sort_order: row.sort_order,
      };

      switch (row.group_type) {
        case 'recipient':
        case 'relationship':
          groups.recipients.push(tag);
          break;
        case 'occasion':
          groups.occasions.push(tag);
          break;
        case 'personality':
          groups.personalities.push(tag);
          break;
        case 'interest':
          groups.interests.push(tag);
          break;
        case 'urgency':
          groups.urgencies.push(tag);
          break;
        default:
          break;
      }
    }

    return groups;
  } catch {
    return emptyTagGroups(true);
  }
}

function parseRecommendations(raw: unknown): GiftRecommendation[] {
  if (!Array.isArray(raw)) return [];

  const results: GiftRecommendation[] = [];
  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec) continue;

    const productId = asString(rec.product_id);
    const title = asString(rec.title);
    const slug = asString(rec.slug);
    if (!productId || !title || !slug) continue;

    results.push({
      product_id: productId,
      title,
      slug,
      base_price: asNumber(rec.base_price, 0),
      compare_at_price: asNullableNumber(rec.compare_at_price),
      primary_image_url: asNullableString(rec.primary_image_url),
      packaging_preview_url: asNullableString(rec.packaging_preview_url),
      is_personalizable: Boolean(rec.is_personalizable),
      same_day_eligible: Boolean(rec.same_day_eligible),
      delivery_sla_days: asNumber(rec.delivery_sla_days, 3),
      match_score: asNumber(rec.match_score, 0),
      fit_reason: asString(rec.fit_reason, 'Curated recommendation'),
    });
  }

  return results;
}

/**
 * Calls the PostgreSQL `recommend_gifts` RPC (aligned via 0007 migration)
 * and parses all returned rows safely without relying on stale generated types.
 */
export async function fetchGiftRecommendations(
  params: GiftFinderQueryParams,
): Promise<GiftRecommendation[]> {
  const recipientSlug = params.recipientSlug?.trim() || undefined;
  const occasionSlug = params.occasionSlug?.trim() || undefined;
  const interestSlugs =
    params.interestSlugs && params.interestSlugs.length > 0
      ? params.interestSlugs.map((s) => s.trim()).filter(Boolean)
      : undefined;

  const minPrice =
    typeof params.minPrice === 'number' && Number.isFinite(params.minPrice)
      ? Math.max(0, params.minPrice)
      : 0;
  const maxPrice =
    typeof params.maxPrice === 'number' && Number.isFinite(params.maxPrice)
      ? Math.max(minPrice, params.maxPrice)
      : 1_000_000;
  const urgencyDays =
    typeof params.urgencyDays === 'number' && Number.isFinite(params.urgencyDays)
      ? Math.max(0, Math.floor(params.urgencyDays))
      : undefined;

  const limitCount = Math.min(Math.max(Math.floor(params.limit ?? 12), 1), 60);
  const offsetCount = Math.max(Math.floor(params.offset ?? 0), 0);

  try {
    const { data, error } = await supabaseClient.rpc('recommend_gifts', {
      p_recipient_slug: recipientSlug,
      p_occasion_slug: occasionSlug,
      p_interest_slugs: interestSlugs,
      p_min_price: minPrice,
      p_max_price: maxPrice,
      p_urgency_days: urgencyDays,
      p_limit_count: limitCount,
      p_offset_count: offsetCount,
    });

    if (error || data === null || data === undefined) {
      return [];
    }

    return parseRecommendations(data as unknown);
  } catch {
    return [];
  }
}
