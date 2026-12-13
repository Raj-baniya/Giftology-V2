import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';
import { fetchRazorpayPayment, verifyHmacSha256Hex } from '../_shared/razorpay.ts';
import { createSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

interface VerifyPaymentBody {
  order_id: string;
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

async function fetchOrderPostPurchaseTokens(
  supabaseAdmin: ReturnType<typeof createSupabaseAdmin>,
  orderId: string,
): Promise<{ claim_token: string | null; unwrap_tokens: string[] }> {
  const [claimRes, unwrapRes] = await Promise.all([
    supabaseAdmin
      .from('gift_claims')
      .select('claim_token')
      .eq('order_id', orderId)
      .maybeSingle(),
    supabaseAdmin
      .from('gift_unwrap_cards')
      .select('token')
      .eq('order_id', orderId),
  ]);

  const claimToken =
    typeof claimRes.data?.claim_token === 'string' ? claimRes.data.claim_token : null;
  const unwrapTokens = (unwrapRes.data ?? [])
    .map((row) => row.token)
    .filter((token): token is string => typeof token === 'string' && token.length > 0);

  return { claim_token: claimToken, unwrap_tokens: unwrapTokens };
}

Deno.serve(async (req: Request) => {
  const corsRes = handleCors(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  try {
    let body: VerifyPaymentBody;
    try {
      body = (await req.json()) as VerifyPaymentBody;
    } catch {
      return errorResponse('Invalid JSON request body', 400);
    }

    const orderId = typeof body?.order_id === 'string' ? body.order_id.trim() : '';
    const rzpOrderId =
      typeof body?.razorpay_order_id === 'string' ? body.razorpay_order_id.trim() : '';
    const rzpPaymentId =
      typeof body?.razorpay_payment_id === 'string' ? body.razorpay_payment_id.trim() : '';
    const rzpSignature =
      typeof body?.razorpay_signature === 'string' ? body.razorpay_signature.trim() : '';

    if (!orderId || !rzpOrderId || !rzpPaymentId || !rzpSignature) {
      return errorResponse(
        'order_id, razorpay_order_id, razorpay_payment_id, and razorpay_signature are all required.',
        400,
      );
    }

    const keySecret = Deno.env.get('RAZORPAY_KEY_SECRET');
    if (!keySecret) {
      return errorResponse('Razorpay server secret is not configured.', 500);
    }

    // 1. Constant-time HMAC-SHA256 verification of razorpay_order_id|razorpay_payment_id
    const signaturePayload = `${rzpOrderId}|${rzpPaymentId}`;
    const isValidSignature = await verifyHmacSha256Hex(
      signaturePayload,
      keySecret,
      rzpSignature,
    );

    if (!isValidSignature) {
      return errorResponse('Invalid Razorpay payment signature.', 401);
    }

    const supabaseAdmin = createSupabaseAdmin();

    // 2. Verify order & payment linkage in database
    const { data: paymentRecord, error: paymentLookupError } = await supabaseAdmin
      .from('payments')
      .select(
        'id, order_id, provider_order_id, status, orders!inner(id, order_number, total_amount, status, payment_status)',
      )
      .eq('order_id', orderId)
      .eq('provider_order_id', rzpOrderId)
      .maybeSingle();

    if (paymentLookupError) {
      return errorResponse(paymentLookupError.message, 500);
    }

    if (!paymentRecord) {
      return errorResponse(
        'No matching Razorpay order record found for the supplied order_id.',
        404,
      );
    }

    const orderRow = (
      Array.isArray(paymentRecord.orders) ? paymentRecord.orders[0] : paymentRecord.orders
    ) as {
      id: string;
      order_number: string;
      total_amount: number | string;
      status: string;
      payment_status: string;
    };

    if (orderRow.payment_status === 'captured' || orderRow.status === 'paid') {
      const tokens = await fetchOrderPostPurchaseTokens(supabaseAdmin, orderRow.id);
      return jsonResponse({
        verified: true,
        settled: true,
        already_settled: true,
        order_id: orderRow.id,
        order_number: orderRow.order_number,
        claim_token: tokens.claim_token,
        unwrap_tokens: tokens.unwrap_tokens,
      });
    }

    // 3. Independent out-of-band GET lookup to Razorpay Payments API
    const rzpPayment = await fetchRazorpayPayment(rzpPaymentId);

    if (rzpPayment.status !== 'captured') {
      return errorResponse(
        `Payment is not captured yet (current status: ${rzpPayment.status}).`,
        409,
      );
    }

    if (rzpPayment.order_id && rzpPayment.order_id !== rzpOrderId) {
      return errorResponse('Razorpay payment order_id mismatch.', 409);
    }

    if (rzpPayment.currency !== 'INR') {
      return errorResponse(`Unexpected payment currency: ${rzpPayment.currency}.`, 409);
    }

    const expectedPaise = Math.round(Number(orderRow.total_amount) * 100);
    if (rzpPayment.amount !== expectedPaise) {
      return errorResponse(
        `Payment amount mismatch (expected ${expectedPaise} paise, got ${rzpPayment.amount} paise).`,
        409,
      );
    }

    // 4. Idempotent audit event insertion
    await supabaseAdmin.from('payment_webhook_events').upsert(
      {
        provider: 'razorpay',
        provider_event_id: `verify:${rzpPaymentId}`,
        event_type: 'payment.verified',
        payload: rzpPayment,
      },
      { onConflict: 'provider_event_id', ignoreDuplicates: true },
    );

    // 5. Settle order transactionally
    const { data: settled, error: settleErr } = await supabaseAdmin.rpc(
      'settle_paid_order',
      {
        p_order_id: orderRow.id,
        p_provider_payment_id: rzpPaymentId,
        p_payment_method: rzpPayment.method ?? null,
      },
    );

    if (settleErr) {
      return errorResponse(
        `Payment verified but settlement failed: ${settleErr.message}`,
        500,
      );
    }

    const tokens = await fetchOrderPostPurchaseTokens(supabaseAdmin, orderRow.id);

    return jsonResponse({
      verified: true,
      settled: Boolean(settled),
      order_id: orderRow.id,
      order_number: orderRow.order_number,
      claim_token: tokens.claim_token,
      unwrap_tokens: tokens.unwrap_tokens,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return errorResponse(message, 500);
  }
});
