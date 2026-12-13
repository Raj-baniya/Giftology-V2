import type { BagDraftItem } from '@/features/cart-checkout/store/bagDraftStore';
import type { DeliveryMode } from '@/features/cart-checkout/lib/checkoutValidation';
import { getOrCreateGuestToken } from '@/services/cartService';
import { supabaseClient } from '@/services/supabaseClient';

export interface CheckoutOrderItemInput {
  item_type: 'standard' | 'custom_hamper';
  quantity: number;
  product_id?: string;
  variant_id?: string;
  personalization?: {
    recipient_name?: string;
    sender_name?: string;
    gift_message?: string;
    photo_storage_path?: string | null;
    addon_ids?: string[];
    qr_video_enabled?: boolean;
    custom_fields?: Record<string, unknown>;
  };
  hamper_config?: {
    hamper_template_id: string;
    box_name: string;
    slot_items: Array<{
      product_id: string;
      variant_id: string;
    }>;
    finishing_touches: {
      ribbon_color: string;
      card_id: string | null;
      personal_note: string;
      qr_video_enabled: boolean;
    };
  };
}

export interface CheckoutShippingAddressPayload {
  full_name: string;
  phone: string;
  street_line_1: string;
  street_line_2?: string;
  landmark?: string;
  city: string;
  state: string;
  pincode: string;
  country: 'India';
}

export interface CheckoutOrderPayload {
  guest_token: string;
  guest_email: string;
  guest_phone: string;
  delivery_mode: DeliveryMode;
  is_gift: boolean;
  send_to_recipient: boolean;
  hide_price_on_invoice: boolean;
  is_addressless_gift: boolean;
  scheduled_delivery_date: string;
  delivery_slot: string;
  shipping_address?: CheckoutShippingAddressPayload | null;
  recipient_contact: {
    name: string;
    phone?: string | null;
  };
  order_gift_note?: string;
  order_addon_ids?: string[];
  coupon_code?: string | null;
  loyalty_points_to_redeem?: number;
  notes?: string;
  items: CheckoutOrderItemInput[];
}

export interface CreateRazorpayOrderResponse {
  order_id: string;
  order_number: string;
  razorpay_order_id: string;
  amount_paise: number;
  currency: string;
  server_totals?: {
    subtotal_amount: number;
    discount_amount: number;
    shipping_amount: number;
    tax_amount: number;
    total_amount: number;
  };
}

export interface VerifyRazorpayPaymentPayload {
  order_id: string;
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
  guest_token?: string;
}

export interface VerifyRazorpayPaymentResponse {
  verified: boolean;
  order_id: string;
  order_number?: string;
  claim_token?: string | null;
  unwrap_tokens?: string[];
  message?: string;
}

export interface UserCheckoutProfile {
  id: string;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  loyaltyPointsBalance: number;
  defaultShippingPincode: string | null;
}

export interface SavedDeliveryAddress {
  id: string;
  label: string;
  recipientName: string;
  recipientPhone: string;
  streetLine1: string;
  streetLine2: string | null;
  landmark: string | null;
  city: string;
  state: string;
  pincode: string;
  isDefault: boolean;
}

export class CheckoutServiceError extends Error {
  readonly code:
    | 'EDGE_FUNCTION_UNAVAILABLE'
    | 'CONFIG_MISSING'
    | 'VALIDATION_ERROR'
    | 'PAYMENT_VERIFICATION_FAILED'
    | 'UNKNOWN';
  readonly isConfigMissing: boolean;

  constructor(
    code: CheckoutServiceError['code'],
    message: string,
    isConfigMissing = false,
  ) {
    super(message);
    this.name = 'CheckoutServiceError';
    this.code = code;
    this.isConfigMissing = isConfigMissing;
  }
}

export function buildOrderItemsPayload(
  items: BagDraftItem[],
): CheckoutOrderItemInput[] {
  return items.map((item) => {
    if (item.item_type === 'custom_hamper') {
      return {
        item_type: 'custom_hamper',
        quantity: item.quantity,
        hamper_config: {
          hamper_template_id: item.hamper_template_id,
          box_name: item.box_name,
          slot_items: item.slot_items.map((slot) => ({
            product_id: slot.product_id,
            variant_id: slot.variant_id,
          })),
          finishing_touches: {
            ribbon_color: item.finishing_touches.ribbon_color,
            card_id: item.finishing_touches.card_id,
            personal_note: item.finishing_touches.personal_note,
            qr_video_enabled: item.finishing_touches.qr_video_enabled,
          },
        },
      };
    }

    return {
      item_type: 'standard',
      quantity: item.quantity,
      product_id: item.product_id,
      variant_id: item.variant_id,
      personalization: item.personalization
        ? {
            recipient_name: item.personalization.recipient_name,
            sender_name: item.personalization.sender_name,
            gift_message: item.personalization.gift_message,
            photo_storage_path: item.personalization.photo_storage_path ?? null,
            addon_ids: item.personalization.addon_ids ?? [],
            qr_video_enabled: Boolean(item.personalization.qr_video_enabled),
            custom_fields: item.personalization.custom_fields,
          }
        : undefined,
    };
  });
}

async function parseEdgeFunctionError(
  error: unknown,
  fallbackMessage: string,
): Promise<CheckoutServiceError> {
  const errObj = error as {
    message?: string;
    name?: string;
    context?: Response;
  } | null;

  let serverMessage = '';
  let statusCode = 0;

  if (errObj?.context && typeof errObj.context.json === 'function') {
    statusCode = errObj.context.status ?? 0;
    try {
      const cloned = errObj.context.clone();
      const body = (await cloned.json()) as {
        error?: string;
        message?: string;
        code?: string;
      };
      serverMessage = body.message || body.error || '';
    } catch {
      // Ignore non-JSON body
    }
  }

  const combined = (serverMessage || errObj?.message || '').toLowerCase();
  const isConfigMissing =
    combined.includes('razorpay') &&
    (combined.includes('not configured') ||
      combined.includes('missing') ||
      combined.includes('key'));

  if (isConfigMissing || statusCode === 503) {
    return new CheckoutServiceError(
      'CONFIG_MISSING',
      serverMessage ||
        'Razorpay payment keys or Supabase Edge Functions are not configured in this environment yet.',
      true,
    );
  }

  if (
    errObj?.name === 'FunctionsFetchError' ||
    errObj?.name === 'FunctionsRelayError' ||
    combined.includes('failed to send a request') ||
    combined.includes('network')
  ) {
    return new CheckoutServiceError(
      'EDGE_FUNCTION_UNAVAILABLE',
      'Payment service is unreachable right now. Please verify your connection or local Edge Function deployment.',
      false,
    );
  }

  if (statusCode >= 400 && statusCode < 500) {
    return new CheckoutServiceError(
      'VALIDATION_ERROR',
      serverMessage || fallbackMessage,
      false,
    );
  }

  return new CheckoutServiceError(
    'UNKNOWN',
    serverMessage || errObj?.message || fallbackMessage,
    false,
  );
}

/**
 * Fetches checkout pre-fill profile & spendable loyalty points balance for signed-in users.
 */
export async function fetchCheckoutUserProfile(
  userId: string,
): Promise<UserCheckoutProfile | null> {
  if (!userId) return null;

  try {
    const { data, error } = await supabaseClient
      .from('profiles')
      .select(
        'id, full_name, email, phone, loyalty_points_balance, default_shipping_pincode',
      )
      .eq('id', userId)
      .maybeSingle();

    if (error || !data) {
      return null;
    }

    return {
      id: data.id,
      fullName: data.full_name,
      email: data.email,
      phone: data.phone,
      loyaltyPointsBalance: Math.max(0, Number(data.loyalty_points_balance) || 0),
      defaultShippingPincode: data.default_shipping_pincode,
    };
  } catch {
    return null;
  }
}

/**
 * Fetches saved delivery addresses for a signed-in user.
 */
export async function fetchSavedDeliveryAddresses(
  userId: string,
): Promise<SavedDeliveryAddress[]> {
  if (!userId) return [];

  try {
    const { data, error } = await supabaseClient
      .from('delivery_addresses')
      .select(
        'id, label, recipient_name, recipient_phone, street_line_1, street_line_2, landmark, city, state, pincode, is_default',
      )
      .eq('user_id', userId)
      .order('is_default', { ascending: false })
      .order('updated_at', { ascending: false });

    if (error || !data) {
      return [];
    }

    return data.map((row) => ({
      id: row.id,
      label: row.label,
      recipientName: row.recipient_name,
      recipientPhone: row.recipient_phone,
      streetLine1: row.street_line_1,
      streetLine2: row.street_line_2,
      landmark: row.landmark,
      city: row.city,
      state: row.state,
      pincode: row.pincode,
      isDefault: row.is_default,
    }));
  } catch {
    return [];
  }
}

/**
 * Queries the maximum `delivery_sla_days` across the products currently in the bag,
 * gracefully defaulting to 2 days when offline or when no products are linked.
 */
export async function fetchProductSlaMaxDays(
  items: BagDraftItem[],
): Promise<number> {
  const productIds = Array.from(
    new Set(
      items.flatMap((item) =>
        item.item_type === 'standard'
          ? [item.product_id]
          : item.slot_items.map((slot) => slot.product_id),
      ),
    ),
  ).filter((id) => /^[0-9a-f-]{36}$/i.test(id));

  if (productIds.length === 0) {
    return 2;
  }

  try {
    const { data, error } = await supabaseClient
      .from('products')
      .select('delivery_sla_days')
      .in('id', productIds);

    if (error || !data || data.length === 0) {
      return 2;
    }

    const maxSla = data.reduce((max, row) => {
      const days = Number(row.delivery_sla_days);
      return Number.isFinite(days) && days > max ? days : max;
    }, 1);

    return Math.max(1, maxSla);
  } catch {
    return 2;
  }
}

/**
 * Invokes the `create-razorpay-order` Edge Function, which runs
 * `create_order_with_reservation` server-side and returns the authoritative
 * Razorpay order ID and paise amount.
 */
export async function createRazorpayOrder(
  payload: CheckoutOrderPayload,
  isAuthenticated: boolean,
): Promise<CreateRazorpayOrderResponse> {
  const guestToken = payload.guest_token || getOrCreateGuestToken();
  const headers: Record<string, string> = {};
  if (!isAuthenticated) {
    headers['x-guest-token'] = guestToken;
  }

  const { data, error } = await supabaseClient.functions.invoke(
    'create-razorpay-order',
    {
      body: {
        ...payload,
        guest_token: guestToken,
      },
      headers,
    },
  );

  if (error) {
    throw await parseEdgeFunctionError(
      error,
      'Unable to create your order right now. Please review your details and try again.',
    );
  }

  const res = data as Partial<CreateRazorpayOrderResponse> & {
    amount?: number;
    error?: string;
    message?: string;
  } | null;

  if (!res || !res.razorpay_order_id || !res.order_id) {
    throw new CheckoutServiceError(
      'CONFIG_MISSING',
      res?.message ||
        res?.error ||
        'Payment order creation returned an incomplete response.',
      true,
    );
  }

  const amountPaise =
    typeof res.amount_paise === 'number'
      ? res.amount_paise
      : typeof res.amount === 'number'
        ? res.amount
        : 0;

  return {
    order_id: res.order_id,
    order_number: res.order_number ?? '',
    razorpay_order_id: res.razorpay_order_id,
    amount_paise: amountPaise,
    currency: res.currency ?? 'INR',
    server_totals: res.server_totals,
  };
}

/**
 * Invokes the `verify-razorpay-payment` Edge Function to verify HMAC signature,
 * confirm captured status via Razorpay Payment Lookup API, and settle the order.
 */
export async function verifyRazorpayPayment(
  payload: VerifyRazorpayPaymentPayload,
  isAuthenticated: boolean,
): Promise<VerifyRazorpayPaymentResponse> {
  const guestToken = payload.guest_token || getOrCreateGuestToken();
  const headers: Record<string, string> = {};
  if (!isAuthenticated) {
    headers['x-guest-token'] = guestToken;
  }

  const { data, error } = await supabaseClient.functions.invoke(
    'verify-razorpay-payment',
    {
      body: {
        ...payload,
        guest_token: guestToken,
      },
      headers,
    },
  );

  if (error) {
    throw await parseEdgeFunctionError(
      error,
      'Payment verification could not be completed. If funds were debited, our support team will reconcile automatically.',
    );
  }

  const res = data as Partial<VerifyRazorpayPaymentResponse> | null;
  if (!res || res.verified === false) {
    throw new CheckoutServiceError(
      'PAYMENT_VERIFICATION_FAILED',
      res?.message || 'Payment signature verification failed.',
      false,
    );
  }

  return {
    verified: true,
    order_id: res.order_id ?? payload.order_id,
    order_number: res.order_number,
    claim_token: res.claim_token ?? null,
    unwrap_tokens: res.unwrap_tokens ?? [],
    message: res.message,
  };
}
