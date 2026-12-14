import { type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { requireAdminStaff } from '../_shared/aiFinops.ts';
import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';
import { constantTimeEqual } from '../_shared/razorpay.ts';
import { createSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import { sendBrandedWhatsAppMessage } from '../_shared/whatsappClient.ts';

interface DueGiftReminderRow {
  reminder_id: string;
  user_id: string;
  customer_name: string | null;
  phone: string | null;
  email: string | null;
  recipient_name: string;
  relationship: string | null;
  occasion: string;
  budget_tier: string | null;
  event_date: string;
  days_until: number;
}

interface GiftReminderRequestBody {
  target_date?: string;
}

const IST_OFFSET_MS = 330 * 60 * 1000;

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

function toFilterSlug(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function buildGiftFinderLink(row: DueGiftReminderRow): string {
  const params = new URLSearchParams();
  const recipientSlug = toFilterSlug(row.relationship);
  const occasionSlug = toFilterSlug(row.occasion);

  if (recipientSlug) {
    params.set('recipient', recipientSlug);
  }
  if (occasionSlug) {
    params.set('occasion', occasionSlug);
  }

  const tier = (row.budget_tier ?? '').trim().toLowerCase();
  if (tier === 'under-500') {
    params.set('max_price', '500');
  } else if (tier === '500-1500') {
    params.set('max_price', '1500');
  } else if (tier === '1500-3500') {
    params.set('max_price', '3500');
  } else if (tier === '3500-plus') {
    params.set('min_price', '3500');
  } else if (tier) {
    const digits = tier.replace(/[^0-9]/g, '');
    const parsedMax = Number(digits);
    if (Number.isFinite(parsedMax) && parsedMax > 0) {
      params.set('max_price', String(parsedMax));
    }
  }

  const qs = params.toString();
  return qs ? `/gift-finder?${qs}` : '/gift-finder';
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

  let targetDate: string | undefined;
  if (req.method === 'POST') {
    try {
      const rawText = await req.text();
      if (rawText.trim()) {
        const body = JSON.parse(rawText) as GiftReminderRequestBody;
        if (typeof body.target_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.target_date.trim())) {
          targetDate = body.target_date.trim();
        }
      }
    } catch {
      return errorResponse('Invalid JSON request body.', 400);
    }
  }

  const currentIstYear = targetDate
    ? Number(targetDate.slice(0, 4))
    : new Date(Date.now() + IST_OFFSET_MS).getUTCFullYear();

  const { supabaseAdmin } = auth;

  try {
    const rpcArgs = targetDate ? { p_target_date: targetDate } : {};
    const { data, error: rpcError } = await supabaseAdmin.rpc(
      'find_due_gift_reminders',
      rpcArgs,
    );

    if (rpcError) {
      return errorResponse(`Gift reminder query failed: ${rpcError.message}`, 500);
    }

    const reminders = (data ?? []) as DueGiftReminderRow[];
    let dispatchedCount = 0;
    const stampedIds: string[] = [];

    for (const reminder of reminders) {
      const giftFinderLink = buildGiftFinderLink(reminder);
      const customerName = reminder.customer_name?.trim() || 'there';
      const title = `${reminder.recipient_name}'s ${reminder.occasion} is in ${reminder.days_until} day${reminder.days_until === 1 ? '' : 's'}`;
      const body = `Hi ${customerName}, ${reminder.recipient_name}'s ${reminder.occasion} is coming up in ${reminder.days_until} days! Explore personalized gifts curated for them.`;

      const hasPhone = typeof reminder.phone === 'string' && reminder.phone.trim().length > 0;

      if (hasPhone) {
        const waRes = await sendBrandedWhatsAppMessage({
          supabaseAdmin,
          recipientPhone: reminder.phone,
          userId: reminder.user_id,
          templateName: 'gift_order_confirmed',
          isRecipientMessage: false,
          params: {
            customer_name: customerName,
            recipient_name: reminder.recipient_name,
            occasion: reminder.occasion,
            days_until: reminder.days_until,
            finder_link: giftFinderLink,
          },
          fallbackTitle: title,
          fallbackBody: body,
          linkUrl: giftFinderLink,
        });
        if (waRes.ok || waRes.notificationLogged) {
          dispatchedCount += 1;
          stampedIds.push(reminder.reminder_id);
        }
      } else if (reminder.user_id) {
        const { error: notifErr } = await supabaseAdmin.from('notifications').insert({
          user_id: reminder.user_id,
          channel: 'in_app',
          title,
          body,
          link_url: giftFinderLink,
        });
        if (!notifErr) {
          dispatchedCount += 1;
          stampedIds.push(reminder.reminder_id);
        }
      }
    }

    let stampedCount = 0;
    if (stampedIds.length > 0) {
      const { data: updatedRows, error: stampErr } = await supabaseAdmin
        .from('gift_reminders')
        .update({
          last_notified_year: currentIstYear,
          updated_at: new Date().toISOString(),
        })
        .in('id', stampedIds)
        .select('id');

      if (stampErr) {
        return errorResponse(`Failed to stamp gift reminders: ${stampErr.message}`, 500);
      }
      stampedCount = updatedRows?.length ?? 0;
    }

    return jsonResponse({
      ok: true,
      target_year: currentIstYear,
      due_count: reminders.length,
      dispatched_count: dispatchedCount,
      stamped_count: stampedCount,
      executed_at: new Date().toISOString(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gift reminders execution failed.';
    return errorResponse(message, 500);
  }
});
