import { supabaseClient } from '@/services/supabaseClient';
import type { OrderStatusHistoryEntry } from '@/services/orderService';

export interface AccountOrderSummary {
  id: string;
  order_number: string;
  status: string;
  payment_status: string;
  fulfillment_status: string;
  total_amount: number;
  is_gift: boolean;
  is_addressless_gift: boolean;
  scheduled_delivery_date: string | null;
  created_at: string;
  items_count: number;
  first_item_title: string | null;
  status_history: OrderStatusHistoryEntry[];
}

export interface DeliveryAddressRecord {
  id: string;
  user_id: string;
  label: string;
  recipient_name: string;
  recipient_phone: string;
  street_line_1: string;
  street_line_2: string | null;
  landmark: string | null;
  city: string;
  state: string;
  pincode: string;
  country: string;
  is_default: boolean;
}

export interface DeliveryAddressInput {
  label: string;
  recipient_name: string;
  recipient_phone: string;
  street_line_1: string;
  street_line_2?: string;
  landmark?: string;
  city: string;
  state: string;
  pincode: string;
  country?: string;
  is_default?: boolean;
}

export interface WishlistProductItem {
  wishlist_id: string;
  product_id: string;
  variant_id: string | null;
  title: string;
  slug: string;
  price: number;
  variant_label: string;
  image_url: string | null;
  is_available: boolean;
  created_at: string;
}

export interface LoyaltyTransactionRecord {
  id: string;
  order_id: string | null;
  points_delta: number;
  transaction_type: string;
  description: string | null;
  created_at: string;
}

export interface GiftReminderRecord {
  id: string;
  user_id: string;
  recipient_name: string;
  relationship: string | null;
  occasion: string;
  event_date: string;
  budget_tier: string | null;
  notify_days_before: number[];
}

export interface GiftReminderInput {
  recipient_name: string;
  relationship?: string;
  occasion: string;
  event_date: string;
  budget_tier?: string;
  notify_days_before?: number[];
}

export async function signInWithEmailOtp(
  email: string,
  fullName?: string,
): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }

  const redirectTo =
    typeof window !== 'undefined' ? `${window.location.origin}/account` : undefined;

  const { error } = await supabaseClient.auth.signInWithOtp({
    email: cleanEmail,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: redirectTo,
      data: fullName?.trim() ? { full_name: fullName.trim() } : undefined,
    },
  });

  if (error) {
    throw new Error(error.message || 'Could not send sign-in link');
  }
}

export async function signInWithPassword(
  email: string,
  password: string,
): Promise<void> {
  const { error } = await supabaseClient.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) {
    throw new Error(error.message || 'Invalid email or password');
  }
}

export async function signUpWithPassword(
  email: string,
  password: string,
  fullName?: string,
): Promise<{ needsEmailConfirmation: boolean }> {
  const { data, error } = await supabaseClient.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      data: fullName?.trim() ? { full_name: fullName.trim() } : undefined,
      emailRedirectTo:
        typeof window !== 'undefined' ? `${window.location.origin}/account` : undefined,
    },
  });

  if (error) {
    throw new Error(error.message || 'Could not create account');
  }

  return {
    needsEmailConfirmation: !data.session,
  };
}

export async function fetchAccountOrders(
  userId: string,
): Promise<AccountOrderSummary[]> {
  const { data: orders, error } = await supabaseClient
    .from('orders')
    .select(
      'id, order_number, status, payment_status, fulfillment_status, total_amount, is_gift, is_addressless_gift, scheduled_delivery_date, created_at',
    )
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    throw new Error(error.message || 'Could not load orders');
  }

  const orderRows = orders ?? [];
  if (orderRows.length === 0) return [];

  const orderIds = orderRows.map((o) => o.id);
  const [itemsRes, historyRes] = await Promise.all([
    supabaseClient
      .from('order_items')
      .select('order_id, product_title_snapshot, quantity')
      .in('order_id', orderIds),
    supabaseClient
      .from('order_status_history')
      .select('id, order_id, from_status, to_status, notes, created_at')
      .in('order_id', orderIds)
      .order('created_at', { ascending: true }),
  ]);

  const itemsByOrder = new Map<
    string,
    Array<{ product_title_snapshot: string; quantity: number }>
  >();
  for (const item of itemsRes.data ?? []) {
    const existing = itemsByOrder.get(item.order_id) ?? [];
    existing.push({
      product_title_snapshot: item.product_title_snapshot,
      quantity: Number(item.quantity),
    });
    itemsByOrder.set(item.order_id, existing);
  }

  const historyByOrder = new Map<string, OrderStatusHistoryEntry[]>();
  for (const h of historyRes.data ?? []) {
    const existing = historyByOrder.get(h.order_id) ?? [];
    existing.push({
      id: h.id,
      from_status: h.from_status,
      to_status: h.to_status,
      notes: h.notes,
      created_at: h.created_at,
    });
    historyByOrder.set(h.order_id, existing);
  }

  return orderRows.map((order) => {
    const orderItems = itemsByOrder.get(order.id) ?? [];
    const totalQty = orderItems.reduce((sum, i) => sum + i.quantity, 0);
    return {
      id: order.id,
      order_number: order.order_number,
      status: order.status,
      payment_status: order.payment_status,
      fulfillment_status: order.fulfillment_status,
      total_amount: Number(order.total_amount),
      is_gift: order.is_gift,
      is_addressless_gift: order.is_addressless_gift,
      scheduled_delivery_date: order.scheduled_delivery_date,
      created_at: order.created_at,
      items_count: totalQty,
      first_item_title: orderItems[0]?.product_title_snapshot ?? null,
      status_history: historyByOrder.get(order.id) ?? [],
    };
  });
}

export async function fetchDeliveryAddresses(
  userId: string,
): Promise<DeliveryAddressRecord[]> {
  const { data, error } = await supabaseClient
    .from('delivery_addresses')
    .select(
      'id, user_id, label, recipient_name, recipient_phone, street_line_1, street_line_2, landmark, city, state, pincode, country, is_default',
    )
    .eq('user_id', userId)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message || 'Could not load saved addresses');
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    user_id: row.user_id,
    label: row.label,
    recipient_name: row.recipient_name,
    recipient_phone: row.recipient_phone,
    street_line_1: row.street_line_1,
    street_line_2: row.street_line_2,
    landmark: row.landmark,
    city: row.city,
    state: row.state,
    pincode: row.pincode,
    country: row.country,
    is_default: row.is_default,
  }));
}

export async function upsertDeliveryAddress(
  userId: string,
  input: DeliveryAddressInput,
  addressId?: string,
): Promise<DeliveryAddressRecord> {
  if (input.is_default) {
    await supabaseClient
      .from('delivery_addresses')
      .update({ is_default: false })
      .eq('user_id', userId);
  }

  const payload = {
    user_id: userId,
    label: input.label.trim() || 'Home',
    recipient_name: input.recipient_name.trim(),
    recipient_phone: input.recipient_phone.trim(),
    street_line_1: input.street_line_1.trim(),
    street_line_2: input.street_line_2?.trim() || null,
    landmark: input.landmark?.trim() || null,
    city: input.city.trim(),
    state: input.state.trim(),
    pincode: input.pincode.trim(),
    country: input.country?.trim() || 'India',
    is_default: Boolean(input.is_default),
  };

  if (addressId) {
    const { data, error } = await supabaseClient
      .from('delivery_addresses')
      .update(payload)
      .eq('id', addressId)
      .eq('user_id', userId)
      .select(
        'id, user_id, label, recipient_name, recipient_phone, street_line_1, street_line_2, landmark, city, state, pincode, country, is_default',
      )
      .single();

    if (error || !data) {
      throw new Error(error?.message || 'Could not update address');
    }
    return data;
  }

  const { data, error } = await supabaseClient
    .from('delivery_addresses')
    .insert(payload)
    .select(
      'id, user_id, label, recipient_name, recipient_phone, street_line_1, street_line_2, landmark, city, state, pincode, country, is_default',
    )
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Could not save address');
  }
  return data;
}

export async function deleteDeliveryAddress(
  userId: string,
  addressId: string,
): Promise<void> {
  const { error } = await supabaseClient
    .from('delivery_addresses')
    .delete()
    .eq('id', addressId)
    .eq('user_id', userId);

  if (error) {
    throw new Error(error.message || 'Could not delete address');
  }
}

export async function setDefaultDeliveryAddress(
  userId: string,
  addressId: string,
): Promise<void> {
  await supabaseClient
    .from('delivery_addresses')
    .update({ is_default: false })
    .eq('user_id', userId);

  const { error } = await supabaseClient
    .from('delivery_addresses')
    .update({ is_default: true })
    .eq('id', addressId)
    .eq('user_id', userId);

  if (error) {
    throw new Error(error.message || 'Could not set default address');
  }
}

export async function fetchWishlistProducts(
  userId: string,
): Promise<WishlistProductItem[]> {
  const { data: wishlistRows, error } = await supabaseClient
    .from('wishlists')
    .select('id, product_id, variant_id, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message || 'Could not load wishlist');
  }

  const rows = wishlistRows ?? [];
  if (rows.length === 0) return [];

  const productIds = Array.from(new Set(rows.map((r) => r.product_id)));
  const [productsRes, variantsRes, mediaRes] = await Promise.all([
    supabaseClient
      .from('products')
      .select('id, title, slug, status')
      .in('id', productIds),
    supabaseClient
      .from('product_variants')
      .select('id, product_id, label, price, is_available')
      .in('product_id', productIds),
    supabaseClient
      .from('product_media')
      .select('product_id, url, is_primary, sort_order')
      .in('product_id', productIds)
      .order('sort_order', { ascending: true }),
  ]);

  const productMap = new Map(
    (productsRes.data ?? []).map((p) => [p.id, p]),
  );

  const variantsByProduct = new Map<
    string,
    Array<{
      id: string;
      label: string;
      price: number;
      is_available: boolean;
    }>
  >();
  for (const v of variantsRes.data ?? []) {
    const list = variantsByProduct.get(v.product_id) ?? [];
    list.push({
      id: v.id,
      label: v.label,
      price: Number(v.price),
      is_available: v.is_available,
    });
    variantsByProduct.set(v.product_id, list);
  }

  const imageByProduct = new Map<string, string>();
  for (const m of mediaRes.data ?? []) {
    if (!imageByProduct.has(m.product_id) || m.is_primary) {
      imageByProduct.set(m.product_id, m.url);
    }
  }

  const result: WishlistProductItem[] = [];
  for (const row of rows) {
    const product = productMap.get(row.product_id);
    if (!product || product.status !== 'active') continue;
    const productVariants = variantsByProduct.get(row.product_id) ?? [];
    const matchedVariant =
      (row.variant_id
        ? productVariants.find((v) => v.id === row.variant_id)
        : undefined) ?? productVariants[0];

    result.push({
      wishlist_id: row.id,
      product_id: row.product_id,
      variant_id: matchedVariant?.id ?? row.variant_id,
      title: product.title,
      slug: product.slug,
      price: matchedVariant?.price ?? 0,
      variant_label: matchedVariant?.label ?? 'Standard',
      image_url: imageByProduct.get(row.product_id) ?? null,
      is_available: matchedVariant?.is_available ?? true,
      created_at: row.created_at,
    });
  }

  return result;
}

export async function removeWishlistEntry(
  userId: string,
  productId: string,
): Promise<void> {
  const { error } = await supabaseClient
    .from('wishlists')
    .delete()
    .eq('user_id', userId)
    .eq('product_id', productId);

  if (error) {
    throw new Error(error.message || 'Could not remove item from wishlist');
  }
}

export async function fetchLoyaltySummary(userId: string): Promise<{
  balance: number;
  transactions: LoyaltyTransactionRecord[];
}> {
  const [profileRes, txRes] = await Promise.all([
    supabaseClient
      .from('profiles')
      .select('loyalty_points_balance')
      .eq('id', userId)
      .maybeSingle(),
    supabaseClient
      .from('loyalty_transactions')
      .select('id, order_id, points_delta, transaction_type, description, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50),
  ]);

  if (txRes.error) {
    throw new Error(txRes.error.message || 'Could not load loyalty ledger');
  }

  return {
    balance: Number(profileRes.data?.loyalty_points_balance ?? 0),
    transactions: (txRes.data ?? []).map((tx) => ({
      id: tx.id,
      order_id: tx.order_id,
      points_delta: Number(tx.points_delta),
      transaction_type: tx.transaction_type,
      description: tx.description,
      created_at: tx.created_at,
    })),
  };
}

export async function fetchGiftReminders(
  userId: string,
): Promise<GiftReminderRecord[]> {
  const { data, error } = await supabaseClient
    .from('gift_reminders')
    .select(
      'id, user_id, recipient_name, relationship, occasion, event_date, budget_tier, notify_days_before',
    )
    .eq('user_id', userId)
    .order('event_date', { ascending: true });

  if (error) {
    throw new Error(error.message || 'Could not load gifting calendar');
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    user_id: row.user_id,
    recipient_name: row.recipient_name,
    relationship: row.relationship,
    occasion: row.occasion,
    event_date: row.event_date,
    budget_tier: row.budget_tier,
    notify_days_before: Array.isArray(row.notify_days_before)
      ? row.notify_days_before.map(Number)
      : [14, 7, 2],
  }));
}

function normalizeNotifyDays(raw: unknown): number[] {
  if (Array.isArray(raw)) {
    const parsed = raw.map(Number).filter((n) => Number.isFinite(n) && n >= 0);
    if (parsed.length > 0) return parsed;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return [raw];
  }
  return [14, 7, 2];
}

export async function createGiftReminder(
  userId: string,
  input: GiftReminderInput,
): Promise<GiftReminderRecord> {
  const notifyDays =
    input.notify_days_before && input.notify_days_before.length > 0
      ? input.notify_days_before
      : [14, 7, 2];

  const { data, error } = await supabaseClient
    .from('gift_reminders')
    .insert({
      user_id: userId,
      recipient_name: input.recipient_name.trim(),
      relationship: input.relationship?.trim() || null,
      occasion: input.occasion.trim(),
      event_date: input.event_date,
      budget_tier: input.budget_tier?.trim() || null,
      // PostgreSQL column is INTEGER[]; generated types temporarily model scalar number
      notify_days_before: notifyDays as unknown as number,
    })
    .select(
      'id, user_id, recipient_name, relationship, occasion, event_date, budget_tier, notify_days_before',
    )
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Could not save gifting reminder');
  }

  return {
    id: data.id,
    user_id: data.user_id,
    recipient_name: data.recipient_name,
    relationship: data.relationship,
    occasion: data.occasion,
    event_date: data.event_date,
    budget_tier: data.budget_tier,
    notify_days_before: normalizeNotifyDays(data.notify_days_before),
  };
}

export async function updateGiftReminder(
  userId: string,
  id: string,
  input: GiftReminderInput,
): Promise<GiftReminderRecord> {
  const notifyDays =
    input.notify_days_before && input.notify_days_before.length > 0
      ? input.notify_days_before
      : [14, 7, 2];

  const { data, error } = await supabaseClient
    .from('gift_reminders')
    .update({
      recipient_name: input.recipient_name.trim(),
      relationship: input.relationship?.trim() || null,
      occasion: input.occasion.trim(),
      event_date: input.event_date,
      budget_tier: input.budget_tier?.trim() || null,
      // PostgreSQL column is INTEGER[]; generated types temporarily model scalar number
      notify_days_before: notifyDays as unknown as number,
    })
    .eq('id', id)
    .eq('user_id', userId)
    .select(
      'id, user_id, recipient_name, relationship, occasion, event_date, budget_tier, notify_days_before',
    )
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Could not update gifting reminder');
  }

  return {
    id: data.id,
    user_id: data.user_id,
    recipient_name: data.recipient_name,
    relationship: data.relationship,
    occasion: data.occasion,
    event_date: data.event_date,
    budget_tier: data.budget_tier,
    notify_days_before: normalizeNotifyDays(data.notify_days_before),
  };
}

export async function deleteGiftReminder(
  userId: string,
  id: string,
): Promise<void> {
  const { error } = await supabaseClient
    .from('gift_reminders')
    .delete()
    .eq('id', id)
    .eq('user_id', userId);

  if (error) {
    throw new Error(error.message || 'Could not delete reminder');
  }
}
