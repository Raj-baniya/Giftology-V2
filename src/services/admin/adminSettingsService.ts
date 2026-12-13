import { supabaseClient } from '@/services/supabaseClient';
import type { Json } from '@/types/database.types';

export interface AdminSettingRecord {
  id: string;
  key: string;
  value: Json;
  is_public: boolean;
  updated_at: string;
}

export interface AdminFaqEntry {
  id: string;
  slug: string;
  title: string;
  category: string;
  content: string;
  is_public: boolean;
  created_at: string;
  updated_at: string;
}

export interface UpsertFaqInput {
  id?: string;
  slug: string;
  title: string;
  category: string;
  content: string;
  is_public: boolean;
}

export interface TelegramAuthorizedUserPreview {
  id: string;
  telegram_user_id: number;
  profile_id: string;
  telegram_username: string | null;
  is_active: boolean;
  authorized_at: string;
  profile_name: string | null;
  profile_role: string | null;
}

export interface TelegramPreviewResult {
  restricted: boolean;
  users: TelegramAuthorizedUserPreview[];
}

export interface AdminPlayVideo {
  id: string;
  title: string;
  video_url: string;
  thumbnail_url: string | null;
  linked_product_id: string | null;
  linked_product_title: string | null;
  likes_count: number;
  shares_count: number;
  is_active: boolean;
  created_at: string;
}

export type PlayCommentStatus = 'pending' | 'approved' | 'rejected';

export interface AdminPlayComment {
  id: string;
  video_id: string;
  video_title: string;
  user_id: string;
  author_name: string;
  body: string;
  moderation_status: PlayCommentStatus;
  created_at: string;
}

export interface PlayProductOption {
  id: string;
  title: string;
  slug: string;
}

export interface AdminPlaySnapshot {
  videos: AdminPlayVideo[];
  comments: AdminPlayComment[];
  products: PlayProductOption[];
}

export interface UpsertPlayVideoInput {
  id?: string;
  title: string;
  video_url: string;
  thumbnail_url: string | null;
  linked_product_id: string | null;
  is_active: boolean;
}

export interface AdminActivityLogEntry {
  id: string;
  actor_id: string | null;
  actor_name: string | null;
  actor_role: string | null;
  action: string;
  target_table: string;
  target_id: string | null;
  before_state: Json | null;
  after_state: Json | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
}

export interface AdminActivityLogsPage {
  items: AdminActivityLogEntry[];
  totalCount: number;
  page: number;
  pageSize: number;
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

export async function fetchAdminSettings(): Promise<AdminSettingRecord[]> {
  const { data, error } = await supabaseClient
    .from('settings')
    .select('id, key, value, is_public, updated_at')
    .order('key', { ascending: true });

  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function upsertAdminSetting(
  key: string,
  value: Json,
  isPublic: boolean,
): Promise<string> {
  return invokeRpc<string>('admin_upsert_setting', {
    p_key: key.trim(),
    p_value: value,
    p_is_public: isPublic,
  });
}

export async function fetchSupportKnowledgeBase(): Promise<AdminFaqEntry[]> {
  const { data, error } = await supabaseClient
    .from('support_knowledge_base')
    .select('id, slug, title, category, content, is_public, created_at, updated_at')
    .order('category', { ascending: true })
    .order('updated_at', { ascending: false });

  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function upsertSupportKnowledgeBase(
  input: UpsertFaqInput,
): Promise<string> {
  const payload = {
    slug: input.slug.trim().toLowerCase(),
    title: input.title.trim(),
    category: input.category.trim().toLowerCase() || 'general',
    content: input.content.trim(),
    is_public: input.is_public,
    updated_at: new Date().toISOString(),
  };

  if (input.id) {
    const { data: before } = await supabaseClient
      .from('support_knowledge_base')
      .select('id, slug, title, category, content, is_public')
      .eq('id', input.id)
      .maybeSingle();

    const { data: after, error } = await supabaseClient
      .from('support_knowledge_base')
      .update(payload)
      .eq('id', input.id)
      .select('id, slug, title, category, content, is_public')
      .single();

    if (error || !after) {
      throw new Error(error?.message ?? 'Failed to update FAQ entry');
    }

    await recordAuditLog({
      action: 'update_faq_entry',
      targetTable: 'support_knowledge_base',
      targetId: after.id,
      before,
      after,
    });

    return after.id;
  }

  const { data: after, error } = await supabaseClient
    .from('support_knowledge_base')
    .insert(payload)
    .select('id, slug, title, category, content, is_public')
    .single();

  if (error || !after) {
    throw new Error(error?.message ?? 'Failed to create FAQ entry');
  }

  await recordAuditLog({
    action: 'create_faq_entry',
    targetTable: 'support_knowledge_base',
    targetId: after.id,
    before: null,
    after,
  });

  return after.id;
}

export async function deleteSupportKnowledgeBase(id: string): Promise<void> {
  const { data: before } = await supabaseClient
    .from('support_knowledge_base')
    .select('id, slug, title, category, is_public')
    .eq('id', id)
    .maybeSingle();

  const { error } = await supabaseClient
    .from('support_knowledge_base')
    .delete()
    .eq('id', id);

  if (error) throw new Error(error.message);

  await recordAuditLog({
    action: 'delete_faq_entry',
    targetTable: 'support_knowledge_base',
    targetId: id,
    before,
    after: null,
  });
}

export async function fetchTelegramAuthorizedUsersPreview(): Promise<TelegramPreviewResult> {
  const { data, error } = await supabaseClient
    .from('telegram_authorized_users')
    .select('id, telegram_user_id, profile_id, telegram_username, is_active, authorized_at')
    .order('authorized_at', { ascending: false });

  if (error) {
    // Non-super_admin roles are blocked by tg_auth_users_super_admin RLS
    return { restricted: true, users: [] };
  }

  const profileIds = Array.from(new Set((data ?? []).map((u) => u.profile_id)));
  const profilesRes =
    profileIds.length > 0
      ? await supabaseClient
          .from('profiles')
          .select('id, full_name, role')
          .in('id', profileIds)
      : { data: [], error: null };

  const profileMap = new Map((profilesRes.data ?? []).map((p) => [p.id, p]));

  return {
    restricted: false,
    users: (data ?? []).map((row) => {
      const profile = profileMap.get(row.profile_id);
      return {
        ...row,
        profile_name: profile?.full_name ?? null,
        profile_role: profile?.role ?? null,
      };
    }),
  };
}

export async function fetchPlayAdminData(): Promise<AdminPlaySnapshot> {
  const [videosRes, commentsRes, productsRes] = await Promise.all([
    supabaseClient
      .from('play_videos')
      .select(
        'id, title, video_url, thumbnail_url, linked_product_id, likes_count, shares_count, is_active, created_at',
      )
      .order('created_at', { ascending: false }),
    supabaseClient
      .from('play_comments')
      .select('id, video_id, user_id, body, moderation_status, created_at')
      .order('created_at', { ascending: false })
      .limit(100),
    supabaseClient
      .from('products')
      .select('id, title, slug')
      .order('title', { ascending: true }),
  ]);

  if (videosRes.error) throw new Error(videosRes.error.message);
  if (commentsRes.error) throw new Error(commentsRes.error.message);
  if (productsRes.error) throw new Error(productsRes.error.message);

  const productTitleMap = new Map(
    (productsRes.data ?? []).map((p) => [p.id, p.title]),
  );
  const videoTitleMap = new Map(
    (videosRes.data ?? []).map((v) => [v.id, v.title]),
  );

  const userIds = Array.from(new Set((commentsRes.data ?? []).map((c) => c.user_id)));
  const profilesRes =
    userIds.length > 0
      ? await supabaseClient
          .from('profiles')
          .select('id, full_name, email')
          .in('id', userIds)
      : { data: [], error: null };

  const profileMap = new Map((profilesRes.data ?? []).map((p) => [p.id, p]));

  return {
    videos: (videosRes.data ?? []).map((row) => ({
      ...row,
      linked_product_title: row.linked_product_id
        ? (productTitleMap.get(row.linked_product_id) ?? null)
        : null,
    })),
    comments: (commentsRes.data ?? []).map((row) => {
      const profile = profileMap.get(row.user_id);
      const status: PlayCommentStatus =
        row.moderation_status === 'pending' || row.moderation_status === 'rejected'
          ? row.moderation_status
          : 'approved';
      return {
        id: row.id,
        video_id: row.video_id,
        video_title: videoTitleMap.get(row.video_id) ?? 'Play Reel',
        user_id: row.user_id,
        author_name: profile?.full_name || profile?.email || 'Giftology User',
        body: row.body,
        moderation_status: status,
        created_at: row.created_at,
      };
    }),
    products: productsRes.data ?? [],
  };
}

export async function uploadPlayMedia(
  file: File,
  kind: 'video' | 'thumbnail',
): Promise<string> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `${kind}s/${Date.now()}-${safeName}`;

  const { error: uploadError } = await supabaseClient.storage
    .from('play-videos')
    .upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || undefined,
    });

  if (uploadError) throw new Error(uploadError.message);

  const {
    data: { publicUrl },
  } = supabaseClient.storage.from('play-videos').getPublicUrl(path);

  await recordAuditLog({
    action: 'upload_play_media',
    targetTable: 'play_videos',
    targetId: null,
    before: null,
    after: { kind, public_url: publicUrl, storage_path: path },
  });

  return publicUrl;
}

export async function upsertPlayVideo(input: UpsertPlayVideoInput): Promise<string> {
  const payload = {
    title: input.title.trim(),
    video_url: input.video_url.trim(),
    thumbnail_url: input.thumbnail_url?.trim() || null,
    linked_product_id: input.linked_product_id || null,
    is_active: input.is_active,
  };

  if (input.id) {
    const { data: before } = await supabaseClient
      .from('play_videos')
      .select('*')
      .eq('id', input.id)
      .maybeSingle();

    const { data: after, error } = await supabaseClient
      .from('play_videos')
      .update(payload)
      .eq('id', input.id)
      .select('*')
      .single();

    if (error || !after) throw new Error(error?.message ?? 'Failed to update play video');

    await recordAuditLog({
      action: 'update_play_video',
      targetTable: 'play_videos',
      targetId: after.id,
      before,
      after,
    });

    return after.id;
  }

  const { data: after, error } = await supabaseClient
    .from('play_videos')
    .insert(payload)
    .select('*')
    .single();

  if (error || !after) throw new Error(error?.message ?? 'Failed to create play video');

  await recordAuditLog({
    action: 'create_play_video',
    targetTable: 'play_videos',
    targetId: after.id,
    before: null,
    after,
  });

  return after.id;
}

export async function deletePlayVideo(id: string): Promise<void> {
  const { data: before } = await supabaseClient
    .from('play_videos')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  const { error } = await supabaseClient
    .from('play_videos')
    .delete()
    .eq('id', id);

  if (error) throw new Error(error.message);

  await recordAuditLog({
    action: 'delete_play_video',
    targetTable: 'play_videos',
    targetId: id,
    before,
    after: null,
  });
}

export async function moderatePlayComment(
  commentId: string,
  status: PlayCommentStatus,
): Promise<void> {
  const { data: before } = await supabaseClient
    .from('play_comments')
    .select('*')
    .eq('id', commentId)
    .maybeSingle();

  const { data: after, error } = await supabaseClient
    .from('play_comments')
    .update({ moderation_status: status })
    .eq('id', commentId)
    .select('*')
    .single();

  if (error || !after) {
    throw new Error(error?.message ?? 'Failed to moderate play comment');
  }

  await recordAuditLog({
    action: 'moderate_play_comment',
    targetTable: 'play_comments',
    targetId: commentId,
    before,
    after,
  });
}

export async function fetchAdminActivityLogs(params: {
  page: number;
  pageSize: number;
  actionFilter?: string;
  tableFilter?: string;
}): Promise<AdminActivityLogsPage> {
  const safePage = Math.max(1, params.page);
  const safePageSize = Math.min(100, Math.max(5, params.pageSize));
  const from = (safePage - 1) * safePageSize;
  const to = from + safePageSize - 1;

  let query = supabaseClient
    .from('admin_activity_logs')
    .select(
      'id, actor_id, actor_role, action, target_table, target_id, before_state, after_state, ip_address, user_agent, created_at',
      { count: 'exact' },
    )
    .order('created_at', { ascending: false })
    .range(from, to);

  if (params.actionFilter?.trim()) {
    query = query.ilike('action', `%${params.actionFilter.trim()}%`);
  }
  if (params.tableFilter?.trim()) {
    query = query.eq('target_table', params.tableFilter.trim());
  }

  const { data, count, error } = await query;
  if (error) throw new Error(error.message);

  const actorIds = Array.from(
    new Set((data ?? []).map((row) => row.actor_id).filter((id): id is string => Boolean(id))),
  );
  const profilesRes =
    actorIds.length > 0
      ? await supabaseClient
          .from('profiles')
          .select('id, full_name, email')
          .in('id', actorIds)
      : { data: [], error: null };

  const actorMap = new Map(
    (profilesRes.data ?? []).map((p) => [p.id, p.full_name || p.email || p.id]),
  );

  return {
    items: (data ?? []).map((row) => ({
      ...row,
      actor_name: row.actor_id ? (actorMap.get(row.actor_id) ?? row.actor_id) : 'System',
    })),
    totalCount: count ?? 0,
    page: safePage,
    pageSize: safePageSize,
  };
}
