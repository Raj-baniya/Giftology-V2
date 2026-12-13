import { type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { errorResponse } from './cors.ts';
import { constantTimeEqual } from './razorpay.ts';
import { createSupabaseAdmin } from './supabaseAdmin.ts';

export type AiFeatureDomain =
  | 'product_studio'
  | 'vision_scanner'
  | 'admin_agent'
  | 'support_concierge'
  | 'support_polish';

export type StaffAuthResult =
  | {
      ok: true;
      actorId: string;
      role: string;
      supabaseAdmin: SupabaseClient;
    }
  | {
      ok: false;
      response: Response;
    };

export interface FinopsBudgetCheck {
  allowed: boolean;
  spentUsd: number;
  monthlyCapUsd: number;
  remainingUsd: number;
  projectedUsd: number;
  monthStartIso: string;
  capSource: 'ai_monthly_finops_cap_usd' | 'ai_monthly_budget_usd' | 'default_fallback';
}

export interface RecordAiUsageParams {
  featureDomain: AiFeatureDomain;
  actorId?: string | null;
  modelId: string;
  inputTokens?: number;
  outputTokens?: number;
  estimatedUsd: number;
  latencyMs?: number | null;
  metadata?: Record<string, unknown>;
}

const DEFAULT_MONTHLY_FINOPS_CAP_USD = 25.0;
const IST_OFFSET_MS = 330 * 60 * 1000;

/**
 * Authenticates caller JWT via Supabase Auth and enforces staff role membership
 * against `profiles.role`.
 */
export async function requireAdminStaff(
  req: Request,
  allowedRoles: readonly string[] = ['super_admin', 'catalog_manager'],
): Promise<StaffAuthResult> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
    return {
      ok: false,
      response: errorResponse('Authorization Bearer token is required.', 401),
    };
  }

  const token = authHeader.slice(7).trim();
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!token || (anonKey && token === anonKey)) {
    return {
      ok: false,
      response: errorResponse('Valid authenticated staff session is required.', 401),
    };
  }

  let supabaseAdmin: SupabaseClient;
  try {
    supabaseAdmin = createSupabaseAdmin();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Supabase admin client initialization failed.';
    return { ok: false, response: errorResponse(message, 500) };
  }

  let actorId: string | null = null;
  const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
  const actorProfileHeader = req.headers.get('x-actor-profile-id')?.trim() ?? '';

  if (
    serviceRoleKey &&
    actorProfileHeader &&
    constantTimeEqual(token, serviceRoleKey) &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(actorProfileHeader)
  ) {
    actorId = actorProfileHeader;
  } else {
    const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(token);
    if (authError || !authData?.user?.id) {
      return {
        ok: false,
        response: errorResponse('Invalid or expired authentication token.', 401),
      };
    }
    actorId = authData.user.id;
  }
  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('id, role')
    .eq('id', actorId)
    .maybeSingle();

  if (profileError) {
    return {
      ok: false,
      response: errorResponse(profileError.message, 500),
    };
  }

  const role = typeof profile?.role === 'string' ? profile.role : 'customer';
  if (!allowedRoles.includes(role)) {
    return {
      ok: false,
      response: errorResponse(
        `Forbidden: staff role ${allowedRoles.join(' or ')} is required.`,
        403,
      ),
    };
  }

  return {
    ok: true,
    actorId,
    role,
    supabaseAdmin,
  };
}

function parseCapUsdValue(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return raw;
  }
  if (typeof raw === 'string') {
    const parsed = Number(raw.trim());
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const record = raw as Record<string, unknown>;
    for (const field of ['usd', 'cap_usd', 'budget_usd', 'limit_usd', 'amount', 'value']) {
      const candidate = parseCapUsdValue(record[field]);
      if (candidate !== null) {
        return candidate;
      }
    }
  }
  return null;
}

function getCurrentIstMonthStartIso(): string {
  const istNow = new Date(Date.now() + IST_OFFSET_MS);
  const year = istNow.getUTCFullYear();
  const month = istNow.getUTCMonth();
  const monthStartUtcMs = Date.UTC(year, month, 1, 0, 0, 0, 0) - IST_OFFSET_MS;
  return new Date(monthStartUtcMs).toISOString();
}

/**
 * Checks whether an estimated AI operation fits within the monthly FinOps cap
 * stored in `settings` (`ai_monthly_finops_cap_usd` or `ai_monthly_budget_usd`,
 * defaulting to $25.00 USD) against current IST calendar month spend in `ai_usage_ledger`.
 */
export async function checkFinopsBudget(
  supabaseAdmin: SupabaseClient,
  estimatedCostUsd: number,
): Promise<FinopsBudgetCheck> {
  const safeEstimatedCost =
    typeof estimatedCostUsd === 'number' && Number.isFinite(estimatedCostUsd) && estimatedCostUsd > 0
      ? estimatedCostUsd
      : 0;

  const { data: settingsRows } = await supabaseAdmin
    .from('settings')
    .select('key, value')
    .in('key', ['ai_monthly_finops_cap_usd', 'ai_monthly_budget_usd']);

  let monthlyCapUsd = DEFAULT_MONTHLY_FINOPS_CAP_USD;
  let capSource: FinopsBudgetCheck['capSource'] = 'default_fallback';

  const rowMap = new Map<string, unknown>();
  for (const row of settingsRows ?? []) {
    if (typeof row?.key === 'string') {
      rowMap.set(row.key, row.value);
    }
  }

  const finopsCap = parseCapUsdValue(rowMap.get('ai_monthly_finops_cap_usd'));
  const budgetCap = parseCapUsdValue(rowMap.get('ai_monthly_budget_usd'));

  if (finopsCap !== null) {
    monthlyCapUsd = finopsCap;
    capSource = 'ai_monthly_finops_cap_usd';
  } else if (budgetCap !== null) {
    monthlyCapUsd = budgetCap;
    capSource = 'ai_monthly_budget_usd';
  }

  const monthStartIso = getCurrentIstMonthStartIso();
  let spentUsdRaw = 0;
  const pageSize = 1000;
  let offset = 0;

  while (true) {
    const { data: usageRows, error: usageError } = await supabaseAdmin
      .from('ai_usage_ledger')
      .select('estimated_usd')
      .gte('created_at', monthStartIso)
      .range(offset, offset + pageSize - 1);

    if (usageError) {
      throw new Error(`Failed to query ai_usage_ledger: ${usageError.message}`);
    }

    const batch = usageRows ?? [];
    for (const row of batch) {
      const val = Number(row?.estimated_usd ?? 0);
      if (Number.isFinite(val) && val > 0) {
        spentUsdRaw += val;
      }
    }

    if (batch.length < pageSize) {
      break;
    }
    offset += pageSize;
  }

  const spentUsd = Math.round(spentUsdRaw * 1_000_000) / 1_000_000;
  const projectedUsd = Math.round((spentUsd + safeEstimatedCost) * 1_000_000) / 1_000_000;
  const remainingUsd = Math.max(0, Math.round((monthlyCapUsd - spentUsd) * 1_000_000) / 1_000_000);
  const allowed = monthlyCapUsd > 0 && spentUsd < monthlyCapUsd && projectedUsd <= monthlyCapUsd;

  return {
    allowed,
    spentUsd,
    monthlyCapUsd,
    remainingUsd,
    projectedUsd,
    monthStartIso,
    capSource,
  };
}

/**
 * Inserts a FinOps usage ledger record into `ai_usage_ledger`.
 */
export async function recordAiUsage(
  supabaseAdmin: SupabaseClient,
  params: RecordAiUsageParams,
): Promise<{ id: string | null; error: string | null }> {
  const inputTokens =
    typeof params.inputTokens === 'number' && Number.isFinite(params.inputTokens)
      ? Math.max(0, Math.round(params.inputTokens))
      : 0;
  const outputTokens =
    typeof params.outputTokens === 'number' && Number.isFinite(params.outputTokens)
      ? Math.max(0, Math.round(params.outputTokens))
      : 0;
  const estimatedUsd =
    typeof params.estimatedUsd === 'number' && Number.isFinite(params.estimatedUsd)
      ? Math.max(0, Math.round(params.estimatedUsd * 1_000_000) / 1_000_000)
      : 0;
  const latencyMs =
    typeof params.latencyMs === 'number' && Number.isFinite(params.latencyMs)
      ? Math.max(0, Math.round(params.latencyMs))
      : null;

  const { data, error } = await supabaseAdmin
    .from('ai_usage_ledger')
    .insert({
      feature_domain: params.featureDomain,
      actor_id: params.actorId ?? null,
      model_id: params.modelId,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      estimated_usd: estimatedUsd,
      latency_ms: latencyMs,
      metadata: params.metadata ?? {},
    })
    .select('id')
    .maybeSingle();

  if (error) {
    return { id: null, error: error.message };
  }

  return { id: typeof data?.id === 'string' ? data.id : null, error: null };
}
