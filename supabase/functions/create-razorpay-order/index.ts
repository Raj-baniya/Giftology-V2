import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';
import { createRazorpayApiOrder } from '../_shared/razorpay.ts';
import { createSupabaseAdmin, resolveOptionalAuthUserId } from '../_shared/supabaseAdmin.ts';

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 15;
const inMemoryBuckets = new Map<string, number[]>();

interface CreateOrderBody {
  guest_token?: string | null;
  cart_id?: string | null;
  guest_email?: string | null;
  guest_phone?: string | null;
  delivery_mode?: 'direct' | 'self' | 'addressless';
  is_gift?: boolean;
  send_to_recipient?: boolean;
  hide_price_on_invoice?: boolean;
  is_addressless_gift?: boolean;
  scheduled_delivery_date?: string | null;
  delivery_slot?: string | null;
  coupon_code?: string | null;
  loyalty_points_to_redeem?: number;
  shipping_address?: Record<string, unknown> | null;
  recipient_contact?: Record<string, unknown> | null;
  order_gift_note?: string | null;
  notes?: string | null;
  order_addon_ids?: string[];
  items?: unknown[];
}

function getClientIp(req: Request): string {
  const cfIp = req.headers.get('cf-connecting-ip');
  if (cfIp) return cfIp.trim();
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip');
  if (realIp) return realIp.trim();
  return 'unknown';
}

async function checkRateLimit(key: string): Promise<boolean> {
  const upstashUrl = Deno.env.get('UPSTASH_REDIS_REST_URL');
  const upstashToken = Deno.env.get('UPSTASH_REDIS_REST_TOKEN');

  if (upstashUrl && upstashToken) {
    try {
      const redisKey = `rl:create_order:${key}`;
      const res = await fetch(`${upstashUrl}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${upstashToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          ['INCR', redisKey],
          ['EXPIRE', redisKey, Math.ceil(RATE_LIMIT_WINDOW_MS / 1000), 'NX'],
        ]),
      });

      if (res.ok) {
        const results = (await res.json()) as Array<{ result?: number }>;
        const count = Number(results?.[0]?.result ?? 0);
        return count <= RATE_LIMIT_MAX_REQUESTS;
      }
    } catch {
      // Fall back to isolate memory guard if Upstash is temporarily unreachable
    }
  }

  const now = Date.now();
  if (inMemoryBuckets.size > 2000) {
    inMemoryBuckets.clear();
  }

  const recent = (inMemoryBuckets.get(key) ?? []).filter(
    (ts) => now - ts < RATE_LIMIT_WINDOW_MS,
  );
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    inMemoryBuckets.set(key, recent);
    return false;
  }

  recent.push(now);
  inMemoryBuckets.set(key, recent);
  return true;
}

Deno.serve(async (req: Request) => {
  const corsRes = handleCors(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  try {
    const clientIp = getClientIp(req);
    const allowed = await checkRateLimit(clientIp);
    if (!allowed) {
      return errorResponse(
        'Too many checkout attempts. Please wait a minute before trying again.',
        429,
      );
    }

    let body: CreateOrderBody;
    try {
      body = (await req.json()) as CreateOrderBody;
    } catch {
      return errorResponse('Invalid JSON request body', 400);
    }

    if (!body || typeof body !== 'object') {
      return errorResponse('Request body must be a JSON object', 400);
    }

    const razorpayKeyId = Deno.env.get('RAZORPAY_KEY_ID');
    const razorpayKeySecret = Deno.env.get('RAZORPAY_KEY_SECRET');
    if (!razorpayKeyId || !razorpayKeySecret) {
      return errorResponse(
        'Razorpay payment keys are not configured in Edge Function secrets.',
        503,
      );
    }

    const supabaseAdmin = createSupabaseAdmin();
    const authUserId = await resolveOptionalAuthUserId(req, supabaseAdmin);
    const guestToken =
      req.headers.get('x-guest-token')?.trim() ||
      (typeof body.guest_token === 'string' ? body.guest_token.trim() : '') ||
      null;

    if (!authUserId && !guestToken) {
      return errorResponse(
        'A valid user session or guest_token is required to place an order.',
        400,
      );
    }

    const deliveryMode = body.delivery_mode ?? 'self';
    if (!['direct', 'self', 'addressless'].includes(deliveryMode)) {
      return errorResponse('Invalid delivery_mode. Expected direct, self, or addressless.', 400);
    }

    if (deliveryMode !== 'addressless' && !body.shipping_address) {
      return errorResponse('Shipping address is required for direct or self delivery.', 400);
    }

    if (!authUserId && !body.guest_email && !body.guest_phone) {
      return errorResponse(
        'Please provide a contact email or phone number for guest checkout.',
        400,
      );
    }

    // Authoritative user_id comes strictly from verified JWT (never client payload)
    const rpcPayload = {
      user_id: authUserId,
      guest_token: guestToken,
      cart_id: body.cart_id ?? null,
      guest_email: body.guest_email ?? null,
      guest_phone: body.guest_phone ?? null,
      delivery_mode: deliveryMode,
      is_gift: Boolean(body.is_gift ?? (deliveryMode !== 'self')),
      send_to_recipient: body.send_to_recipient,
      hide_price_on_invoice: body.hide_price_on_invoice,
      is_addressless_gift: body.is_addressless_gift ?? deliveryMode === 'addressless',
      scheduled_delivery_date: body.scheduled_delivery_date ?? null,
      delivery_slot: body.delivery_slot ?? null,
      coupon_code: body.coupon_code ?? null,
      loyalty_points_to_redeem: authUserId ? Math.max(0, Math.floor(Number(body.loyalty_points_to_redeem ?? 0))) : 0,
      shipping_address: body.shipping_address ?? null,
      recipient_contact: body.recipient_contact ?? null,
      notes: body.notes ?? body.order_gift_note ?? null,
      order_addon_ids: Array.isArray(body.order_addon_ids) ? body.order_addon_ids : [],
      items: Array.isArray(body.items) ? body.items : [],
    };

    const { data: rpcData, error: rpcError } = await supabaseAdmin.rpc(
      'create_order_with_reservation',
      { p_payload: rpcPayload },
    );

    if (rpcError) {
      return errorResponse(rpcError.message || 'Unable to create order', 400);
    }

    const orderRow = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    if (!orderRow?.order_id || !orderRow?.order_number) {
      return errorResponse('Order creation returned an unexpected empty result', 500);
    }

    const totalInr = Number(orderRow.total_amount);
    const amountPaise = Math.round(totalInr * 100);
    if (!Number.isFinite(amountPaise) || amountPaise < 100) {
      return errorResponse('Calculated order total is invalid for Razorpay checkout', 400);
    }

    let rzpOrder;
    try {
      rzpOrder = await createRazorpayApiOrder({
        amountPaise,
        currency: 'INR',
        receipt: String(orderRow.order_number),
        notes: {
          order_id: String(orderRow.order_id),
          order_number: String(orderRow.order_number),
        },
      });
    } catch (rzpErr) {
      // Roll back order & any active stock reservations if Razorpay order creation failed
      const { data: activeRes } = await supabaseAdmin
        .from('stock_reservations')
        .select('id, variant_id, quantity')
        .eq('order_id', orderRow.order_id)
        .eq('status', 'active');

      if (activeRes && activeRes.length > 0) {
        for (const resItem of activeRes) {
          const { data: variantRow } = await supabaseAdmin
            .from('product_variants')
            .select('reserved_quantity')
            .eq('id', resItem.variant_id)
            .single();

          if (variantRow) {
            await supabaseAdmin
              .from('product_variants')
              .update({
                reserved_quantity: Math.max(0, Number(variantRow.reserved_quantity) - Number(resItem.quantity)),
              })
              .eq('id', resItem.variant_id);
          }

          await supabaseAdmin
            .from('stock_reservations')
            .update({ status: 'released' })
            .eq('id', resItem.id);
        }
      }

      await supabaseAdmin
        .from('orders')
        .update({ status: 'cancelled' })
        .eq('id', orderRow.order_id);

      const errMsg = rzpErr instanceof Error ? rzpErr.message : 'Razorpay order initialization failed';
      return errorResponse(errMsg, 502);
    }

    const { error: paymentInsertErr } = await supabaseAdmin.from('payments').insert({
      order_id: orderRow.order_id,
      provider: 'razorpay',
      provider_order_id: rzpOrder.id,
      amount: totalInr,
      currency: 'INR',
      status: 'created',
      raw_payload: rzpOrder,
    });

    if (paymentInsertErr) {
      return errorResponse(
        `Payment record initialization failed: ${paymentInsertErr.message}`,
        500,
      );
    }

    const { data: orderTotals } = await supabaseAdmin
      .from('orders')
      .select('subtotal_amount, discount_amount, shipping_amount, tax_amount, total_amount')
      .eq('id', orderRow.order_id)
      .maybeSingle();

    return jsonResponse(
      {
        order_id: orderRow.order_id,
        order_number: orderRow.order_number,
        razorpay_order_id: rzpOrder.id,
        amount_paise: amountPaise,
        currency: 'INR',
        key_id: razorpayKeyId,
        server_totals: orderTotals
          ? {
              subtotal_amount: Number(orderTotals.subtotal_amount),
              discount_amount: Number(orderTotals.discount_amount),
              shipping_amount: Number(orderTotals.shipping_amount),
              tax_amount: Number(orderTotals.tax_amount),
              total_amount: Number(orderTotals.total_amount),
            }
          : undefined,
      },
      200,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return errorResponse(message, 500);
  }
});
