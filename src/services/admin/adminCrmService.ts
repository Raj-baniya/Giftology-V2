import { supabaseClient } from '@/services/supabaseClient';
import type { Json } from '@/types/database.types';

export interface AdminCustomerSummary {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  role: string;
  loyalty_points_balance: number;
  created_at: string;
  ltv: number;
  total_orders: number;
  self_orders: number;
  gift_orders: number;
  reminders_count: number;
  last_order_at: string | null;
}

export interface CustomerOrderRecord {
  id: string;
  order_number: string;
  status: string;
  payment_status: string;
  is_gift: boolean;
  is_addressless_gift: boolean;
  total_amount: number;
  created_at: string;
}

export interface CustomerReminderRecord {
  id: string;
  recipient_name: string;
  relationship: string | null;
  occasion: string;
  event_date: string;
  budget_tier: string | null;
}

export interface CustomerLoyaltyTransaction {
  id: string;
  order_id: string | null;
  points_delta: number;
  transaction_type: string;
  description: string | null;
  actor_id: string | null;
  created_at: string;
}

export interface AdminCustomerDetail {
  orders: CustomerOrderRecord[];
  reminders: CustomerReminderRecord[];
  loyaltyTransactions: CustomerLoyaltyTransaction[];
}

export type ReviewModerationStatus = 'pending' | 'approved' | 'rejected';

export interface AdminReviewItem {
  id: string;
  product_id: string;
  product_title: string;
  product_slug: string | null;
  user_id: string | null;
  customer_name: string | null;
  customer_email: string | null;
  order_item_id: string | null;
  rating: number;
  title: string | null;
  body: string | null;
  is_verified_purchase: boolean;
  moderation_status: ReviewModerationStatus;
  recipient_tag: string | null;
  occasion_tag: string | null;
  media_urls: string[];
  created_at: string;
}

export type CouponDiscountType = 'percentage' | 'flat' | 'free_shipping';

export interface AdminCoupon {
  id: string;
  code: string;
  discount_type: CouponDiscountType;
  discount_value: number;
  min_order_amount: number;
  max_discount_amount: number | null;
  usage_limit: number | null;
  usage_count: number;
  per_user_limit: number | null;
  starts_at: string | null;
  expires_at: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  redemption_count: number;
  total_discount_given: number;
}

export interface UpsertCouponInput {
  id?: string;
  code: string;
  discount_type: CouponDiscountType;
  discount_value: number;
  min_order_amount: number;
  max_discount_amount: number | null;
  usage_limit: number | null;
  per_user_limit: number | null;
  starts_at: string | null;
  expires_at: string | null;
  is_active: boolean;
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

function isCountableLtvOrder(status: string, paymentStatus: string): boolean {
  if (status === 'cancelled' || status === 'expired' || status === 'pending_payment') {
    return false;
  }
  return paymentStatus === 'captured' || paymentStatus === 'partially_refunded' || status === 'paid' || status === 'delivered' || status === 'dispatched' || status === 'ready_to_pack' || status === 'processing_fulfillment';
}

export async function fetchAdminCustomers(): Promise<AdminCustomerSummary[]> {
  const [profilesRes, ordersRes, remindersRes] = await Promise.all([
    supabaseClient
      .from('profiles')
      .select('id, full_name, email, phone, role, loyalty_points_balance, created_at')
      .order('created_at', { ascending: false }),
    supabaseClient
      .from('orders')
      .select('id, user_id, total_amount, is_gift, status, payment_status, created_at')
      .not('user_id', 'is', null),
    supabaseClient
      .from('gift_reminders')
      .select('id, user_id'),
  ]);

  if (profilesRes.error) throw new Error(profilesRes.error.message);
  if (ordersRes.error) throw new Error(ordersRes.error.message);

  // Gracefully ignore reminders RLS error if a restricted role views summary
  const remindersData = remindersRes.error ? [] : remindersRes.data ?? [];

  const orderAgg = new Map<
    string,
    {
      ltv: number;
      total: number;
      self: number;
      gift: number;
      lastOrderAt: string | null;
    }
  >();

  for (const order of ordersRes.data ?? []) {
    if (!order.user_id) continue;
    const current = orderAgg.get(order.user_id) ?? {
      ltv: 0,
      total: 0,
      self: 0,
      gift: 0,
      lastOrderAt: null,
    };
    current.total += 1;
    if (order.is_gift) {
      current.gift += 1;
    } else {
      current.self += 1;
    }
    if (isCountableLtvOrder(order.status, order.payment_status)) {
      current.ltv += Number(order.total_amount);
    }
    if (!current.lastOrderAt || order.created_at > current.lastOrderAt) {
      current.lastOrderAt = order.created_at;
    }
    orderAgg.set(order.user_id, current);
  }

  const reminderCounts = new Map<string, number>();
  for (const rem of remindersData) {
    reminderCounts.set(rem.user_id, (reminderCounts.get(rem.user_id) ?? 0) + 1);
  }

  return (profilesRes.data ?? []).map((profile) => {
    const agg = orderAgg.get(profile.id);
    return {
      id: profile.id,
      full_name: profile.full_name,
      email: profile.email,
      phone: profile.phone,
      role: profile.role,
      loyalty_points_balance: profile.loyalty_points_balance,
      created_at: profile.created_at,
      ltv: agg?.ltv ?? 0,
      total_orders: agg?.total ?? 0,
      self_orders: agg?.self ?? 0,
      gift_orders: agg?.gift ?? 0,
      reminders_count: reminderCounts.get(profile.id) ?? 0,
      last_order_at: agg?.lastOrderAt ?? null,
    };
  });
}

export async function fetchCustomerDetail(userId: string): Promise<AdminCustomerDetail> {
  const [ordersRes, remindersRes, loyaltyRes] = await Promise.all([
    supabaseClient
      .from('orders')
      .select(
        'id, order_number, status, payment_status, is_gift, is_addressless_gift, total_amount, created_at',
      )
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
    supabaseClient
      .from('gift_reminders')
      .select('id, recipient_name, relationship, occasion, event_date, budget_tier')
      .eq('user_id', userId)
      .order('event_date', { ascending: true }),
    supabaseClient
      .from('loyalty_transactions')
      .select('id, order_id, points_delta, transaction_type, description, actor_id, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
  ]);

  if (ordersRes.error) throw new Error(ordersRes.error.message);
  if (loyaltyRes.error) throw new Error(loyaltyRes.error.message);

  return {
    orders: (ordersRes.data ?? []).map((row) => ({
      ...row,
      total_amount: Number(row.total_amount),
    })),
    reminders: remindersRes.error ? [] : remindersRes.data ?? [],
    loyaltyTransactions: loyaltyRes.data ?? [],
  };
}

export async function adjustCustomerLoyaltyPoints(
  userId: string,
  delta: number,
  reason: string,
): Promise<number> {
  return invokeRpc<number>('admin_adjust_loyalty_points', {
    p_user_id: userId,
    p_delta: Math.round(delta),
    p_reason: reason.trim(),
  });
}

export async function fetchAdminReviews(
  statusFilter: 'all' | ReviewModerationStatus = 'all',
): Promise<AdminReviewItem[]> {
  let query = supabaseClient
    .from('reviews')
    .select(
      'id, product_id, user_id, order_item_id, rating, title, body, is_verified_purchase, moderation_status, recipient_tag, occasion_tag, media_urls, created_at',
    )
    .order('created_at', { ascending: false });

  if (statusFilter !== 'all') {
    query = query.eq('moderation_status', statusFilter);
  }

  const { data: reviews, error } = await query;
  if (error) throw new Error(error.message);

  const productIds = Array.from(new Set((reviews ?? []).map((r) => r.product_id)));
  const userIds = Array.from(
    new Set((reviews ?? []).map((r) => r.user_id).filter((id): id is string => Boolean(id))),
  );

  const [productsRes, profilesRes] = await Promise.all([
    productIds.length > 0
      ? supabaseClient.from('products').select('id, title, slug').in('id', productIds)
      : Promise.resolve({ data: [], error: null }),
    userIds.length > 0
      ? supabaseClient.from('profiles').select('id, full_name, email').in('id', userIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (productsRes.error) throw new Error(productsRes.error.message);
  if (profilesRes.error) throw new Error(profilesRes.error.message);

  const productMap = new Map((productsRes.data ?? []).map((p) => [p.id, p]));
  const profileMap = new Map((profilesRes.data ?? []).map((u) => [u.id, u]));

  return (reviews ?? []).map((row) => {
    const product = productMap.get(row.product_id);
    const profile = row.user_id ? profileMap.get(row.user_id) : undefined;
    const status: ReviewModerationStatus =
      row.moderation_status === 'approved' || row.moderation_status === 'rejected'
        ? row.moderation_status
        : 'pending';
    return {
      id: row.id,
      product_id: row.product_id,
      product_title: product?.title ?? 'Catalog Product',
      product_slug: product?.slug ?? null,
      user_id: row.user_id,
      customer_name: profile?.full_name ?? null,
      customer_email: profile?.email ?? null,
      order_item_id: row.order_item_id,
      rating: row.rating,
      title: row.title,
      body: row.body,
      is_verified_purchase: row.order_item_id !== null || row.is_verified_purchase,
      moderation_status: status,
      recipient_tag: row.recipient_tag,
      occasion_tag: row.occasion_tag,
      media_urls: Array.isArray(row.media_urls) ? row.media_urls : [],
      created_at: row.created_at,
    };
  });
}

export async function moderateReview(
  reviewId: string,
  status: ReviewModerationStatus,
): Promise<boolean> {
  return invokeRpc<boolean>('admin_moderate_review', {
    p_review_id: reviewId,
    p_status: status,
  });
}

function normalizeDiscountType(value: string): CouponDiscountType {
  if (value === 'flat' || value === 'free_shipping') return value;
  return 'percentage';
}

export async function fetchAdminCoupons(): Promise<AdminCoupon[]> {
  const [couponsRes, redemptionsRes] = await Promise.all([
    supabaseClient
      .from('coupons')
      .select(
        'id, code, discount_type, discount_value, min_order_amount, max_discount_amount, usage_limit, usage_count, per_user_limit, starts_at, expires_at, is_active, created_at, updated_at',
      )
      .order('created_at', { ascending: false }),
    supabaseClient
      .from('coupon_redemptions')
      .select('coupon_id, discount_applied'),
  ]);

  if (couponsRes.error) throw new Error(couponsRes.error.message);
  if (redemptionsRes.error) throw new Error(redemptionsRes.error.message);

  const statsMap = new Map<string, { count: number; totalDiscount: number }>();
  for (const row of redemptionsRes.data ?? []) {
    const current = statsMap.get(row.coupon_id) ?? { count: 0, totalDiscount: 0 };
    current.count += 1;
    current.totalDiscount += Number(row.discount_applied);
    statsMap.set(row.coupon_id, current);
  }

  return (couponsRes.data ?? []).map((row) => {
    const stats = statsMap.get(row.id);
    return {
      ...row,
      discount_type: normalizeDiscountType(row.discount_type),
      discount_value: Number(row.discount_value),
      min_order_amount: Number(row.min_order_amount),
      max_discount_amount:
        row.max_discount_amount !== null ? Number(row.max_discount_amount) : null,
      redemption_count: stats?.count ?? row.usage_count,
      total_discount_given: stats?.totalDiscount ?? 0,
    };
  });
}

export async function upsertCoupon(input: UpsertCouponInput): Promise<string> {
  // DB CHECK constraint requires discount_value > 0 even for free_shipping
  const normalizedValue =
    input.discount_type === 'free_shipping'
      ? Math.max(1, Number(input.discount_value || 1))
      : Math.max(0.01, Number(input.discount_value));

  const payload = {
    code: input.code.trim().toUpperCase(),
    discount_type: input.discount_type,
    discount_value:
      input.discount_type === 'percentage'
        ? Math.min(100, normalizedValue)
        : normalizedValue,
    min_order_amount: Math.max(0, Number(input.min_order_amount || 0)),
    max_discount_amount:
      input.max_discount_amount !== null && input.max_discount_amount > 0
        ? Number(input.max_discount_amount)
        : null,
    usage_limit:
      input.usage_limit !== null && input.usage_limit > 0
        ? Math.round(input.usage_limit)
        : null,
    per_user_limit:
      input.per_user_limit !== null && input.per_user_limit > 0
        ? Math.round(input.per_user_limit)
        : null,
    starts_at: input.starts_at || null,
    expires_at: input.expires_at || null,
    is_active: input.is_active,
    updated_at: new Date().toISOString(),
  };

  if (input.id) {
    const { data: before } = await supabaseClient
      .from('coupons')
      .select('*')
      .eq('id', input.id)
      .maybeSingle();

    const { data: after, error } = await supabaseClient
      .from('coupons')
      .update(payload)
      .eq('id', input.id)
      .select('*')
      .single();

    if (error || !after) throw new Error(error?.message ?? 'Failed to update coupon');

    await recordAuditLog({
      action: 'update_coupon',
      targetTable: 'coupons',
      targetId: after.id,
      before,
      after,
    });

    return after.id;
  }

  const { data: after, error } = await supabaseClient
    .from('coupons')
    .insert(payload)
    .select('*')
    .single();

  if (error || !after) throw new Error(error?.message ?? 'Failed to create coupon');

  await recordAuditLog({
    action: 'create_coupon',
    targetTable: 'coupons',
    targetId: after.id,
    before: null,
    after,
  });

  return after.id;
}

export async function toggleCouponActive(
  couponId: string,
  isActive: boolean,
): Promise<void> {
  const { data: before } = await supabaseClient
    .from('coupons')
    .select('*')
    .eq('id', couponId)
    .maybeSingle();

  const { data: after, error } = await supabaseClient
    .from('coupons')
    .update({ is_active: isActive, updated_at: new Date().toISOString() })
    .eq('id', couponId)
    .select('*')
    .single();

  if (error || !after) throw new Error(error?.message ?? 'Failed to toggle coupon');

  await recordAuditLog({
    action: 'toggle_coupon_active',
    targetTable: 'coupons',
    targetId: couponId,
    before,
    after,
  });
}

export async function deleteCoupon(couponId: string): Promise<void> {
  const { data: before } = await supabaseClient
    .from('coupons')
    .select('*')
    .eq('id', couponId)
    .maybeSingle();

  const { error } = await supabaseClient
    .from('coupons')
    .delete()
    .eq('id', couponId);

  if (error) throw new Error(error.message);

  await recordAuditLog({
    action: 'delete_coupon',
    targetTable: 'coupons',
    targetId: couponId,
    before,
    after: null,
  });
}
