import { supabaseClient } from '@/services/supabaseClient';
import type { Json } from '@/types/database.types';

export interface TelegramAuthorizedOperatorRow {
  id: string;
  telegram_user_id: number;
  profile_id: string;
  telegram_username: string | null;
  is_active: boolean;
  authorized_at: string;
  profile_name: string | null;
  profile_role: string | null;
  profile_email: string | null;
}

export interface TelegramStaffProfileOption {
  id: string;
  full_name: string | null;
  email: string | null;
  role: string;
}

export interface WorkerHeartbeatRow {
  worker_id: string;
  worker_type: string;
  status: string;
  metadata: Record<string, unknown>;
  last_seen_at: string;
  is_online: boolean;
  seconds_since_seen: number | null;
}

export interface TelegramWebhookHealth {
  target_url: string;
  last_delivery_status: string;
  last_latency_ms: number | null;
  last_delivery_at: string | null;
  last_error: string | null;
  bot_username: string | null;
  bot_configured: boolean;
}

export interface TelegramAlertPreferences {
  critical_system_errors: boolean;
  blast_radius_approvals: boolean;
  support_escalations: boolean;
  daily_morning_summary: boolean;
}

export interface TelegramCommandCenterStatus {
  operators: TelegramAuthorizedOperatorRow[];
  staff_profiles: TelegramStaffProfileOption[];
  worker_heartbeats: WorkerHeartbeatRow[];
  webhook_health: TelegramWebhookHealth;
  alerts_enabled: boolean;
  alert_preferences: TelegramAlertPreferences;
  restricted: boolean;
}

export interface ManageTelegramAuthorizedUserInput {
  action: 'link' | 'toggle' | 'revoke';
  telegramUserId: number;
  profileId?: string;
  username?: string;
  isActive?: boolean;
}

export interface TelegramTestPingResult {
  ok: boolean;
  bot_username: string | null;
  bot_id?: number | null;
  webhook_url: string | null;
  latency_ms: number;
  pending_update_count?: number;
  last_error_message?: string | null;
  checked_at: string;
  message: string;
  mode?: 'live' | 'offline_stub';
}

type UntypedRpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{
    data: unknown;
    error: { message: string; code?: string } | null;
  }>;
};

const DEFAULT_ALERT_PREFERENCES: TelegramAlertPreferences = {
  critical_system_errors: true,
  blast_radius_approvals: true,
  support_escalations: true,
  daily_morning_summary: true,
};

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function normalizeAlertPreferences(raw: unknown): TelegramAlertPreferences {
  const rec = asRecord(raw);
  return {
    critical_system_errors:
      typeof rec.critical_system_errors === 'boolean'
        ? rec.critical_system_errors
        : DEFAULT_ALERT_PREFERENCES.critical_system_errors,
    blast_radius_approvals:
      typeof rec.blast_radius_approvals === 'boolean'
        ? rec.blast_radius_approvals
        : DEFAULT_ALERT_PREFERENCES.blast_radius_approvals,
    support_escalations:
      typeof rec.support_escalations === 'boolean'
        ? rec.support_escalations
        : DEFAULT_ALERT_PREFERENCES.support_escalations,
    daily_morning_summary:
      typeof rec.daily_morning_summary === 'boolean'
        ? rec.daily_morning_summary
        : DEFAULT_ALERT_PREFERENCES.daily_morning_summary,
  };
}

function normalizeWorkerHeartbeat(raw: unknown): WorkerHeartbeatRow {
  const rec = asRecord(raw);
  const lastSeenAt = String(rec.last_seen_at ?? new Date(0).toISOString());
  const parsedMs = new Date(lastSeenAt).getTime();
  const computedSeconds =
    Number.isFinite(parsedMs) && parsedMs > 0
      ? Math.max(0, Math.round((Date.now() - parsedMs) / 1000))
      : null;

  const secondsSinceSeen =
    typeof rec.seconds_since_seen === 'number' && Number.isFinite(rec.seconds_since_seen)
      ? Math.max(0, Math.round(rec.seconds_since_seen))
      : computedSeconds;

  const isOnline =
    typeof rec.is_online === 'boolean'
      ? rec.is_online
      : secondsSinceSeen !== null && secondsSinceSeen < 30;

  return {
    worker_id: String(rec.worker_id ?? 'local-worker'),
    worker_type: String(rec.worker_type ?? 'media_studio'),
    status: String(rec.status ?? (isOnline ? 'online' : 'offline')),
    metadata: asRecord(rec.metadata),
    last_seen_at: lastSeenAt,
    is_online: isOnline,
    seconds_since_seen: secondsSinceSeen,
  };
}

function normalizeOperatorRow(raw: unknown): TelegramAuthorizedOperatorRow {
  const rec = asRecord(raw);
  return {
    id: String(rec.id ?? ''),
    telegram_user_id: Number(rec.telegram_user_id ?? 0),
    profile_id: String(rec.profile_id ?? ''),
    telegram_username:
      typeof rec.telegram_username === 'string' && rec.telegram_username.trim()
        ? rec.telegram_username.trim()
        : null,
    is_active: Boolean(rec.is_active),
    authorized_at: String(rec.authorized_at ?? new Date().toISOString()),
    profile_name:
      typeof rec.profile_name === 'string'
        ? rec.profile_name
        : typeof rec.full_name === 'string'
          ? rec.full_name
          : null,
    profile_role:
      typeof rec.profile_role === 'string'
        ? rec.profile_role
        : typeof rec.role === 'string'
          ? rec.role
          : null,
    profile_email:
      typeof rec.profile_email === 'string'
        ? rec.profile_email
        : typeof rec.email === 'string'
          ? rec.email
          : null,
  };
}

function normalizeWebhookHealth(raw: unknown): TelegramWebhookHealth {
  const rec = asRecord(raw);
  const latencyRaw = rec.last_latency_ms ?? rec.latency_ms;
  return {
    target_url: String(
      rec.target_url ?? rec.webhook_url ?? '/functions/v1/telegram-admin-webhook',
    ),
    last_delivery_status: String(
      rec.last_delivery_status ?? rec.status ?? 'unverified',
    ),
    last_latency_ms:
      typeof latencyRaw === 'number' && Number.isFinite(latencyRaw)
        ? Math.max(0, Math.round(latencyRaw))
        : null,
    last_delivery_at:
      typeof (rec.last_delivery_at ?? rec.checked_at) === 'string'
        ? String(rec.last_delivery_at ?? rec.checked_at)
        : null,
    last_error:
      typeof rec.last_error === 'string' && rec.last_error.trim()
        ? rec.last_error.trim()
        : null,
    bot_username:
      typeof rec.bot_username === 'string' && rec.bot_username.trim()
        ? rec.bot_username.trim()
        : null,
    bot_configured: Boolean(rec.bot_configured ?? rec.bot_username),
  };
}

async function fetchStaffProfilesFallback(): Promise<TelegramStaffProfileOption[]> {
  const { data, error } = await supabaseClient
    .from('profiles')
    .select('id, full_name, email, role')
    .in('role', ['super_admin', 'operations', 'catalog_manager', 'support'])
    .order('role', { ascending: true })
    .order('full_name', { ascending: true });

  if (error || !data) {
    return [];
  }

  return data.map((p) => ({
    id: p.id,
    full_name: p.full_name ?? null,
    email: p.email ?? null,
    role: p.role,
  }));
}

async function extractEdgeErrorDetails(
  error: unknown,
): Promise<{ message: string; code?: string }> {
  if (!error || typeof error !== 'object') {
    return { message: 'Edge function invocation failed.' };
  }

  const errObj = error as { message?: string; context?: Response };
  if (errObj.context && typeof errObj.context.clone === 'function') {
    try {
      const payload = (await errObj.context.clone().json()) as {
        error?: string;
        code?: string;
        message?: string;
      };
      return {
        message:
          payload.error ||
          payload.message ||
          errObj.message ||
          'Edge function error',
        code: payload.code,
      };
    } catch {
      // Ignore non-JSON body
    }
  }

  return { message: errObj.message || 'Edge function invocation failed.' };
}

/**
 * Fetches Telegram Command Center health, local media worker heartbeats,
 * authorized operator mappings, and proactive alert preferences via
 * `admin_get_telegram_command_status` RPC.
 */
export async function getTelegramCommandStatus(): Promise<TelegramCommandCenterStatus> {
  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  const { data, error } = await rpcClient.rpc('admin_get_telegram_command_status', {});

  if (error) {
    const isForbidden =
      error.code === '42501' || /forbidden|super_admin/i.test(error.message);
    if (isForbidden) {
      return {
        operators: [],
        staff_profiles: [],
        worker_heartbeats: [],
        webhook_health: normalizeWebhookHealth({}),
        alerts_enabled: true,
        alert_preferences: DEFAULT_ALERT_PREFERENCES,
        restricted: true,
      };
    }

    // Fallback when RPC is not yet deployed in local dev
    const [authRes, hbRes, settingsRes, staffProfiles] = await Promise.all([
      supabaseClient
        .from('telegram_authorized_users')
        .select('id, telegram_user_id, profile_id, telegram_username, is_active, authorized_at')
        .order('authorized_at', { ascending: false }),
      supabaseClient
        .from('worker_heartbeats')
        .select('*')
        .order('last_seen_at', { ascending: false }),
      supabaseClient
        .from('settings')
        .select('key, value')
        .in('key', [
          'telegram_alerts_enabled',
          'telegram_alert_preferences',
          'telegram_webhook_health',
        ]),
      fetchStaffProfilesFallback(),
    ]);

    const profileMap = new Map(staffProfiles.map((p) => [p.id, p]));
    const settingsMap = new Map((settingsRes.data ?? []).map((s) => [s.key, s.value]));

    const rawEnabled = settingsMap.get('telegram_alerts_enabled');
    const alertsEnabled = rawEnabled === undefined ? true : rawEnabled === true || rawEnabled === 'true';

    return {
      operators: (authRes.data ?? []).map((row) => {
        const profile = profileMap.get(row.profile_id);
        return {
          ...row,
          profile_name: profile?.full_name ?? null,
          profile_role: profile?.role ?? null,
          profile_email: profile?.email ?? null,
        };
      }),
      staff_profiles: staffProfiles,
      worker_heartbeats: (hbRes.data ?? []).map(normalizeWorkerHeartbeat),
      webhook_health: normalizeWebhookHealth(settingsMap.get('telegram_webhook_health')),
      alerts_enabled: alertsEnabled,
      alert_preferences: normalizeAlertPreferences(
        settingsMap.get('telegram_alert_preferences'),
      ),
      restricted: false,
    };
  }

  const root = asRecord(data);
  const rawOperators = asArray(
    root.operators ?? root.authorized_users ?? root.users,
  );
  const rawHeartbeats = asArray(
    root.worker_heartbeats ?? root.heartbeats ?? root.workers,
  );
  const rawProfiles = asArray(root.staff_profiles ?? root.profiles);

  const staffProfiles: TelegramStaffProfileOption[] =
    rawProfiles.length > 0
      ? rawProfiles.map((p) => {
          const rec = asRecord(p);
          return {
            id: String(rec.id ?? ''),
            full_name: typeof rec.full_name === 'string' ? rec.full_name : null,
            email: typeof rec.email === 'string' ? rec.email : null,
            role: String(rec.role ?? 'staff'),
          };
        })
      : await fetchStaffProfilesFallback();

  const rawAlertsEnabled = root.alerts_enabled ?? root.telegram_alerts_enabled;

  return {
    operators: rawOperators.map(normalizeOperatorRow),
    staff_profiles: staffProfiles,
    worker_heartbeats: rawHeartbeats.map(normalizeWorkerHeartbeat),
    webhook_health: normalizeWebhookHealth(root.webhook_health),
    alerts_enabled:
      rawAlertsEnabled === undefined
        ? true
        : rawAlertsEnabled === true || rawAlertsEnabled === 'true',
    alert_preferences: normalizeAlertPreferences(
      root.alert_preferences ?? root.telegram_alert_preferences,
    ),
    restricted: Boolean(root.restricted),
  };
}

/**
 * Links, toggles active state, or revokes an authorized Telegram operator
 * via `admin_manage_telegram_user` RPC (`super_admin` only).
 */
export async function manageTelegramAuthorizedUser(
  input: ManageTelegramAuthorizedUserInput,
): Promise<TelegramAuthorizedOperatorRow | null> {
  if (!Number.isInteger(input.telegramUserId) || input.telegramUserId <= 0) {
    throw new Error('Enter a valid positive numeric Telegram User ID.');
  }

  const cleanUsername = input.username?.trim().replace(/^@+/, '') || null;
  const rpcClient = supabaseClient as unknown as UntypedRpcClient;

  const { data, error } = await rpcClient.rpc('admin_manage_telegram_user', {
    p_action: input.action,
    p_telegram_user_id: input.telegramUserId,
    p_profile_id: input.profileId ?? null,
    p_username: cleanUsername,
    p_is_active: input.isActive ?? null,
  });

  if (error) {
    throw new Error(`Failed to update Telegram operator: ${error.message}`);
  }

  if (!data) return null;
  return normalizeOperatorRow(data);
}

/**
 * Invokes the `telegram-test-ping` Edge Function to verify Bot Token + Webhook status.
 */
export async function testTelegramWebhookPing(): Promise<TelegramTestPingResult> {
  const { data, error } = await supabaseClient.functions.invoke<TelegramTestPingResult>(
    'telegram-test-ping',
    { body: {} },
  );

  if (error) {
    const details = await extractEdgeErrorDetails(error);
    throw new Error(details.message);
  }

  if (!data || typeof data !== 'object') {
    throw new Error('Unexpected empty response from telegram-test-ping.');
  }

  return {
    ok: Boolean(data.ok),
    bot_username: data.bot_username ?? null,
    bot_id: data.bot_id ?? null,
    webhook_url: data.webhook_url ?? null,
    latency_ms: Number(data.latency_ms ?? 0),
    pending_update_count: data.pending_update_count,
    last_error_message: data.last_error_message ?? null,
    checked_at: data.checked_at ?? new Date().toISOString(),
    message:
      data.message ||
      (data.ok
        ? 'Telegram webhook ping succeeded.'
        : 'Telegram webhook ping reported an error.'),
    mode: data.mode,
  };
}

/**
 * Persists granular mobile alert preferences in private `settings` (`telegram_alert_preferences`)
 * via audited `admin_upsert_setting` RPC (`super_admin` only).
 */
export async function updateTelegramAlertPreferences(
  prefs: TelegramAlertPreferences,
): Promise<void> {
  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  const { error } = await rpcClient.rpc('admin_upsert_setting', {
    p_key: 'telegram_alert_preferences',
    p_value: prefs as unknown as Json,
    p_is_public: false,
  });

  if (error) {
    throw new Error(`Failed to save Telegram alert preferences: ${error.message}`);
  }
}
