import { supabaseClient } from '@/services/supabaseClient';

export type GiftTagGroupType =
  | 'recipient'
  | 'occasion'
  | 'relationship'
  | 'personality'
  | 'interest'
  | 'urgency';

export interface NavGiftTag {
  id: string;
  slug: string;
  label: string;
  group_type: GiftTagGroupType;
  icon: string | null;
  sort_order: number;
}

export interface NavCollection {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  collection_type: string;
}

export interface NavigationData {
  tagsByGroup: Record<GiftTagGroupType, NavGiftTag[]>;
  collections: NavCollection[];
  isFallback: boolean;
}

const TAXONOMY_FALLBACK_TAGS: NavGiftTag[] = [
  { id: 'tax-rec-1', slug: 'partner', label: 'Partner', group_type: 'recipient', icon: null, sort_order: 1 },
  { id: 'tax-rec-2', slug: 'best-friend', label: 'Best Friend', group_type: 'recipient', icon: null, sort_order: 2 },
  { id: 'tax-rec-3', slug: 'parents', label: 'Parents', group_type: 'recipient', icon: null, sort_order: 3 },
  { id: 'tax-rec-4', slug: 'colleague', label: 'Colleague', group_type: 'recipient', icon: null, sort_order: 4 },
  { id: 'tax-occ-1', slug: 'birthday', label: 'Birthday', group_type: 'occasion', icon: null, sort_order: 1 },
  { id: 'tax-occ-2', slug: 'anniversary', label: 'Anniversary', group_type: 'occasion', icon: null, sort_order: 2 },
  { id: 'tax-occ-3', slug: 'housewarming', label: 'Housewarming', group_type: 'occasion', icon: null, sort_order: 3 },
  { id: 'tax-occ-4', slug: 'wedding', label: 'Wedding', group_type: 'occasion', icon: null, sort_order: 4 },
  { id: 'tax-per-1', slug: 'minimalist', label: 'Minimalist', group_type: 'personality', icon: null, sort_order: 1 },
  { id: 'tax-per-2', slug: 'sentimental', label: 'Sentimental', group_type: 'personality', icon: null, sort_order: 2 },
  { id: 'tax-per-3', slug: 'luxury', label: 'Luxury', group_type: 'personality', icon: null, sort_order: 3 },
  { id: 'tax-int-1', slug: 'coffee-lover', label: 'Coffee & Rituals', group_type: 'interest', icon: null, sort_order: 1 },
  { id: 'tax-int-2', slug: 'desk-sanctuary', label: 'Desk Sanctuary', group_type: 'interest', icon: null, sort_order: 2 },
  { id: 'tax-int-3', slug: 'wellness-self-care', label: 'Wellness & Self-Care', group_type: 'interest', icon: null, sort_order: 3 },
  { id: 'tax-urg-1', slug: 'same-day', label: 'Same-Day Dispatch', group_type: 'urgency', icon: null, sort_order: 1 },
];

function groupTags(tags: NavGiftTag[]): Record<GiftTagGroupType, NavGiftTag[]> {
  const grouped: Record<GiftTagGroupType, NavGiftTag[]> = {
    recipient: [],
    occasion: [],
    relationship: [],
    personality: [],
    interest: [],
    urgency: [],
  };

  for (const tag of tags) {
    if (tag.group_type in grouped) {
      grouped[tag.group_type].push(tag);
    }
  }

  return grouped;
}

const VALID_GROUP_TYPES = new Set<GiftTagGroupType>([
  'recipient',
  'occasion',
  'relationship',
  'personality',
  'interest',
  'urgency',
]);

/**
 * Queries active `gift_tags` and `collections` from Supabase.
 * Falls back cleanly to taxonomic navigation metadata (zero fake products)
 * if local dev Supabase is offline or unconfigured.
 */
export async function fetchNavigationData(): Promise<NavigationData> {
  try {
    const [tagsResponse, collectionsResponse] = await Promise.all([
      supabaseClient
        .from('gift_tags')
        .select('id, slug, label, group_type, icon, sort_order')
        .eq('is_active', true)
        .order('sort_order', { ascending: true }),
      supabaseClient
        .from('collections')
        .select('id, slug, title, subtitle, collection_type')
        .eq('is_active', true)
        .order('created_at', { ascending: false })
        .limit(8),
    ]);

    if (tagsResponse.error && collectionsResponse.error) {
      return {
        tagsByGroup: groupTags(TAXONOMY_FALLBACK_TAGS),
        collections: [],
        isFallback: true,
      };
    }

    const dbTags: NavGiftTag[] = (tagsResponse.data ?? [])
      .filter((row): row is typeof row & { group_type: GiftTagGroupType } =>
        VALID_GROUP_TYPES.has(row.group_type as GiftTagGroupType)
      )
      .map((row) => ({
        id: row.id,
        slug: row.slug,
        label: row.label,
        group_type: row.group_type,
        icon: row.icon,
        sort_order: row.sort_order,
      }));

    const dbCollections: NavCollection[] = (collectionsResponse.data ?? []).map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      subtitle: row.subtitle,
      collection_type: row.collection_type,
    }));

    const resolvedTags = dbTags.length > 0 ? dbTags : TAXONOMY_FALLBACK_TAGS;

    return {
      tagsByGroup: groupTags(resolvedTags),
      collections: dbCollections,
      isFallback: dbTags.length === 0,
    };
  } catch {
    return {
      tagsByGroup: groupTags(TAXONOMY_FALLBACK_TAGS),
      collections: [],
      isFallback: true,
    };
  }
}
