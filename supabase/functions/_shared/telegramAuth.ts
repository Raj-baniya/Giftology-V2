import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {
  CANONICAL_STAFF_ROLES,
  constantTimeEqualText,
  isCanonicalStaffRole,
  verifyTelegramWebhookSecretWithExpected,
  type CanonicalStaffRole,
} from './telegramSecurityRules.ts';

export {
  CANONICAL_STAFF_ROLES,
  constantTimeEqualText,
  isCanonicalStaffRole,
  verifyTelegramWebhookSecretWithExpected,
  type CanonicalStaffRole,
};

export interface AuthorizedTelegramOperator {
  id: string;
  telegram_user_id: number;
  telegram_username: string | null;
  profile_id: string;
  full_name: string | null;
  role: CanonicalStaffRole;
  is_active: boolean;
}

function readRuntimeEnv(key: string): string | undefined {
  const denoGlobal = (globalThis as {
    Deno?: { env?: { get(name: string): string | undefined } };
  }).Deno;
  if (denoGlobal?.env) {
    return denoGlobal.env.get(key);
  }
  const procGlobal = (globalThis as {
    process?: { env?: Record<string, string | undefined> };
  }).process;
  return procGlobal?.env?.[key];
}

/**
 * Gate 1: Verifies X-Telegram-Bot-Api-Secret-Token against TELEGRAM_WEBHOOK_SECRET.
 */
export function verifyTelegramWebhookSecret(req: Request): boolean {
  const headerToken = req.headers.get('x-telegram-bot-api-secret-token');
  const expectedSecret = readRuntimeEnv('TELEGRAM_WEBHOOK_SECRET');
  return verifyTelegramWebhookSecretWithExpected(headerToken, expectedSecret);
}

interface AuthorizedUserRow {
  id?: unknown;
  telegram_user_id?: unknown;
  telegram_username?: unknown;
  profile_id?: unknown;
  is_active?: unknown;
  profiles?:
    | {
        id?: unknown;
        full_name?: unknown;
        role?: unknown;
      }
    | Array<{
        id?: unknown;
        full_name?: unknown;
        role?: unknown;
      }>
    | null;
}

/**
 * Gate 2: Resolves an active Telegram operator from `telegram_authorized_users`
 * joined to `profiles(id, full_name, role)` and verifies canonical staff role.
 */
export async function resolveAuthorizedTelegramUser(
  supabaseAdmin: SupabaseClient,
  telegramUserId: number,
): Promise<AuthorizedTelegramOperator | null> {
  if (!Number.isSafeInteger(telegramUserId) || telegramUserId <= 0) {
    return null;
  }

  const { data, error } = await supabaseAdmin
    .from('telegram_authorized_users')
    .select(
      'id, telegram_user_id, telegram_username, profile_id, is_active, profiles!inner(id, full_name, role)',
    )
    .eq('telegram_user_id', telegramUserId)
    .eq('is_active', true)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  const row = data as AuthorizedUserRow;
  if (row.is_active !== true || typeof row.id !== 'string') {
    return null;
  }

  const rawProfile = Array.isArray(row.profiles)
    ? row.profiles[0]
    : row.profiles;

  if (
    !rawProfile ||
    typeof rawProfile.id !== 'string' ||
    !isCanonicalStaffRole(rawProfile.role)
  ) {
    return null;
  }

  const resolvedTgId =
    typeof row.telegram_user_id === 'number'
      ? row.telegram_user_id
      : Number(row.telegram_user_id);

  if (!Number.isSafeInteger(resolvedTgId) || resolvedTgId <= 0) {
    return null;
  }

  return {
    id: row.id,
    telegram_user_id: resolvedTgId,
    telegram_username:
      typeof row.telegram_username === 'string' ? row.telegram_username : null,
    profile_id: rawProfile.id,
    full_name:
      typeof rawProfile.full_name === 'string' ? rawProfile.full_name : null,
    role: rawProfile.role,
    is_active: true,
  };
}
