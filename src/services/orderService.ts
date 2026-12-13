import {
  createGuestSupabaseClient,
  supabaseClient,
} from '@/services/supabaseClient';

export const GUEST_TOKEN_STORAGE_KEY = 'giftology_guest_token';

type UntypedRpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
};

const guestClientCache = new Map<string, ReturnType<typeof createGuestSupabaseClient>>();

function getGuestClient(guestToken: string) {
  const normalized = guestToken.trim();
  const cached = guestClientCache.get(normalized);
  if (cached) return cached;
  const client = createGuestSupabaseClient(normalized);
  guestClientCache.set(normalized, client);
  return client;
}

export function readStoredGuestToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const token = window.localStorage.getItem(GUEST_TOKEN_STORAGE_KEY);
    return token && token.trim().length > 0 ? token.trim() : null;
  } catch {
    return null;
  }
}

export interface OrderConfirmationItem {
  id: string;
  product_id: string | null;
  variant_id: string | null;
  quantity: number;
  product_title_snapshot: string;
  variant_snapshot: Record<string, unknown>;
  unit_price_snapshot: number;
  tax_amount: number;
  personalization_snapshot: Record<string, unknown> | null;
  hamper_config: Record<string, unknown> | null;
}

export interface OrderStatusHistoryEntry {
  id: string;
  from_status: string | null;
  to_status: string;
  notes: string | null;
  created_at: string;
}

export interface OrderUnwrapCardSummary {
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

export interface OrderGiftClaimSummary {
  id: string;
  order_id: string;
  claim_token: string;
  recipient_name: string | null;
  recipient_phone: string | null;
  expires_at: string;
  claimed_at: string | null;
  preferred_delivery_date: string | null;
  status: 'pending' | 'claimed' | 'expired';
}

export interface OrderConfirmationDetail {
  id: string;
  order_number: string;
  user_id: string | null;
  guest_token: string | null;
  guest_email: string | null;
  guest_phone: string | null;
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
  loyalty_points_used: number;
  shipping_address_snapshot: Record<string, unknown> | null;
  recipient_contact: Record<string, unknown> | null;
  notes: string | null;
  created_at: string;
  items: OrderConfirmationItem[];
  statusHistory: OrderStatusHistoryEntry[];
  unwrapCard: OrderUnwrapCardSummary | null;
  giftClaim: OrderGiftClaimSummary | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

async function resolveClientForOrderRead(explicitGuestToken?: string | null) {
  const { data: sessionData } = await supabaseClient.auth.getSession();
  if (sessionData.session?.user) {
    return { client: supabaseClient, guestToken: explicitGuestToken ?? readStoredGuestToken() };
  }
  const token = explicitGuestToken?.trim() || readStoredGuestToken();
  if (token) {
    return { client: getGuestClient(token), guestToken: token };
  }
  return { client: supabaseClient, guestToken: null };
}

/**
 * Fetches full post-purchase confirmation state for an order including items,
 * status timeline, QR unwrap card, and addressless claim link.
 */
export async function fetchOrderConfirmation(
  orderId: string,
  explicitGuestToken?: string | null,
): Promise<OrderConfirmationDetail | null> {
  const cleanOrderId = orderId.trim();
  if (!cleanOrderId) return null;

  const { client } = await resolveClientForOrderRead(explicitGuestToken);

  const { data: orderRow, error: orderError } = await client
    .from('orders')
    .select(
      'id, order_number, user_id, guest_token, guest_email, guest_phone, status, payment_status, fulfillment_status, is_gift, send_to_recipient, hide_price_on_invoice, is_addressless_gift, scheduled_delivery_date, delivery_slot, subtotal_amount, discount_amount, shipping_amount, tax_amount, total_amount, loyalty_points_used, shipping_address_snapshot, recipient_contact, notes, created_at',
    )
    .eq('id', cleanOrderId)
    .maybeSingle();

  if (orderError) {
    throw new Error(orderError.message || 'Could not load order confirmation');
  }
  if (!orderRow) {
    return null;
  }

  const [itemsRes, historyRes, unwrapRes, claimRes] = await Promise.all([
    client
      .from('order_items')
      .select(
        'id, product_id, variant_id, quantity, product_title_snapshot, variant_snapshot, unit_price_snapshot, tax_amount, personalization_snapshot, hamper_config',
      )
      .eq('order_id', cleanOrderId)
      .order('created_at', { ascending: true }),
    client
      .from('order_status_history')
      .select('id, from_status, to_status, notes, created_at')
      .eq('order_id', cleanOrderId)
      .order('created_at', { ascending: true }),
    client
      .from('gift_unwrap_cards')
      .select(
        'id, order_id, token, media_type, media_storage_path, theme, message_text, sender_name, recipient_name, thank_you_reply, scan_count, first_scanned_at, created_at',
      )
      .eq('order_id', cleanOrderId)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle(),
    client
      .from('gift_claims')
      .select(
        'id, order_id, claim_token, recipient_name, recipient_phone, expires_at, claimed_at, preferred_delivery_date, status',
      )
      .eq('order_id', cleanOrderId)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);

  const items: OrderConfirmationItem[] = (itemsRes.data ?? []).map((row) => ({
    id: row.id,
    product_id: row.product_id,
    variant_id: row.variant_id,
    quantity: Number(row.quantity),
    product_title_snapshot: row.product_title_snapshot,
    variant_snapshot: asRecord(row.variant_snapshot) ?? {},
    unit_price_snapshot: Number(row.unit_price_snapshot),
    tax_amount: Number(row.tax_amount),
    personalization_snapshot: asRecord(row.personalization_snapshot),
    hamper_config: asRecord(row.hamper_config),
  }));

  const statusHistory: OrderStatusHistoryEntry[] = (historyRes.data ?? []).map((row) => ({
    id: row.id,
    from_status: row.from_status,
    to_status: row.to_status,
    notes: row.notes,
    created_at: row.created_at,
  }));

  const unwrapCard: OrderUnwrapCardSummary | null = unwrapRes.data
    ? {
        id: unwrapRes.data.id,
        order_id: unwrapRes.data.order_id,
        token: unwrapRes.data.token,
        media_type:
          unwrapRes.data.media_type === 'video' ||
          unwrapRes.data.media_type === 'audio'
            ? unwrapRes.data.media_type
            : 'animated_note',
        media_storage_path: unwrapRes.data.media_storage_path,
        theme: unwrapRes.data.theme,
        message_text: unwrapRes.data.message_text,
        sender_name: unwrapRes.data.sender_name,
        recipient_name: unwrapRes.data.recipient_name,
        thank_you_reply: unwrapRes.data.thank_you_reply,
        scan_count: Number(unwrapRes.data.scan_count ?? 0),
        first_scanned_at: unwrapRes.data.first_scanned_at,
        created_at: unwrapRes.data.created_at,
      }
    : null;

  const giftClaim: OrderGiftClaimSummary | null = claimRes.data
    ? {
        id: claimRes.data.id,
        order_id: claimRes.data.order_id,
        claim_token: claimRes.data.claim_token,
        recipient_name: claimRes.data.recipient_name,
        recipient_phone: claimRes.data.recipient_phone,
        expires_at: claimRes.data.expires_at,
        claimed_at: claimRes.data.claimed_at,
        preferred_delivery_date: claimRes.data.preferred_delivery_date,
        status:
          claimRes.data.status === 'claimed' || claimRes.data.status === 'expired'
            ? claimRes.data.status
            : 'pending',
      }
    : null;

  return {
    id: orderRow.id,
    order_number: orderRow.order_number,
    user_id: orderRow.user_id,
    guest_token: orderRow.guest_token,
    guest_email: orderRow.guest_email,
    guest_phone: orderRow.guest_phone,
    status: orderRow.status,
    payment_status: orderRow.payment_status,
    fulfillment_status: orderRow.fulfillment_status,
    is_gift: orderRow.is_gift,
    send_to_recipient: orderRow.send_to_recipient,
    hide_price_on_invoice: orderRow.hide_price_on_invoice,
    is_addressless_gift: orderRow.is_addressless_gift,
    scheduled_delivery_date: orderRow.scheduled_delivery_date,
    delivery_slot: orderRow.delivery_slot,
    subtotal_amount: Number(orderRow.subtotal_amount),
    discount_amount: Number(orderRow.discount_amount),
    shipping_amount: Number(orderRow.shipping_amount),
    tax_amount: Number(orderRow.tax_amount),
    total_amount: Number(orderRow.total_amount),
    loyalty_points_used: Number(orderRow.loyalty_points_used ?? 0),
    shipping_address_snapshot: asRecord(orderRow.shipping_address_snapshot),
    recipient_contact: asRecord(orderRow.recipient_contact),
    notes: orderRow.notes,
    created_at: orderRow.created_at,
    items,
    statusHistory,
    unwrapCard,
    giftClaim,
  };
}

/**
 * Links an existing guest order to the currently authenticated user account.
 */
export async function linkGuestOrderToAuthenticatedUser(
  orderId: string,
  guestToken: string,
): Promise<boolean> {
  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  const { data, error } = await rpcClient.rpc('claim_guest_order_to_account', {
    p_order_id: orderId,
    p_guest_token: guestToken,
  });

  if (error) {
    throw new Error(error.message || 'Could not link guest order to account');
  }
  return Boolean(data);
}

/**
 * 1-tap guest conversion on Order Confirmation:
 * Sends a magic-link OTP (creating the user if needed) or links directly if already signed in.
 */
export async function createGuestQuickAccount(input: {
  email: string;
  orderId: string;
  fullName?: string;
  guestToken?: string | null;
}): Promise<{ mode: 'linked' | 'otp_sent'; message: string }> {
  const cleanEmail = input.email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }

  const { data: sessionData } = await supabaseClient.auth.getSession();
  if (sessionData.session?.user) {
    const token = input.guestToken?.trim() || readStoredGuestToken();
    if (token) {
      await linkGuestOrderToAuthenticatedUser(input.orderId, token);
    }
    return {
      mode: 'linked',
      message: 'This order is now saved to your Giftology account.',
    };
  }

  const redirectUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/orders/${encodeURIComponent(input.orderId)}/confirmation`
      : undefined;

  const { error } = await supabaseClient.auth.signInWithOtp({
    email: cleanEmail,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: redirectUrl,
      data: {
        full_name: input.fullName?.trim() || undefined,
        pending_order_id: input.orderId,
      },
    },
  });

  if (error) {
    throw new Error(
      error.message || 'Unable to send sign-in link right now. Please try again.',
    );
  }

  return {
    mode: 'otp_sent',
    message: `We sent a 1-tap sign-in link to ${cleanEmail}. Open it anytime to save this order and claim loyalty points.`,
  };
}
