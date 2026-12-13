import { requireAdminStaff } from '../_shared/aiFinops.ts';
import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';
import { callTelegramBotMethod } from '../_shared/telegramApi.ts';

interface TelegramBotInfo {
  id: number;
  is_bot: boolean;
  first_name: string;
  username?: string;
  can_join_groups?: boolean;
  can_read_all_group_messages?: boolean;
  supports_inline_queries?: boolean;
}

interface TelegramWebhookInfo {
  url: string;
  has_custom_certificate: boolean;
  pending_update_count: number;
  ip_address?: string;
  last_error_date?: number;
  last_error_message?: string;
  max_connections?: number;
  allowed_updates?: string[];
}

Deno.serve(async (req: Request) => {
  const corsRes = handleCors(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST' && req.method !== 'GET') {
    return errorResponse('Method not allowed', 405);
  }

  const auth = await requireAdminStaff(req, ['super_admin']);
  if (!auth.ok) {
    return auth.response;
  }

  const { supabaseAdmin } = auth;
  const botToken = (Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '').trim();
  const webhookSecretConfigured = Boolean(
    (Deno.env.get('TELEGRAM_WEBHOOK_SECRET') ?? '').trim(),
  );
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

  if (!botToken) {
    const unconfiguredHealth: Record<string, unknown> = {
      ...prevValue,
      configured: false,
      webhook_secret_configured: webhookSecretConfigured,
      last_ping_at: nowIso,
      last_ping_status: 'unconfigured',
      latency_ms: 0,
      last_delivery_status:
        typeof prevValue.last_delivery_status === 'string'
          ? prevValue.last_delivery_status
          : 'unconfigured',
    };

    await supabaseAdmin.from('settings').upsert(
      {
        key: 'telegram_webhook_health',
        value: unconfiguredHealth,
        is_public: false,
        updated_at: nowIso,
      },
      { onConflict: 'key' },
    );

    return jsonResponse(
      {
        ok: false,
        configured: false,
        webhook_secret_configured: webhookSecretConfigured,
        latency_ms: 0,
        checked_at: nowIso,
        bot: null,
        webhook: null,
        message: 'TELEGRAM_BOT_TOKEN is not configured in Edge Function secrets.',
      },
      200,
    );
  }

  const startedAt = Date.now();
  try {
    const [bot, webhook] = await Promise.all([
      callTelegramBotMethod<TelegramBotInfo>('getMe', {}, botToken),
      callTelegramBotMethod<TelegramWebhookInfo>('getWebhookInfo', {}, botToken),
    ]);

    const latencyMs = Math.max(0, Date.now() - startedAt);
    const webhookConfigured = Boolean(webhook.url && webhook.url.trim().length > 0);
    const hasTelegramError = Boolean(webhook.last_error_message);

    const updatedHealth: Record<string, unknown> = {
      ...prevValue,
      configured: true,
      webhook_secret_configured: webhookSecretConfigured,
      bot_id: bot.id,
      bot_username: bot.username ?? null,
      bot_first_name: bot.first_name,
      webhook_url: webhook.url || null,
      pending_update_count: webhook.pending_update_count,
      last_telegram_error_message: webhook.last_error_message ?? null,
      last_telegram_error_date: webhook.last_error_date ?? null,
      last_ping_at: nowIso,
      last_ping_status: hasTelegramError ? 'warning' : 'ok',
      latency_ms: latencyMs,
      last_delivery_status:
        typeof prevValue.last_delivery_status === 'string' &&
        prevValue.last_delivery_status !== 'unconfigured'
          ? prevValue.last_delivery_status
          : webhookConfigured && !hasTelegramError
            ? 'ok'
            : 'pending',
    };

    await supabaseAdmin.from('settings').upsert(
      {
        key: 'telegram_webhook_health',
        value: updatedHealth,
        is_public: false,
        updated_at: nowIso,
      },
      { onConflict: 'key' },
    );

    return jsonResponse(
      {
        ok: true,
        configured: true,
        webhook_secret_configured: webhookSecretConfigured,
        latency_ms: latencyMs,
        checked_at: nowIso,
        bot: {
          id: bot.id,
          username: bot.username ?? null,
          first_name: bot.first_name,
          is_bot: bot.is_bot,
        },
        webhook: {
          url: webhook.url || null,
          configured: webhookConfigured,
          pending_update_count: webhook.pending_update_count,
          max_connections: webhook.max_connections ?? null,
          last_error_date: webhook.last_error_date ?? null,
          last_error_message: webhook.last_error_message ?? null,
        },
      },
      200,
    );
  } catch (err) {
    const latencyMs = Math.max(0, Date.now() - startedAt);
    const message =
      err instanceof Error ? err.message : 'Telegram Bot API ping failed.';

    const errorHealth: Record<string, unknown> = {
      ...prevValue,
      configured: true,
      webhook_secret_configured: webhookSecretConfigured,
      last_ping_at: nowIso,
      last_ping_status: 'error',
      last_error: message.slice(0, 240),
      latency_ms: latencyMs,
    };

    await supabaseAdmin.from('settings').upsert(
      {
        key: 'telegram_webhook_health',
        value: errorHealth,
        is_public: false,
        updated_at: nowIso,
      },
      { onConflict: 'key' },
    );

    return jsonResponse(
      {
        ok: false,
        configured: true,
        webhook_secret_configured: webhookSecretConfigured,
        latency_ms: latencyMs,
        checked_at: nowIso,
        bot: null,
        webhook: null,
        error: message,
      },
      200,
    );
  }
});
