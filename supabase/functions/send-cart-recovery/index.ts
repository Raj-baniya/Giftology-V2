import { type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { requireAdminStaff } from '../_shared/aiFinops.ts';
import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';
import { constantTimeEqual } from '../_shared/razorpay.ts';
import { createSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import { sendBrandedWhatsAppMessage } from '../_shared/whatsappClient.ts';

interface AbandonedCartRow {
  cart_id: string;
  user_id: string | null;
  guest_token: string | null;
  customer_name: string | null;
  phone: string | null;
  email: string | null;
  item_count: number;
  first_item_title: string | null;
  cart_updated_at: string;
}

interface CartRecoveryRequestBody {
  inactive_hours?: number;
  limit?: number;
}

function isAuthorizedCronOrService(req: Request): boolean {
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const cronSecret = Deno.env.get('CRON_SECRET') ?? '';

  const authHeader = req.headers.get('authorization') ?? '';
  if (serviceRoleKey && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (constantTimeEqual(bearer, serviceRoleKey)) {
      return true;
    }
  }

  const headerSecret = req.headers.get('x-cron-secret')?.trim() ?? '';
  if (cronSecret && headerSecret && constantTimeEqual(headerSecret, cronSecret)) {
    return true;
  }

  return false;
}

async function authorizeRequest(
  req: Request,
): Promise<{ ok: true; supabaseAdmin: SupabaseClient } | { ok: false; response: Response }> {
  if (isAuthorizedCronOrService(req)) {
    return { ok: true, supabaseAdmin: createSupabaseAdmin() };
  }

  const staffAuth = await requireAdminStaff(req, ['super_admin']);
  if (!staffAuth.ok) {
    return {
      ok: false,
      response: errorResponse(
        'Unauthorized: x-cron-secret, service_role bearer, or super_admin JWT required.',
        401,
      ),
    };
  }

  return { ok: true, supabaseAdmin: staffAuth.supabaseAdmin };
}

Deno.serve(async (req: Request) => {
  const corsRes = handleCors(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST' && req.method !== 'GET') {
    return errorResponse('Method not allowed', 405);
  }

  const auth = await authorizeRequest(req);
  if (!auth.ok) {
    return auth.response;
  }

  let inactiveHours = 2;
  let limit = 50;

  if (req.method === 'POST') {
    try {
      const rawText = await req.text();
      if (rawText.trim()) {
        const body = JSON.parse(rawText) as CartRecoveryRequestBody;
        if (typeof body.inactive_hours === 'number' && Number.isFinite(body.inactive_hours)) {
          inactiveHours = Math.max(1, Math.floor(body.inactive_hours));
        }
        if (typeof body.limit === 'number' && Number.isFinite(body.limit)) {
          limit = Math.min(500, Math.max(1, Math.floor(body.limit)));
        }
      }
    } catch {
      return errorResponse('Invalid JSON request body.', 400);
    }
  }

  const { supabaseAdmin } = auth;

  try {
    const { data, error: rpcError } = await supabaseAdmin.rpc(
      'find_abandoned_carts_for_recovery',
      {
        p_inactive_hours: inactiveHours,
        p_limit: limit,
      },
    );

    if (rpcError) {
      return errorResponse(`Abandoned cart discovery failed: ${rpcError.message}`, 500);
    }

    const carts = (data ?? []) as AbandonedCartRow[];
    let dispatchedCount = 0;
    let skippedNoContactCount = 0;
    const stampedCartIds: string[] = [];

    for (const cart of carts) {
      const recoveryLink = `/checkout?recoverCart=${encodeURIComponent(cart.cart_id)}`;
      const customerName = cart.customer_name?.trim() || 'there';
      const firstItem = cart.first_item_title?.trim() || 'your curated gift';
      const itemCount = Math.max(1, Number(cart.item_count ?? 1));
      const summaryTitle = 'Your Gift Basket Is Still Waiting';
      const summaryBody = `Hi ${customerName}, ${firstItem}${itemCount > 1 ? ` and ${itemCount - 1} more item(s)` : ''} are saved in your Giftology cart. Resume checkout in one click.`;

      const hasPhone = typeof cart.phone === 'string' && cart.phone.trim().length > 0;
      const hasUserId = typeof cart.user_id === 'string' && cart.user_id.trim().length > 0;

      if (hasPhone) {
        const waRes = await sendBrandedWhatsAppMessage({
          supabaseAdmin,
          recipientPhone: cart.phone,
          userId: cart.user_id,
          templateName: 'gift_order_confirmed',
          isRecipientMessage: false,
          params: {
            customer_name: customerName,
            first_item: firstItem,
            item_count: itemCount,
            recovery_link: recoveryLink,
          },
          fallbackTitle: summaryTitle,
          fallbackBody: summaryBody,
          linkUrl: recoveryLink,
        });
        if (waRes.ok || waRes.notificationLogged) {
          dispatchedCount += 1;
        }
      } else if (hasUserId) {
        const { error: notifErr } = await supabaseAdmin.from('notifications').insert({
          user_id: cart.user_id,
          channel: 'in_app',
          title: summaryTitle,
          body: summaryBody,
          link_url: recoveryLink,
        });
        if (!notifErr) {
          dispatchedCount += 1;
        }
      } else {
        skippedNoContactCount += 1;
      }

      stampedCartIds.push(cart.cart_id);
    }

    let stampedCount = 0;
    if (stampedCartIds.length > 0) {
      const { data: updatedRows, error: stampErr } = await supabaseAdmin
        .from('carts')
        .update({ abandoned_reminder_sent_at: new Date().toISOString() })
        .in('id', stampedCartIds)
        .select('id');

      if (stampErr) {
        return errorResponse(`Failed to stamp carts: ${stampErr.message}`, 500);
      }
      stampedCount = updatedRows?.length ?? 0;
    }

    return jsonResponse({
      ok: true,
      scanned_count: carts.length,
      dispatched_count: dispatchedCount,
      skipped_no_contact_count: skippedNoContactCount,
      stamped_count: stampedCount,
      executed_at: new Date().toISOString(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Cart recovery execution failed.';
    return errorResponse(message, 500);
  }
});
