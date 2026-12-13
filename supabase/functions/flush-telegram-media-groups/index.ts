import { type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { requireAdminStaff } from '../_shared/aiFinops.ts';
import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';
import { constantTimeEqual } from '../_shared/razorpay.ts';
import { createSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import { flushPendingTelegramMediaGroups } from '../_shared/telegramIntakeHandler.ts';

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

async function authorizeFlusher(
  req: Request,
): Promise<{ ok: true; supabaseAdmin: SupabaseClient } | { ok: false; response: Response }> {
  if (isAuthorizedCronOrService(req)) {
    return { ok: true, supabaseAdmin: createSupabaseAdmin() };
  }

  const staffAuth = await requireAdminStaff(req, ['super_admin', 'catalog_manager']);
  if (!staffAuth.ok) {
    return {
      ok: false,
      response: errorResponse(
        'Unauthorized: x-cron-secret, service_role bearer, or super_admin/catalog_manager JWT required.',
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

  const auth = await authorizeFlusher(req);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    let mediaGroupId: string | undefined;
    if (req.method === 'POST') {
      try {
        const body = (await req.json()) as { media_group_id?: unknown };
        if (typeof body?.media_group_id === 'string' && body.media_group_id.trim()) {
          mediaGroupId = body.media_group_id.trim();
        }
      } catch {
        // Empty JSON body is fine for scheduled cron invocations
      }
    }

    const summary = await flushPendingTelegramMediaGroups(auth.supabaseAdmin, {
      mediaGroupId,
    });

    return jsonResponse({
      ok: true,
      ...summary,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unexpected Telegram media buffer flush error.';
    return errorResponse(message, 500);
  }
});
