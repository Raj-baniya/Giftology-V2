import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';
import { createSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

interface RefundRequestBody {
  order_id?: string;
  amount?: number;
  reason?: string;
  restock?: boolean;
}

interface RazorpayRefundResponse {
  id: string;
  entity: 'refund';
  amount: number;
  currency: string;
  payment_id: string;
  status: 'pending' | 'processed' | 'failed';
  notes?: Record<string, string>;
  created_at?: number;
}

const OPERATIONS_MAX_REFUND_INR = 2500;
const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1';

Deno.serve(async (req: Request) => {
  const corsRes = handleCors(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  try {
    const authHeader = req.headers.get('authorization');
    if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
      return errorResponse('Authorization Bearer token is required.', 401);
    }

    const token = authHeader.slice(7).trim();
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    if (!token || (anonKey && token === anonKey)) {
      return errorResponse('Valid authenticated staff session is required.', 401);
    }

    const supabaseAdmin = createSupabaseAdmin();

    // 1. Verify caller JWT via Supabase Auth
    const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(token);
    if (authError || !authData?.user?.id) {
      return errorResponse('Invalid or expired authentication token.', 401);
    }

    const actorId = authData.user.id;

    // 2. Parse & validate request body
    let body: RefundRequestBody;
    try {
      body = (await req.json()) as RefundRequestBody;
    } catch {
      return errorResponse('Invalid JSON request body.', 400);
    }

    const orderId = typeof body?.order_id === 'string' ? body.order_id.trim() : '';
    const amount = Number(body?.amount);
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    const restock = body?.restock === true;

    if (!orderId) {
      return errorResponse('order_id is required.', 400);
    }

    if (!Number.isFinite(amount) || amount <= 0) {
      return errorResponse('Refund amount must be greater than 0 INR.', 400);
    }

    if (!reason) {
      return errorResponse('A non-empty operational refund reason is required.', 400);
    }

    const normalizedAmount = Math.round(amount * 100) / 100;
    const amountPaise = Math.round(normalizedAmount * 100);
    if (amountPaise < 100) {
      return errorResponse('Minimum refund amount is ₹1.00 (100 paise).', 400);
    }

    // 3. Enforce RBAC from profiles.role
    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('id, role')
      .eq('id', actorId)
      .maybeSingle();

    if (profileError) {
      return errorResponse(profileError.message, 500);
    }

    const role = profile?.role ?? 'customer';
    if (role !== 'super_admin' && role !== 'operations') {
      return errorResponse('Forbidden: staff role super_admin or operations is required.', 403);
    }

    if (role === 'operations' && normalizedAmount > OPERATIONS_MAX_REFUND_INR) {
      return errorResponse(
        `Operations role refund limit is ₹${OPERATIONS_MAX_REFUND_INR.toLocaleString('en-IN')}. Super Admin approval is required for higher amounts.`,
        403,
      );
    }

    // 4. Fetch order & captured Razorpay payment
    const { data: order, error: orderError } = await supabaseAdmin
      .from('orders')
      .select('id, order_number, status, payment_status, fulfillment_status, total_amount')
      .eq('id', orderId)
      .maybeSingle();

    if (orderError) {
      return errorResponse(orderError.message, 500);
    }

    if (!order) {
      return errorResponse('Order not found.', 404);
    }

    const { data: payments, error: paymentError } = await supabaseAdmin
      .from('payments')
      .select('id, order_id, provider_payment_id, amount, status')
      .eq('order_id', orderId)
      .in('status', ['captured', 'refunded'])
      .order('created_at', { ascending: false });

    if (paymentError) {
      return errorResponse(paymentError.message, 500);
    }

    const payment = (payments ?? []).find(
      (p) => typeof p.provider_payment_id === 'string' && p.provider_payment_id.trim().length > 0,
    );

    if (!payment || !payment.provider_payment_id) {
      return errorResponse(
        'No captured Razorpay payment ID found for this order.',
        409,
      );
    }

    // Check cumulative refunded amount so partial refunds never exceed captured amount
    const { data: existingRefunds, error: existingRefundsError } = await supabaseAdmin
      .from('refunds')
      .select('id, amount, status')
      .eq('order_id', orderId)
      .in('status', ['pending', 'processed']);

    if (existingRefundsError) {
      return errorResponse(existingRefundsError.message, 500);
    }

    const alreadyRefunded = (existingRefunds ?? []).reduce(
      (sum, row) => sum + Number(row.amount ?? 0),
      0,
    );
    const capturedAmount = Number(payment.amount ?? order.total_amount ?? 0);
    const remainingRefundable = Math.max(0, Math.round((capturedAmount - alreadyRefunded) * 100) / 100);

    if (normalizedAmount > remainingRefundable + 0.01) {
      return errorResponse(
        `Requested refund ₹${normalizedAmount.toFixed(2)} exceeds remaining refundable balance ₹${remainingRefundable.toFixed(2)}.`,
        400,
      );
    }

    // 5. Execute Razorpay Refund API call
    const keyId = Deno.env.get('RAZORPAY_KEY_ID');
    const keySecret = Deno.env.get('RAZORPAY_KEY_SECRET');
    if (!keyId || !keySecret) {
      return errorResponse(
        'Razorpay server credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured.',
        500,
      );
    }

    const authHeaderRzp = `Basic ${btoa(`${keyId}:${keySecret}`)}`;
    const rzpResponse = await fetch(
      `${RAZORPAY_API_BASE}/payments/${encodeURIComponent(payment.provider_payment_id)}/refund`,
      {
        method: 'POST',
        headers: {
          Authorization: authHeaderRzp,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          notes: {
            reason,
            order_id: order.id,
            order_number: order.order_number,
            initiated_by: actorId,
          },
        }),
      },
    );

    const rzpRawText = await rzpResponse.text();
    if (!rzpResponse.ok) {
      return errorResponse(
        `Razorpay refund request failed (${rzpResponse.status}).`,
        502,
        rzpRawText,
      );
    }

    const rzpRefund = JSON.parse(rzpRawText) as RazorpayRefundResponse;
    const refundRecordStatus = rzpRefund.status === 'pending' ? 'pending' : 'processed';

    // 6. Insert immutable refund ledger row
    const { data: insertedRefund, error: insertRefundError } = await supabaseAdmin
      .from('refunds')
      .insert({
        order_id: order.id,
        payment_id: payment.id,
        provider_refund_id: rzpRefund.id,
        amount: normalizedAmount,
        reason,
        status: refundRecordStatus,
        initiated_by: actorId,
      })
      .select('*')
      .single();

    if (insertRefundError) {
      return errorResponse(insertRefundError.message, 500);
    }

    // 7. Update order & payment status
    const newTotalRefunded = Math.round((alreadyRefunded + normalizedAmount) * 100) / 100;
    const isFullRefund =
      newTotalRefunded >= capturedAmount - 0.01 ||
      newTotalRefunded >= Number(order.total_amount ?? 0) - 0.01;

    const nextPaymentStatus = isFullRefund ? 'refunded' : 'partially_refunded';
    const nextOrderStatus = isFullRefund ? 'refunded' : order.status;

    const { error: orderUpdateError } = await supabaseAdmin
      .from('orders')
      .update({
        payment_status: nextPaymentStatus,
        status: nextOrderStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', order.id);

    if (orderUpdateError) {
      return errorResponse(orderUpdateError.message, 500);
    }

    if (isFullRefund) {
      await supabaseAdmin
        .from('payments')
        .update({
          status: 'refunded',
          updated_at: new Date().toISOString(),
        })
        .eq('id', payment.id);
    }

    // 8. Optional tracked inventory restock
    let restockedVariantsCount = 0;
    if (restock) {
      const { data: orderItems } = await supabaseAdmin
        .from('order_items')
        .select('variant_id, quantity')
        .eq('order_id', order.id);

      const variantQtyMap = new Map<string, number>();
      for (const item of orderItems ?? []) {
        if (item.variant_id && Number(item.quantity) > 0) {
          variantQtyMap.set(
            item.variant_id,
            (variantQtyMap.get(item.variant_id) ?? 0) + Number(item.quantity),
          );
        }
      }

      if (variantQtyMap.size > 0) {
        const variantIds = Array.from(variantQtyMap.keys());
        const { data: variants } = await supabaseAdmin
          .from('product_variants')
          .select('id, track_inventory, stock_quantity')
          .in('id', variantIds);

        for (const variant of variants ?? []) {
          if (!variant.track_inventory) continue;
          const delta = variantQtyMap.get(variant.id) ?? 0;
          if (delta <= 0) continue;

          await supabaseAdmin
            .from('product_variants')
            .update({
              stock_quantity: Number(variant.stock_quantity ?? 0) + delta,
              updated_at: new Date().toISOString(),
            })
            .eq('id', variant.id);

          await supabaseAdmin.from('inventory_transactions').insert({
            variant_id: variant.id,
            delta,
            reason: 'return',
            reference_id: order.id,
            actor_id: actorId,
            notes: `Restocked after Razorpay refund ${rzpRefund.id}: ${reason}`,
          });

          restockedVariantsCount += 1;
        }
      }
    }

    // 9. Append order status history & immutable admin activity log
    await supabaseAdmin.from('order_status_history').insert({
      order_id: order.id,
      from_status: order.status,
      to_status: nextOrderStatus,
      actor_id: actorId,
      notes: `Razorpay ${isFullRefund ? 'full' : 'partial'} refund ₹${normalizedAmount.toFixed(2)} (${rzpRefund.id}): ${reason}`,
    });

    await supabaseAdmin.from('admin_activity_logs').insert({
      actor_id: actorId,
      actor_role: role,
      action: 'process_razorpay_refund',
      target_table: 'refunds',
      target_id: insertedRefund.id,
      before_state: {
        order_id: order.id,
        order_status: order.status,
        payment_status: order.payment_status,
        already_refunded: alreadyRefunded,
      },
      after_state: {
        refund_id: insertedRefund.id,
        provider_refund_id: rzpRefund.id,
        amount: normalizedAmount,
        reason,
        payment_status: nextPaymentStatus,
        order_status: nextOrderStatus,
        restock_requested: restock,
        restocked_variants_count: restockedVariantsCount,
      },
      ip_address: req.headers.get('x-forwarded-for'),
      user_agent: req.headers.get('user-agent'),
    });

    return jsonResponse(
      {
        refund: insertedRefund,
        provider_refund_id: rzpRefund.id,
        payment_status: nextPaymentStatus,
        order_status: nextOrderStatus,
        restocked_variants_count: restockedVariantsCount,
      },
      200,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected refund processing error.';
    return errorResponse(message, 500);
  }
});
