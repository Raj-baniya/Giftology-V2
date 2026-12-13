import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';
import { constantTimeEqual } from '../_shared/razorpay.ts';
import { createSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

function isAuthorizedCronRequest(req: Request): boolean {
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const cronSecret = Deno.env.get('CRON_SECRET') ?? '';

  const authHeader = req.headers.get('authorization') ?? '';
  if (serviceRoleKey && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearerToken = authHeader.slice(7).trim();
    if (constantTimeEqual(bearerToken, serviceRoleKey)) {
      return true;
    }
  }

  const headerCronSecret = req.headers.get('x-cron-secret')?.trim() ?? '';
  if (cronSecret && headerCronSecret && constantTimeEqual(headerCronSecret, cronSecret)) {
    return true;
  }

  return false;
}

Deno.serve(async (req: Request) => {
  const corsRes = handleCors(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST' && req.method !== 'GET') {
    return errorResponse('Method not allowed', 405);
  }

  if (!isAuthorizedCronRequest(req)) {
    return errorResponse('Unauthorized: service_role bearer or x-cron-secret required.', 401);
  }

  try {
    const supabaseAdmin = createSupabaseAdmin();
    const { data, error } = await supabaseAdmin.rpc('release_expired_reservations');

    if (error) {
      return errorResponse(`Reservation cleanup failed: ${error.message}`, 500);
    }

    return jsonResponse({
      ok: true,
      released_count: Number(data ?? 0),
      executed_at: new Date().toISOString(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return errorResponse(message, 500);
  }
});
