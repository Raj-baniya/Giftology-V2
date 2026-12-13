import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';
import { createSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import {
  resolveAuthorizedTelegramUser,
  verifyTelegramWebhookSecret,
} from '../_shared/telegramAuth.ts';
import {
  routeTelegramUpdate,
  type TelegramUpdate,
} from '../_shared/telegramRouter.ts';

Deno.serve(async (req: Request) => {
  const corsRes = handleCors(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  // Gate 1: Constant-time X-Telegram-Bot-Api-Secret-Token verification
  if (!verifyTelegramWebhookSecret(req)) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  let update: TelegramUpdate;
  try {
    update = (await req.json()) as TelegramUpdate;
  } catch {
    return errorResponse('Invalid request payload', 400);
  }

  const fromId =
    update?.callback_query?.from?.id ?? update?.message?.from?.id;

  if (typeof fromId !== 'number' || !Number.isSafeInteger(fromId) || fromId <= 0) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  let supabaseAdmin;
  try {
    supabaseAdmin = createSupabaseAdmin();
  } catch {
    return errorResponse('Service configuration error', 500);
  }

  // Gate 2: Active Telegram operator + canonical staff role verification
  const operator = await resolveAuthorizedTelegramUser(supabaseAdmin, fromId);
  if (!operator) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  const startedAt = Date.now();
  let deliveryStatus: 'ok' | 'error' = 'ok';
  let routeKind: string | null = null;
  let errorSummary: string | null = null;

  try {
    const result = await routeTelegramUpdate(supabaseAdmin, operator, update);
    routeKind = result.route;
  } catch (err) {
    deliveryStatus = 'error';
    errorSummary = err instanceof Error ? err.message : 'Unhandled routing error';
    console.error('[telegram-admin-webhook] update routing failed:', errorSummary);
  }

  const latencyMs = Math.max(0, Date.now() - startedAt);
  const nowIso = new Date().toISOString();

  const { data: existingHealth } = await supabaseAdmin
    .from('settings')
    .select('value')
    .eq('key', 'telegram_webhook_health')
    .maybeSingle();

  const prevValue =
    existingHealth?.value &&
    typeof existingHealth.value === 'object' &&
    !Array.isArray(existingHealth.value)
      ? (existingHealth.value as Record<string, unknown>)
      : {};

  const healthValue: Record<string, unknown> = {
    ...prevValue,
    last_delivery_status: deliveryStatus,
    last_delivery_at: nowIso,
    latency_ms: latencyMs,
    operator_id: operator.profile_id,
    update_id: typeof update?.update_id === 'number' ? update.update_id : null,
    route: routeKind,
    ...(errorSummary ? { last_error: errorSummary.slice(0, 240) } : {}),
  };

  if (!errorSummary && 'last_error' in healthValue) {
    delete healthValue.last_error;
  }

  await supabaseAdmin.from('settings').upsert(
    {
      key: 'telegram_webhook_health',
      value: healthValue,
      is_public: false,
      updated_at: nowIso,
    },
    { onConflict: 'key' },
  );

  return jsonResponse({ ok: true }, 200);
});
