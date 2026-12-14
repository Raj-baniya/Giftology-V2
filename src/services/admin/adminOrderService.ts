import { supabaseClient } from '@/services/supabaseClient';

export type AdminOrderQueueTab =
  | 'awaiting_claim'
  | 'proof_review'
  | 'ready_to_pack'
  | 'post_dispatch';

export type ProofDecision = 'approved' | 'needs_revision';
export type ReturnInspectionCondition =
  | 'intact'
  | 'damaged_in_transit'
  | 'opened_seals';
export type ReturnInspectionResolution = 'inspected' | 'refunded' | 'rejected';

type UntypedRpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
};

export interface AdminPersonalizationRecord {
  id: string;
  order_item_id: string;
  order_id: string;
  product_title: string;
  variant_label: string;
  recipient_name: string | null;
  sender_name: string | null;
  gift_message: string | null;
  photo_storage_path: string | null;
  addon_ids: string[];
  custom_fields: Record<string, unknown>;
  proof_status: 'pending' | 'approved' | 'needs_revision';
  revision_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminOrderItemRecord {
  id: string;
  order_id: string;
  product_id: string | null;
  variant_id: string | null;
  quantity: number;
  product_title_snapshot: string;
  variant_snapshot: Record<string, unknown>;
  unit_price_snapshot: number;
  tax_amount: number;
  personalization_snapshot: Record<string, unknown> | null;
  hamper_config: Record<string, unknown> | null;
  personalization: AdminPersonalizationRecord | null;
}

export interface AdminGiftClaimRecord {
  id: string;
  order_id: string;
  claim_token: string;
  recipient_name: string | null;
  recipient_phone: string | null;
  expires_at: string;
  claimed_at: string | null;
  claimed_address: Record<string, unknown> | null;
  preferred_delivery_date: string | null;
  status: 'pending' | 'claimed' | 'expired';
  created_at: string;
}

export interface AdminUnwrapCardRecord {
  id: string;
  order_id: string;
  token: string;
  media_type: 'video' | 'audio' | 'animated_note';
  media_storage_path: string | null;
  theme: string;
  message_text: string | null;
  sender_name: string | null;
  recipient_name: string | null;
  thank_you_reply: string | null;
  scan_count: number;
  first_scanned_at: string | null;
  created_at: string;
}

export interface AdminShipmentRecord {
  id: string;
  order_id: string;
  provider: string;
  awb_code: string | null;
  courier_name: string | null;
  tracking_url: string | null;
  status: string;
  ndr_status: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminOrderStatusHistoryEntry {
  id: string;
  order_id: string;
  from_status: string | null;
  to_status: string;
  actor_id: string | null;
  notes: string | null;
  created_at: string;
}

export interface AdminReturnRequestRecord {
  id: string;
  order_id: string;
  user_id: string | null;
  reason: string;
  inspection_condition: ReturnInspectionCondition | null;
  status:
    | 'requested'
    | 'approved'
    | 'pickup_scheduled'
    | 'inspected'
    | 'refunded'
    | 'rejected';
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminPaymentRecord {
  id: string;
  order_id: string;
  provider: string;
  provider_order_id: string | null;
  provider_payment_id: string | null;
  amount: number;
  method: string | null;
  status: 'created' | 'authorized' | 'captured' | 'failed' | 'refunded';
  created_at: string;
}

export interface AdminRefundRecord {
  id: string;
  order_id: string;
  payment_id: string | null;
  provider_refund_id: string | null;
  amount: number;
  reason: string;
  status: 'pending' | 'processed' | 'failed';
  initiated_by: string | null;
  created_at: string;
}

export interface AdminBuyerProfile {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
}

export interface AdminOrderRecord {
  id: string;
  order_number: string;
  user_id: string | null;
  guest_email: string | null;
  guest_phone: string | null;
  buyer_name: string | null;
  buyer_email: string | null;
  buyer_phone: string | null;
  status: string;
  payment_status: string;
  fulfillment_status: string;
  is_gift: boolean;
  send_to_recipient: boolean;
  hide_price_on_invoice: boolean;
  is_addressless_gift: boolean;
  scheduled_delivery_date: string | null;
  delivery_slot: string | null;
  subtotal_amount: number;
  discount_amount: number;
  shipping_amount: number;
  tax_amount: number;
  total_amount: number;
  shipping_address_snapshot: Record<string, unknown> | null;
  recipient_contact: Record<string, unknown> | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  items: AdminOrderItemRecord[];
  personalizations: AdminPersonalizationRecord[];
  giftClaim: AdminGiftClaimRecord | null;
  unwrapCard: AdminUnwrapCardRecord | null;
  shipment: AdminShipmentRecord | null;
  statusHistory: AdminOrderStatusHistoryEntry[];
  returnRequests: AdminReturnRequestRecord[];
  payments: AdminPaymentRecord[];
  refunds: AdminRefundRecord[];
}

export interface AdminOrdersQueueResponse {
  orders: AdminOrderRecord[];
  counts: Record<AdminOrderQueueTab, number>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

export function isAwaitingClaimOrder(order: AdminOrderRecord): boolean {
  if (order.status === 'cancelled' || order.status === 'expired' || order.status === 'pending_payment') {
    return false;
  }
  return (
    order.fulfillment_status === 'awaiting_claim' ||
    Boolean(order.giftClaim && order.giftClaim.status !== 'claimed')
  );
}

export function isProofReviewOrder(order: AdminOrderRecord): boolean {
  if (order.status === 'cancelled' || order.status === 'expired' || order.status === 'pending_payment') {
    return false;
  }
  return (
    order.fulfillment_status === 'proof_review' ||
    order.personalizations.some((p) => p.proof_status !== 'approved')
  );
}

export function isReadyToPackOrder(order: AdminOrderRecord): boolean {
  if (
    order.status === 'cancelled' ||
    order.status === 'expired' ||
    order.status === 'pending_payment' ||
    order.status === 'refunded'
  ) {
    return false;
  }
  return (
    order.fulfillment_status === 'ready_to_pack' ||
    (order.fulfillment_status === 'pending' && order.payment_status === 'captured')
  );
}

export function isPostDispatchOrder(order: AdminOrderRecord): boolean {
  return (
    ['dispatched', 'ndr', 'delivered', 'returned'].includes(order.fulfillment_status) ||
    order.returnRequests.length > 0 ||
    order.refunds.length > 0 ||
    order.status === 'refunded' ||
    order.payment_status === 'partially_refunded' ||
    order.payment_status === 'refunded'
  );
}

export function filterOrdersByTab(
  orders: AdminOrderRecord[],
  tab: AdminOrderQueueTab,
): AdminOrderRecord[] {
  switch (tab) {
    case 'awaiting_claim':
      return orders.filter(isAwaitingClaimOrder);
    case 'proof_review':
      return orders.filter(isProofReviewOrder);
    case 'ready_to_pack':
      return orders.filter(isReadyToPackOrder);
    case 'post_dispatch':
      return orders.filter(isPostDispatchOrder);
  }
}

/**
 * Fetches operational order queue records across all 4 fulfilment stages.
 */
export async function fetchAdminOrdersQueue(
  tab?: AdminOrderQueueTab,
): Promise<AdminOrdersQueueResponse> {
  const { data: orderRows, error: ordersError } = await supabaseClient
    .from('orders')
    .select(
      'id, order_number, user_id, guest_email, guest_phone, status, payment_status, fulfillment_status, is_gift, send_to_recipient, hide_price_on_invoice, is_addressless_gift, scheduled_delivery_date, delivery_slot, subtotal_amount, discount_amount, shipping_amount, tax_amount, total_amount, shipping_address_snapshot, recipient_contact, notes, created_at, updated_at',
    )
    .neq('status', 'pending_payment')
    .neq('status', 'expired')
    .order('created_at', { ascending: false })
    .limit(200);

  if (ordersError) {
    throw new Error(ordersError.message || 'Failed to load admin order queue.');
  }

  const rawOrders = orderRows ?? [];
  if (rawOrders.length === 0) {
    return {
      orders: [],
      counts: {
        awaiting_claim: 0,
        proof_review: 0,
        ready_to_pack: 0,
        post_dispatch: 0,
      },
    };
  }

  const orderIds = rawOrders.map((row) => row.id);
  const userIds = Array.from(
    new Set(
      rawOrders
        .map((row) => row.user_id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    ),
  );

  const [
    itemsRes,
    claimsRes,
    unwrapsRes,
    shipmentsRes,
    historyRes,
    returnsRes,
    paymentsRes,
    refundsRes,
    profilesRes,
  ] = await Promise.all([
    supabaseClient
      .from('order_items')
      .select(
        'id, order_id, product_id, variant_id, quantity, product_title_snapshot, variant_snapshot, unit_price_snapshot, tax_amount, personalization_snapshot, hamper_config',
      )
      .in('order_id', orderIds)
      .order('created_at', { ascending: true }),
    supabaseClient
      .from('gift_claims')
      .select(
        'id, order_id, claim_token, recipient_name, recipient_phone, expires_at, claimed_at, claimed_address, preferred_delivery_date, status, created_at',
      )
      .in('order_id', orderIds)
      .order('created_at', { ascending: false }),
    supabaseClient
      .from('gift_unwrap_cards')
      .select(
        'id, order_id, token, media_type, media_storage_path, theme, message_text, sender_name, recipient_name, thank_you_reply, scan_count, first_scanned_at, created_at',
      )
      .in('order_id', orderIds)
      .order('created_at', { ascending: true }),
    supabaseClient
      .from('shipments')
      .select(
        'id, order_id, provider, awb_code, courier_name, tracking_url, status, ndr_status, created_at, updated_at',
      )
      .in('order_id', orderIds)
      .order('created_at', { ascending: false }),
    supabaseClient
      .from('order_status_history')
      .select('id, order_id, from_status, to_status, actor_id, notes, created_at')
      .in('order_id', orderIds)
      .order('created_at', { ascending: true }),
    supabaseClient
      .from('return_requests')
      .select(
        'id, order_id, user_id, reason, inspection_condition, status, notes, created_at, updated_at',
      )
      .in('order_id', orderIds)
      .order('created_at', { ascending: false }),
    supabaseClient
      .from('payments')
      .select(
        'id, order_id, provider, provider_order_id, provider_payment_id, amount, method, status, created_at',
      )
      .in('order_id', orderIds)
      .order('created_at', { ascending: false }),
    supabaseClient
      .from('refunds')
      .select(
        'id, order_id, payment_id, provider_refund_id, amount, reason, status, initiated_by, created_at',
      )
      .in('order_id', orderIds)
      .order('created_at', { ascending: false }),
    userIds.length > 0
      ? supabaseClient
          .from('profiles')
          .select('id, full_name, email, phone')
          .in('id', userIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (itemsRes.error) throw new Error(itemsRes.error.message);
  if (claimsRes.error) throw new Error(claimsRes.error.message);
  if (unwrapsRes.error) throw new Error(unwrapsRes.error.message);
  if (shipmentsRes.error) throw new Error(shipmentsRes.error.message);
  if (historyRes.error) throw new Error(historyRes.error.message);
  if (returnsRes.error) throw new Error(returnsRes.error.message);
  if (paymentsRes.error) throw new Error(paymentsRes.error.message);
  if (refundsRes.error) throw new Error(refundsRes.error.message);
  if (profilesRes.error) throw new Error(profilesRes.error.message);

  const rawItems = itemsRes.data ?? [];
  const itemIds = rawItems.map((i) => i.id);

  const personalizationsRes =
    itemIds.length > 0
      ? await supabaseClient
          .from('gift_personalizations')
          .select(
            'id, order_item_id, recipient_name, sender_name, gift_message, photo_storage_path, addon_ids, custom_fields, proof_status, revision_reason, created_at, updated_at',
          )
          .in('order_item_id', itemIds)
          .order('created_at', { ascending: true })
      : { data: [], error: null };

  if (personalizationsRes.error) {
    throw new Error(personalizationsRes.error.message);
  }

  const profileMap = new Map<string, AdminBuyerProfile>();
  for (const p of profilesRes.data ?? []) {
    profileMap.set(p.id, {
      id: p.id,
      full_name: p.full_name,
      email: p.email,
      phone: p.phone,
    });
  }

  const itemOrderMap = new Map<string, { orderId: string; title: string; variantLabel: string }>();
  for (const item of rawItems) {
    const variantObj = asRecord(item.variant_snapshot);
    const variantLabel =
      typeof variantObj?.label === 'string' && variantObj.label.trim()
        ? variantObj.label.trim()
        : 'Standard';
    itemOrderMap.set(item.id, {
      orderId: item.order_id,
      title: item.product_title_snapshot,
      variantLabel,
    });
  }

  const personalizationByItemId = new Map<string, AdminPersonalizationRecord>();
  const personalizationsByOrderId = new Map<string, AdminPersonalizationRecord[]>();
  for (const row of personalizationsRes.data ?? []) {
    if (!row.order_item_id) continue;
    const itemMeta = itemOrderMap.get(row.order_item_id);
    if (!itemMeta) continue;
    const proofStatus: AdminPersonalizationRecord['proof_status'] =
      row.proof_status === 'approved' || row.proof_status === 'needs_revision'
        ? row.proof_status
        : 'pending';

    const record: AdminPersonalizationRecord = {
      id: row.id,
      order_item_id: row.order_item_id,
      order_id: itemMeta.orderId,
      product_title: itemMeta.title,
      variant_label: itemMeta.variantLabel,
      recipient_name: row.recipient_name,
      sender_name: row.sender_name,
      gift_message: row.gift_message,
      photo_storage_path: row.photo_storage_path,
      addon_ids: Array.isArray(row.addon_ids) ? row.addon_ids : [],
      custom_fields: asRecord(row.custom_fields) ?? {},
      proof_status: proofStatus,
      revision_reason: row.revision_reason,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };

    personalizationByItemId.set(row.order_item_id, record);
    const list = personalizationsByOrderId.get(itemMeta.orderId) ?? [];
    list.push(record);
    personalizationsByOrderId.set(itemMeta.orderId, list);
  }

  const itemsByOrderId = new Map<string, AdminOrderItemRecord[]>();
  for (const row of rawItems) {
    const list = itemsByOrderId.get(row.order_id) ?? [];
    list.push({
      id: row.id,
      order_id: row.order_id,
      product_id: row.product_id,
      variant_id: row.variant_id,
      quantity: Number(row.quantity ?? 1),
      product_title_snapshot: row.product_title_snapshot,
      variant_snapshot: asRecord(row.variant_snapshot) ?? {},
      unit_price_snapshot: Number(row.unit_price_snapshot ?? 0),
      tax_amount: Number(row.tax_amount ?? 0),
      personalization_snapshot: asRecord(row.personalization_snapshot),
      hamper_config: asRecord(row.hamper_config),
      personalization: personalizationByItemId.get(row.id) ?? null,
    });
    itemsByOrderId.set(row.order_id, list);
  }

  const claimByOrderId = new Map<string, AdminGiftClaimRecord>();
  for (const row of claimsRes.data ?? []) {
    if (claimByOrderId.has(row.order_id)) continue;
    const status: AdminGiftClaimRecord['status'] =
      row.status === 'claimed' || row.status === 'expired' ? row.status : 'pending';
    claimByOrderId.set(row.order_id, {
      id: row.id,
      order_id: row.order_id,
      claim_token: row.claim_token,
      recipient_name: row.recipient_name,
      recipient_phone: row.recipient_phone,
      expires_at: row.expires_at,
      claimed_at: row.claimed_at,
      claimed_address: asRecord(row.claimed_address),
      preferred_delivery_date: row.preferred_delivery_date,
      status,
      created_at: row.created_at,
    });
  }

  const unwrapByOrderId = new Map<string, AdminUnwrapCardRecord>();
  for (const row of unwrapsRes.data ?? []) {
    if (unwrapByOrderId.has(row.order_id)) continue;
    const mediaType: AdminUnwrapCardRecord['media_type'] =
      row.media_type === 'video' || row.media_type === 'audio'
        ? row.media_type
        : 'animated_note';
    unwrapByOrderId.set(row.order_id, {
      id: row.id,
      order_id: row.order_id,
      token: row.token,
      media_type: mediaType,
      media_storage_path: row.media_storage_path,
      theme: row.theme,
      message_text: row.message_text,
      sender_name: row.sender_name,
      recipient_name: row.recipient_name,
      thank_you_reply: row.thank_you_reply,
      scan_count: Number(row.scan_count ?? 0),
      first_scanned_at: row.first_scanned_at,
      created_at: row.created_at,
    });
  }

  const shipmentByOrderId = new Map<string, AdminShipmentRecord>();
  for (const row of shipmentsRes.data ?? []) {
    if (shipmentByOrderId.has(row.order_id)) continue;
    shipmentByOrderId.set(row.order_id, {
      id: row.id,
      order_id: row.order_id,
      provider: row.provider,
      awb_code: row.awb_code,
      courier_name: row.courier_name,
      tracking_url: row.tracking_url,
      status: row.status,
      ndr_status: row.ndr_status,
      created_at: row.created_at,
      updated_at: row.updated_at,
    });
  }

  const historyByOrderId = new Map<string, AdminOrderStatusHistoryEntry[]>();
  for (const row of historyRes.data ?? []) {
    const list = historyByOrderId.get(row.order_id) ?? [];
    list.push({
      id: row.id,
      order_id: row.order_id,
      from_status: row.from_status,
      to_status: row.to_status,
      actor_id: row.actor_id,
      notes: row.notes,
      created_at: row.created_at,
    });
    historyByOrderId.set(row.order_id, list);
  }

  const returnsByOrderId = new Map<string, AdminReturnRequestRecord[]>();
  for (const row of returnsRes.data ?? []) {
    const list = returnsByOrderId.get(row.order_id) ?? [];
    const condition =
      row.inspection_condition === 'intact' ||
      row.inspection_condition === 'damaged_in_transit' ||
      row.inspection_condition === 'opened_seals'
        ? row.inspection_condition
        : null;
    const status: AdminReturnRequestRecord['status'] =
      row.status === 'approved' ||
      row.status === 'pickup_scheduled' ||
      row.status === 'inspected' ||
      row.status === 'refunded' ||
      row.status === 'rejected'
        ? row.status
        : 'requested';
    list.push({
      id: row.id,
      order_id: row.order_id,
      user_id: row.user_id,
      reason: row.reason,
      inspection_condition: condition,
      status,
      notes: row.notes,
      created_at: row.created_at,
      updated_at: row.updated_at,
    });
    returnsByOrderId.set(row.order_id, list);
  }

  const paymentsByOrderId = new Map<string, AdminPaymentRecord[]>();
  for (const row of paymentsRes.data ?? []) {
    const list = paymentsByOrderId.get(row.order_id) ?? [];
    const status: AdminPaymentRecord['status'] =
      row.status === 'authorized' ||
      row.status === 'captured' ||
      row.status === 'failed' ||
      row.status === 'refunded'
        ? row.status
        : 'created';
    list.push({
      id: row.id,
      order_id: row.order_id,
      provider: row.provider,
      provider_order_id: row.provider_order_id,
      provider_payment_id: row.provider_payment_id,
      amount: Number(row.amount ?? 0),
      method: row.method,
      status,
      created_at: row.created_at,
    });
    paymentsByOrderId.set(row.order_id, list);
  }

  const refundsByOrderId = new Map<string, AdminRefundRecord[]>();
  for (const row of refundsRes.data ?? []) {
    const list = refundsByOrderId.get(row.order_id) ?? [];
    const status: AdminRefundRecord['status'] =
      row.status === 'processed' || row.status === 'failed' ? row.status : 'pending';
    list.push({
      id: row.id,
      order_id: row.order_id,
      payment_id: row.payment_id,
      provider_refund_id: row.provider_refund_id,
      amount: Number(row.amount ?? 0),
      reason: row.reason,
      status,
      initiated_by: row.initiated_by,
      created_at: row.created_at,
    });
    refundsByOrderId.set(row.order_id, list);
  }

  const allOrders: AdminOrderRecord[] = rawOrders.map((row) => {
    const profile = row.user_id ? profileMap.get(row.user_id) : undefined;
    return {
      id: row.id,
      order_number: row.order_number,
      user_id: row.user_id,
      guest_email: row.guest_email,
      guest_phone: row.guest_phone,
      buyer_name: profile?.full_name ?? null,
      buyer_email: profile?.email ?? row.guest_email ?? null,
      buyer_phone: profile?.phone ?? row.guest_phone ?? null,
      status: row.status,
      payment_status: row.payment_status,
      fulfillment_status: row.fulfillment_status,
      is_gift: Boolean(row.is_gift),
      send_to_recipient: Boolean(row.send_to_recipient),
      hide_price_on_invoice: Boolean(row.hide_price_on_invoice),
      is_addressless_gift: Boolean(row.is_addressless_gift),
      scheduled_delivery_date: row.scheduled_delivery_date,
      delivery_slot: row.delivery_slot,
      subtotal_amount: Number(row.subtotal_amount ?? 0),
      discount_amount: Number(row.discount_amount ?? 0),
      shipping_amount: Number(row.shipping_amount ?? 0),
      tax_amount: Number(row.tax_amount ?? 0),
      total_amount: Number(row.total_amount ?? 0),
      shipping_address_snapshot: asRecord(row.shipping_address_snapshot),
      recipient_contact: asRecord(row.recipient_contact),
      notes: row.notes,
      created_at: row.created_at,
      updated_at: row.updated_at,
      items: itemsByOrderId.get(row.id) ?? [],
      personalizations: personalizationsByOrderId.get(row.id) ?? [],
      giftClaim: claimByOrderId.get(row.id) ?? null,
      unwrapCard: unwrapByOrderId.get(row.id) ?? null,
      shipment: shipmentByOrderId.get(row.id) ?? null,
      statusHistory: historyByOrderId.get(row.id) ?? [],
      returnRequests: returnsByOrderId.get(row.id) ?? [],
      payments: paymentsByOrderId.get(row.id) ?? [],
      refunds: refundsByOrderId.get(row.id) ?? [],
    };
  });

  const counts: Record<AdminOrderQueueTab, number> = {
    awaiting_claim: allOrders.filter(isAwaitingClaimOrder).length,
    proof_review: allOrders.filter(isProofReviewOrder).length,
    ready_to_pack: allOrders.filter(isReadyToPackOrder).length,
    post_dispatch: allOrders.filter(isPostDispatchOrder).length,
  };

  return {
    orders: tab ? filterOrdersByTab(allOrders, tab) : allOrders,
    counts,
  };
}

/**
 * Generates a short-lived signed URL for inspecting a customer's uploaded
 * personalization photo inside the private `personalization-uploads` bucket.
 */
export async function createPersonalizationSignedUrl(
  storagePath: string,
  expiresInSeconds = 3600,
): Promise<string | null> {
  const cleanPath = storagePath.trim();
  if (!cleanPath) return null;

  if (cleanPath.startsWith('http://') || cleanPath.startsWith('https://') || cleanPath.startsWith('data:')) {
    return cleanPath;
  }

  if (cleanPath.startsWith('local-draft/')) {
    return null;
  }

  const { data, error } = await supabaseClient.storage
    .from('personalization-uploads')
    .createSignedUrl(cleanPath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    return null;
  }

  return data.signedUrl;
}

/**
 * Approves or requests revision on a customer's personalization proof via RPC.
 */
export async function reviewPersonalizationProof(params: {
  personalizationId: string;
  decision: ProofDecision;
  reason?: string;
}): Promise<boolean> {
  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  const { data, error } = await rpcClient.rpc('admin_review_personalization_proof', {
    p_personalization_id: params.personalizationId,
    p_decision: params.decision,
    p_reason: params.reason?.trim() || null,
  });

  if (error) {
    throw new Error(error.message || 'Failed to submit proof review.');
  }

  return Boolean(data);
}

/**
 * Manually overrides an addressless gift claim with recipient address & delivery date.
 */
export async function overrideClaimAddress(params: {
  claimId: string;
  address: {
    recipient_name: string;
    street_line_1: string;
    street_line_2?: string;
    landmark?: string;
    city: string;
    state: string;
    pincode: string;
    country?: string;
  };
  phone: string;
  deliveryDate?: string | null;
}): Promise<boolean> {
  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  const { data, error } = await rpcClient.rpc('admin_override_claim_address', {
    p_claim_id: params.claimId,
    p_address: {
      ...params.address,
      country: params.address.country?.trim() || 'India',
    },
    p_phone: params.phone.trim(),
    p_delivery_date: params.deliveryDate?.trim() || null,
  });

  if (error) {
    throw new Error(error.message || 'Failed to override claim address.');
  }

  return Boolean(data);
}

/**
 * Logs and dispatches a claim reminder notification with immutable audit trail.
 */
export async function resendClaimNotification(params: {
  claimId: string;
  channel?: 'whatsapp' | 'email' | 'in_app';
}): Promise<boolean> {
  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  const { data, error } = await rpcClient.rpc('admin_resend_claim_reminder', {
    p_claim_id: params.claimId,
    p_channel: params.channel ?? 'whatsapp',
  });

  if (error) {
    throw new Error(error.message || 'Failed to resend claim reminder.');
  }

  return Boolean(data);
}

/**
 * Updates order fulfilment status, assigns courier AWB / Shiprocket metadata,
 * or records NDR triage instructions.
 */
export async function updateOrderFulfillment(params: {
  orderId: string;
  fulfillmentStatus: string;
  awbCode?: string | null;
  courierName?: string | null;
  ndrStatus?: string | null;
  notes?: string | null;
}): Promise<boolean> {
  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  const { data, error } = await rpcClient.rpc('admin_update_order_fulfillment', {
    p_order_id: params.orderId,
    p_fulfillment_status: params.fulfillmentStatus,
    p_awb_code: params.awbCode?.trim() || null,
    p_courier_name: params.courierName?.trim() || null,
    p_ndr_status: params.ndrStatus?.trim() || null,
    p_notes: params.notes?.trim() || null,
  });

  if (error) {
    throw new Error(error.message || 'Failed to update order fulfilment.');
  }

  return Boolean(data);
}

/**
 * Records physical workshop return inspection condition & resolution.
 */
export async function recordReturnInspection(params: {
  returnId: string;
  condition: ReturnInspectionCondition;
  resolution: ReturnInspectionResolution;
  notes?: string | null;
}): Promise<boolean> {
  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  const { data, error } = await rpcClient.rpc('admin_record_return_inspection', {
    p_return_id: params.returnId,
    p_condition: params.condition,
    p_resolution: params.resolution,
    p_notes: params.notes?.trim() || null,
  });

  if (error) {
    throw new Error(error.message || 'Failed to record return inspection.');
  }

  return Boolean(data);
}

export interface TriggerRazorpayRefundResult {
  providerRefundId: string;
  paymentStatus: string;
  orderStatus: string;
  restockedVariantsCount: number;
}

/**
 * Triggers a server-side Razorpay full or partial refund via the
 * `process-razorpay-refund` Edge Function.
 */
export async function triggerRazorpayRefund(params: {
  orderId: string;
  amount: number;
  reason: string;
  restock?: boolean;
}): Promise<TriggerRazorpayRefundResult> {
  const { data, error } = await supabaseClient.functions.invoke('process-razorpay-refund', {
    body: {
      order_id: params.orderId,
      amount: params.amount,
      reason: params.reason.trim(),
      restock: Boolean(params.restock),
    },
  });

  if (error) {
    throw new Error(error.message || 'Razorpay refund invocation failed.');
  }

  const payload = asRecord(data);
  if (payload && typeof payload.error === 'string') {
    throw new Error(payload.error);
  }

  return {
    providerRefundId: String(payload?.provider_refund_id ?? ''),
    paymentStatus: String(payload?.payment_status ?? ''),
    orderStatus: String(payload?.order_status ?? ''),
    restockedVariantsCount: Number(payload?.restocked_variants_count ?? 0),
  };
}

export interface CreateShiprocketShipmentResult {
  shipmentId: string;
  awbCode: string;
  courierName: string;
  trackingUrl: string | null;
  mode: string;
}

/**
 * Invokes `create-shipment` Edge Function to book a courier shipment, assign AWB,
 * transition the order to Dispatched, and send price-safe WhatsApp notifications.
 */
export async function createShiprocketShipment(params: {
  orderId: string;
  awbCode?: string;
  courierName?: string;
  trackingUrl?: string;
  lengthCm?: number;
  breadthCm?: number;
  heightCm?: number;
  weightKg?: number;
}): Promise<CreateShiprocketShipmentResult> {
  const { data, error } = await supabaseClient.functions.invoke('create-shipment', {
    body: {
      order_id: params.orderId,
      ...(params.awbCode?.trim() ? { awb_code: params.awbCode.trim() } : {}),
      ...(params.courierName?.trim() ? { courier_name: params.courierName.trim() } : {}),
      ...(params.trackingUrl?.trim() ? { tracking_url: params.trackingUrl.trim() } : {}),
      ...(params.lengthCm ? { length_cm: params.lengthCm } : {}),
      ...(params.breadthCm ? { breadth_cm: params.breadthCm } : {}),
      ...(params.heightCm ? { height_cm: params.heightCm } : {}),
      ...(params.weightKg ? { weight_kg: params.weightKg } : {}),
    },
  });

  if (error) {
    throw new Error(error.message || 'Shipment creation failed.');
  }

  const payload = asRecord(data);
  if (payload && typeof payload.error === 'string') {
    throw new Error(payload.error);
  }

  return {
    shipmentId: String(payload?.shipment_id ?? ''),
    awbCode: String(payload?.awb_code ?? ''),
    courierName: String(payload?.courier_name ?? ''),
    trackingUrl:
      typeof payload?.tracking_url === 'string' ? payload.tracking_url : null,
    mode: String(payload?.mode ?? 'live'),
  };
}
