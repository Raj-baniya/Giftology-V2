import { supabaseClient } from '@/services/supabaseClient';

export interface PlayLinkedProduct {
  id: string;
  title: string;
  slug: string;
  short_description: string | null;
  default_variant_id: string | null;
  default_variant_label: string;
  price: number;
  image_url: string | null;
  is_available: boolean;
}

export interface PlayVideoItem {
  id: string;
  title: string;
  video_url: string;
  thumbnail_url: string | null;
  linked_product_id: string | null;
  likes_count: number;
  shares_count: number;
  created_at: string;
  liked_by_me: boolean;
  linked_product: PlayLinkedProduct | null;
}

export interface PlayCommentItem {
  id: string;
  video_id: string;
  user_id: string;
  author_name: string;
  body: string;
  created_at: string;
}

type UntypedRpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
};

export async function fetchPlayFeed(
  userId: string | null,
): Promise<PlayVideoItem[]> {
  const { data: videoRows, error } = await supabaseClient
    .from('play_videos')
    .select(
      'id, title, video_url, thumbnail_url, linked_product_id, likes_count, shares_count, created_at',
    )
    .eq('is_active', true)
    .order('created_at', { ascending: false })
    .limit(30);

  if (error) {
    throw new Error(error.message || 'Could not load Giftology Play feed');
  }

  const videos = videoRows ?? [];
  if (videos.length === 0) return [];

  const linkedProductIds = Array.from(
    new Set(
      videos
        .map((v) => v.linked_product_id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    ),
  );

  const videoIds = videos.map((v) => v.id);

  const [likesRes, productsRes, variantsRes, mediaRes] = await Promise.all([
    userId
      ? supabaseClient
          .from('play_likes')
          .select('video_id')
          .eq('user_id', userId)
          .in('video_id', videoIds)
      : Promise.resolve({ data: [] as Array<{ video_id: string }>, error: null }),
    linkedProductIds.length > 0
      ? supabaseClient
          .from('products')
          .select('id, title, slug, short_description, status')
          .in('id', linkedProductIds)
      : Promise.resolve({
          data: [] as Array<{
            id: string;
            title: string;
            slug: string;
            short_description: string | null;
            status: string;
          }>,
          error: null,
        }),
    linkedProductIds.length > 0
      ? supabaseClient
          .from('product_variants')
          .select('id, product_id, label, price, is_available')
          .in('product_id', linkedProductIds)
      : Promise.resolve({
          data: [] as Array<{
            id: string;
            product_id: string;
            label: string;
            price: number;
            is_available: boolean;
          }>,
          error: null,
        }),
    linkedProductIds.length > 0
      ? supabaseClient
          .from('product_media')
          .select('product_id, url, is_primary, sort_order')
          .in('product_id', linkedProductIds)
          .order('sort_order', { ascending: true })
      : Promise.resolve({
          data: [] as Array<{
            product_id: string;
            url: string;
            is_primary: boolean;
            sort_order: number;
          }>,
          error: null,
        }),
  ]);

  const likedSet = new Set((likesRes.data ?? []).map((row) => row.video_id));

  const variantsByProduct = new Map<
    string,
    { id: string; label: string; price: number; is_available: boolean }
  >();
  for (const v of variantsRes.data ?? []) {
    const existing = variantsByProduct.get(v.product_id);
    if (!existing || (!existing.is_available && v.is_available)) {
      variantsByProduct.set(v.product_id, {
        id: v.id,
        label: v.label,
        price: Number(v.price),
        is_available: v.is_available,
      });
    }
  }

  const imageByProduct = new Map<string, string>();
  for (const m of mediaRes.data ?? []) {
    if (!imageByProduct.has(m.product_id) || m.is_primary) {
      imageByProduct.set(m.product_id, m.url);
    }
  }

  const productMap = new Map<string, PlayLinkedProduct>();
  for (const p of productsRes.data ?? []) {
    if (p.status !== 'active') continue;
    const variant = variantsByProduct.get(p.id);
    productMap.set(p.id, {
      id: p.id,
      title: p.title,
      slug: p.slug,
      short_description: p.short_description,
      default_variant_id: variant?.id ?? null,
      default_variant_label: variant?.label ?? 'Standard',
      price: variant?.price ?? 0,
      image_url: imageByProduct.get(p.id) ?? null,
      is_available: variant?.is_available ?? true,
    });
  }

  return videos.map((video) => ({
    id: video.id,
    title: video.title,
    video_url: video.video_url,
    thumbnail_url: video.thumbnail_url,
    linked_product_id: video.linked_product_id,
    likes_count: Number(video.likes_count ?? 0),
    shares_count: Number(video.shares_count ?? 0),
    created_at: video.created_at,
    liked_by_me: likedSet.has(video.id),
    linked_product: video.linked_product_id
      ? productMap.get(video.linked_product_id) ?? null
      : null,
  }));
}

export async function fetchPlayComments(
  videoId: string,
): Promise<PlayCommentItem[]> {
  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  const { data, error } = await rpcClient.rpc('get_play_comments', {
    p_video_id: videoId,
  });

  if (error) {
    // Fallback to direct table select if RPC is not yet deployed
    const { data: rows, error: fallbackError } = await supabaseClient
      .from('play_comments')
      .select('id, video_id, user_id, body, created_at')
      .eq('video_id', videoId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (fallbackError) {
      throw new Error(fallbackError.message || 'Could not load comments');
    }

    return (rows ?? []).map((row) => ({
      id: row.id,
      video_id: row.video_id,
      user_id: row.user_id,
      author_name: 'Gift Lover',
      body: row.body,
      created_at: row.created_at,
    }));
  }

  const rows = Array.isArray(data) ? data : [];
  return rows.map((entry) => {
    const obj = entry as Record<string, unknown>;
    return {
      id: String(obj.id ?? ''),
      video_id: String(obj.video_id ?? videoId),
      user_id: String(obj.user_id ?? ''),
      author_name:
        typeof obj.author_name === 'string' && obj.author_name.trim()
          ? obj.author_name
          : 'Gift Lover',
      body: String(obj.body ?? ''),
      created_at:
        typeof obj.created_at === 'string'
          ? obj.created_at
          : new Date().toISOString(),
    };
  });
}

export async function togglePlayLike(videoId: string): Promise<{
  video_id: string;
  liked: boolean;
  likes_count: number;
}> {
  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  const { data, error } = await rpcClient.rpc('toggle_play_like', {
    p_video_id: videoId,
  });

  if (error) {
    throw new Error(error.message || 'Could not update like');
  }

  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const row = rows[0] as Record<string, unknown> | undefined;

  return {
    video_id: String(row?.video_id ?? videoId),
    liked: Boolean(row?.liked),
    likes_count: Number(row?.likes_count ?? 0),
  };
}

export async function postPlayComment(
  videoId: string,
  userId: string,
  body: string,
  authorName?: string | null,
): Promise<PlayCommentItem> {
  const cleanBody = body.trim();
  if (!cleanBody) {
    throw new Error('Please write a comment before posting.');
  }

  const { data, error } = await supabaseClient
    .from('play_comments')
    .insert({
      video_id: videoId,
      user_id: userId,
      body: cleanBody,
    })
    .select('id, video_id, user_id, body, created_at')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Could not post comment');
  }

  return {
    id: data.id,
    video_id: data.video_id,
    user_id: data.user_id,
    author_name: authorName?.trim().split(' ')[0] || 'You',
    body: data.body,
    created_at: data.created_at,
  };
}

export async function recordPlayShare(videoId: string): Promise<{
  video_id: string;
  shares_count: number;
}> {
  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  const { data, error } = await rpcClient.rpc('record_play_share', {
    p_video_id: videoId,
  });

  if (error) {
    throw new Error(error.message || 'Could not record share');
  }

  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const row = rows[0] as Record<string, unknown> | undefined;

  return {
    video_id: String(row?.video_id ?? videoId),
    shares_count: Number(row?.shares_count ?? 0),
  };
}

export async function fetchPlayLoyaltyBalance(userId: string): Promise<number> {
  const { data, error } = await supabaseClient
    .from('profiles')
    .select('loyalty_points_balance')
    .eq('id', userId)
    .maybeSingle();

  if (error || !data) return 0;
  return Number(data.loyalty_points_balance ?? 0);
}
