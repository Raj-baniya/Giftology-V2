import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';
import { fetchRazorpayPayment, verifyHmacSha256Hex } from '../_shared/razorpay.ts';
import { createSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

interface RazorpayWebhookPayload {
  event?: string;
  created_at?: number;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string | null;
        amount?: number;
        currency?: string;
        status?: string;
        method?: string | null;
      };
    };
    order?: {
      entity?: {
        id?: string;
        amount?: number;
        status?: string;
      };
    };
  };
}

Deno.serve(async (req: Request) => {
  const corsRes = handleCors(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  try {
    const webhookSecret = Deno.env.get('RAZORPAY_WEBHOOK_SECRET');
    if (!webhookSecret) {
      return errorResponse('RAZORPAY_WEBHOOK_SECRET is not configured.', 500);
    }

    const signature = req.headers.get('x-razorpay-signature') ?? '';
    if (!signature) {
      return errorResponse('Missing x-razorpay-signature header.', 401);
    }

    // Read raw body bytes as text before JSON parsing for exact HMAC verification
    const rawBody = await req.text();
    const signatureValid = await verifyHmacSha256Hex(rawBody, webhookSecret, signature);
    if (!signatureValid) {
      return errorResponse('Invalid Razorpay webhook signature.', 401);
    }

    let payload: RazorpayWebhookPayload;
    try {
      payload = JSON.parse(rawBody) as RazorpayWebhookPayload;
    } catch {
      return errorResponse('Malformed JSON webhook payload.', 400);
    }

    const eventType = typeof payload.event === 'string' ? payload.event : 'unknown';
    const paymentEntity = payload.payload?.payment?.entity;
    const orderEntity = payload.payload?.order?.entity;

    const headerEventId = req.headers.get('x-razorpay-event-id')?.trim();
    const fallbackEntityId =
      paymentEntity?.id ?? orderEntity?.id ?? String(payload.created_at ?? Date.now());
    const providerEventId =
      headerEventId && headerEventId.length > 0
        ? headerEventId
        : `${eventType}:${fallbackEntityId}:${payload.created_at ?? 0}`;

    const supabaseAdmin = createSupabaseAdmin();

    // Idempotent insert: if provider_event_id already exists, return 200 immediately without re-executing
    const { data: insertedEvents, error: eventInsertErr } = await supabaseAdmin
      .from('payment_webhook_events')
      .upsert(
        {
          provider: 'razorpay',
          provider_event_id: providerEventId,
          event_type: eventType,
          payload,
        },
        { onConflict: 'provider_event_id', ignoreDuplicates: true },
      )
      .select('id');

    if (eventInsertErr) {
      return errorResponse(`Webhook log failure: ${eventInsertErr.message}`, 500);
    }

    if (!insertedEvents || insertedEvents.length === 0) {
      return jsonResponse({ received: true, duplicate: true }, 200);
    }

    if (eventType === 'payment.captured' || eventType === 'order.paid') {
      const paymentId = paymentEntity?.id?.trim();
      if (!paymentId) {
        return jsonResponse({
          received: true,
          ignored: true,
          reason: 'No payment entity id present in webhook payload.',
        });
      }

      // Independent out-of-band check against Razorpay Payment Lookup API
      const rzpPayment = await fetchRazorpayPayment(paymentId);
      if (rzpPayment.status !== 'captured') {
        return jsonResponse({
          received: true,
          settled: false,
          reason: `Payment status is ${rzpPayment.status}`,
        });
      }

      if (!rzpPayment.order_id) {
        return errorResponse('Razorpay payment missing order_id linkage.', 422);
      }

      const { data: paymentRow, error: paymentLookupErr } = await supabaseAdmin
        .from('payments')
        .select('id, order_id, orders!inner(id, total_amount, status, payment_status)')
        .eq('provider_order_id', rzpPayment.order_id)
        .maybeSingle();

      if (paymentLookupErr) {
        return errorResponse(paymentLookupErr.message, 500);
      }

      if (!paymentRow) {
        return errorResponse(
          `No payment record found for Razorpay order ${rzpPayment.order_id}.`,
          404,
        );
      }

      const orderRow = (
        Array.isArray(paymentRow.orders) ? paymentRow.orders[0] : paymentRow.orders
      ) as {
        id: string;
        total_amount: number | string;
        status: string;
        payment_status: string;
      };

      const expectedPaise = Math.round(Number(orderRow.total_amount) * 100);
      if (rzpPayment.currency !== 'INR' || rzpPayment.amount !== expectedPaise) {
        return errorResponse(
          `Amount or currency mismatch on webhook settlement (expected ${expectedPaise} INR paise, got ${rzpPayment.amount} ${rzpPayment.currency}).`,
          409,
        );
      }

      const { error: settleErr } = await supabaseAdmin.rpc('settle_paid_order', {
        p_order_id: orderRow.id,
        p_provider_payment_id: paymentId,
        p_payment_method: rzpPayment.method ?? null,
      });

      if (settleErr) {
        return errorResponse(`Order settlement failed: ${settleErr.message}`, 500);
      }

      return jsonResponse({ received: true, settled: true, order_id: orderRow.id }, 200);
    }

    if (eventType === 'payment.failed' && paymentEntity?.order_id) {
      await supabaseAdmin
        .from('payments')
        .update({
          provider_payment_id: paymentEntity.id ?? null,
          status: 'failed',
          raw_payload: payload,
        })
        .eq('provider_order_id', paymentEntity.order_id)
        .eq('status', 'created');

      return jsonResponse({ received: true, event: 'payment.failed' }, 200);
    }

    return jsonResponse({ received: true, event: eventType }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return errorResponse(message, 500);
  }
});
